import { config } from './config';
import { closeStore, db, initStore } from './db';
import { createApp } from './app';
import { seedDemo } from './seed/seed';
import { refreshStatus } from './routes/procurementAccess';
import { addStandardCategories, closeDemoAccounts, ensureSuperAdmin } from './lib/bootstrap';
import { migrate } from './lib/migrate';
import { drainOutbox } from './lib/mailer';
import { emailConnected } from './lib/mailSettings';
import { sweepOnlinePayments } from './lib/orderPayments';
import { runScheduledSettlements } from './lib/finance';
import { purgeSeen } from './lib/promotions';
import { jobFailed, purgeFailures, saveFailures } from './lib/errorLog';
import { purgeDemand } from './lib/recommend';
import type { Requirement } from '../../shared/types';

async function main() {
  await initStore();
  let seeded = false;
  if (config.autoSeed && (await db().count('users')) === 0) {
    if (config.isProd && !config.allowDemoInProduction) {
      console.warn('AUTO_SEED ignored in production: demo accounts use a published password. Create an admin with `npm run create-admin` instead.');
    } else {
      console.log('Empty database: loading demonstration data…');
      await seedDemo();
      seeded = true;
    }
  }
  if ((await db().count('categories')) === 0) console.log(`Added ${await addStandardCategories()} standard categories.`);
  const owner = await ensureSuperAdmin();
  if (owner === 'created' || owner === 'promoted') console.log(`Super Admin ${owner} from SUPERADMIN_EMAIL.`);
  if (seeded && owner !== 'skipped') await closeDemoAccounts();
  await migrate();
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`API ready on http://localhost:${config.port}  (data: ${config.dataMode}, auth: ${config.authMode})`);
  });
  // `docker compose stop` and deployments send SIGTERM: finish the requests in progress, then disconnect from the database.
  let stopping = false;
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(1), 8000).unref();
    server.close(() => { saveFailures().catch(() => undefined).then(closeStore).finally(() => process.exit(0)); });
    server.closeIdleConnections();
  });
  // Deadline sweeper: closes bidding, locks bids and sends "closing soon" notices even when nobody is browsing.
  setInterval(async () => {
    try {
      const open = (await db().list<Requirement>('requirements')).filter((r) => ['PUBLISHED', 'OPEN_FOR_BIDDING', 'CLOSING_SOON', 'REOPENED'].includes(r.status));
      for (const r of open) await refreshStatus(r);
    } catch (e) {
      jobFailed('deadline sweep', e);
    }
  }, 60_000).unref();
  // Abandoned online payments: asks eSewa / Khalti about unpaid checkouts and releases stock only when the gateway says unpaid.
  setInterval(() => {
    sweepOnlinePayments()
      .then((s) => { if (s.paid || s.cancelledOrders || s.flagged) console.log('payment sweep', s); })
      .catch((e) => jobFailed('payment sweep', e));
  }, 5 * 60_000).unref();
  // Vendor settlements: creates weekly / monthly statements for review once a period ends. Never transfers money.
  setInterval(() => {
    runScheduledSettlements()
      .then((s) => { if (s.created.length) console.log('settlements created', s.created); })
      .catch((e) => jobFailed('settlement run', e));
  }, 60 * 60_000).unref();
  // Advertisement view/click markers are only needed to avoid counting twice on the same day.
  setInterval(() => { purgeSeen().catch((e) => jobFailed('advertisement marker cleanup', e)); }, 60 * 60_000).unref();
  // Anonymous demand counters behind seller recommendations are kept for 90 days only.
  setInterval(() => { purgeDemand().catch((e) => jobFailed('demand counter cleanup', e)); }, 60 * 60_000).unref();
  // Error log: written every few seconds, kept for a month.
  setInterval(() => { saveFailures().catch((e) => console.error('error log could not be saved, trying again:', (e as Error).message)); }, 10_000).unref();
  setInterval(() => { purgeFailures().catch((e) => jobFailed('error log cleanup', e)); }, 60 * 60_000).unref();
  // Outbox worker: delivers queued email once an email service is connected; otherwise messages stay QUEUED.
  if (!(await emailConnected())) console.log('No email service: emails stay QUEUED in the outbox. Connect one in Admin > System settings.');
  setInterval(() => { drainOutbox().catch((e) => jobFailed('outbox drain', e)); }, 30_000).unref();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
