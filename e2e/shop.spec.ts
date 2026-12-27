import path from 'node:path';
import { ROOT } from './database';
import { ask, button, confirm, expect, field, npr, row, said, test } from './people';

const SELLER = 'vendor_everest';
const PRODUCT = 'Himal Steel Kettle 1.5L';
// 3 pieces at NPR 2,400 with 10% off, 13% VAT and standard delivery.
const PRICE = 2400, NET = 3 * PRICE * 0.9, VAT = NET * 0.13, DELIVERY = 150, TOTAL = NET + VAT + DELIVERY;
let productPage = '', orderNumber = '';

test.describe('Selling and buying', () => {
  test.describe.configure({ mode: 'serial' });

  test('A seller adds a product with a photo, and shoppers cannot see it before approval', async ({ people }) => {
    const seller = await people.as(SELLER);
    await seller.goto('/vendor/products/new');
    const form = seller.getByRole('dialog', { name: 'Add product' });
    await field(form, 'Product name').fill(PRODUCT);
    await field(form, 'SKU').fill('E2E-KETTLE-15');
    await field(form, 'Category').selectOption({ label: 'Home Appliances' });
    await field(form, 'Price (NPR, excl. VAT)').fill(String(PRICE));
    await field(form, 'Discount %').fill('10');
    await field(form, 'Stock quantity').fill('12');
    await field(form, 'Description').fill('Stainless steel kettle for homes and small offices.');
    await form.locator('input[type=file]').setInputFiles(path.join(ROOT, 'web', 'public', 'img', 'products', 'accesspoint-1.webp'));
    await expect(form.locator('img[src^="/api/files/"]').first()).toBeVisible();
    await button(form, 'Save product').click();
    await said(seller, 'waiting for admin approval');
    await expect(row(seller, PRODUCT)).toContainText('Pending review');

    const buyer = await people.as('customer');
    await buyer.goto(`/shop?q=${encodeURIComponent(PRODUCT)}`);
    await expect(buyer.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(buyer.locator(`main a[href^="/product/himal-steel-kettle"]`)).toHaveCount(0);
    const list = await ask(buyer, 'GET', `/products?q=${encodeURIComponent(PRODUCT)}`);
    expect(list.body.items).toEqual([]);
  });

  test('An admin approves it, and shoppers find it in the shop', async ({ people }) => {
    const admin = await people.as('admin');
    await admin.goto('/admin/products');
    await button(row(admin, PRODUCT), 'Approve').click();
    await expect(row(admin, PRODUCT)).toHaveCount(0);

    const buyer = await people.as('customer');
    await buyer.goto(`/shop?q=${encodeURIComponent(PRODUCT)}`);
    await buyer.locator('main a[href^="/product/himal-steel-kettle"]').first().click();
    await expect(buyer.getByRole('heading', { level: 1, name: PRODUCT })).toBeVisible();
    await expect(buyer.getByText('12 in stock')).toBeVisible();
    productPage = new URL(buyer.url()).pathname;
  });

  test('Nobody can order more than there is in stock', async ({ people }) => {
    const buyer = await people.as('customer');
    await button(buyer, 'Buy now').click();
    await expect(buyer).toHaveURL(/\/cart$/);
    const quantity = buyer.locator('main input[type=number]').first();
    await quantity.fill('50');
    await expect(buyer.getByText('Only 12 in stock')).toBeVisible();
    await expect(button(buyer, 'Proceed to checkout')).toBeDisabled();
    await quantity.fill('3');
    await expect(buyer.getByText('Only 12 in stock')).toHaveCount(0);
  });

  test('A buyer orders 3 with cash on delivery, and discount, VAT, delivery and total are right', async ({ people }) => {
    const buyer = await people.as('customer');
    await button(buyer, 'Proceed to checkout').click();
    const summary = buyer.locator('section.card').filter({ has: buyer.getByRole('heading', { name: 'Order summary' }) });
    for (const amount of [3 * PRICE, 3 * PRICE * 0.1, VAT, DELIVERY, TOTAL]) await expect(summary.locator('dl')).toContainText(npr(amount));
    await button(buyer, `Place order · ${npr(TOTAL)}`).click();
    await expect(buyer.getByRole('heading', { name: 'Order placed' })).toBeVisible();
    orderNumber = (await buyer.getByText(/^ORD-\d{4}-\d+$/).first().textContent())!;
    await buyer.goto(productPage);
    await expect(buyer.getByText('9 in stock')).toBeVisible();
  });

  test('The seller confirms, packs, ships and delivers the order', async ({ people }) => {
    const seller = await people.as(SELLER);
    await seller.goto('/vendor/orders');
    const order = row(seller, orderNumber);
    await expect(order).toContainText(npr(TOTAL));
    for (const [step, status] of [['Confirm', 'Confirmed'], ['Start processing', 'Processing'], ['Mark packed', 'Packed']]) {
      await button(order, step).click();
      await confirm(seller, 'Confirm');
      await expect(order).toContainText(status);
    }
    await button(order, 'Ship').click();
    const ship = seller.getByRole('dialog');
    await field(ship, 'Courier or delivery method').fill('Own delivery van');
    await ship.getByRole('button').last().click();
    await expect(order).toContainText('Shipped');
    await button(order, 'Mark delivered').click();
    await confirm(seller, 'Confirm');
    await expect(order).toContainText('Delivered');
  });

  test('The buyer sees the order delivered and paid', async ({ people }) => {
    const buyer = await people.as('customer');
    await buyer.goto('/account/orders');
    await expect(row(buyer, orderNumber)).toContainText('Delivered');
    await expect(row(buyer, orderNumber)).toContainText('Paid');
  });

  test('The platform commission and the seller’s earning are right', async ({ people }) => {
    const seller = await people.as(SELLER);
    await seller.goto('/vendor/commission');
    // 5% of the price after discount, without VAT and delivery.
    await expect(row(seller, orderNumber)).toContainText('5%');
    await expect(row(seller, orderNumber)).toContainText(npr(NET * 0.05));
  });

  test('A cancelled order puts the stock back', async ({ people }) => {
    const buyer = await people.as('customer');
    await buyer.goto(productPage);
    await button(buyer, 'Buy now').click();
    await button(buyer, 'Proceed to checkout').click();
    await buyer.getByRole('button', { name: /^Place order/ }).click();
    await buyer.getByText(/^ORD-\d{4}-\d+$/).first().click();
    await buyer.goto(new URL(buyer.url()).pathname);
    const order = new URL(buyer.url()).pathname;
    await buyer.goto(productPage);
    await expect(buyer.getByText('8 in stock')).toBeVisible();
    await buyer.goto(order);
    await button(buyer, 'Cancel order').click();
    await confirm(buyer, 'Confirm');
    await said(buyer, 'Order updated');
    await buyer.goto(productPage);
    await expect(buyer.getByText('9 in stock')).toBeVisible();
  });

  test('A new delivery fee set by the super admin is used at the next checkout', async ({ people }) => {
    const owner = await people.as('superadmin');
    await owner.goto('/admin/settings');
    await field(owner, 'Standard fee').fill('275');
    await button(owner, 'Save settings').click();
    await said(owner, 'Settings saved');
    const buyer = await people.as('customer');
    await buyer.goto(productPage);
    await button(buyer, 'Buy now').click();
    await expect(buyer.locator('dl').filter({ hasText: 'Shipping' })).toContainText(npr(275));
    await expect(buyer.locator('dl').filter({ hasText: 'Shipping' })).toContainText(npr(PRICE * 0.9 * 1.13 + 275));
  });
});
