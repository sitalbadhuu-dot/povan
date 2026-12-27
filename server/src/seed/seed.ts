// Demonstration data. Every record is flagged `sample: true`.
// Demo accounts share one password (local auth only) — see README "Demo accounts".
import bcrypt from 'bcryptjs';
import { db } from '../db';
import { newId, nextRef, now } from '../lib/core';
import { DEFAULT_SETTINGS } from '../lib/services';
import { calcBidPricing } from '../../../shared/calc';
import type { Bid, BidRevision, Brand, Category, Coupon, Order, Organization, OrganizationMember, Product, Requirement, RequirementInvitation, User, Vendor } from '../../../shared/types';
import type { Role } from '../../../shared/roles';
import { matchVendors } from '../routes/procurementAccess';

export const DEMO_PASSWORD = 'Demo@1234';

const iso = (offsetHours: number) => new Date(now().getTime() + offsetHours * 3600_000).toISOString();
const base = (t = iso(-24 * 30)) => ({ createdAt: t, updatedAt: t, sample: true });

/** The 18 standard Byapari categories with subcategories. Used by the demo seed and by `npm run init-catalog` (production). */
export function standardCategories(stamp: { createdAt: string; updatedAt: string; sample?: boolean }): Category[] {
  // 18 top-level categories (ids of the original demo categories are kept so old data still resolves).
  const top: [string, string, string, string[]][] = [
    ['c_electronics', 'Electronics', 'cpu', ['Laptops & Computers|c_laptops', 'Networking|c_network', 'Printers & Scanners|c_printers', 'Monitors', 'Cameras']],
    ['c_mobiles', 'Mobiles & Accessories', 'smartphone', ['Smartphones', 'Chargers & Cables', 'Power Banks']],
    ['c_appliances', 'Home Appliances', 'refrigerator', ['Kitchen Appliances', 'Heating & Cooling', 'Washing Machines']],
    ['c_fashion', 'Fashion & Clothing', 'shirt', ['Men', 'Women', 'Uniforms & Workwear']],
    ['c_beauty', 'Beauty & Personal Care', 'sparkles', ['Skin Care', 'Hair Care']],
    ['c_grocery', 'Groceries & Daily Essentials', 'shopping-basket', ['Rice, Dal & Grains', 'Beverages', 'Cleaning Supplies']],
    ['c_home', 'Home & Kitchen', 'home', ['Cookware', 'Bedding', 'Storage']],
    ['c_furniture', 'Office Furniture', 'armchair', ['Chairs', 'Desks & Tables', 'Storage Cabinets']],
    ['c_stationery', 'Stationery & Office Supplies', 'pen', ['Paper', 'Writing Instruments', 'Files & Folders']],
    ['c_hardware', 'Hardware & Tools', 'wrench', ['Power Tools', 'Hand Tools', 'Electrical Fittings']],
    ['c_construction', 'Construction Materials', 'brick-wall', ['Cement', 'Steel & Rods', 'Paints']],
    ['c_medical', 'Medical & Healthcare Supplies', 'stethoscope', ['Medical Equipment', 'Consumables', 'PPE']],
    ['c_sports', 'Sports & Fitness', 'dumbbell', ['Fitness Equipment', 'Outdoor & Trekking']],
    ['c_books', 'Books & Education', 'book', ['Textbooks', 'Lab Equipment']],
    ['c_kids', 'Baby & Kids', 'baby', ['Toys', 'Baby Care']],
    ['c_automotive', 'Automotive', 'car', ['Two-wheeler Accessories', 'Car Accessories']],
    ['c_agriculture', 'Agriculture & Farming', 'sprout', ['Seeds & Fertilizers', 'Farm Tools']],
    ['c_services', 'Services & Industrial Supplies', 'factory', ['Packaging', 'Safety Equipment', 'Installation Services']],
  ];
  const cats: Category[] = [];
  top.forEach(([id, name, icon, subs], i) => {
    cats.push({ id, name, slug: id.slice(2), icon, sortOrder: i + 1, ...stamp });
    subs.forEach((s, j) => {
      const [subName, subId] = s.split('|');
      const sid = subId ?? `${id}_${subName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/(^_|_$)/g, '')}`;
      cats.push({ id: sid, name: subName, slug: sid.slice(2).replace(/_/g, '-'), parentId: id, sortOrder: j + 1, ...stamp });
    });
  });
  return cats;
}

/** SKU: photo name and how many. Files are web/public/img/products/<name>-<n>.webp, best one first. */
const PHOTOS: Record<string, [string, number]> = {
  'DL-5440-I5': ['latitude', 4], 'LN-E14G5': ['thinkpad', 2], 'DL-OPT7010': ['optiplex', 2], 'HP-PB440G10': ['probook', 3], 'CN-MF264DW': ['canon', 3], 'HP-M404DN': ['laserjet', 2], 'AS-VB15-OLED': ['vivobook', 2], 'AP-MBA-M3': ['macbook', 4],
  'LN-IPS3': ['ideapad', 2], 'TP-SG1024D': ['switch', 3], 'TP-EAP225': ['accesspoint', 3], 'GJ-MESH-01': ['chair', 3], 'GJ-DESK-160': ['desk', 3], 'DL-A4-80': ['paper', 3], 'DL-STPL': ['stapler', 2], 'DL-P2423H': ['monitor', 2],
};
export const demoPhotos = (sku: string) => Array.from({ length: PHOTOS[sku]?.[1] ?? 0 }, (_, i) => `/img/products/${PHOTOS[sku][0]}-${i + 1}.webp`);

export async function seedDemo() {
  const s = db();
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  await s.set('platformSettings', { id: 'platform', ...DEFAULT_SETTINGS });

  const mkUser = (key: string, name: string, roles: Role[], extra: Partial<User> = {}): User => ({
    id: `u_${key}`, email: `${key}@byapari.test`, name, phone: '+977 9800000000', roles, status: 'ACTIVE', emailVerified: true, tokenVersion: 0,
    passwordHash: hash, authProvider: 'local', addresses: [], wishlist: [], ...base(), ...extra,
  });
  const address = { id: 'a_demo', label: 'Home', fullName: 'Sita Sharma', phone: '+977 9811111111', province: 'Bagmati', district: 'Lalitpur', municipality: 'Lalitpur Metropolitan City', ward: 3, street: 'Jhamsikhel Marg', landmark: 'Near Jhamsikhel Chowk', country: 'Nepal', isDefault: true };

  // ── Organization ──
  const org: Organization = {
    id: 'org_kvc', name: 'Kathmandu Valley College', type: 'EDUCATIONAL', registrationNumber: 'EDU-2061-445', panVat: '301245678', address: 'Baneshwor, Kathmandu', country: 'Nepal', email: 'procurement@kvc.edu.np', phone: '01-4480000', contactPerson: 'Ramesh Adhikari', province: 'Bagmati', district: 'Kathmandu', municipality: 'Kathmandu Metropolitan City', ward: 10, verificationStatus: 'VERIFIED',
    departments: [{ id: 'd_it', name: 'IT Department', budget: 2_500_000, spent: 0 }, { id: 'd_admin', name: 'Administration', budget: 1_500_000, spent: 0 }, { id: 'd_lib', name: 'Library', budget: 600_000, spent: 0 }],
    ...base(),
  };

  const users: User[] = [
    mkUser('superadmin', 'Super Admin', ['SUPER_ADMIN']),
    mkUser('admin', 'Platform Admin', ['ADMIN']),
    mkUser('customer', 'Sita Sharma', ['CUSTOMER'], { addresses: [address] }),
    mkUser('orgadmin', 'Ramesh Adhikari', ['CUSTOMER', 'ORGANIZATION_ADMIN'], { organizationId: org.id }),
    mkUser('procurement', 'Anita Gurung', ['PROCUREMENT_OFFICER'], { organizationId: org.id }),
    mkUser('approver', 'Dr. Bikash Thapa', ['APPROVING_AUTHORITY'], { organizationId: org.id }),
    mkUser('approver2', 'Meera Joshi', ['APPROVING_AUTHORITY'], { organizationId: org.id }),
    mkUser('evaluator', 'Suresh Karki', ['EVALUATION_COMMITTEE'], { organizationId: org.id }),
    mkUser('finance', 'Pooja Shrestha', ['FINANCE_OFFICER'], { organizationId: org.id }),
    mkUser('platformfinance', 'Platform Finance', ['FINANCE_OFFICER']),
    mkUser('support', 'Support Desk', ['SUPPORT_STAFF']),
  ];

  // ── Catalog ──
  const cats = standardCategories(base());
  const brands: Brand[] = ['Dell', 'HP', 'Lenovo', 'Apple', 'Asus', 'Canon', 'TP-Link', 'Godrej', 'Deli'].map((n) => ({ id: `b_${n.toLowerCase().replace(/\W/g, '')}`, name: n, slug: n.toLowerCase(), ...base() }));

  // ── Vendors ──
  const vendorDefs: [string, string, string, string[], string[], string[], number, number, number, string, string, string][] = [
    ['technova', 'TechNova Solutions Pvt. Ltd.', 'Prakash Shrestha', ['c_laptops', 'c_electronics', 'c_network'], ['Dell', 'Lenovo', 'HP'], ['Kathmandu', 'Lalitpur', 'Bhaktapur'], 9, 4.6, 38, 'Kathmandu', 'Kathmandu Metropolitan City', 'DISTRIBUTOR'],
    ['himalayan', 'Himalayan IT Traders', 'Nisha Rai', ['c_laptops', 'c_printers', 'c_electronics'], ['HP', 'Canon', 'Asus'], ['Nationwide'], 12, 4.4, 61, 'Kathmandu', 'Kathmandu Metropolitan City', 'WHOLESALER'],
    ['digitalbazaar', 'Digital Bazaar Nepal', 'Rohan KC', ['c_laptops', 'c_electronics'], ['Lenovo', 'Asus', 'Apple'], ['Kathmandu', 'Pokhara'], 4, 4.1, 12, 'Lalitpur', 'Lalitpur Metropolitan City', 'RETAILER'],
    ['everest', 'Everest Office Supplies', 'Kamala Basnet', ['c_furniture', 'c_stationery'], ['Godrej', 'Deli'], ['Kathmandu', 'Lalitpur', 'Bhaktapur', 'Chitwan'], 15, 4.7, 90, 'Bhaktapur', 'Bhaktapur Municipality', 'WHOLESALER'],
    ['netlink', 'NetLink Systems', 'Arjun Tamang', ['c_network', 'c_laptops'], ['TP-Link', 'Dell'], ['Nationwide'], 6, 4.3, 25, 'Kathmandu', 'Kathmandu Metropolitan City', 'SERVICE_PROVIDER'],
    ['annapurna', 'Annapurna Electronics', 'Gita Poudel', ['c_laptops', 'c_electronics'], ['HP', 'Dell'], ['Pokhara', 'Kathmandu'], 3, 0, 0, 'Kaski', 'Pokhara Metropolitan City', 'RETAILER'],
  ];
  const vendors: Vendor[] = vendorDefs.map(([key, name, owner, categories, brandNames, areas, years, rating, contracts, district, municipality, vendorType], i) => ({
    id: `v_${key}`, ownerUserId: `u_vendor_${key}`, businessName: name, ownerName: owner, authorizedRepresentative: owner, email: `vendor_${key}@byapari.test`, phone: `98510000${i}0`,
    address: `${areas[0] === 'Nationwide' ? 'Putalisadak' : areas[0]}, Nepal`, country: 'Nepal', registrationNumber: `REG-${70000 + i * 137}`, panVat: `60${1000000 + i * 7919}`, categories, brands: brandNames, serviceAreas: areas,
    bankDetails: { bankName: 'Nabil Bank', accountName: name, accountNumberMasked: `••••${4000 + i}` }, status: key === 'annapurna' ? 'SUBMITTED' : 'VERIFIED', rating, ratingCount: Math.round(contracts * 1.5), yearsInBusiness: years, completedContracts: contracts,
    province: district === 'Kaski' ? 'Gandaki' : 'Bagmati', district, municipality, vendorType: vendorType as Vendor['vendorType'], slug: key, description: `${name} supplies ${brandNames.join(', ')} products to businesses, schools and offices across ${areas.join(', ')}.`, ...base(),
  }));
  for (const v of vendors) users.push(mkUser(`vendor_${v.slug}`, v.ownerName, ['CUSTOMER', 'VENDOR'], { vendorId: v.id, email: v.email }));

  // ── Products ──
  type P = [string, string, string, string, string, number, number, number, string, [string, string][]];
  const pdefs: P[] = [
    ['technova', 'Dell Latitude 5440 Business Laptop', 'c_laptops', 'b_dell', 'DL-5440-I5', 112000, 5, 24, '3 years onsite', [['Processor', 'Intel Core i5-1335U'], ['RAM', '16GB DDR4'], ['Storage', '512GB NVMe SSD'], ['Display', '14" FHD IPS'], ['OS', 'Windows 11 Pro']]],
    ['technova', 'Lenovo ThinkPad E14 Gen 5', 'c_laptops', 'b_lenovo', 'LN-E14G5', 98500, 8, 18, '1 year carry-in', [['Processor', 'Intel Core i5-1335U'], ['RAM', '16GB'], ['Storage', '512GB SSD'], ['Display', '14" WUXGA']]],
    ['technova', 'Dell OptiPlex 7010 Desktop', 'c_laptops', 'b_dell', 'DL-OPT7010', 86000, 0, 9, '3 years onsite', [['Processor', 'Intel Core i5-13500'], ['RAM', '8GB'], ['Storage', '512GB SSD']]],
    ['himalayan', 'HP ProBook 440 G10', 'c_laptops', 'b_hp', 'HP-PB440G10', 104000, 6, 30, '1 year', [['Processor', 'Intel Core i5-1335U'], ['RAM', '8GB'], ['Storage', '512GB SSD'], ['Display', '14" FHD']]],
    ['himalayan', 'Canon imageCLASS MF264dw Printer', 'c_printers', 'b_canon', 'CN-MF264DW', 42500, 10, 14, '1 year', [['Type', 'Mono laser multifunction'], ['Speed', '28 ppm'], ['Connectivity', 'Wi-Fi, USB, LAN']]],
    ['himalayan', 'HP LaserJet Pro M404dn', 'c_printers', 'b_hp', 'HP-M404DN', 38900, 0, 3, '1 year', [['Type', 'Mono laser'], ['Duplex', 'Automatic']]],
    ['himalayan', 'Asus Vivobook 15 OLED', 'c_laptops', 'b_asus', 'AS-VB15-OLED', 89900, 12, 11, '2 years', [['Processor', 'AMD Ryzen 5 7530U'], ['RAM', '16GB'], ['Display', '15.6" OLED']]],
    ['digitalbazaar', 'Apple MacBook Air M3 13"', 'c_laptops', 'b_apple', 'AP-MBA-M3', 189000, 3, 6, '1 year Apple warranty', [['Chip', 'Apple M3'], ['RAM', '8GB'], ['Storage', '256GB SSD']]],
    ['digitalbazaar', 'Lenovo IdeaPad Slim 3', 'c_laptops', 'b_lenovo', 'LN-IPS3', 72500, 7, 22, '1 year', [['Processor', 'Intel Core i5-12450H'], ['RAM', '8GB'], ['Storage', '512GB SSD']]],
    ['netlink', 'TP-Link TL-SG1024D 24-Port Switch', 'c_network', 'b_tplink', 'TP-SG1024D', 14800, 5, 40, '3 years', [['Ports', '24 × Gigabit'], ['Type', 'Unmanaged rackmount']]],
    ['netlink', 'TP-Link Omada EAP225 Access Point', 'c_network', 'b_tplink', 'TP-EAP225', 9800, 0, 65, '3 years', [['Standard', 'Wi-Fi 5 AC1350'], ['PoE', '802.3af']]],
    ['everest', 'Godrej Ergonomic Mesh Office Chair', 'c_furniture', 'b_godrej', 'GJ-MESH-01', 18500, 10, 50, '2 years', [['Material', 'Breathable mesh'], ['Adjustments', 'Height, tilt, lumbar']]],
    ['everest', 'Executive Office Desk 1.6m', 'c_furniture', 'b_godrej', 'GJ-DESK-160', 32000, 5, 12, '2 years', [['Size', '1600 × 800 mm'], ['Finish', 'Walnut laminate']]],
    ['everest', 'Deli A4 Copy Paper 80gsm (Box of 5 reams)', 'c_stationery', 'b_deli', 'DL-A4-80', 3450, 0, 300, '—', [['Size', 'A4'], ['Weight', '80 gsm'], ['Sheets', '2500']]],
    ['everest', 'Deli Stapler & Pin Set', 'c_stationery', 'b_deli', 'DL-STPL', 650, 15, 4, '—', [['Capacity', '25 sheets']]],
    ['technova', 'Dell 24" P2423H Monitor', 'c_electronics', 'b_dell', 'DL-P2423H', 28500, 4, 35, '3 years', [['Size', '23.8"'], ['Resolution', '1920×1080'], ['Ports', 'HDMI, DP, VGA, USB']]],
  ];
  const products: Product[] = pdefs.map(([vk, name, cat, brand, sku, price, disc, stock, warranty, spec], i) => ({
    id: `p_${sku.toLowerCase().replace(/\W/g, '')}`, vendorId: `v_${vk}`, name, slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}`, sku, description: `${name}. Genuine product with official warranty, supplied by a verified vendor. Suitable for offices, schools and enterprises.`,
    brandId: brand, manufacturer: brands.find((b) => b.id === brand)?.name, categoryId: cat, images: demoPhotos(sku), specifications: spec.map(([key, value]) => ({ key, value })), variants: [], unit: 'pcs', price, discountPercent: disc, taxPercent: 13, stock,
    warranty, returnPolicy: '7-day replacement for manufacturing defects', shippingInfo: 'Delivered in 2–4 business days inside Kathmandu Valley', status: stock === 0 ? 'OUT_OF_STOCK' : 'ACTIVE', featured: i % 3 === 0, rating: [4.6, 4.4, 4.2, 4.5, 4.3, 4.0, 4.1, 4.8, 3.9, 4.4, 4.6, 4.7, 4.2, 3.9, 4.0, 4.3][i], ratingCount: 5 + ((i * 7) % 40), soldCount: sku === 'DL-A4-80' ? 12 : 10 + ((i * 13) % 90), ...base(iso(-24 * (30 - i))),
  }));
  const tiers: Record<string, Pick<Product, 'priceTiers' | 'minOrderQty'>> = {
    p_dla480: { priceTiers: [{ minQty: 5, unitPrice: 3300 }, { minQty: 20, unitPrice: 3150 }] },
    p_gjmesh01: { priceTiers: [{ minQty: 10, unitPrice: 15900 }, { minQty: 25, unitPrice: 15200 }] },
    p_tpeap225: { priceTiers: [{ minQty: 6, unitPrice: 9300 }] },
    p_dlstpl: { minOrderQty: 2 },
  };
  const nepali: Record<string, string> = {
    p_hppb440g10: 'एचपी प्रोबुक ४४० जी१० ल्यापटप', p_cnmf264dw: 'क्यानन MF264dw प्रिन्टर', p_hpm404dn: 'एचपी लेजरजेट प्रो M404dn प्रिन्टर', p_asvb15oled: 'आसुस भिभोबुक १५ OLED ल्यापटप',
    p_tpsg1024d: 'टीपी-लिंक २४ पोर्ट नेटवर्क स्विच', p_tpeap225: 'टीपी-लिंक ओमाडा EAP225 वाइफाइ एक्सेस पोइन्ट', p_gjmesh01: 'गोदरेज आरामदायी मेस अफिस कुर्सी', p_gjdesk160: 'एक्जिक्युटिभ अफिस डेस्क १.६ मिटर',
    p_dla480: 'डेली A4 फोटोकपी कागज ८० जीएसएम (५ रिमको बक्स)', p_dlstpl: 'डेली स्टेपलर र पिन सेट', p_dlp2423h: 'डेल २४ इन्च P2423H मनिटर',
  };
  for (const p of products) Object.assign(p, tiers[p.id] ?? {}, nepali[p.id] ? { nameNe: nepali[p.id] } : {});
  products.push({ ...products[1], id: 'p_pending_demo', images: [], name: 'Lenovo ThinkCentre Neo 50s (awaiting approval)', slug: 'lenovo-thinkcentre-neo-50s', sku: 'LN-NEO50S', vendorId: 'v_digitalbazaar', price: 79000, discountPercent: 0, stock: 10, featured: false, rating: 0, ratingCount: 0, soldCount: 0, status: 'PENDING_REVIEW', ...base(iso(-5)) });
  const coupons: Coupon[] = [{ id: 'cp_welcome', code: 'WELCOME10', type: 'PERCENT', value: 10, minSubtotal: 2000, active: true, ...base() }, { id: 'cp_office', code: 'OFFICE500', type: 'FIXED', value: 500, minSubtotal: 10000, active: true, ...base() }];

  // Together, because they point at each other: a supplier's account at the shop, and the shop at its owner.
  await s.transaction(async (tx) => {
    for (const x of users) tx.set('users', x);
    tx.set('organizations', org);
    const members: OrganizationMember[] = users.filter((u) => u.organizationId === org.id).map((u) => ({ id: `om_${u.id}`, organizationId: org.id, userId: u.id, roles: u.roles.filter((r) => r !== 'CUSTOMER'), departmentId: u.id === 'u_procurement' ? 'd_it' : undefined, ...base() }));
    for (const m of members) tx.set('organizationMembers', m);
    for (const x of cats) tx.set('categories', x);
    for (const x of brands) tx.set('brands', x);
    for (const x of vendors) tx.set('vendors', x);
    for (const x of products) tx.set('products', x);
    for (const x of coupons) tx.set('coupons', x);
  });

  // A delivered order so the demo customer can leave reviews.
  await s.transaction(async (tx) => {
    const p = products[0];
    const orderNumber = await nextRef(tx, 'order', 'ORD');
    const unit = p.price, disc = Math.round(unit * p.discountPercent) / 100, tax = Math.round((unit - disc) * 13) / 100;
    const o: Order = { id: 'o_demo1', orderNumber, userId: 'u_customer', items: [{ productId: p.id, vendorId: p.vendorId, name: p.name, sku: p.sku, unitPrice: unit, quantity: 1, discount: disc, tax, lineTotal: unit - disc + tax }], vendorIds: [p.vendorId], address, contactEmail: 'customer@byapari.test', shipment: { managedBy: 'SELLER', courier: 'Seller delivery', trackingNumber: 'TNV-1001' }, deliveryMethod: 'STANDARD', paymentMethod: 'COD', subtotal: unit, discount: disc, tax, shipping: 0, total: Math.round((unit - disc + tax) * 100) / 100, status: 'DELIVERED', paymentStatus: 'PAID', history: [{ status: 'PENDING', at: iso(-24 * 10), by: 'u_customer' }, { status: 'CONFIRMED', at: iso(-24 * 9.5), by: 'u_vendor_technova' }, { status: 'SHIPPED', at: iso(-24 * 9), by: 'u_vendor_technova' }, { status: 'DELIVERED', at: iso(-24 * 7), by: 'u_vendor_technova' }], ...base(iso(-24 * 10)) };
    tx.set('orders', o);
    tx.set('payments', { id: 'pay_demo1', ref: await nextRef(tx, 'payment', 'PAY'), kind: 'ORDER', targetId: o.id, method: 'COD', amount: o.total, status: 'PAID', ...base(iso(-24 * 7)) });
  });

  // ── Procurement scenarios ──
  const weights = DEFAULT_SETTINGS.defaultWeights;
  const laptopSpecs = [
    { key: 'Processor', value: 'Intel Core i5 13th Gen or AMD Ryzen 5 7000 series or better' }, { key: 'RAM', value: '16 GB DDR4/DDR5' }, { key: 'Storage', value: '512 GB NVMe SSD' },
    { key: 'Display', value: '14" Full HD IPS, anti-glare' }, { key: 'Operating system', value: 'Windows 11 Pro (licensed)' }, { key: 'Warranty', value: 'Minimum 2 years onsite' },
  ];
  const mkReq = async (o: Partial<Requirement> & Pick<Requirement, 'id' | 'title' | 'status'>): Promise<Requirement> => s.transaction(async (tx) => {
    const reference = await nextRef(tx, 'requirement', 'REQ');
    const r: Requirement = {
      reference, ownerUserId: 'u_procurement', organizationId: org.id, departmentId: 'd_it', requestingDepartment: 'IT Department', categoryId: 'c_laptops', description: '', specifications: laptopSpecs,
      quantity: 10, unit: 'pcs', estimatedUnitPrice: 115000, estimatedBudget: 1_150_000, budgetType: 'ESTIMATED', deliveryLocation: 'Baneshwor, Kathmandu', deliveryDeadline: iso(24 * 30), bidOpeningAt: iso(24), bidDeadline: iso(24),
      warrantyRequirement: 'Minimum 24 months onsite warranty', requiredDocuments: ['Company registration', 'PAN/VAT certificate', 'Manufacturer authorization'], specialConditions: 'Delivery and installation at the IT lab. Payment within 30 days of acceptance.',
      attachments: [], method: 'RFQ', visibility: 'CATEGORY', invitedVendorIds: [], verifiedOnly: true, allowBidEdits: true, allowWithdrawal: true, weights, statusHistory: [], amendmentCount: 0, ...base(iso(-24 * 12)), createdBy: 'u_procurement', ...o,
    } as Requirement;
    if (!r.statusHistory.length) r.statusHistory = [{ status: 'DRAFT', at: iso(-24 * 12), by: r.ownerUserId }, ...(r.status !== 'DRAFT' ? [{ status: r.status, at: iso(-24 * 9), by: r.ownerUserId }] : [])];
    tx.set('requirements', r);
    return r;
  });

  const invite = async (r: Requirement) => {
    for (const [vendorId, reason] of matchVendors(r, vendors)) {
      const inv: RequirementInvitation = { id: newId('inv_'), requirementId: r.id, vendorId, reason, status: 'ACCEPTED', respondedAt: iso(-24 * 8), ...base(iso(-24 * 9)) };
      await s.set('requirementInvitations', inv);
    }
  };
  const mkBid = async (r: Requirement, vk: string, line: Partial<Bid['line']> & { unitPrice: number }, terms: { discount: number; shipping: number; warranty: number; days: number; status: Bid['status'] }) => s.transaction(async (tx) => {
    const quotationRef = await nextRef(tx, 'quotation', 'QTN');
    const pricing = calcBidPricing({ quantity: r.quantity, unitPrice: line.unitPrice, discount: terms.discount, taxPercent: 13, shipping: terms.shipping, additionalCosts: 0 });
    const b: Bid = {
      id: `bid_${r.id}_${vk}`, requirementId: r.id, vendorId: `v_${vk}`, quotationRef, line: { productOffered: 'Business laptop', brand: 'Dell', model: '', specifications: '', compliance: 'FULL', quantity: r.quantity, availableStock: 20, manufacturer: '', ...line },
      pricing, warrantyMonths: terms.warranty, deliveryDays: terms.days, paymentTerms: '30 days after acceptance', validityDays: 60, technicalProposal: 'Fully compliant with the stated specifications. Onsite installation included.', remarks: '', documents: [],
      status: terms.status, version: 1, submittedAt: iso(-24 * 4), ...base(iso(-24 * 4)), createdBy: `u_vendor_${vk}`,
    };
    tx.set('bids', b);
    const rev: BidRevision = { id: newId('br_'), bidId: b.id, requirementId: r.id, vendorId: b.vendorId, version: 1, action: 'SUBMIT', snapshot: { line: b.line, pricing: b.pricing, warrantyMonths: b.warrantyMonths, deliveryDays: b.deliveryDays, paymentTerms: b.paymentTerms, validityDays: b.validityDays }, ...base(iso(-24 * 4)) };
    tx.set('bidRevisions', rev);
  });

  // 1) Sealed RFQ for 10 laptops — closed and opened, ready for evaluation → award → PO.
  const rA = await mkReq({
    id: 'rq_laptops_it', title: 'Supply of 10 Office Laptops for IT Lab', method: 'SEALED_BID', status: 'CLOSED',
    description: 'Kathmandu Valley College invites sealed quotations for the supply, delivery and installation of 10 business laptops for the new IT lab. Quote the full quantity. Lowest price is not automatically the winner: technical compliance, warranty and delivery are weighted.',
    publishedAt: iso(-24 * 9), bidDeadline: iso(-6), bidOpeningAt: iso(-2), deliveryDeadline: iso(24 * 21),
    statusHistory: [{ status: 'DRAFT', at: iso(-24 * 12), by: 'u_procurement' }, { status: 'PENDING_APPROVAL', at: iso(-24 * 11), by: 'u_procurement' }, { status: 'APPROVED', at: iso(-24 * 10), by: 'u_approver' }, { status: 'OPEN_FOR_BIDDING', at: iso(-24 * 9), by: 'u_procurement' }, { status: 'CLOSED', at: iso(-6), by: 'system' }],
  });
  await invite(rA);
  await mkBid(rA, 'technova', { productOffered: 'Dell Latitude 5440', brand: 'Dell', model: 'Latitude 5440 i5-1335U/16GB/512GB', manufacturer: 'Dell Technologies', unitPrice: 109500, specifications: 'i5-1335U, 16GB DDR4, 512GB NVMe, 14" FHD IPS AG, Win 11 Pro' }, { discount: 15000, shipping: 0, warranty: 36, days: 10, status: 'LOCKED' });
  await mkBid(rA, 'himalayan', { productOffered: 'HP ProBook 440 G10', brand: 'HP', model: 'ProBook 440 G10 i5/16GB/512GB', manufacturer: 'HP Inc.', unitPrice: 101000, specifications: 'i5-1335U, 16GB, 512GB SSD, 14" FHD, Win 11 Pro', compliance: 'FULL' }, { discount: 0, shipping: 2500, warranty: 24, days: 14, status: 'LOCKED' });
  await mkBid(rA, 'digitalbazaar', { productOffered: 'Lenovo IdeaPad Slim 3', brand: 'Lenovo', model: 'IdeaPad Slim 3 i5-12450H/8GB/512GB', manufacturer: 'Lenovo', unitPrice: 79000, specifications: '8GB RAM (below 16GB requirement), Win 11 Home', compliance: 'PARTIAL' }, { discount: 0, shipping: 0, warranty: 12, days: 7, status: 'LOCKED' });
  await mkBid(rA, 'netlink', { productOffered: 'Dell Vostro 3440', brand: 'Dell', model: 'Vostro 3440 i5/16GB/512GB', manufacturer: 'Dell Technologies', unitPrice: 104000, specifications: 'i5-1335U, 16GB, 512GB SSD, 14" FHD, Win 11 Pro' }, { discount: 5000, shipping: 0, warranty: 24, days: 21, status: 'LOCKED' });

  // 2) Live reverse auction for 10 laptops — vendors can lower prices now.
  const rB = await mkReq({
    id: 'rq_laptops_admin', title: 'Reverse Auction: 10 Laptops for Administration Wing', method: 'REVERSE_AUCTION', status: 'OPEN_FOR_BIDDING', departmentId: 'd_admin', requestingDepartment: 'Administration',
    description: 'Reverse auction for 10 business laptops. Submit an initial quotation, then lower your offer during the auction window. Each new offer must be at least the minimum decrement below your previous total.',
    estimatedUnitPrice: 110000, estimatedBudget: 1_100_000, publishedAt: iso(-24 * 2), bidDeadline: iso(24 * 3), bidOpeningAt: iso(24 * 3 + 1), deliveryDeadline: iso(24 * 25),
    auction: { startAt: iso(-1), endAt: iso(24 * 3), minDecrement: 2000 },
  });
  await invite(rB);
  await mkBid(rB, 'technova', { productOffered: 'Dell Latitude 3440', brand: 'Dell', model: 'Latitude 3440 i5/16GB/512GB', unitPrice: 103000 }, { discount: 0, shipping: 0, warranty: 36, days: 10, status: 'SUBMITTED' });
  await mkBid(rB, 'himalayan', { productOffered: 'HP ProBook 440 G10', brand: 'HP', model: 'ProBook 440 G10', unitPrice: 99500 }, { discount: 0, shipping: 2000, warranty: 24, days: 12, status: 'SUBMITTED' });

  // 3) Individual customer RFQ — open, awaiting quotations.
  const rC = await mkReq({
    id: 'rq_chairs', title: '25 Ergonomic Office Chairs for Home Office Startup', ownerUserId: 'u_customer', organizationId: undefined, departmentId: undefined, requestingDepartment: undefined, categoryId: 'c_furniture', method: 'RFQ', status: 'OPEN_FOR_BIDDING',
    description: 'Looking for 25 ergonomic mesh chairs with lumbar support and adjustable armrests. Delivery to Lalitpur.', quantity: 25, estimatedUnitPrice: 17000, estimatedBudget: 425_000, specifications: [{ key: 'Back', value: 'Mesh with adjustable lumbar support' }, { key: 'Armrests', value: '3D adjustable' }, { key: 'Warranty', value: '2 years minimum' }],
    deliveryLocation: 'Lalitpur', publishedAt: iso(-24), bidDeadline: iso(24 * 5), bidOpeningAt: iso(24 * 5), deliveryDeadline: iso(24 * 20), requiredDocuments: [], createdBy: 'u_customer', visibility: 'LOCATION',
  });
  await invite(rC);

  // 3b) Multi-line RFQ (one quotation covers several items).
  const rD = await mkReq({
    id: 'rq_office_kit', title: 'Office Setup: Chairs, Desks and Copy Paper', method: 'RFQ', status: 'OPEN_FOR_BIDDING', departmentId: 'd_admin', requestingDepartment: 'Administration', categoryId: 'c_furniture', subcategoryId: 'c_furniture_chairs',
    description: 'Furniture and paper for the new administration block. Quote every line; alternatives of equal quality are accepted.',
    items: [
      { id: 'item1', name: 'Ergonomic mesh chair', specifications: 'Mesh back, lumbar support, 3D armrests', quantity: 20, unit: 'pcs', estimatedUnitPrice: 17000 },
      { id: 'item2', name: 'Office desk 1.4–1.6 m', specifications: 'Laminated top, cable tray', quantity: 10, unit: 'pcs', estimatedUnitPrice: 30000 },
      { id: 'item3', name: 'A4 copy paper 80 gsm', specifications: 'Box of 5 reams', quantity: 40, unit: 'box', estimatedUnitPrice: 3300, preferredBrand: 'Deli' },
    ],
    quantity: 70, unit: 'mixed', estimatedUnitPrice: 0, estimatedBudget: 20 * 17000 + 10 * 30000 + 40 * 3300, preferredBrand: '', alternativeBrandsAllowed: true, minimumSpecifications: 'Minimum 2-year warranty on furniture.',
    specifications: [], requiredDocuments: [], warrantyRequirement: 'Minimum 24 months on furniture', specialConditions: 'Delivery and assembly at the administration block. Payment within 30 days of acceptance.', deliveryLocation: 'Baneshwor, Kathmandu', publishedAt: iso(-24), bidDeadline: iso(24 * 6), bidOpeningAt: iso(24 * 6), deliveryDeadline: iso(24 * 25),
  });
  await invite(rD);

  // 4) Awaiting publication approval (for the approving authority demo).
  await mkReq({
    id: 'rq_network', title: 'Network Switches and Wi-Fi Access Points for Campus', method: 'RFQ', status: 'PENDING_APPROVAL', categoryId: 'c_network', quantity: 12, estimatedUnitPrice: 15000, estimatedBudget: 180_000,
    description: 'Supply and installation of 6 × 24-port gigabit switches and 6 × ceiling-mounted Wi-Fi 5 access points with PoE.', specifications: [{ key: 'Switch', value: '24-port Gigabit, rackmount' }, { key: 'Access point', value: 'Wi-Fi 5 AC1200+, PoE' }],
    bidDeadline: iso(24 * 10), bidOpeningAt: iso(24 * 10), deliveryDeadline: iso(24 * 30),
  });
  await s.set('approvals', { id: 'ap_network', subject: 'REQUIREMENT_PUBLICATION', subjectId: 'rq_network', requirementId: 'rq_network', organizationId: org.id, ownerUserId: 'u_procurement', level: 1, amount: 180000, status: 'PENDING', requestedBy: 'u_procurement', ...base(iso(-20)) });
  await s.set('notifications', { id: 'n_seed1', userId: 'u_approver', event: 'approval.requested', title: 'Approval needed: network equipment', body: 'A requirement is waiting for publication approval.', link: '/procurement/approvals', read: false, channels: ['IN_APP'], ...base(iso(-20)) });
  await s.set('notifications', { id: 'n_seed2', userId: 'u_procurement', event: 'bid.closed', title: `Bids opened: ${rA.reference}`, body: '4 sealed quotations are ready for evaluation.', link: `/procurement/requirements/${rA.id}`, read: false, channels: ['IN_APP'], ...base(iso(-2)) });
}
