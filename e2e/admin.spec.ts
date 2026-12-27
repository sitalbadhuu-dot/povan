import { ask, button, confirm, expect, field, row, said, signIn, test } from './people';

const NEWCOMER = { name: 'Maya Tamang', email: 'maya.tamang@byapari.test', password: 'Kathmandu-2468' };

test.describe('Accounts and admin', () => {
  test.describe.configure({ mode: 'serial' });

  test('A new sign-up has to wait and cannot use the site yet', async ({ people }) => {
    const maya = await people.visitor('newcomer');
    await maya.goto('/register');
    await field(maya, 'Full name').fill(NEWCOMER.name);
    await field(maya, 'Email').fill(NEWCOMER.email);
    await field(maya, 'Mobile number').fill('9841234567');
    await field(maya, 'Password').fill(NEWCOMER.password);
    await button(maya, 'Create account').click();
    await expect(maya.getByRole('heading', { name: 'Almost there, Maya' })).toBeVisible();
    await maya.goto('/shop');
    await expect(maya.getByRole('heading', { name: 'Almost there, Maya' })).toBeVisible();
    expect((await ask(maya, 'GET', '/products')).status).toBe(403);
  });

  test('An admin approves the sign-up, and the person can shop', async ({ people }) => {
    const admin = await people.as('admin');
    await admin.goto('/admin/users?status=PENDING');
    await button(row(admin, NEWCOMER.email), 'Approve').click();
    await confirm(admin, 'Approve');
    await said(admin, 'Approved');
    const maya = await people.visitor('newcomer');
    await maya.goto('/shop?q=Deli');
    await maya.locator('main a[href^="/product/deli-a4"]').first().click();
    await button(maya, 'Add to cart').click();
    await said(maya, 'Added to cart');
  });

  test('An admin verifies a new supplier, who can then add products', async ({ people }) => {
    const supplier = await people.as('vendor_annapurna');
    await supplier.goto('/vendor/products');
    const product = { name: 'Test radio', sku: 'E2E-RADIO', description: 'A small radio for the kitchen.', categoryId: 'c_electronics', price: 900, stock: 5, unit: 'pcs' };
    expect((await ask(supplier, 'POST', '/products', product)).status).toBe(403);
    const admin = await people.as('admin');
    await admin.goto('/admin/vendors');
    await button(admin, 'Annapurna Electronics').click();
    await button(admin.getByRole('dialog'), 'Verify').click();
    await confirm(admin, 'Confirm');
    await said(admin, 'Vendor verified');
    await supplier.goto('/vendor/products');
    await expect(button(supplier, 'Add product')).toBeVisible();
    await expect(supplier.getByText('must be approved and active to list products')).toHaveCount(0);
    expect((await ask(supplier, 'POST', '/products', product)).status).toBe(201);
  });

  test('A customer cannot open admin pages or data', async ({ people }) => {
    const maya = await people.visitor('newcomer');
    for (const path of ['/admin/users', '/admin/settings', '/admin/audit-logs', '/admin/features', '/admin/error-logs']) expect((await ask(maya, 'GET', path)).status, path).toBe(403);
    await maya.goto('/admin/users');
    await expect(maya.getByText('Users & roles')).toHaveCount(0);
  });

  test('A super admin switches all marketplace features on and off', async ({ people }) => {
    const owner = await people.as('superadmin');
    const maya = await people.visitor('newcomer');
    await owner.goto('/admin/features');
    await button(owner, 'Switch all on').click();
    await confirm(owner, 'Switch all on');
    await said(owner, /switched on/i);
    await maya.goto('/construction');
    await expect(maya.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(maya.getByText('Construction marketplace unavailable')).toHaveCount(0);
    await button(owner, 'Switch all off').click();
    await confirm(owner, 'Switch all off', 'Closed for the test');
    await said(owner, 'All features switched off');
    await maya.goto('/construction');
    await expect(maya.getByText('Construction marketplace unavailable')).toBeVisible();
  });

  test('A super admin sets a new password: the old one stops working', async ({ people }) => {
    const owner = await people.as('superadmin');
    await owner.goto(`/admin/users?status=ACTIVE`);
    await owner.getByLabel('Search users').fill(NEWCOMER.email);
    await button(row(owner, NEWCOMER.email), 'Password').click();
    await field(owner.getByRole('dialog'), 'New password').fill('Pokhara-1357-new');
    await button(owner.getByRole('dialog'), 'Set password').click();
    await said(owner, 'Password changed');
    const maya = await people.visitor('newcomer');
    expect((await ask(maya, 'GET', '/cart')).status).toBe(401);
    await maya.evaluate(() => localStorage.clear());
    await signIn(maya, NEWCOMER.email, NEWCOMER.password);
    await expect(maya.getByText('Incorrect email or password')).toBeVisible();
    await signIn(maya, NEWCOMER.email, 'Pokhara-1357-new');
    await expect(maya).not.toHaveURL(/\/login/);
  });

  test('A suspended person is signed out and cannot come back', async ({ people }) => {
    const admin = await people.as('admin');
    await admin.goto('/admin/users?status=ACTIVE');
    await admin.getByLabel('Search users').fill(NEWCOMER.email);
    await button(row(admin, NEWCOMER.email), 'Suspend').click();
    await confirm(admin, 'Suspend', 'Suspended by the test');
    await said(admin, 'Account suspended');
    const maya = await people.visitor('newcomer');
    expect((await ask(maya, 'GET', '/cart')).status).toBeGreaterThanOrEqual(401);
    await maya.evaluate(() => localStorage.clear());
    await signIn(maya, NEWCOMER.email, 'Pokhara-1357-new');
    await expect(maya).toHaveURL(/\/login/);
    await expect(maya.getByText(/suspended/i)).toBeVisible();
  });

  test('What the admins did is in the activity log', async ({ people }) => {
    const owner = await people.as('superadmin');
    await owner.goto('/admin/audit');
    await owner.getByLabel('Action').fill('user.');
    await expect(row(owner, 'admin@byapari.test').first()).toContainText('user.');
  });
});
