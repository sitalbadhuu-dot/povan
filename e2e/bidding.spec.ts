import type { Page } from '@playwright/test';
import { passDeadline } from './database';
import { ask, button, confirm, expect, field, figure, npr, row, said, test } from './people';

const id = (page: Page) => new URL(page.url()).pathname.split('/').pop()!;

/** Fills in the requirement form and returns the new requirement's id. */
async function post(page: Page, title: string, method: string, submit: string) {
  await page.goto('/procurement/new');
  await field(page, 'Title').fill(title);
  await field(page, 'Category').selectOption('c_electronics');
  await field(page, 'Subcategory (optional)').selectOption('c_laptops');
  await field(page, 'Procurement method').selectOption(method);
  await field(page, 'Description').fill('Business laptops with 16 GB memory and a two year warranty, delivered and installed.');
  await field(page, 'Quantity').fill('10');
  await field(page, 'Estimated unit price').fill('100000');
  await field(page, 'Delivery location').fill('Kathmandu');
  await button(page, submit).click();
  await expect(page).toHaveURL(/\/procurement\/requirements\/(?!new)[^/]+$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(title);
  return id(page);
}

async function publish(page: Page) {
  await button(page, /^Publish/).click();
  await page.getByRole('dialog').getByRole('button').last().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Open for bidding');
  await expect(figure(page, 'Vendors invited')).not.toContainText(/^Vendors invited0$/);
}

/** 10 pieces with 13% VAT and free delivery. */
const total = (unitPrice: number) => unitPrice * 10 * 1.13;

async function quote(page: Page, requirement: string, brand: string, unitPrice: number) {
  await page.goto(`/vendor/opportunities/${requirement}`);
  await page.getByRole('tab', { name: 'Submit quotation' }).click();
  await field(page, 'Product offered').fill(`${brand} business laptop`);
  await field(page, 'Brand').fill(brand);
  await field(page, 'Model').fill('Pro 14');
  await field(page, 'Offered specifications').fill('Core i5, 16 GB memory, 512 GB storage');
  await field(page, 'Unit price (NPR)').fill(String(unitPrice));
  await field(page, 'Warranty (months)').fill('24');
  await button(page, 'Submit quotation').click();
  await expect(page.getByRole('dialog')).toContainText(npr(total(unitPrice)));
  await page.getByRole('dialog').getByRole('button').last().click();
  await said(page, 'Quotation submitted');
  await expect(figure(page, 'Your bid')).toContainText(npr(total(unitPrice)));
}

test.describe('Requirement with quotations (RFQ), from posting to delivery', () => {
  test.describe.configure({ mode: 'serial' });
  let req = '', order = '';

  test('A buyer posts a requirement, and matching suppliers are invited', async ({ people }) => {
    const buyer = await people.as('customer');
    req = await post(buyer, 'Ten office laptops for a new branch', 'RFQ', 'Save & submit');
    await publish(buyer);
  });

  test('Two suppliers send a quotation, and it is not called sealed', async ({ people }) => {
    const first = await people.as('vendor_technova');
    await quote(first, req, 'Dell', 98000);
    await expect(first.locator('main')).not.toContainText(/sealed/i);
    await quote(await people.as('vendor_himalayan'), req, 'HP', 95000);
  });

  test('Suppliers cannot see each other’s prices, and the buyer sees none while bidding is open', async ({ people }) => {
    const supplier = await people.as('vendor_technova');
    await supplier.goto(`/vendor/opportunities/${req}`);
    await expect(figure(supplier, 'Your bid')).toContainText(npr(total(98000)));
    await expect(supplier.locator('main')).not.toContainText(npr(total(95000)));
    for (const path of [`/requirements/${req}`, `/requirements/${req}/bids`, `/requirements/${req}/evaluation`]) expect((await ask(supplier, 'GET', path)).status, path).toBe(404);
    const buyer = await people.as('customer');
    await buyer.reload();
    await expect(figure(buyer, 'Bids received')).toContainText('2');
    const seen = await ask(buyer, 'GET', `/requirements/${req}/bids`);
    expect(seen.body).toEqual(expect.objectContaining({ sealed: true, count: 2 }));
    expect(JSON.stringify(seen.body)).not.toContain('pricing');
  });

  test('The buyer closes bidding, compares both offers and awards the better one', async ({ people }) => {
    const buyer = await people.as('customer');
    await button(buyer, /^Close (early|bidding)/).click();
    await field(buyer.getByRole('dialog'), 'Reason (required)').fill('We have enough offers');
    await buyer.getByRole('dialog').getByRole('button').last().click();
    await expect(buyer.getByRole('heading', { level: 1 })).toContainText('Closed');
    await buyer.getByRole('tab', { name: /^Bids & evaluation/ }).click();
    await expect(row(buyer, 'TechNova Solutions')).toContainText(npr(total(98000)));
    await expect(row(buyer, 'Himalayan IT Traders')).toContainText(npr(total(95000)));
    await expect(row(buyer, 'Himalayan IT Traders')).toContainText('Lowest');
    await button(buyer, 'Recommend award').click();
    const box = buyer.getByRole('dialog');
    const offer = await field(box, 'Recommended bid').locator('option', { hasText: 'Himalayan IT Traders' }).getAttribute('value');
    await field(box, 'Recommended bid').selectOption(offer!);
    await field(box, 'Justification').fill('Lowest price with the full specification and warranty.');
    await button(box, 'Send for approval').click();
    await said(buyer, 'Recommendation sent for approval');

    await buyer.goto('/procurement/approvals');
    await row(buyer, 'Ten office laptops').getByRole('button').first().click();
    await button(buyer.getByRole('dialog'), 'Record decision').click();
    await said(buyer, 'Decision recorded');
    await buyer.goto(`/procurement/requirements/${req}`);
    await expect(buyer.getByRole('heading', { level: 1 })).toContainText('Awarded');
  });

  test('The winner and the other supplier each see their result', async ({ people }) => {
    const winner = await people.as('vendor_himalayan');
    await winner.goto(`/vendor/opportunities/${req}`);
    await expect(winner.getByText('your quotation was awarded')).toBeVisible();
    const other = await people.as('vendor_technova');
    await other.goto(`/vendor/opportunities/${req}`);
    await expect(other.getByText('Another offer was selected')).toBeVisible();
  });

  test('The purchase order is issued, accepted, received and completed', async ({ people }) => {
    const buyer = await people.as('customer');
    await buyer.getByRole('link', { name: 'Open purchase order' }).click();
    await expect(buyer.locator('main')).toContainText(npr(total(95000)));
    order = id(buyer);
    await button(buyer, 'Issue PO').click();
    await confirm(buyer, 'Confirm');
    await said(buyer, 'Purchase order issued');
    const supplier = await people.as('vendor_himalayan');
    await supplier.goto(`/purchase-orders/${order}`);
    await button(supplier, 'Acknowledge PO').click();
    await said(supplier, 'Acknowledged');
    await buyer.reload();
    await button(buyer, 'Record goods receipt').click();
    await button(buyer.getByRole('dialog'), 'Save GRN').click();
    await said(buyer, 'Goods receipt recorded');
    await button(buyer, 'Confirm receipt').click();
    await confirm(buyer, 'Confirm');
    await expect(buyer.getByRole('heading', { level: 1 })).toContainText('Completed');
  });
});

test.describe('Sealed bids inside an organization', () => {
  test.describe.configure({ mode: 'serial' });
  let req = '';

  test('A sealed requirement needs approval before it can be published', async ({ people }) => {
    const officer = await people.as('procurement');
    req = await post(officer, 'Sealed tender for library laptops', 'SEALED_BID', 'Save & submit for approval');
    await expect(officer.getByRole('heading', { level: 1 })).toContainText('Pending approval');
    expect((await ask(officer, 'POST', `/requirements/${req}/publish`)).status).toBe(400);

    const approver = await people.as('approver');
    await approver.goto('/procurement/approvals');
    await row(approver, 'Sealed tender for library laptops').getByRole('button').first().click();
    await button(approver.getByRole('dialog'), 'Record decision').click();
    await said(approver, 'Decision recorded');
    await officer.reload();
    await publish(officer);
  });

  test('Bids stay hidden until the opening time, and cannot be opened early', async ({ people }) => {
    await quote(await people.as('vendor_digitalbazaar'), req, 'Lenovo', 92000);
    const officer = await people.as('procurement');
    await officer.reload();
    await officer.getByRole('tab', { name: /^Bids & evaluation/ }).click();
    await expect(officer.getByText('1 sealed bid received')).toBeVisible();
    await expect(officer.locator('main')).not.toContainText(npr(total(92000)));
    expect((await ask(officer, 'POST', `/requirements/${req}/close`, { reason: 'Trying to look early' })).status).toBe(409);
    expect((await ask(officer, 'GET', `/requirements/${req}/evaluation`)).status).toBe(409);
  });

  test('After the deadline no bid is accepted, and the buyer can read the bids', async ({ people }) => {
    await passDeadline(req);
    const late = await people.as('vendor_technova');
    await late.goto(`/vendor/opportunities/${req}`);
    await late.getByRole('tab', { name: 'Submit quotation' }).click();
    await expect(late.getByText('Bidding is closed')).toBeVisible();
    await expect(button(late, 'Submit quotation')).toHaveCount(0);
    const line = { productOffered: 'Late laptop', brand: 'Dell', model: 'X', specifications: 'i5', compliance: 'FULL', quantity: 10, availableStock: 10, unitPrice: 1000 };
    const sent = await ask(late, 'PUT', `/requirements/${req}/my-bid`, { line, discount: 0, taxPercent: 13, shipping: 0, additionalCosts: 0, warrantyMonths: 24, deliveryDays: 10, paymentTerms: '30 days', validityDays: 60, documents: [], submit: true });
    expect(sent.status).toBeGreaterThanOrEqual(400);
    expect(sent.body.error).toMatch(/not open|closed|deadline/i);

    const officer = await people.as('procurement');
    await officer.reload();
    await officer.getByRole('tab', { name: /^Bids & evaluation/ }).click();
    await expect(row(officer, 'Digital Bazaar Nepal')).toContainText(npr(total(92000)));
  });
});
