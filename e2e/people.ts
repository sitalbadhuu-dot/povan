// The people in the tests. Each one has their own browser window and stays signed in for the whole flow.
import { expect, test as base, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';
import { SITE } from './database';

/** The password of the demo accounts (server/src/seed/seed.ts). */
export const PASSWORD = 'Demo@1234';

class People {
  private pages = new Map<string, Page>();
  /** Who took part in the current step. */
  present = new Set<string>();
  /** Broken pages and server errors, whoever saw them. */
  problems: string[] = [];
  constructor(private browser: Browser, private group: number) {}

  /** A person's window, not signed in yet. */
  async visitor(name: string): Promise<Page> {
    this.present.add(name);
    const known = this.pages.get(name);
    if (known) return known;
    // Everybody has their own internet address, like real visitors, so the limits per address apply as they do live.
    const address = `10.0.${this.group}.${this.pages.size + 1}`;
    const context = await this.browser.newContext({ baseURL: SITE, locale: 'en-US', timezoneId: 'Asia/Kathmandu', viewport: { width: 1366, height: 900 }, extraHTTPHeaders: { 'X-Forwarded-For': address } });
    const page = await context.newPage();
    page.on('pageerror', (e) => this.problems.push(`${name}: the page ${new URL(page.url()).pathname} broke: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 500) this.problems.push(`${name}: server error ${r.status()} at ${new URL(r.url()).pathname}`); });
    this.pages.set(name, page);
    return page;
  }

  /** A demo account, signed in through the sign-in page. */
  async as(name: string): Promise<Page> {
    this.present.add(name);
    const known = this.pages.get(name);
    if (known) return known;
    const page = await this.visitor(name);
    await signIn(page, `${name}@byapari.test`);
    await expect(page).not.toHaveURL(/\/login/);
    return page;
  }

  /** What everybody in this step had on the screen. */
  async photograph(info: TestInfo) {
    for (const name of this.present) {
      const path = info.outputPath(`${name}.png`);
      await this.pages.get(name)?.screenshot({ path }).then(() => info.attach(name, { path, contentType: 'image/png' }), () => undefined);
    }
  }

  async close() { for (const p of this.pages.values()) await p.context().close(); }
}

export const test = base.extend<{ noErrors: void }, { people: People }>({
  people: [async ({ browser }, use, info) => { const p = new People(browser, info.workerIndex); await use(p); await p.close(); }, { scope: 'worker' }],
  noErrors: [async ({ people }, use, info) => {
    people.problems = [];
    people.present.clear();
    await use();
    if (info.status !== info.expectedStatus || people.problems.length) await people.photograph(info);
    expect(people.problems, 'broken pages or server errors during this step').toEqual([]);
  }, { auto: true }],
});
export { expect };

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await field(page, 'Email').fill(email);
  await field(page, 'Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** The box under a label. */
export function field(where: Page | Locator, name: string): Locator {
  return where.locator(`label:has(> span.label:text-is("${name}"))`).locator('input, select, textarea').first();
}
export const button = (where: Page | Locator, name: string | RegExp) => where.getByRole('button', { name, exact: typeof name === 'string' });
export const row = (where: Page | Locator, text: string | RegExp) => where.getByRole('row').filter({ hasText: text });
/** The number box on the page, e.g. "Bids received". */
export const figure = (page: Page, name: string) => page.locator('.card').filter({ has: page.locator(`p:text-is("${name}")`) });
/** The small message at the bottom of the page after something was saved. */
export const said = (page: Page, text: string | RegExp) => expect(page.locator('[aria-live="polite"]').getByText(text).first()).toBeVisible();
export const npr = (n: number) => `NPR ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Answers the question box that opens before something important happens. */
export async function confirm(page: Page, answer: string, reason?: string) {
  const box = page.getByRole('dialog').last();
  if (reason) await field(box, 'Reason (required)').fill(reason);
  await button(box, answer).click();
}

/** What the server answers this person, without the page in between: hiding a button is not enough. */
export async function ask(page: Page, method: 'GET' | 'POST' | 'PUT', path: string, data?: object) {
  const token = await page.evaluate(() => localStorage.getItem('ph_token'));
  const r = await page.request.fetch(`${SITE}/api${path}`, { method, data, headers: token ? { Authorization: `Bearer ${token}` } : {} });
  return { status: r.status(), body: await r.json().catch(() => null) };
}
