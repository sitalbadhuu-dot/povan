// Site-wide colour theme: one choice for everybody, made by a super admin.
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { api, app, freshDb, loginAll } from './helpers';
import { withTheme } from '../src/lib/theme';
import { THEME_IDS } from '../../shared/theme';

const shown = async () => (await request(app).get('/api/auth/config')).body.theme;

beforeAll(async () => { await freshDb(); await loginAll('superadmin', 'admin', 'customer'); });

describe('site theme', () => {
  it('starts as navy and shows every theme a super admin picks to signed-out visitors', async () => {
    expect(await shown()).toBe('navy');
    for (const theme of THEME_IDS) {
      await api('superadmin').put('/api/admin/theme', { theme }).expect(200);
      expect(await shown()).toBe(theme);
    }
  });

  it('refuses everyone else and unknown themes', async () => {
    await api('superadmin').put('/api/admin/theme', { theme: 'pine' }).expect(200);
    for (const who of ['admin', 'customer']) await api(who).put('/api/admin/theme', { theme: 'navy' }).expect(403);
    await request(app).put('/api/admin/theme').send({ theme: 'navy' }).expect(401);
    await api('superadmin').put('/api/admin/theme', { theme: 'neon' }).expect(422);
    expect(await shown()).toBe('pine');
  });

  it('survives saving the other settings', async () => {
    const s = (await api('superadmin').get('/api/admin/settings')).body;
    await api('superadmin').put('/api/admin/settings', { ...s, paymentMethods: undefined, theme: 'navy' }).expect(200);
    expect(await shown()).toBe('pine');
  });

  it('is written into the page before it is sent', () => {
    expect(withTheme('<html lang="en" data-theme="navy"><body data-x="navy">', 'day')).toBe('<html lang="en" data-theme="day"><body data-x="navy">');
  });
});
