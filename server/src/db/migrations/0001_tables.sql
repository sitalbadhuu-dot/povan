-- Every table, with typed columns, links between tables and rules the database enforces itself.
-- Described in db/tables.ts. Never edit a migration that has been released: add the next one instead.

CREATE TABLE users (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  email text NOT NULL,
  name text NOT NULL,
  phone text,
  roles text[] NOT NULL,
  status text NOT NULL,
  status_reason text,
  email_verified boolean NOT NULL,
  organization_id text,
  vendor_id text,
  token_version integer NOT NULL,
  password_hash text,
  failed_login_count integer,
  locked_until timestamptz,
  auth_provider text NOT NULL,
  firebase_uid text,
  PRIMARY KEY (id),
  CONSTRAINT users_email_key UNIQUE (email),
  CONSTRAINT users_roles_check CHECK (roles <@ ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER', 'ORGANIZATION_ADMIN', 'PROCUREMENT_OFFICER', 'APPROVING_AUTHORITY', 'EVALUATION_COMMITTEE', 'VENDOR', 'VENDOR_STAFF', 'FINANCE_OFFICER', 'DELIVERY_STAFF', 'SUPPORT_STAFF']::text[]),
  CONSTRAINT users_status_check CHECK (status IN ('PENDING', 'ACTIVE', 'REJECTED', 'SUSPENDED')),
  CONSTRAINT users_auth_provider_check CHECK (auth_provider IN ('local', 'firebase')),
  CONSTRAINT users_firebase_uid_key UNIQUE (firebase_uid)
);

CREATE TABLE user_addresses (
  user_id text NOT NULL,
  position integer NOT NULL,
  id text NOT NULL,
  label text NOT NULL,
  full_name text NOT NULL,
  phone text NOT NULL,
  province text NOT NULL,
  district text NOT NULL,
  municipality text NOT NULL,
  ward integer,
  street text NOT NULL,
  landmark text,
  instructions text,
  country text NOT NULL,
  is_default boolean,
  line1 text,
  city text,
  PRIMARY KEY (user_id, position),
  CONSTRAINT user_addresses_parent_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE user_wishlist (
  user_id text NOT NULL,
  position integer NOT NULL,
  product_id text NOT NULL,
  PRIMARY KEY (user_id, position),
  CONSTRAINT user_wishlist_parent_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE user_suspensions (
  user_id text NOT NULL,
  position integer NOT NULL,
  capability text NOT NULL,
  reason text NOT NULL,
  at timestamptz NOT NULL,
  by text NOT NULL,
  PRIMARY KEY (user_id, position),
  CONSTRAINT user_suspensions_parent_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT user_suspensions_capability_check CHECK (capability IN ('BUYER', 'WHOLESALE_BUYER', 'SELLER', 'WHOLESALE_SELLER', 'CONSTRUCTION_CUSTOMER', 'CONSTRUCTION_VENDOR', 'ENGINEERING_PROFESSIONAL', 'CONTRACTOR'))
);

CREATE TABLE organizations (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  name text NOT NULL,
  type text NOT NULL,
  registration_number text,
  pan_vat text,
  address text NOT NULL,
  country text NOT NULL,
  email text NOT NULL,
  phone text,
  contact_person text,
  province text,
  district text,
  municipality text,
  ward integer,
  verification_status text,
  verification_note text,
  PRIMARY KEY (id),
  CONSTRAINT organizations_type_check CHECK (type IN ('COMPANY', 'SME', 'EDUCATIONAL', 'HOSPITAL', 'HOTEL', 'NGO', 'INGO', 'CONTRACTOR', 'MUNICIPALITY', 'GOVERNMENT', 'OFFICE', 'OTHER')),
  CONSTRAINT organizations_verification_status_check CHECK (verification_status IN ('UNVERIFIED', 'SUBMITTED', 'VERIFIED', 'REJECTED'))
);

CREATE TABLE organization_documents (
  organization_id text NOT NULL,
  position integer NOT NULL,
  file_id text NOT NULL,
  file_name text NOT NULL,
  type text NOT NULL,
  PRIMARY KEY (organization_id, position),
  CONSTRAINT organization_documents_parent_fkey FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE
);

CREATE TABLE organization_departments (
  organization_id text NOT NULL,
  position integer NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  budget numeric(18,2) NOT NULL,
  spent numeric(18,2) NOT NULL,
  PRIMARY KEY (organization_id, position),
  CONSTRAINT organization_departments_parent_fkey FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE
);

CREATE TABLE organization_members (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  organization_id text NOT NULL,
  user_id text NOT NULL,
  roles text[] NOT NULL,
  department_id text,
  PRIMARY KEY (id),
  CONSTRAINT organization_members_roles_check CHECK (roles <@ ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER', 'ORGANIZATION_ADMIN', 'PROCUREMENT_OFFICER', 'APPROVING_AUTHORITY', 'EVALUATION_COMMITTEE', 'VENDOR', 'VENDOR_STAFF', 'FINANCE_OFFICER', 'DELIVERY_STAFF', 'SUPPORT_STAFF']::text[]),
  CONSTRAINT organization_members_organization_id_user_id_key UNIQUE (organization_id, user_id)
);

CREATE TABLE vendors (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  owner_user_id text NOT NULL,
  business_name text NOT NULL,
  owner_name text NOT NULL,
  authorized_representative text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  address text NOT NULL,
  province text,
  district text,
  municipality text,
  vendor_type text,
  country text NOT NULL,
  registration_number text NOT NULL,
  pan_vat text,
  brands text[] NOT NULL,
  service_areas text[] NOT NULL,
  bank_details_bank_name text,
  bank_details_account_name text,
  bank_details_account_number_masked text,
  status text NOT NULL,
  status_reason text,
  rating numeric NOT NULL,
  rating_count integer NOT NULL,
  years_in_business numeric NOT NULL,
  completed_contracts integer NOT NULL,
  slug text NOT NULL,
  description text,
  logo_file_id text,
  low_stock_at integer,
  PRIMARY KEY (id),
  CONSTRAINT vendors_vendor_type_check CHECK (vendor_type IN ('INDIVIDUAL', 'RETAILER', 'WHOLESALER', 'DISTRIBUTOR', 'MANUFACTURER', 'SERVICE_PROVIDER')),
  CONSTRAINT vendors_status_check CHECK (status IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'DOCUMENTS_REQUESTED', 'VERIFIED', 'REJECTED', 'SUSPENDED')),
  CONSTRAINT vendors_slug_key UNIQUE (slug),
  CONSTRAINT vendors_bank_details_complete CHECK (num_nonnulls(bank_details_bank_name, bank_details_account_name, bank_details_account_number_masked) IN (0, 3))
);

CREATE TABLE vendor_categories (
  vendor_id text NOT NULL,
  position integer NOT NULL,
  category_id text NOT NULL,
  PRIMARY KEY (vendor_id, position),
  CONSTRAINT vendor_categories_parent_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) ON DELETE CASCADE
);

CREATE TABLE vendor_documents (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  vendor_id text NOT NULL,
  type text NOT NULL,
  file_id text NOT NULL,
  file_name text NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE categories (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  name text NOT NULL,
  slug text NOT NULL,
  parent_id text,
  icon text,
  description text,
  sort_order integer,
  active boolean,
  vertical text,
  image_file_id text,
  featured boolean,
  recommend_to_buyers boolean,
  recommend_to_sellers boolean,
  PRIMARY KEY (id),
  CONSTRAINT categories_vertical_check CHECK (vertical IN ('SHOP', 'CONSTRUCTION'))
);

CREATE TABLE brands (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  name text NOT NULL,
  slug text NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE products (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  vendor_id text NOT NULL,
  name text NOT NULL,
  slug text NOT NULL,
  sku text NOT NULL,
  description text NOT NULL,
  name_ne text,
  description_ne text,
  brand_id text,
  manufacturer text,
  model text,
  category_id text NOT NULL,
  unit text NOT NULL,
  price numeric(18,2) NOT NULL,
  min_order_qty integer,
  bulk_deal_active boolean,
  bulk_deal_min_qty integer,
  bulk_deal_unit_price numeric(18,2),
  bulk_deal_negotiable boolean,
  bulk_deal_note text,
  bulk_deal_ends_at timestamptz,
  discount_percent numeric NOT NULL,
  tax_percent numeric NOT NULL,
  stock integer NOT NULL,
  weight_kg numeric,
  warranty text,
  return_policy text,
  shipping_info text,
  status text NOT NULL,
  review_note text,
  featured boolean,
  rating numeric NOT NULL,
  rating_count integer NOT NULL,
  sold_count integer NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT products_slug_key UNIQUE (slug),
  CONSTRAINT products_price_check CHECK (price >= 0),
  CONSTRAINT products_stock_check CHECK (stock >= 0),
  CONSTRAINT products_status_check CHECK (status IN ('PENDING_REVIEW', 'ACTIVE', 'INACTIVE', 'OUT_OF_STOCK', 'REJECTED')),
  CONSTRAINT products_bulk_deal_complete CHECK (num_nonnulls(bulk_deal_active, bulk_deal_min_qty, bulk_deal_unit_price, bulk_deal_negotiable) IN (0, 4)),
  CONSTRAINT products_vendor_id_sku_key UNIQUE (vendor_id, sku)
);

CREATE TABLE product_images (
  product_id text NOT NULL,
  position integer NOT NULL,
  url text NOT NULL,
  PRIMARY KEY (product_id, position),
  CONSTRAINT product_images_parent_fkey FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
);

CREATE TABLE product_specifications (
  product_id text NOT NULL,
  position integer NOT NULL,
  name text NOT NULL,
  value text NOT NULL,
  PRIMARY KEY (product_id, position),
  CONSTRAINT product_specifications_parent_fkey FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
);

CREATE TABLE product_variants (
  product_id text NOT NULL,
  position integer NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  sku text NOT NULL,
  price_delta numeric(18,2) NOT NULL,
  stock integer NOT NULL,
  PRIMARY KEY (product_id, position),
  CONSTRAINT product_variants_parent_fkey FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
  CONSTRAINT product_variants_stock_check CHECK (stock >= 0)
);

CREATE TABLE product_price_tiers (
  product_id text NOT NULL,
  position integer NOT NULL,
  min_qty integer NOT NULL,
  unit_price numeric(18,2) NOT NULL,
  PRIMARY KEY (product_id, position),
  CONSTRAINT product_price_tiers_parent_fkey FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
  CONSTRAINT product_price_tiers_unit_price_check CHECK (unit_price >= 0)
);

CREATE TABLE reviews (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  product_id text NOT NULL,
  user_id text NOT NULL,
  user_name text NOT NULL,
  rating numeric NOT NULL,
  comment text NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT reviews_product_id_user_id_key UNIQUE (product_id, user_id)
);

CREATE TABLE carts (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  user_id text NOT NULL,
  coupon_code text,
  PRIMARY KEY (id)
);

CREATE TABLE cart_items (
  cart_id text NOT NULL,
  position integer NOT NULL,
  product_id text NOT NULL,
  variant_id text,
  quantity integer NOT NULL,
  bulk_offer_id text,
  PRIMARY KEY (cart_id, position),
  CONSTRAINT cart_items_parent_fkey FOREIGN KEY (cart_id) REFERENCES carts (id) ON DELETE CASCADE
);

CREATE TABLE coupons (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  code text NOT NULL,
  type text NOT NULL,
  value numeric NOT NULL,
  min_subtotal numeric(18,2) NOT NULL,
  active boolean NOT NULL,
  max_discount numeric(18,2),
  usage_limit integer,
  per_user_limit integer,
  starts_at timestamptz,
  expires_at timestamptz,
  archived_at timestamptz,
  previous_codes text[],
  last_used_at timestamptz,
  PRIMARY KEY (id),
  CONSTRAINT coupons_code_key UNIQUE (code),
  CONSTRAINT coupons_type_check CHECK (type IN ('PERCENT', 'FIXED'))
);

CREATE TABLE orders (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  order_number text NOT NULL,
  user_id text NOT NULL,
  address_id text NOT NULL,
  address_label text NOT NULL,
  address_full_name text NOT NULL,
  address_phone text NOT NULL,
  address_province text NOT NULL,
  address_district text NOT NULL,
  address_municipality text NOT NULL,
  address_ward integer,
  address_street text NOT NULL,
  address_landmark text,
  address_instructions text,
  address_country text NOT NULL,
  address_is_default boolean,
  address_line1 text,
  address_city text,
  delivery_method text NOT NULL,
  payment_method text NOT NULL,
  coupon_code text,
  coupon_id text,
  subtotal numeric(18,2) NOT NULL,
  discount numeric(18,2) NOT NULL,
  tax numeric(18,2) NOT NULL,
  shipping numeric(18,2) NOT NULL,
  total numeric(18,2) NOT NULL,
  status text NOT NULL,
  payment_status text NOT NULL,
  idempotency_key text,
  return_reason text,
  contact_email text,
  shipment_managed_by text,
  shipment_courier text,
  shipment_tracking_number text,
  shipment_tracking_url text,
  shipment_estimated_delivery text,
  delivery_confirmed_at timestamptz,
  commission numeric(18,2),
  checkout_id text,
  cod_charge numeric(18,2),
  vendor_earning numeric(18,2),
  finance_version integer,
  PRIMARY KEY (id),
  CONSTRAINT orders_order_number_key UNIQUE (order_number),
  CONSTRAINT orders_delivery_method_check CHECK (delivery_method IN ('STANDARD', 'EXPRESS', 'PICKUP')),
  CONSTRAINT orders_payment_method_check CHECK (payment_method IN ('COD', 'BANK_TRANSFER', 'CARD', 'ESEWA', 'KHALTI', 'FONEPAY')),
  CONSTRAINT orders_total_check CHECK (total >= 0),
  CONSTRAINT orders_status_check CHECK (status IN ('PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURN_REQUESTED', 'RETURNED', 'REFUNDED')),
  CONSTRAINT orders_payment_status_check CHECK (payment_status IN ('PENDING', 'AUTHORIZED', 'PAID', 'FAILED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED')),
  CONSTRAINT orders_shipment_managed_by_check CHECK (shipment_managed_by IN ('SELLER', 'PLATFORM'))
);

CREATE TABLE order_items (
  order_id text NOT NULL,
  position integer NOT NULL,
  product_id text NOT NULL,
  variant_id text,
  vendor_id text NOT NULL,
  name text NOT NULL,
  sku text NOT NULL,
  unit_price numeric(18,2) NOT NULL,
  quantity integer NOT NULL,
  discount numeric(18,2) NOT NULL,
  tax numeric(18,2) NOT NULL,
  line_total numeric(18,2) NOT NULL,
  product_discount numeric(18,2),
  coupon_discount numeric(18,2),
  tax_percent numeric,
  weight_kg numeric,
  commission_rule_id text,
  commission_source text,
  commission_type text,
  commission_rate numeric,
  commission_base text,
  commission_base_amount numeric(18,2),
  commission_amount numeric(18,2),
  commission_coupon_share numeric(18,2),
  commission_coupon_funded_by text,
  commission_vendor_earning numeric(18,2),
  bulk_offer_id text,
  PRIMARY KEY (order_id, position),
  CONSTRAINT order_items_parent_fkey FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT order_items_commission_source_check CHECK (commission_source IN ('PLATFORM', 'VENDOR', 'PRODUCT')),
  CONSTRAINT order_items_commission_type_check CHECK (commission_type IN ('PERCENT', 'FIXED_PER_ITEM')),
  CONSTRAINT order_items_commission_base_check CHECK (commission_base IN ('NET_EXCL_TAX', 'NET_INCL_TAX', 'GROSS_EXCL_TAX')),
  CONSTRAINT order_items_commission_coupon_funded_by_check CHECK (commission_coupon_funded_by IN ('PLATFORM', 'VENDOR')),
  CONSTRAINT order_items_commission_complete CHECK (num_nonnulls(commission_source, commission_type, commission_rate, commission_base, commission_base_amount, commission_amount, commission_coupon_share, commission_coupon_funded_by, commission_vendor_earning) IN (0, 9))
);

CREATE TABLE order_vendors (
  order_id text NOT NULL,
  position integer NOT NULL,
  vendor_id text NOT NULL,
  PRIMARY KEY (order_id, position),
  CONSTRAINT order_vendors_parent_fkey FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
);

CREATE TABLE order_history (
  order_id text NOT NULL,
  position integer NOT NULL,
  status text NOT NULL,
  at timestamptz NOT NULL,
  by text NOT NULL,
  note text,
  PRIMARY KEY (order_id, position),
  CONSTRAINT order_history_parent_fkey FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
);

CREATE TABLE payments (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  ref text NOT NULL,
  kind text NOT NULL,
  target_id text NOT NULL,
  method text NOT NULL,
  amount numeric(18,2) NOT NULL,
  status text NOT NULL,
  gateway_ref text,
  recorded_by text,
  note text,
  review_flagged_at timestamptz,
  order_id text GENERATED ALWAYS AS (CASE WHEN kind IN ('ORDER', 'REFUND') THEN target_id END) STORED,
  invoice_id text GENERATED ALWAYS AS (CASE WHEN kind = 'INVOICE' THEN target_id END) STORED,
  PRIMARY KEY (id),
  CONSTRAINT payments_ref_key UNIQUE (ref),
  CONSTRAINT payments_kind_check CHECK (kind IN ('ORDER', 'INVOICE', 'REFUND')),
  CONSTRAINT payments_method_check CHECK (method IN ('COD', 'BANK_TRANSFER', 'CARD', 'ESEWA', 'KHALTI', 'FONEPAY')),
  CONSTRAINT payments_status_check CHECK (status IN ('PENDING', 'AUTHORIZED', 'PAID', 'FAILED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'))
);

CREATE TABLE payment_orders (
  payment_id text NOT NULL,
  position integer NOT NULL,
  order_id text NOT NULL,
  PRIMARY KEY (payment_id, position),
  CONSTRAINT payment_orders_parent_fkey FOREIGN KEY (payment_id) REFERENCES payments (id) ON DELETE CASCADE
);

CREATE TABLE refunds (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  order_id text NOT NULL,
  user_id text NOT NULL,
  amount numeric(18,2) NOT NULL,
  reason text NOT NULL,
  status text NOT NULL,
  shipping numeric(18,2),
  cod_charge numeric(18,2),
  stage text,
  reference text,
  itemized boolean NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT refunds_status_check CHECK (status IN ('REQUESTED', 'APPROVED', 'REJECTED', 'PAID')),
  CONSTRAINT refunds_stage_check CHECK (stage IN ('BEFORE_DELIVERY', 'AFTER_DELIVERY'))
);

CREATE TABLE refund_lines (
  refund_id text NOT NULL,
  position integer NOT NULL,
  item_position integer NOT NULL,
  quantity integer NOT NULL,
  PRIMARY KEY (refund_id, position),
  CONSTRAINT refund_lines_parent_fkey FOREIGN KEY (refund_id) REFERENCES refunds (id) ON DELETE CASCADE
);

CREATE TABLE requirements (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  reference text NOT NULL,
  title text NOT NULL,
  owner_user_id text NOT NULL,
  organization_id text,
  department_id text,
  requesting_department text,
  category_id text NOT NULL,
  subcategory_id text,
  description text NOT NULL,
  preferred_brand text,
  alternative_brands_allowed boolean,
  minimum_specifications text,
  negotiation_round integer,
  negotiation_deadline timestamptz,
  negotiation_note text,
  negotiation_opened_by text,
  negotiation_opened_at timestamptz,
  negotiation_closed boolean,
  quantity numeric NOT NULL,
  unit text NOT NULL,
  estimated_unit_price numeric(18,2) NOT NULL,
  estimated_budget numeric(18,2) NOT NULL,
  budget_type text NOT NULL,
  delivery_location text NOT NULL,
  delivery_deadline timestamptz NOT NULL,
  bid_opening_at timestamptz NOT NULL,
  bid_deadline timestamptz NOT NULL,
  warranty_requirement text,
  required_documents text[] NOT NULL,
  special_conditions text,
  method text NOT NULL,
  visibility text NOT NULL,
  verified_only boolean NOT NULL,
  allow_bid_edits boolean NOT NULL,
  allow_withdrawal boolean NOT NULL,
  auction_start_at timestamptz,
  auction_end_at timestamptz,
  auction_min_decrement numeric(18,2),
  auction_starting_price numeric(18,2),
  weights_price numeric NOT NULL,
  weights_technical numeric NOT NULL,
  weights_warranty numeric NOT NULL,
  weights_delivery numeric NOT NULL,
  weights_experience numeric NOT NULL,
  status text NOT NULL,
  amendment_count integer NOT NULL,
  published_at timestamptz,
  awarded_bid_id text,
  awarded_vendor_id text,
  purchase_order_id text,
  direct_reason text,
  PRIMARY KEY (id),
  CONSTRAINT requirements_reference_key UNIQUE (reference),
  CONSTRAINT requirements_budget_type_check CHECK (budget_type IN ('FIXED', 'ESTIMATED', 'NOT_DISCLOSED')),
  CONSTRAINT requirements_method_check CHECK (method IN ('RFQ', 'SEALED_BID', 'REVERSE_AUCTION', 'RFP', 'DIRECT')),
  CONSTRAINT requirements_visibility_check CHECK (visibility IN ('PUBLIC', 'CATEGORY', 'LOCATION', 'INVITED_ONLY', 'VERIFIED_ONLY')),
  CONSTRAINT requirements_status_check CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'OPEN_FOR_BIDDING', 'CLOSING_SOON', 'CLOSED', 'UNDER_EVALUATION', 'NEGOTIATION', 'AWARD_PENDING_APPROVAL', 'AWARDED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'REOPENED', 'EXPIRED')),
  CONSTRAINT requirements_negotiation_complete CHECK (num_nonnulls(negotiation_round, negotiation_deadline, negotiation_note, negotiation_opened_by, negotiation_opened_at) IN (0, 5)),
  CONSTRAINT requirements_auction_complete CHECK (num_nonnulls(auction_start_at, auction_end_at, auction_min_decrement) IN (0, 3))
);

CREATE TABLE requirement_specifications (
  requirement_id text NOT NULL,
  position integer NOT NULL,
  name text NOT NULL,
  value text NOT NULL,
  PRIMARY KEY (requirement_id, position),
  CONSTRAINT requirement_specifications_parent_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) ON DELETE CASCADE
);

CREATE TABLE requirement_items (
  requirement_id text NOT NULL,
  position integer NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  specifications text NOT NULL,
  quantity numeric NOT NULL,
  unit text NOT NULL,
  estimated_unit_price numeric(18,2) NOT NULL,
  preferred_brand text,
  PRIMARY KEY (requirement_id, position),
  CONSTRAINT requirement_items_parent_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) ON DELETE CASCADE
);

CREATE TABLE requirement_attachments (
  requirement_id text NOT NULL,
  position integer NOT NULL,
  file_id text NOT NULL,
  file_name text NOT NULL,
  PRIMARY KEY (requirement_id, position),
  CONSTRAINT requirement_attachments_parent_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) ON DELETE CASCADE
);

CREATE TABLE requirement_invited_vendors (
  requirement_id text NOT NULL,
  position integer NOT NULL,
  vendor_id text NOT NULL,
  PRIMARY KEY (requirement_id, position),
  CONSTRAINT requirement_invited_vendors_parent_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) ON DELETE CASCADE
);

CREATE TABLE requirement_history (
  requirement_id text NOT NULL,
  position integer NOT NULL,
  status text NOT NULL,
  at timestamptz NOT NULL,
  by text NOT NULL,
  note text,
  PRIMARY KEY (requirement_id, position),
  CONSTRAINT requirement_history_parent_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) ON DELETE CASCADE,
  CONSTRAINT requirement_history_status_check CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'OPEN_FOR_BIDDING', 'CLOSING_SOON', 'CLOSED', 'UNDER_EVALUATION', 'NEGOTIATION', 'AWARD_PENDING_APPROVAL', 'AWARDED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'REOPENED', 'EXPIRED'))
);

CREATE TABLE requirement_invitations (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  requirement_id text NOT NULL,
  vendor_id text NOT NULL,
  reason text NOT NULL,
  status text NOT NULL,
  responded_at timestamptz,
  PRIMARY KEY (id),
  CONSTRAINT requirement_invitations_reason_check CHECK (reason IN ('CATEGORY', 'LOCATION', 'MANUAL', 'SPECIALIZATION', 'PUBLIC')),
  CONSTRAINT requirement_invitations_status_check CHECK (status IN ('SENT', 'ACCEPTED', 'DECLINED')),
  CONSTRAINT requirement_invitations_requirement_id_vendor_id_key UNIQUE (requirement_id, vendor_id)
);

CREATE TABLE requirement_questions (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  requirement_id text NOT NULL,
  vendor_id text NOT NULL,
  question text NOT NULL,
  answer text,
  answered_at timestamptz,
  public boolean NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE requirement_amendments (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  requirement_id text NOT NULL,
  number integer NOT NULL,
  summary text NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT requirement_amendments_requirement_id_number_key UNIQUE (requirement_id, number)
);

CREATE TABLE requirement_amendment_changes (
  requirement_amendment_id text NOT NULL,
  position integer NOT NULL,
  field text NOT NULL,
  old_value jsonb,
  new_value jsonb,
  PRIMARY KEY (requirement_amendment_id, position),
  CONSTRAINT requirement_amendment_changes_parent_fkey FOREIGN KEY (requirement_amendment_id) REFERENCES requirement_amendments (id) ON DELETE CASCADE
);

CREATE TABLE bids (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  requirement_id text NOT NULL,
  vendor_id text NOT NULL,
  quotation_ref text NOT NULL,
  pricing_line_total numeric(18,2) NOT NULL,
  pricing_discount numeric(18,2) NOT NULL,
  pricing_tax_percent numeric NOT NULL,
  pricing_tax numeric(18,2) NOT NULL,
  pricing_shipping numeric(18,2) NOT NULL,
  pricing_additional_costs numeric(18,2) NOT NULL,
  pricing_total numeric(18,2) NOT NULL,
  shortlisted_at timestamptz,
  rejection_reason text,
  negotiation_round integer,
  warranty_months numeric NOT NULL,
  delivery_days numeric NOT NULL,
  payment_terms text NOT NULL,
  validity_days integer NOT NULL,
  technical_proposal text,
  financial_proposal text,
  remarks text,
  status text NOT NULL,
  version integer NOT NULL,
  submitted_at timestamptz,
  disqualification_reason text,
  PRIMARY KEY (id),
  CONSTRAINT bids_status_check CHECK (status IN ('DRAFT', 'SUBMITTED', 'WITHDRAWN', 'LOCKED', 'DISQUALIFIED', 'SHORTLISTED', 'REJECTED', 'AWARDED', 'NOT_SELECTED')),
  CONSTRAINT bids_requirement_id_vendor_id_key UNIQUE (requirement_id, vendor_id)
);

CREATE TABLE bid_lines (
  bid_id text NOT NULL,
  position integer NOT NULL,
  item_id text,
  product_offered text NOT NULL,
  brand text NOT NULL,
  manufacturer text,
  model text NOT NULL,
  specifications text NOT NULL,
  compliance text NOT NULL,
  quantity numeric NOT NULL,
  available_stock numeric NOT NULL,
  unit_price numeric(18,2) NOT NULL,
  PRIMARY KEY (bid_id, position),
  CONSTRAINT bid_lines_parent_fkey FOREIGN KEY (bid_id) REFERENCES bids (id) ON DELETE CASCADE,
  CONSTRAINT bid_lines_compliance_check CHECK (compliance IN ('FULL', 'PARTIAL', 'NON_COMPLIANT'))
);

CREATE TABLE bid_documents (
  bid_id text NOT NULL,
  position integer NOT NULL,
  file_id text NOT NULL,
  file_name text NOT NULL,
  type text NOT NULL,
  PRIMARY KEY (bid_id, position),
  CONSTRAINT bid_documents_parent_fkey FOREIGN KEY (bid_id) REFERENCES bids (id) ON DELETE CASCADE
);

CREATE TABLE bid_revisions (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  bid_id text NOT NULL,
  requirement_id text NOT NULL,
  vendor_id text NOT NULL,
  version integer NOT NULL,
  action text NOT NULL,
  snapshot_pricing_line_total numeric(18,2) NOT NULL,
  snapshot_pricing_discount numeric(18,2) NOT NULL,
  snapshot_pricing_tax_percent numeric NOT NULL,
  snapshot_pricing_tax numeric(18,2) NOT NULL,
  snapshot_pricing_shipping numeric(18,2) NOT NULL,
  snapshot_pricing_additional_costs numeric(18,2) NOT NULL,
  snapshot_pricing_total numeric(18,2) NOT NULL,
  snapshot_warranty_months numeric NOT NULL,
  snapshot_delivery_days numeric NOT NULL,
  snapshot_payment_terms text NOT NULL,
  snapshot_validity_days integer NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT bid_revisions_action_check CHECK (action IN ('SUBMIT', 'REVISE', 'WITHDRAW', 'AUCTION_DECREMENT', 'NEGOTIATED_OFFER'))
);

CREATE TABLE bid_revision_lines (
  bid_revision_id text NOT NULL,
  position integer NOT NULL,
  item_id text,
  product_offered text NOT NULL,
  brand text NOT NULL,
  manufacturer text,
  model text NOT NULL,
  specifications text NOT NULL,
  compliance text NOT NULL,
  quantity numeric NOT NULL,
  available_stock numeric NOT NULL,
  unit_price numeric(18,2) NOT NULL,
  PRIMARY KEY (bid_revision_id, position),
  CONSTRAINT bid_revision_lines_parent_fkey FOREIGN KEY (bid_revision_id) REFERENCES bid_revisions (id) ON DELETE CASCADE,
  CONSTRAINT bid_revision_lines_compliance_check CHECK (compliance IN ('FULL', 'PARTIAL', 'NON_COMPLIANT'))
);

CREATE TABLE evaluations (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  requirement_id text NOT NULL,
  weights_price numeric NOT NULL,
  weights_technical numeric NOT NULL,
  weights_warranty numeric NOT NULL,
  weights_delivery numeric NOT NULL,
  weights_experience numeric NOT NULL,
  recommended_bid_id text,
  recommendation_note text,
  status text NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT evaluations_status_check CHECK (status IN ('IN_PROGRESS', 'RECOMMENDED', 'APPROVED', 'RETURNED'))
);

CREATE TABLE evaluation_results (
  evaluation_id text NOT NULL,
  position integer NOT NULL,
  bid_id text NOT NULL,
  vendor_id text NOT NULL,
  vendor_name text NOT NULL,
  total numeric(18,2) NOT NULL,
  technical_pass boolean NOT NULL,
  scores_price numeric NOT NULL,
  scores_technical numeric NOT NULL,
  scores_warranty numeric NOT NULL,
  scores_delivery numeric NOT NULL,
  scores_experience numeric NOT NULL,
  weighted_total numeric NOT NULL,
  rank integer NOT NULL,
  PRIMARY KEY (evaluation_id, position),
  CONSTRAINT evaluation_results_parent_fkey FOREIGN KEY (evaluation_id) REFERENCES evaluations (id) ON DELETE CASCADE
);

CREATE TABLE evaluation_scores (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  requirement_id text NOT NULL,
  bid_id text NOT NULL,
  evaluator_id text NOT NULL,
  technical_pass boolean NOT NULL,
  technical_score numeric NOT NULL,
  experience_score numeric NOT NULL,
  comment text NOT NULL,
  submitted boolean NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE approvals (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  subject text NOT NULL,
  subject_id text NOT NULL,
  requirement_id text NOT NULL,
  organization_id text,
  owner_user_id text NOT NULL,
  level integer NOT NULL,
  amount numeric(18,2) NOT NULL,
  status text NOT NULL,
  requested_by text NOT NULL,
  decided_by text,
  decided_at timestamptz,
  comment text,
  delegated_to text,
  award_bid_id text GENERATED ALWAYS AS (CASE WHEN subject = 'AWARD' THEN subject_id END) STORED,
  PRIMARY KEY (id),
  CONSTRAINT approvals_subject_check CHECK (subject IN ('REQUIREMENT_PUBLICATION', 'AWARD')),
  CONSTRAINT approvals_status_check CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'RETURNED'))
);

CREATE TABLE purchase_orders (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  po_number text NOT NULL,
  requirement_id text NOT NULL,
  requirement_ref text NOT NULL,
  bid_id text NOT NULL,
  vendor_id text NOT NULL,
  owner_user_id text NOT NULL,
  organization_id text,
  buyer_name text NOT NULL,
  vendor_name text NOT NULL,
  subtotal numeric(18,2) NOT NULL,
  discount numeric(18,2) NOT NULL,
  tax numeric(18,2) NOT NULL,
  shipping numeric(18,2) NOT NULL,
  additional_costs numeric(18,2) NOT NULL,
  total numeric(18,2) NOT NULL,
  delivery_location text NOT NULL,
  delivery_deadline timestamptz NOT NULL,
  payment_terms text NOT NULL,
  warranty text NOT NULL,
  terms text NOT NULL,
  status text NOT NULL,
  dispatch_carrier text,
  dispatch_tracking_ref text,
  dispatch_dispatched_at timestamptz,
  dispatch_expected_at timestamptz,
  vendor_rating_score numeric,
  vendor_rating_comment text,
  vendor_rating_by text,
  vendor_rating_at timestamptz,
  PRIMARY KEY (id),
  CONSTRAINT purchase_orders_po_number_key UNIQUE (po_number),
  CONSTRAINT purchase_orders_status_check CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ISSUED', 'ACKNOWLEDGED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'COMPLETED', 'CANCELLED')),
  CONSTRAINT purchase_orders_dispatch_complete CHECK (num_nonnulls(dispatch_carrier, dispatch_tracking_ref, dispatch_dispatched_at, dispatch_expected_at) IN (0, 4)),
  CONSTRAINT purchase_orders_vendor_rating_complete CHECK (num_nonnulls(vendor_rating_score, vendor_rating_by, vendor_rating_at) IN (0, 3))
);

CREATE TABLE purchase_order_items (
  purchase_order_id text NOT NULL,
  position integer NOT NULL,
  description text NOT NULL,
  brand text NOT NULL,
  model text NOT NULL,
  quantity numeric NOT NULL,
  unit text NOT NULL,
  unit_price numeric(18,2) NOT NULL,
  received_qty numeric NOT NULL,
  rejected_qty numeric NOT NULL,
  PRIMARY KEY (purchase_order_id, position),
  CONSTRAINT purchase_order_items_parent_fkey FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id) ON DELETE CASCADE
);

CREATE TABLE purchase_order_history (
  purchase_order_id text NOT NULL,
  position integer NOT NULL,
  status text NOT NULL,
  at timestamptz NOT NULL,
  by text NOT NULL,
  note text,
  PRIMARY KEY (purchase_order_id, position),
  CONSTRAINT purchase_order_history_parent_fkey FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id) ON DELETE CASCADE,
  CONSTRAINT purchase_order_history_status_check CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ISSUED', 'ACKNOWLEDGED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'COMPLETED', 'CANCELLED'))
);

CREATE TABLE purchase_order_signatures (
  purchase_order_id text NOT NULL,
  position integer NOT NULL,
  role text NOT NULL,
  name text NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (purchase_order_id, position),
  CONSTRAINT purchase_order_signatures_parent_fkey FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id) ON DELETE CASCADE
);

CREATE TABLE goods_receipts (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  grn_number text NOT NULL,
  purchase_order_id text NOT NULL,
  received_by text NOT NULL,
  inspection_note text NOT NULL,
  confirmed boolean NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT goods_receipts_grn_number_key UNIQUE (grn_number)
);

CREATE TABLE goods_receipt_lines (
  goods_receipt_id text NOT NULL,
  position integer NOT NULL,
  item_position integer NOT NULL,
  received_qty numeric NOT NULL,
  accepted_qty numeric NOT NULL,
  rejected_qty numeric NOT NULL,
  note text,
  PRIMARY KEY (goods_receipt_id, position),
  CONSTRAINT goods_receipt_lines_parent_fkey FOREIGN KEY (goods_receipt_id) REFERENCES goods_receipts (id) ON DELETE CASCADE
);

CREATE TABLE goods_receipt_files (
  goods_receipt_id text NOT NULL,
  position integer NOT NULL,
  file_id text NOT NULL,
  PRIMARY KEY (goods_receipt_id, position),
  CONSTRAINT goods_receipt_files_parent_fkey FOREIGN KEY (goods_receipt_id) REFERENCES goods_receipts (id) ON DELETE CASCADE
);

CREATE TABLE invoices (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  invoice_number text NOT NULL,
  kind text NOT NULL,
  purchase_order_id text,
  order_id text,
  vendor_id text,
  owner_user_id text NOT NULL,
  organization_id text,
  amount numeric(18,2) NOT NULL,
  tax numeric(18,2) NOT NULL,
  status text NOT NULL,
  due_date timestamptz NOT NULL,
  file_id text,
  paid_amount numeric(18,2) NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT invoices_kind_check CHECK (kind IN ('VENDOR', 'CUSTOMER')),
  CONSTRAINT invoices_status_check CHECK (status IN ('SUBMITTED', 'APPROVED', 'PAID', 'REJECTED'))
);

CREATE TABLE notifications (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  user_id text NOT NULL,
  event text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  link text,
  read boolean NOT NULL,
  channels text[] NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT notifications_channels_check CHECK (channels <@ ARRAY['IN_APP', 'EMAIL', 'SMS', 'PUSH']::text[])
);

CREATE TABLE outbox (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  user_id text,
  recipient text,
  channel text NOT NULL,
  event text,
  subject text NOT NULL,
  body text NOT NULL,
  link text,
  button_label text,
  button_url text,
  note text,
  send_before timestamptz,
  status text NOT NULL,
  attempts integer,
  error text,
  provider_id text,
  PRIMARY KEY (id),
  CONSTRAINT outbox_channel_check CHECK (channel IN ('EMAIL', 'SMS', 'PUSH')),
  CONSTRAINT outbox_status_check CHECK (status IN ('QUEUED', 'SENT', 'FAILED', 'SKIPPED')),
  CONSTRAINT outbox_button_complete CHECK (num_nonnulls(button_label, button_url) IN (0, 2))
);

CREATE TABLE audit_logs (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  actor_id text NOT NULL,
  actor_email text,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text NOT NULL,
  organization_id text,
  details jsonb,
  ip text,
  PRIMARY KEY (id)
);

CREATE TABLE files (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  owner_user_id text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size bigint NOT NULL,
  storage_path text NOT NULL,
  scope_kind text NOT NULL,
  scope_requirement_id text,
  scope_vendor_id text,
  procurement_requirement_id text GENERATED ALWAYS AS (CASE WHEN scope_kind IN ('REQUIREMENT', 'BID') THEN scope_requirement_id END) STORED,
  construction_requirement_id text GENERATED ALWAYS AS (CASE WHEN scope_kind IN ('CONSTRUCTION', 'CONSTRUCTION_QUOTE') THEN scope_requirement_id END) STORED,
  PRIMARY KEY (id),
  CONSTRAINT files_scope_kind_check CHECK (scope_kind IN ('PUBLIC', 'PRIVATE', 'VENDOR', 'REQUIREMENT', 'BID', 'CONSTRUCTION', 'CONSTRUCTION_QUOTE'))
);

CREATE TABLE counters (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  value integer NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE idempotency (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  result text,
  payment_id text,
  settlement_id text,
  remittance_id text,
  PRIMARY KEY (id)
);

CREATE TABLE idempotency_orders (
  idempotency_id text NOT NULL,
  position integer NOT NULL,
  order_id text NOT NULL,
  PRIMARY KEY (idempotency_id, position),
  CONSTRAINT idempotency_orders_parent_fkey FOREIGN KEY (idempotency_id) REFERENCES idempotency (id) ON DELETE CASCADE
);

CREATE TABLE auth_tokens (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  user_id text NOT NULL,
  purpose text NOT NULL,
  expires_at timestamptz NOT NULL,
  used boolean NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT auth_tokens_purpose_check CHECK (purpose IN ('VERIFY', 'RESET'))
);

CREATE TABLE product_questions (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  product_id text NOT NULL,
  vendor_id text NOT NULL,
  user_id text NOT NULL,
  user_name text NOT NULL,
  question text NOT NULL,
  answer text,
  answered_at timestamptz,
  answered_by text,
  PRIMARY KEY (id)
);

CREATE TABLE clarifications (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  requirement_id text NOT NULL,
  bid_id text NOT NULL,
  vendor_id text NOT NULL,
  asked_by text NOT NULL,
  message text NOT NULL,
  response text,
  responded_at timestamptz,
  responded_by text,
  PRIMARY KEY (id)
);

CREATE TABLE tickets (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  ref text NOT NULL,
  type text NOT NULL,
  status text NOT NULL,
  subject text NOT NULL,
  raised_by text NOT NULL,
  raised_by_name text NOT NULL,
  subject_ref_kind text,
  subject_ref_id text,
  subject_ref_label text,
  assigned_to text,
  priority text NOT NULL,
  resolution text,
  PRIMARY KEY (id),
  CONSTRAINT tickets_ref_key UNIQUE (ref),
  CONSTRAINT tickets_type_check CHECK (type IN ('SUPPORT', 'COMPLAINT', 'DISPUTE')),
  CONSTRAINT tickets_status_check CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
  CONSTRAINT tickets_subject_ref_kind_check CHECK (subject_ref_kind IN ('ORDER', 'PURCHASE_ORDER', 'PRODUCT', 'VENDOR', 'REQUIREMENT')),
  CONSTRAINT tickets_priority_check CHECK (priority IN ('LOW', 'NORMAL', 'HIGH')),
  CONSTRAINT tickets_subject_ref_complete CHECK (num_nonnulls(subject_ref_kind, subject_ref_id) IN (0, 2))
);

CREATE TABLE ticket_parties (
  ticket_id text NOT NULL,
  position integer NOT NULL,
  user_id text NOT NULL,
  PRIMARY KEY (ticket_id, position),
  CONSTRAINT ticket_parties_parent_fkey FOREIGN KEY (ticket_id) REFERENCES tickets (id) ON DELETE CASCADE
);

CREATE TABLE ticket_messages (
  ticket_id text NOT NULL,
  position integer NOT NULL,
  id text NOT NULL,
  by text NOT NULL,
  by_name text NOT NULL,
  role text NOT NULL,
  body text NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (ticket_id, position),
  CONSTRAINT ticket_messages_parent_fkey FOREIGN KEY (ticket_id) REFERENCES tickets (id) ON DELETE CASCADE,
  CONSTRAINT ticket_messages_role_check CHECK (role IN ('REQUESTER', 'PARTY', 'SUPPORT'))
);

CREATE TABLE campaigns (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  name text NOT NULL,
  description text,
  image_file_id text NOT NULL,
  link_url text NOT NULL,
  open_in_new_tab boolean NOT NULL,
  click_target text NOT NULL,
  cta_text text,
  enabled boolean NOT NULL,
  duration_seconds numeric,
  frequency text NOT NULL,
  delay_seconds numeric NOT NULL,
  start_at timestamptz,
  end_at timestamptz,
  devices text NOT NULL,
  priority integer NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT campaigns_click_target_check CHECK (click_target IN ('IMAGE_AND_BUTTON', 'IMAGE', 'BUTTON')),
  CONSTRAINT campaigns_frequency_check CHECK (frequency IN ('EVERY_VISIT', 'ONCE_PER_SESSION', 'ONCE_PER_DAY', 'ONCE_PER_VISITOR')),
  CONSTRAINT campaigns_devices_check CHECK (devices IN ('ALL', 'DESKTOP', 'MOBILE'))
);

CREATE TABLE platform_settings (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  platform_name text NOT NULL,
  tagline text NOT NULL,
  currency text NOT NULL,
  commission_percent numeric NOT NULL,
  default_weights_price numeric NOT NULL,
  default_weights_technical numeric NOT NULL,
  default_weights_warranty numeric NOT NULL,
  default_weights_delivery numeric NOT NULL,
  default_weights_experience numeric NOT NULL,
  shipping_standard numeric(18,2) NOT NULL,
  shipping_express numeric(18,2) NOT NULL,
  shipping_free_over numeric(18,2) NOT NULL,
  award_approval_threshold numeric(18,2) NOT NULL,
  closing_soon_hours numeric NOT NULL,
  vat_percent numeric NOT NULL,
  product_approval_required boolean NOT NULL,
  fees_listing_fee numeric(18,2) NOT NULL,
  fees_procurement_service_fee_percent numeric NOT NULL,
  fees_award_fee_percent numeric NOT NULL,
  fees_seller_subscription_monthly numeric(18,2) NOT NULL,
  fees_vendor_subscription_monthly numeric(18,2) NOT NULL,
  notifications_email boolean NOT NULL,
  notifications_sms boolean NOT NULL,
  support_email text NOT NULL,
  support_phone text NOT NULL,
  support_hours text NOT NULL,
  policies_terms text NOT NULL,
  policies_privacy text NOT NULL,
  policies_returns text NOT NULL,
  return_window_days integer NOT NULL,
  bank_transfer_details text NOT NULL,
  online_payment_expiry_minutes integer NOT NULL,
  finance_commission_base text NOT NULL,
  finance_coupon_funded_by text NOT NULL,
  finance_refund_commission_on_return boolean NOT NULL,
  finance_cod_charge numeric(18,2) NOT NULL,
  finance_settlement_schedule text NOT NULL,
  finance_week_starts_on integer NOT NULL,
  finance_minimum_payout numeric(18,2) NOT NULL,
  invoice_title text NOT NULL,
  invoice_stage text NOT NULL,
  invoice_legal_name text NOT NULL,
  invoice_address text NOT NULL,
  invoice_pan_vat text NOT NULL,
  invoice_phone text NOT NULL,
  invoice_email text NOT NULL,
  invoice_logo_file_id text,
  invoice_footer text NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT platform_settings_finance_commission_base_check CHECK (finance_commission_base IN ('NET_EXCL_TAX', 'NET_INCL_TAX', 'GROSS_EXCL_TAX')),
  CONSTRAINT platform_settings_finance_coupon_funded_by_check CHECK (finance_coupon_funded_by IN ('PLATFORM', 'VENDOR')),
  CONSTRAINT platform_settings_finance_settlement_schedule_check CHECK (finance_settlement_schedule IN ('WEEKLY', 'MONTHLY', 'MANUAL')),
  CONSTRAINT platform_settings_invoice_stage_check CHECK (invoice_stage IN ('CONFIRMED', 'DELIVERED'))
);

CREATE TABLE platform_payment_methods (
  settings_id text NOT NULL,
  position integer NOT NULL,
  method text NOT NULL,
  enabled boolean NOT NULL,
  configured boolean NOT NULL,
  label text NOT NULL,
  PRIMARY KEY (settings_id, position),
  CONSTRAINT platform_payment_methods_parent_fkey FOREIGN KEY (settings_id) REFERENCES platform_settings (id) ON DELETE CASCADE,
  CONSTRAINT platform_payment_methods_method_check CHECK (method IN ('COD', 'BANK_TRANSFER', 'CARD', 'ESEWA', 'KHALTI', 'FONEPAY'))
);

CREATE TABLE platform_banners (
  settings_id text NOT NULL,
  position integer NOT NULL,
  id text NOT NULL,
  title text NOT NULL,
  subtitle text NOT NULL,
  cta_label text NOT NULL,
  cta_link text NOT NULL,
  tone text NOT NULL,
  PRIMARY KEY (settings_id, position),
  CONSTRAINT platform_banners_parent_fkey FOREIGN KEY (settings_id) REFERENCES platform_settings (id) ON DELETE CASCADE,
  CONSTRAINT platform_banners_tone_check CHECK (tone IN ('navy', 'blue', 'red'))
);

CREATE TABLE account_control (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  buyer_off text[] NOT NULL,
  seller_off text[] NOT NULL,
  recommendations_buyer boolean NOT NULL,
  recommendations_seller boolean NOT NULL,
  recommendations_buyer_sections_off text[] NOT NULL,
  recommendations_seller_sections_off text[] NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE module_rules (
  control_id text NOT NULL,
  position integer NOT NULL,
  module text NOT NULL,
  enabled boolean NOT NULL,
  blocked_roles text[] NOT NULL,
  PRIMARY KEY (control_id, position),
  CONSTRAINT module_rules_parent_fkey FOREIGN KEY (control_id) REFERENCES account_control (id) ON DELETE CASCADE,
  CONSTRAINT module_rules_module_check CHECK (module IN ('SHOPPING', 'BULK_DEALS', 'PROCUREMENT', 'CONSTRUCTION', 'SELLING', 'ADVERTISING')),
  CONSTRAINT module_rules_blocked_roles_check CHECK (blocked_roles <@ ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER', 'ORGANIZATION_ADMIN', 'PROCUREMENT_OFFICER', 'APPROVING_AUTHORITY', 'EVALUATION_COMMITTEE', 'VENDOR', 'VENDOR_STAFF', 'FINANCE_OFFICER', 'DELIVERY_STAFF', 'SUPPORT_STAFF']::text[])
);

CREATE TABLE construction_settings (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  banner_enabled boolean NOT NULL,
  banner_heading text NOT NULL,
  banner_description text NOT NULL,
  banner_button_label text NOT NULL,
  banner_button_link text NOT NULL,
  banner_secondary_label text NOT NULL,
  banner_secondary_link text NOT NULL,
  banner_desktop_image_file_id text,
  banner_mobile_image_file_id text,
  nav_enabled boolean NOT NULL,
  nav_label text NOT NULL,
  nav_position integer NOT NULL,
  quote_days integer NOT NULL,
  updated_at timestamptz,
  updated_by text,
  PRIMARY KEY (id)
);

CREATE TABLE construction_category_cards (
  settings_id text NOT NULL,
  position integer NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  description text NOT NULL,
  image_file_id text,
  need_type text NOT NULL,
  visible boolean NOT NULL,
  sort_order integer NOT NULL,
  PRIMARY KEY (settings_id, position),
  CONSTRAINT construction_category_cards_parent_fkey FOREIGN KEY (settings_id) REFERENCES construction_settings (id) ON DELETE CASCADE,
  CONSTRAINT construction_category_cards_need_type_check CHECK (need_type IN ('MATERIALS', 'HOUSE_CONSTRUCTION', 'COMMERCIAL_CONSTRUCTION', 'RENOVATION', 'ENGINEERING', 'CONTRACTOR_LABOUR', 'OTHER'))
);

CREATE TABLE construction_featured_vendors (
  settings_id text NOT NULL,
  position integer NOT NULL,
  vendor_id text NOT NULL,
  PRIMARY KEY (settings_id, position),
  CONSTRAINT construction_featured_vendors_parent_fkey FOREIGN KEY (settings_id) REFERENCES construction_settings (id) ON DELETE CASCADE
);

CREATE TABLE promo_settings (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  seller_ads_enabled boolean NOT NULL,
  max_days integer NOT NULL,
  label text NOT NULL,
  payment_required boolean NOT NULL,
  payment_instructions text NOT NULL,
  banners_imported boolean,
  starters_hidden boolean,
  PRIMARY KEY (id),
  CONSTRAINT promo_settings_label_check CHECK (label IN ('Sponsored', 'Advertisement', 'Promoted'))
);

CREATE TABLE email_settings (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  service text NOT NULL,
  host text NOT NULL,
  port integer NOT NULL,
  username text NOT NULL,
  secret text,
  hint text,
  from_email text NOT NULL,
  from_name text NOT NULL,
  updated_at timestamptz NOT NULL,
  updated_by text NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT email_settings_service_check CHECK (service IN ('SENDGRID', 'SMTP'))
);

CREATE TABLE theme_settings (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  theme text NOT NULL,
  updated_at timestamptz NOT NULL,
  updated_by text NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT theme_settings_theme_check CHECK (theme IN ('navy', 'simrik', 'rara', 'pine', 'day'))
);

CREATE TABLE feature_managers (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  updated_at timestamptz NOT NULL,
  updated_by text NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE feature_manager_users (
  list_id text NOT NULL,
  position integer NOT NULL,
  user_id text NOT NULL,
  PRIMARY KEY (list_id, position),
  CONSTRAINT feature_manager_users_parent_fkey FOREIGN KEY (list_id) REFERENCES feature_managers (id) ON DELETE CASCADE
);

CREATE TABLE commission_rules (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  scope text NOT NULL,
  vendor_id text,
  product_id text,
  type text NOT NULL,
  value numeric NOT NULL,
  effective_from timestamptz NOT NULL,
  note text,
  PRIMARY KEY (id),
  CONSTRAINT commission_rules_scope_check CHECK (scope IN ('PLATFORM', 'VENDOR', 'PRODUCT')),
  CONSTRAINT commission_rules_type_check CHECK (type IN ('PERCENT', 'FIXED_PER_ITEM'))
);

CREATE TABLE ledger_entries (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  created_by text NOT NULL,
  key text NOT NULL,
  event text NOT NULL,
  occurred_at timestamptz NOT NULL,
  memo text NOT NULL,
  order_id text,
  order_number text,
  vendor_id text,
  partner_id text,
  refund_id text,
  settlement_id text,
  remittance_id text,
  amount numeric(18,2),
  PRIMARY KEY (id),
  CONSTRAINT ledger_entries_key_key UNIQUE (key),
  CONSTRAINT ledger_entries_event_check CHECK (event IN ('ORDER_CREATED', 'PAYMENT_RECEIVED', 'COD_COLLECTED', 'COD_REMITTED', 'ORDER_DELIVERED', 'COMMISSION_EARNED', 'DELIVERY_FEE_CHARGED', 'REFUND_ISSUED', 'VENDOR_PAYOUT_APPROVED', 'VENDOR_PAYOUT_REVERSED', 'VENDOR_PAYOUT_COMPLETED', 'MANUAL_ADJUSTMENT', 'PARTNER_PAYMENT'))
);

CREATE TABLE ledger_postings (
  entry_id text NOT NULL,
  position integer NOT NULL,
  account text NOT NULL,
  amount numeric(18,2) NOT NULL,
  vendor_id text,
  partner_id text,
  PRIMARY KEY (entry_id, position),
  CONSTRAINT ledger_postings_parent_fkey FOREIGN KEY (entry_id) REFERENCES ledger_entries (id) ON DELETE CASCADE,
  CONSTRAINT ledger_postings_account_check CHECK (account IN ('CASH', 'CUSTOMER_DEPOSITS', 'COD_RECEIVABLE', 'VENDOR_PAYABLE', 'VENDOR_PAYOUT_PENDING', 'PARTNER_PAYABLE', 'COMMISSION_REVENUE', 'DELIVERY_REVENUE', 'COD_CHARGE_REVENUE', 'DELIVERY_EXPENSE', 'COUPON_EXPENSE', 'ADJUSTMENTS', 'ROUNDING'))
);

CREATE TABLE deliveries (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  order_id text NOT NULL,
  order_number text NOT NULL,
  vendor_id text NOT NULL,
  managed_by text NOT NULL,
  partner_id text,
  partner_name text,
  tracking_number text,
  status text NOT NULL,
  payment_method text NOT NULL,
  customer_charge numeric(18,2) NOT NULL,
  cod_charge numeric(18,2) NOT NULL,
  weight_kg numeric NOT NULL,
  cod_expected numeric(18,2) NOT NULL,
  cod_collected numeric(18,2) NOT NULL,
  cod_remitted numeric(18,2) NOT NULL,
  cod_partner_id text,
  charges_partner_charge numeric(18,2) NOT NULL,
  charges_cod_collection_fee numeric(18,2) NOT NULL,
  charges_pickup_fee numeric(18,2) NOT NULL,
  charges_return_fee numeric(18,2) NOT NULL,
  charges_failed_delivery_fee numeric(18,2) NOT NULL,
  charges_booked numeric(18,2) NOT NULL,
  charge_bookings integer NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT deliveries_order_id_key UNIQUE (order_id),
  CONSTRAINT deliveries_managed_by_check CHECK (managed_by IN ('SELLER', 'PLATFORM')),
  CONSTRAINT deliveries_status_check CHECK (status IN ('PENDING', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'FAILED', 'RETURNED', 'CANCELLED')),
  CONSTRAINT deliveries_payment_method_check CHECK (payment_method IN ('COD', 'BANK_TRANSFER', 'CARD', 'ESEWA', 'KHALTI', 'FONEPAY'))
);

CREATE TABLE delivery_extra_charges (
  delivery_id text NOT NULL,
  position integer NOT NULL,
  label text NOT NULL,
  amount numeric(18,2) NOT NULL,
  PRIMARY KEY (delivery_id, position),
  CONSTRAINT delivery_extra_charges_parent_fkey FOREIGN KEY (delivery_id) REFERENCES deliveries (id) ON DELETE CASCADE
);

CREATE TABLE delivery_partners (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  name text NOT NULL,
  active boolean NOT NULL,
  phone text,
  email text,
  cod_fee_percent numeric NOT NULL,
  cod_fee_min numeric(18,2) NOT NULL,
  pickup_fee numeric(18,2) NOT NULL,
  return_fee numeric(18,2) NOT NULL,
  failed_delivery_fee numeric(18,2) NOT NULL,
  note text,
  PRIMARY KEY (id)
);

CREATE TABLE delivery_rates (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  partner_id text NOT NULL,
  province text,
  district text,
  min_weight_kg numeric NOT NULL,
  max_weight_kg numeric,
  min_order_value numeric(18,2) NOT NULL,
  max_order_value numeric(18,2),
  charge numeric(18,2) NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE cod_remittances (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  ref text NOT NULL,
  partner_id text NOT NULL,
  partner_name text NOT NULL,
  reference text NOT NULL,
  received_at timestamptz NOT NULL,
  deductions numeric(18,2) NOT NULL,
  net_received numeric(18,2) NOT NULL,
  note text,
  PRIMARY KEY (id),
  CONSTRAINT cod_remittances_ref_key UNIQUE (ref)
);

CREATE TABLE cod_remittance_lines (
  cod_remittance_id text NOT NULL,
  position integer NOT NULL,
  order_id text NOT NULL,
  order_number text NOT NULL,
  amount numeric(18,2) NOT NULL,
  PRIMARY KEY (cod_remittance_id, position),
  CONSTRAINT cod_remittance_lines_parent_fkey FOREIGN KEY (cod_remittance_id) REFERENCES cod_remittances (id) ON DELETE CASCADE
);

CREATE TABLE settlements (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  ref text NOT NULL,
  vendor_id text NOT NULL,
  vendor_name text NOT NULL,
  kind text NOT NULL,
  period_start timestamptz,
  period_end timestamptz NOT NULL,
  status text NOT NULL,
  totals_previous_balance numeric(18,2) NOT NULL,
  totals_eligible_sales numeric(18,2) NOT NULL,
  totals_commission numeric(18,2) NOT NULL,
  totals_refunds numeric(18,2) NOT NULL,
  totals_deductions numeric(18,2) NOT NULL,
  totals_adjustments numeric(18,2) NOT NULL,
  totals_cod_held_by_vendor numeric(18,2) NOT NULL,
  totals_net numeric(18,2) NOT NULL,
  minimum_payout numeric(18,2) NOT NULL,
  hold_reason text,
  payout_account_method text,
  payout_account_account text,
  payout_method text,
  payout_reference text,
  payout_initiated_at timestamptz,
  payout_paid_at timestamptz,
  payout_verified_by text,
  payout_note text,
  generated_by text NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT settlements_ref_key UNIQUE (ref),
  CONSTRAINT settlements_kind_check CHECK (kind IN ('WEEKLY', 'MONTHLY', 'MANUAL')),
  CONSTRAINT settlements_status_check CHECK (status IN ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'PROCESSING', 'PAID', 'ON_HOLD', 'REJECTED')),
  CONSTRAINT settlements_payout_account_method_check CHECK (payout_account_method IN ('BANK_TRANSFER', 'ESEWA', 'KHALTI', 'OTHER')),
  CONSTRAINT settlements_payout_method_check CHECK (payout_method IN ('BANK_TRANSFER', 'ESEWA', 'KHALTI', 'OTHER')),
  CONSTRAINT settlements_payout_account_complete CHECK (num_nonnulls(payout_account_method, payout_account_account) IN (0, 2))
);

CREATE TABLE settlement_lines (
  settlement_id text NOT NULL,
  position integer NOT NULL,
  entry_id text NOT NULL,
  event text NOT NULL,
  kind text NOT NULL,
  occurred_at timestamptz NOT NULL,
  order_id text,
  order_number text,
  description text NOT NULL,
  commission_rate text,
  amount numeric(18,2) NOT NULL,
  carried_over boolean NOT NULL,
  PRIMARY KEY (settlement_id, position),
  CONSTRAINT settlement_lines_parent_fkey FOREIGN KEY (settlement_id) REFERENCES settlements (id) ON DELETE CASCADE,
  CONSTRAINT settlement_lines_event_check CHECK (event IN ('ORDER_CREATED', 'PAYMENT_RECEIVED', 'COD_COLLECTED', 'COD_REMITTED', 'ORDER_DELIVERED', 'COMMISSION_EARNED', 'DELIVERY_FEE_CHARGED', 'REFUND_ISSUED', 'VENDOR_PAYOUT_APPROVED', 'VENDOR_PAYOUT_REVERSED', 'VENDOR_PAYOUT_COMPLETED', 'MANUAL_ADJUSTMENT', 'PARTNER_PAYMENT')),
  CONSTRAINT settlement_lines_kind_check CHECK (kind IN ('SALE', 'COMMISSION', 'REFUND', 'COD_HELD', 'ADJUSTMENT', 'DEDUCTION'))
);

CREATE TABLE settlement_history (
  settlement_id text NOT NULL,
  position integer NOT NULL,
  status text NOT NULL,
  at timestamptz NOT NULL,
  by text NOT NULL,
  note text,
  PRIMARY KEY (settlement_id, position),
  CONSTRAINT settlement_history_parent_fkey FOREIGN KEY (settlement_id) REFERENCES settlements (id) ON DELETE CASCADE,
  CONSTRAINT settlement_history_status_check CHECK (status IN ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'PROCESSING', 'PAID', 'ON_HOLD', 'REJECTED'))
);

CREATE TABLE vendor_finance (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  vendor_id text NOT NULL,
  schedule text,
  minimum_payout numeric(18,2),
  hold boolean NOT NULL,
  hold_reason text,
  payout_method text,
  payout_account text,
  payout_account_verified boolean NOT NULL,
  payout_account_verified_by text,
  PRIMARY KEY (id),
  CONSTRAINT vendor_finance_vendor_id_key UNIQUE (vendor_id),
  CONSTRAINT vendor_finance_schedule_check CHECK (schedule IN ('WEEKLY', 'MONTHLY', 'MANUAL')),
  CONSTRAINT vendor_finance_payout_method_check CHECK (payout_method IN ('BANK_TRANSFER', 'ESEWA', 'KHALTI', 'OTHER'))
);

CREATE TABLE customer_invoices (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  invoice_number text NOT NULL,
  checkout_id text NOT NULL,
  user_id text NOT NULL,
  issued_at timestamptz NOT NULL,
  stage text NOT NULL,
  title text NOT NULL,
  company_name text NOT NULL,
  company_address text NOT NULL,
  company_pan_vat text NOT NULL,
  company_phone text NOT NULL,
  company_email text NOT NULL,
  company_logo_file_id text,
  company_footer text NOT NULL,
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  customer_email text,
  customer_address text NOT NULL,
  payment_method text NOT NULL,
  totals_subtotal numeric(18,2) NOT NULL,
  totals_product_discount numeric(18,2) NOT NULL,
  totals_coupon_discount numeric(18,2) NOT NULL,
  totals_tax numeric(18,2) NOT NULL,
  totals_delivery numeric(18,2) NOT NULL,
  totals_cod_charge numeric(18,2) NOT NULL,
  totals_total numeric(18,2) NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT customer_invoices_invoice_number_key UNIQUE (invoice_number),
  CONSTRAINT customer_invoices_stage_check CHECK (stage IN ('CONFIRMED', 'DELIVERED')),
  CONSTRAINT customer_invoices_payment_method_check CHECK (payment_method IN ('COD', 'BANK_TRANSFER', 'CARD', 'ESEWA', 'KHALTI', 'FONEPAY'))
);

CREATE TABLE customer_invoice_orders (
  customer_invoice_id text NOT NULL,
  position integer NOT NULL,
  order_id text NOT NULL,
  PRIMARY KEY (customer_invoice_id, position),
  CONSTRAINT customer_invoice_orders_parent_fkey FOREIGN KEY (customer_invoice_id) REFERENCES customer_invoices (id) ON DELETE CASCADE
);

CREATE TABLE customer_invoice_sellers (
  customer_invoice_id text NOT NULL,
  position integer NOT NULL,
  vendor_id text NOT NULL,
  seller_name text NOT NULL,
  seller_pan text,
  seller_address text,
  order_id text NOT NULL,
  order_number text NOT NULL,
  subtotal numeric(18,2) NOT NULL,
  product_discount numeric(18,2) NOT NULL,
  coupon_discount numeric(18,2) NOT NULL,
  tax numeric(18,2) NOT NULL,
  delivery numeric(18,2) NOT NULL,
  cod_charge numeric(18,2) NOT NULL,
  total numeric(18,2) NOT NULL,
  PRIMARY KEY (customer_invoice_id, position),
  CONSTRAINT customer_invoice_sellers_parent_fkey FOREIGN KEY (customer_invoice_id) REFERENCES customer_invoices (id) ON DELETE CASCADE
);

CREATE TABLE customer_invoice_lines (
  customer_invoice_id text NOT NULL,
  seller_position integer NOT NULL,
  position integer NOT NULL,
  name text NOT NULL,
  sku text NOT NULL,
  quantity integer NOT NULL,
  unit_price numeric(18,2) NOT NULL,
  subtotal numeric(18,2) NOT NULL,
  product_discount numeric(18,2) NOT NULL,
  coupon_discount numeric(18,2) NOT NULL,
  tax_percent numeric NOT NULL,
  tax numeric(18,2) NOT NULL,
  line_total numeric(18,2) NOT NULL,
  PRIMARY KEY (customer_invoice_id, seller_position, position),
  CONSTRAINT customer_invoice_lines_parent_fkey FOREIGN KEY (customer_invoice_id, seller_position) REFERENCES customer_invoice_sellers (customer_invoice_id, position) ON DELETE CASCADE
);

CREATE TABLE feature_flags (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz,
  updated_at timestamptz,
  enabled boolean NOT NULL,
  visibility text NOT NULL,
  roles text[] NOT NULL,
  activate_at timestamptz,
  deactivate_at timestamptz,
  config jsonb NOT NULL,
  updated_by text,
  reason text,
  PRIMARY KEY (id),
  CONSTRAINT feature_flags_visibility_check CHECK (visibility IN ('EVERYONE', 'SIGNED_IN', 'APPROVED_VENDORS', 'SELECTED_ROLES', 'HIDDEN_FROM_NAV', 'UNAVAILABLE')),
  CONSTRAINT feature_flags_roles_check CHECK (roles <@ ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER', 'MATERIAL_SUPPLIER', 'ENGINEERING_PROFESSIONAL', 'ENGINEERING_COMPANY', 'ARCHITECT', 'GENERAL_CONTRACTOR', 'CONSTRUCTION_COMPANY', 'SUBCONTRACTOR', 'LABOUR_TEAM']::text[])
);

CREATE TABLE construction_profiles (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  vendor_id text NOT NULL,
  kinds text[] NOT NULL,
  services text[],
  entity text NOT NULL,
  headline text NOT NULL,
  disciplines text[] NOT NULL,
  contractor_categories text[] NOT NULL,
  designation text,
  experience_years numeric NOT NULL,
  team_size integer NOT NULL,
  equipment text[] NOT NULL,
  capacity_npr numeric(18,2),
  service_districts text[] NOT NULL,
  office_district text,
  expected_fee_amount numeric(18,2),
  expected_fee_basis text,
  cv_file_id text,
  verification text NOT NULL,
  verified_at timestamptz,
  verified_by text,
  verification_note text,
  listed boolean NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT construction_profiles_vendor_id_key UNIQUE (vendor_id),
  CONSTRAINT construction_profiles_kinds_check CHECK (kinds <@ ARRAY['MATERIAL_SUPPLIER', 'ENGINEERING_PROFESSIONAL', 'ENGINEERING_COMPANY', 'ARCHITECT', 'GENERAL_CONTRACTOR', 'CONSTRUCTION_COMPANY', 'SUBCONTRACTOR', 'LABOUR_TEAM']::text[]),
  CONSTRAINT construction_profiles_services_check CHECK (services <@ ARRAY['MATERIALS', 'PROJECTS', 'RENOVATION', 'ENGINEERING', 'CONTRACTOR']::text[]),
  CONSTRAINT construction_profiles_entity_check CHECK (entity IN ('INDIVIDUAL', 'COMPANY')),
  CONSTRAINT construction_profiles_disciplines_check CHECK (disciplines <@ ARRAY['CIVIL_ENGINEER', 'STRUCTURAL_ENGINEER', 'ELECTRICAL_ENGINEER', 'MECHANICAL_ENGINEER', 'SITE_ENGINEER', 'PROJECT_ENGINEER', 'QUANTITY_SURVEYOR', 'ARCHITECT', 'INTERIOR_DESIGNER', 'LANDSCAPE_DESIGNER', 'OTHER_PROFESSIONAL']::text[]),
  CONSTRAINT construction_profiles_contractor_categories_check CHECK (contractor_categories <@ ARRAY['GENERAL', 'RESIDENTIAL', 'COMMERCIAL', 'CIVIL', 'TURNKEY', 'RENOVATION', 'LABOUR', 'INFRASTRUCTURE', 'ELECTRICAL', 'PLUMBING', 'ROOFING', 'SPECIALIST']::text[]),
  CONSTRAINT construction_profiles_expected_fee_basis_check CHECK (expected_fee_basis IN ('PER_HOUR', 'PER_DAY', 'PER_SQFT', 'PER_PROJECT', 'PERCENT_OF_COST')),
  CONSTRAINT construction_profiles_verification_check CHECK (verification IN ('NOT_SUBMITTED', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED')),
  CONSTRAINT construction_profiles_expected_fee_complete CHECK (num_nonnulls(expected_fee_amount, expected_fee_basis) IN (0, 2))
);

CREATE TABLE engagements (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  reference text NOT NULL,
  requirement_id text NOT NULL,
  bid_id text NOT NULL,
  vendor_id text NOT NULL,
  customer_user_id text NOT NULL,
  status text NOT NULL,
  confirmed_price numeric(18,2),
  agreement_id text,
  customer_acceptance_id text,
  vendor_acceptance_id text,
  revealed_at timestamptz,
  project_id text,
  PRIMARY KEY (id),
  CONSTRAINT engagements_status_check CHECK (status IN ('SELECTED', 'VENDOR_CONFIRMED', 'VENDOR_DECLINED', 'AGREEMENT_ISSUED', 'CONTACTS_REVEALED', 'PROJECT_ACTIVE', 'CANCELLED'))
);

CREATE TABLE engagement_history (
  engagement_id text NOT NULL,
  position integer NOT NULL,
  status text NOT NULL,
  at timestamptz NOT NULL,
  by text NOT NULL,
  note text,
  PRIMARY KEY (engagement_id, position),
  CONSTRAINT engagement_history_parent_fkey FOREIGN KEY (engagement_id) REFERENCES engagements (id) ON DELETE CASCADE,
  CONSTRAINT engagement_history_status_check CHECK (status IN ('SELECTED', 'VENDOR_CONFIRMED', 'VENDOR_DECLINED', 'AGREEMENT_ISSUED', 'CONTACTS_REVEALED', 'PROJECT_ACTIVE', 'CANCELLED'))
);

CREATE TABLE construction_projects (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  reference text NOT NULL,
  engagement_id text NOT NULL,
  requirement_id text NOT NULL,
  customer_user_id text NOT NULL,
  vendor_id text NOT NULL,
  title text NOT NULL,
  contract_value numeric(18,2) NOT NULL,
  stage text NOT NULL,
  status text NOT NULL,
  started_at timestamptz NOT NULL,
  completed_at timestamptz,
  completion_certificate_file_id text,
  PRIMARY KEY (id),
  CONSTRAINT construction_projects_stage_check CHECK (stage IN ('AGREEMENT_CONFIRMED', 'ADVANCE_REQUESTED', 'ADVANCE_RECEIVED', 'SITE_PREPARATION', 'FOUNDATION', 'STRUCTURAL_WORK', 'BRICKWORK', 'ROOFING', 'ELECTRICAL_PLUMBING', 'PLASTERING', 'FLOORING', 'PAINTING', 'FINISHING', 'INSPECTION', 'FINAL_HANDOVER')),
  CONSTRAINT construction_projects_status_check CHECK (status IN ('ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED', 'DISPUTED'))
);

CREATE TABLE construction_invoices (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  number text NOT NULL,
  type text NOT NULL,
  project_id text,
  engagement_id text,
  milestone_id text,
  change_order_id text,
  vendor_id text NOT NULL,
  customer_user_id text NOT NULL,
  subtotal numeric(18,2) NOT NULL,
  discount numeric(18,2) NOT NULL,
  tax numeric(18,2) NOT NULL,
  total numeric(18,2) NOT NULL,
  advance_applied numeric(18,2) NOT NULL,
  balance_due numeric(18,2) NOT NULL,
  status text NOT NULL,
  issued_at timestamptz,
  supersedes text,
  PRIMARY KEY (id),
  CONSTRAINT construction_invoices_type_check CHECK (type IN ('CUSTOMER_QUOTATION', 'FINAL_QUOTATION', 'MATERIAL', 'LABOUR', 'PROJECT', 'MILESTONE', 'ADDITIONAL_WORK', 'PLATFORM_COMMISSION')),
  CONSTRAINT construction_invoices_status_check CHECK (status IN ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'))
);

CREATE TABLE construction_invoice_lines (
  invoice_id text NOT NULL,
  position integer NOT NULL,
  description text NOT NULL,
  kind text NOT NULL,
  quantity numeric NOT NULL,
  unit text NOT NULL,
  unit_price numeric(18,2) NOT NULL,
  discount numeric(18,2) NOT NULL,
  tax_percent numeric NOT NULL,
  commission_rule_id text,
  commission_scope text,
  commission_type text,
  commission_value numeric,
  commission_base numeric(18,2),
  commission_amount numeric(18,2),
  commission_waived_reason text,
  PRIMARY KEY (invoice_id, position),
  CONSTRAINT construction_invoice_lines_parent_fkey FOREIGN KEY (invoice_id) REFERENCES construction_invoices (id) ON DELETE CASCADE,
  CONSTRAINT construction_invoice_lines_kind_check CHECK (kind IN ('MATERIAL', 'LABOUR', 'EQUIPMENT', 'PROFESSIONAL_FEE', 'TRANSPORT', 'DELIVERY', 'OTHER')),
  CONSTRAINT construction_invoice_lines_commission_scope_check CHECK (commission_scope IN ('DEFAULT', 'VENDOR', 'KIND', 'CATEGORY', 'MATERIAL_BIDDING', 'ADDITIONAL_WORK')),
  CONSTRAINT construction_invoice_lines_commission_type_check CHECK (commission_type IN ('PERCENT', 'FIXED')),
  CONSTRAINT construction_invoice_lines_commission_complete CHECK (num_nonnulls(commission_rule_id, commission_scope, commission_type, commission_value, commission_base, commission_amount) IN (0, 6))
);

CREATE TABLE construction_requirements (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  ref text NOT NULL,
  customer_user_id text NOT NULL,
  need_type text NOT NULL,
  title text NOT NULL,
  category text NOT NULL,
  description text NOT NULL,
  quantity numeric,
  unit text,
  budget numeric(18,2),
  required_date date,
  location_province text NOT NULL,
  location_district text NOT NULL,
  location_municipality text NOT NULL,
  location_ward integer,
  needs_delivery boolean NOT NULL,
  quote_deadline timestamptz,
  status text NOT NULL,
  status_before_suspension text,
  quote_count integer NOT NULL,
  accepted_quote_id text,
  awarded_vendor_id text,
  closed_reason text,
  PRIMARY KEY (id),
  CONSTRAINT construction_requirements_ref_key UNIQUE (ref),
  CONSTRAINT construction_requirements_need_type_check CHECK (need_type IN ('MATERIALS', 'HOUSE_CONSTRUCTION', 'COMMERCIAL_CONSTRUCTION', 'RENOVATION', 'ENGINEERING', 'CONTRACTOR_LABOUR', 'OTHER')),
  CONSTRAINT construction_requirements_status_check CHECK (status IN ('OPEN', 'VENDOR_CONFIRMING', 'AWARDED', 'COMPLETED', 'CLOSED', 'CANCELLED', 'SUSPENDED')),
  CONSTRAINT construction_requirements_status_before_suspension_check CHECK (status_before_suspension IN ('OPEN', 'VENDOR_CONFIRMING', 'AWARDED', 'COMPLETED', 'CLOSED', 'CANCELLED', 'SUSPENDED'))
);

CREATE TABLE construction_requirement_files (
  requirement_id text NOT NULL,
  position integer NOT NULL,
  file_id text NOT NULL,
  PRIMARY KEY (requirement_id, position),
  CONSTRAINT construction_requirement_files_parent_fkey FOREIGN KEY (requirement_id) REFERENCES construction_requirements (id) ON DELETE CASCADE
);

CREATE TABLE construction_requirement_reports (
  requirement_id text NOT NULL,
  position integer NOT NULL,
  by text NOT NULL,
  role text NOT NULL,
  reason text NOT NULL,
  at timestamptz NOT NULL,
  resolved boolean,
  PRIMARY KEY (requirement_id, position),
  CONSTRAINT construction_requirement_reports_parent_fkey FOREIGN KEY (requirement_id) REFERENCES construction_requirements (id) ON DELETE CASCADE,
  CONSTRAINT construction_requirement_reports_role_check CHECK (role IN ('CUSTOMER', 'VENDOR'))
);

CREATE TABLE construction_private (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  requirement_id text NOT NULL,
  customer_user_id text NOT NULL,
  contact_name text NOT NULL,
  phone text NOT NULL,
  email text,
  preferred_contact text NOT NULL,
  site_address text,
  delivery_address text,
  PRIMARY KEY (id),
  CONSTRAINT construction_private_requirement_id_key UNIQUE (requirement_id),
  CONSTRAINT construction_private_preferred_contact_check CHECK (preferred_contact IN ('PHONE', 'WHATSAPP', 'VIBER', 'EMAIL'))
);

CREATE TABLE construction_quotes (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  requirement_id text NOT NULL,
  vendor_id text NOT NULL,
  submitted_by text NOT NULL,
  offering text NOT NULL,
  unit_price numeric(18,2) NOT NULL,
  quantity numeric NOT NULL,
  unit text NOT NULL,
  delivery_charge numeric(18,2) NOT NULL,
  labour_charge numeric(18,2) NOT NULL,
  additional_costs numeric(18,2) NOT NULL,
  completion_time text NOT NULL,
  conditions text NOT NULL,
  valid_until timestamptz NOT NULL,
  file_id text,
  total numeric(18,2) NOT NULL,
  status text NOT NULL,
  selected_at timestamptz,
  confirmed_at timestamptz,
  declined_reason text,
  rejected_reason text,
  withdrawn_at timestamptz,
  PRIMARY KEY (id),
  CONSTRAINT construction_quotes_status_check CHECK (status IN ('SUBMITTED', 'WITHDRAWN', 'REJECTED', 'SELECTED', 'CONFIRMED', 'DECLINED', 'NOT_SELECTED')),
  CONSTRAINT construction_quotes_requirement_id_vendor_id_key UNIQUE (requirement_id, vendor_id)
);

CREATE TABLE construction_quote_revisions (
  quote_id text NOT NULL,
  position integer NOT NULL,
  offering text NOT NULL,
  unit_price numeric(18,2) NOT NULL,
  quantity numeric NOT NULL,
  unit text NOT NULL,
  delivery_charge numeric(18,2) NOT NULL,
  labour_charge numeric(18,2) NOT NULL,
  additional_costs numeric(18,2) NOT NULL,
  completion_time text NOT NULL,
  conditions text NOT NULL,
  valid_until timestamptz NOT NULL,
  file_id text,
  total numeric(18,2) NOT NULL,
  revised_at timestamptz NOT NULL,
  PRIMARY KEY (quote_id, position),
  CONSTRAINT construction_quote_revisions_parent_fkey FOREIGN KEY (quote_id) REFERENCES construction_quotes (id) ON DELETE CASCADE
);

CREATE TABLE construction_messages (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  requirement_id text NOT NULL,
  vendor_id text NOT NULL,
  from_user_id text NOT NULL,
  from_role text NOT NULL,
  body text NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT construction_messages_from_role_check CHECK (from_role IN ('CUSTOMER', 'VENDOR'))
);

CREATE TABLE construction_awards (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  requirement_id text NOT NULL,
  quote_id text NOT NULL,
  vendor_id text NOT NULL,
  customer_user_id text NOT NULL,
  status text NOT NULL,
  terms_hash text NOT NULL,
  customer_accepted_at timestamptz NOT NULL,
  customer_ip text,
  vendor_confirmed_at timestamptz,
  vendor_confirmed_by text,
  vendor_ip text,
  contact_revealed_at timestamptz,
  PRIMARY KEY (id),
  CONSTRAINT construction_awards_status_check CHECK (status IN ('SELECTED', 'CONFIRMED', 'DECLINED', 'CANCELLED'))
);

CREATE TABLE home_banners (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  title text NOT NULL,
  subtitle text NOT NULL,
  desktop_image_file_id text,
  mobile_image_file_id text,
  enabled boolean NOT NULL,
  start_at timestamptz,
  end_at timestamptz,
  link_url text NOT NULL,
  design_background text NOT NULL,
  design_text_align text NOT NULL,
  design_image_position text NOT NULL,
  design_focal text NOT NULL,
  design_button_text text NOT NULL,
  design_button_style text NOT NULL,
  sort_order integer NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT home_banners_design_text_align_check CHECK (design_text_align IN ('LEFT', 'CENTER', 'RIGHT')),
  CONSTRAINT home_banners_design_image_position_check CHECK (design_image_position IN ('BACKGROUND', 'LEFT', 'RIGHT', 'TOP')),
  CONSTRAINT home_banners_design_focal_check CHECK (design_focal IN ('CENTER', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT')),
  CONSTRAINT home_banners_design_button_style_check CHECK (design_button_style IN ('RED', 'BLUE', 'LIGHT', 'OUTLINE'))
);

CREATE TABLE home_layouts (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  version integer NOT NULL,
  updated_at timestamptz NOT NULL,
  updated_by text NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE home_sections (
  layout_id text NOT NULL,
  position integer NOT NULL,
  id text NOT NULL,
  type text NOT NULL,
  enabled boolean NOT NULL,
  title text NOT NULL,
  subtitle text NOT NULL,
  background text NOT NULL,
  image_file_id text,
  columns integer NOT NULL,
  item_limit integer NOT NULL,
  layout text NOT NULL,
  width text NOT NULL,
  text_align text NOT NULL,
  template text,
  category_id text,
  hide_products boolean NOT NULL,
  hide_vendors boolean NOT NULL,
  link_label text NOT NULL,
  link_url text NOT NULL,
  PRIMARY KEY (layout_id, position),
  CONSTRAINT home_sections_parent_fkey FOREIGN KEY (layout_id) REFERENCES home_layouts (id) ON DELETE CASCADE,
  CONSTRAINT home_sections_type_check CHECK (type IN ('HERO_BANNERS', 'SPONSORED_COMPANIES', 'FEATURED_SUPPLIERS', 'FEATURED_PRODUCTS', 'SPONSORED_PRODUCTS', 'CATEGORY_GRID', 'PROMO_CARDS', 'AD_BANNERS', 'CONSTRUCTION_MATERIALS', 'ELECTRONICS', 'NEW_ARRIVALS', 'BEST_SELLERS', 'SPECIAL_OFFERS', 'CUSTOM_CONTENT', 'BRANDS', 'TRUST_STRIP', 'PROCUREMENT_CTA', 'RECENTLY_VIEWED')),
  CONSTRAINT home_sections_layout_check CHECK (layout IN ('GRID', 'CAROUSEL', 'IMAGE_LEFT', 'IMAGE_RIGHT', 'TEXT')),
  CONSTRAINT home_sections_width_check CHECK (width IN ('FULL', 'HALF')),
  CONSTRAINT home_sections_text_align_check CHECK (text_align IN ('LEFT', 'CENTER', 'RIGHT')),
  CONSTRAINT home_sections_template_check CHECK (template IN ('HERO_FULL', 'HALF_CARDS', 'THREE_COLUMN', 'SIDEBAR', 'CATEGORY_BANNER'))
);

CREATE TABLE home_section_products (
  layout_id text NOT NULL,
  section_position integer NOT NULL,
  position integer NOT NULL,
  product_id text NOT NULL,
  PRIMARY KEY (layout_id, section_position, position),
  CONSTRAINT home_section_products_parent_fkey FOREIGN KEY (layout_id, section_position) REFERENCES home_sections (layout_id, position) ON DELETE CASCADE
);

CREATE TABLE home_section_vendors (
  layout_id text NOT NULL,
  section_position integer NOT NULL,
  position integer NOT NULL,
  vendor_id text NOT NULL,
  PRIMARY KEY (layout_id, section_position, position),
  CONSTRAINT home_section_vendors_parent_fkey FOREIGN KEY (layout_id, section_position) REFERENCES home_sections (layout_id, position) ON DELETE CASCADE
);

CREATE TABLE home_section_cards (
  layout_id text NOT NULL,
  section_position integer NOT NULL,
  position integer NOT NULL,
  id text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  image_file_id text,
  link_url text NOT NULL,
  button_text text NOT NULL,
  background text NOT NULL,
  PRIMARY KEY (layout_id, section_position, position),
  CONSTRAINT home_section_cards_parent_fkey FOREIGN KEY (layout_id, section_position) REFERENCES home_sections (layout_id, position) ON DELETE CASCADE
);

CREATE TABLE promotions (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  type text NOT NULL,
  advertiser_name text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  logo_file_id text,
  image_file_id text,
  mobile_image_file_id text,
  link_url text NOT NULL,
  contact_name text NOT NULL,
  contact_phone text NOT NULL,
  contact_email text NOT NULL,
  company_location text NOT NULL,
  company_category text NOT NULL,
  vendor_id text,
  product_id text,
  placements text[] NOT NULL,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  budget numeric(18,2),
  priority integer NOT NULL,
  design_background text NOT NULL,
  design_text_align text NOT NULL,
  design_image_position text NOT NULL,
  design_focal text NOT NULL,
  design_button_text text NOT NULL,
  design_button_style text NOT NULL,
  source text NOT NULL,
  owner_vendor_id text,
  state text NOT NULL,
  review_note text NOT NULL,
  reviewed_by text NOT NULL,
  reviewed_at timestamptz,
  submitted_at timestamptz,
  paused_by text,
  payment_status text NOT NULL,
  payment_amount numeric(18,2) NOT NULL,
  payment_reference text NOT NULL,
  payment_recorded_by text NOT NULL,
  payment_recorded_at timestamptz,
  archived_at timestamptz,
  PRIMARY KEY (id),
  CONSTRAINT promotions_type_check CHECK (type IN ('BANNER', 'COMPANY', 'SUPPLIER', 'PRODUCT')),
  CONSTRAINT promotions_placements_check CHECK (placements <@ ARRAY['HOME_HERO', 'HOME_PROMO', 'HOME_COMPANIES', 'HOME_PRODUCTS', 'HOME_SUPPLIERS', 'HOME_SIDEBAR', 'SHOP_BANNER', 'SHOP_CATEGORY', 'LISTING', 'PRODUCT_DETAIL', 'PROCUREMENT', 'FOOTER']::text[]),
  CONSTRAINT promotions_design_text_align_check CHECK (design_text_align IN ('LEFT', 'CENTER', 'RIGHT')),
  CONSTRAINT promotions_design_image_position_check CHECK (design_image_position IN ('BACKGROUND', 'LEFT', 'RIGHT', 'TOP')),
  CONSTRAINT promotions_design_focal_check CHECK (design_focal IN ('CENTER', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT')),
  CONSTRAINT promotions_design_button_style_check CHECK (design_button_style IN ('RED', 'BLUE', 'LIGHT', 'OUTLINE')),
  CONSTRAINT promotions_source_check CHECK (source IN ('ADMIN', 'SELLER')),
  CONSTRAINT promotions_state_check CHECK (state IN ('DRAFT', 'PENDING', 'APPROVED', 'PAUSED', 'REJECTED')),
  CONSTRAINT promotions_paused_by_check CHECK (paused_by IN ('ADMIN', 'SELLER')),
  CONSTRAINT promotions_payment_status_check CHECK (payment_status IN ('NOT_REQUIRED', 'UNPAID', 'PAID'))
);

CREATE TABLE promotion_categories (
  promotion_id text NOT NULL,
  position integer NOT NULL,
  category_id text NOT NULL,
  PRIMARY KEY (promotion_id, position),
  CONSTRAINT promotion_categories_parent_fkey FOREIGN KEY (promotion_id) REFERENCES promotions (id) ON DELETE CASCADE
);

CREATE TABLE promo_placements (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  enabled boolean NOT NULL,
  max_ads integer NOT NULL,
  template text NOT NULL,
  seller_allowed boolean NOT NULL,
  daily_rate numeric(18,2) NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT promo_placements_template_check CHECK (template IN ('HERO_FULL', 'HALF_CARDS', 'THREE_COLUMN', 'SIDEBAR', 'CATEGORY_BANNER'))
);

CREATE TABLE promo_stats (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  promo_id text NOT NULL,
  placement text NOT NULL,
  day date NOT NULL,
  impressions integer NOT NULL,
  clicks integer NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT promo_stats_placement_check CHECK (placement IN ('HOME_HERO', 'HOME_PROMO', 'HOME_COMPANIES', 'HOME_PRODUCTS', 'HOME_SUPPLIERS', 'HOME_SIDEBAR', 'SHOP_BANNER', 'SHOP_CATEGORY', 'LISTING', 'PRODUCT_DETAIL', 'PROCUREMENT', 'FOOTER')),
  CONSTRAINT promo_stats_promo_id_placement_day_key UNIQUE (promo_id, placement, day)
);

CREATE TABLE promo_seen (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  day date NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE user_preferences (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  last_dashboard text,
  personalization boolean NOT NULL,
  use_location boolean NOT NULL,
  district text,
  price_min numeric(18,2),
  price_max numeric(18,2),
  PRIMARY KEY (id),
  CONSTRAINT user_preferences_last_dashboard_check CHECK (last_dashboard IN ('buyer', 'seller'))
);

CREATE TABLE user_favourite_categories (
  user_id text NOT NULL,
  position integer NOT NULL,
  category_id text NOT NULL,
  PRIMARY KEY (user_id, position),
  CONSTRAINT user_favourite_categories_parent_fkey FOREIGN KEY (user_id) REFERENCES user_preferences (id) ON DELETE CASCADE
);

CREATE TABLE user_hidden_categories (
  user_id text NOT NULL,
  position integer NOT NULL,
  category_id text NOT NULL,
  PRIMARY KEY (user_id, position),
  CONSTRAINT user_hidden_categories_parent_fkey FOREIGN KEY (user_id) REFERENCES user_preferences (id) ON DELETE CASCADE
);

CREATE TABLE user_activity (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  PRIMARY KEY (id)
);

CREATE TABLE user_product_views (
  user_id text NOT NULL,
  position integer NOT NULL,
  product_id text NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (user_id, position),
  CONSTRAINT user_product_views_parent_fkey FOREIGN KEY (user_id) REFERENCES user_activity (id) ON DELETE CASCADE
);

CREATE TABLE user_searches (
  user_id text NOT NULL,
  position integer NOT NULL,
  q text NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (user_id, position),
  CONSTRAINT user_searches_parent_fkey FOREIGN KEY (user_id) REFERENCES user_activity (id) ON DELETE CASCADE
);

CREATE TABLE demand_stats (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  day date NOT NULL,
  kind text NOT NULL,
  key text NOT NULL,
  category_id text,
  district text,
  count integer NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT demand_stats_kind_check CHECK (kind IN ('VIEW', 'SEARCH'))
);

CREATE TABLE bulk_offers (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  sample boolean,
  ref text NOT NULL,
  product_id text NOT NULL,
  product_name text NOT NULL,
  unit text NOT NULL,
  vendor_id text NOT NULL,
  buyer_user_id text NOT NULL,
  buyer_name text NOT NULL,
  quantity integer NOT NULL,
  unit_price numeric(18,2) NOT NULL,
  status text NOT NULL,
  expires_at timestamptz NOT NULL,
  order_id text,
  PRIMARY KEY (id),
  CONSTRAINT bulk_offers_ref_key UNIQUE (ref),
  CONSTRAINT bulk_offers_status_check CHECK (status IN ('PENDING', 'COUNTERED', 'ACCEPTED', 'ORDERED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'))
);

CREATE TABLE bulk_offer_history (
  bulk_offer_id text NOT NULL,
  position integer NOT NULL,
  by text NOT NULL,
  action text NOT NULL,
  unit_price numeric(18,2) NOT NULL,
  quantity integer NOT NULL,
  note text,
  at timestamptz NOT NULL,
  PRIMARY KEY (bulk_offer_id, position),
  CONSTRAINT bulk_offer_history_parent_fkey FOREIGN KEY (bulk_offer_id) REFERENCES bulk_offers (id) ON DELETE CASCADE,
  CONSTRAINT bulk_offer_history_by_check CHECK (by IN ('BUYER', 'SELLER')),
  CONSTRAINT bulk_offer_history_action_check CHECK (action IN ('OFFER', 'COUNTER', 'ACCEPT', 'REJECT', 'WITHDRAW'))
);

CREATE TABLE error_logs (
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  day date NOT NULL,
  method text NOT NULL,
  route text NOT NULL,
  status integer NOT NULL,
  message text NOT NULL,
  count integer NOT NULL,
  first_at timestamptz NOT NULL,
  last_at timestamptz NOT NULL,
  path text,
  user_id text,
  stack text,
  PRIMARY KEY (id)
);

ALTER TABLE users ADD CONSTRAINT users_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE users ADD CONSTRAINT users_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE user_wishlist ADD CONSTRAINT user_wishlist_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE organization_documents ADD CONSTRAINT organization_documents_file_id_fkey FOREIGN KEY (file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE organization_members ADD CONSTRAINT organization_members_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE organization_members ADD CONSTRAINT organization_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE vendors ADD CONSTRAINT vendors_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE vendors ADD CONSTRAINT vendors_logo_file_id_fkey FOREIGN KEY (logo_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE vendor_categories ADD CONSTRAINT vendor_categories_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE vendor_documents ADD CONSTRAINT vendor_documents_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE vendor_documents ADD CONSTRAINT vendor_documents_file_id_fkey FOREIGN KEY (file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE categories ADD CONSTRAINT categories_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES categories (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE categories ADD CONSTRAINT categories_image_file_id_fkey FOREIGN KEY (image_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE products ADD CONSTRAINT products_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE products ADD CONSTRAINT products_brand_id_fkey FOREIGN KEY (brand_id) REFERENCES brands (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE products ADD CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE reviews ADD CONSTRAINT reviews_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE reviews ADD CONSTRAINT reviews_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE carts ADD CONSTRAINT carts_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE cart_items ADD CONSTRAINT cart_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE cart_items ADD CONSTRAINT cart_items_bulk_offer_id_fkey FOREIGN KEY (bulk_offer_id) REFERENCES bulk_offers (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE orders ADD CONSTRAINT orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE orders ADD CONSTRAINT orders_coupon_id_fkey FOREIGN KEY (coupon_id) REFERENCES coupons (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT order_items_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT order_items_commission_rule_id_fkey FOREIGN KEY (commission_rule_id) REFERENCES commission_rules (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT order_items_bulk_offer_id_fkey FOREIGN KEY (bulk_offer_id) REFERENCES bulk_offers (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_vendors ADD CONSTRAINT order_vendors_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE payments ADD CONSTRAINT payments_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE payments ADD CONSTRAINT payments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES invoices (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE payment_orders ADD CONSTRAINT payment_orders_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE refunds ADD CONSTRAINT refunds_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE refunds ADD CONSTRAINT refunds_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirements ADD CONSTRAINT requirements_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirements ADD CONSTRAINT requirements_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirements ADD CONSTRAINT requirements_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirements ADD CONSTRAINT requirements_subcategory_id_fkey FOREIGN KEY (subcategory_id) REFERENCES categories (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirements ADD CONSTRAINT requirements_awarded_bid_id_fkey FOREIGN KEY (awarded_bid_id) REFERENCES bids (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirements ADD CONSTRAINT requirements_awarded_vendor_id_fkey FOREIGN KEY (awarded_vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirements ADD CONSTRAINT requirements_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirement_attachments ADD CONSTRAINT requirement_attachments_file_id_fkey FOREIGN KEY (file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirement_invited_vendors ADD CONSTRAINT requirement_invited_vendors_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirement_invitations ADD CONSTRAINT requirement_invitations_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirement_invitations ADD CONSTRAINT requirement_invitations_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirement_questions ADD CONSTRAINT requirement_questions_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirement_questions ADD CONSTRAINT requirement_questions_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE requirement_amendments ADD CONSTRAINT requirement_amendments_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE bids ADD CONSTRAINT bids_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE bids ADD CONSTRAINT bids_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE bid_documents ADD CONSTRAINT bid_documents_file_id_fkey FOREIGN KEY (file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE bid_revisions ADD CONSTRAINT bid_revisions_bid_id_fkey FOREIGN KEY (bid_id) REFERENCES bids (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE bid_revisions ADD CONSTRAINT bid_revisions_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE bid_revisions ADD CONSTRAINT bid_revisions_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE evaluations ADD CONSTRAINT evaluations_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE evaluations ADD CONSTRAINT evaluations_recommended_bid_id_fkey FOREIGN KEY (recommended_bid_id) REFERENCES bids (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE evaluation_results ADD CONSTRAINT evaluation_results_bid_id_fkey FOREIGN KEY (bid_id) REFERENCES bids (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE evaluation_results ADD CONSTRAINT evaluation_results_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE evaluation_scores ADD CONSTRAINT evaluation_scores_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE evaluation_scores ADD CONSTRAINT evaluation_scores_bid_id_fkey FOREIGN KEY (bid_id) REFERENCES bids (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE evaluation_scores ADD CONSTRAINT evaluation_scores_evaluator_id_fkey FOREIGN KEY (evaluator_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE approvals ADD CONSTRAINT approvals_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE approvals ADD CONSTRAINT approvals_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE approvals ADD CONSTRAINT approvals_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE approvals ADD CONSTRAINT approvals_delegated_to_fkey FOREIGN KEY (delegated_to) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE approvals ADD CONSTRAINT approvals_award_bid_id_fkey FOREIGN KEY (award_bid_id) REFERENCES bids (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_bid_id_fkey FOREIGN KEY (bid_id) REFERENCES bids (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE goods_receipts ADD CONSTRAINT goods_receipts_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE goods_receipt_files ADD CONSTRAINT goods_receipt_files_file_id_fkey FOREIGN KEY (file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE invoices ADD CONSTRAINT invoices_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE invoices ADD CONSTRAINT invoices_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE invoices ADD CONSTRAINT invoices_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE invoices ADD CONSTRAINT invoices_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE invoices ADD CONSTRAINT invoices_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE invoices ADD CONSTRAINT invoices_file_id_fkey FOREIGN KEY (file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notifications ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE outbox ADD CONSTRAINT outbox_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE files ADD CONSTRAINT files_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE files ADD CONSTRAINT files_scope_vendor_id_fkey FOREIGN KEY (scope_vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE files ADD CONSTRAINT files_procurement_requirement_id_fkey FOREIGN KEY (procurement_requirement_id) REFERENCES requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE files ADD CONSTRAINT files_construction_requirement_id_fkey FOREIGN KEY (construction_requirement_id) REFERENCES construction_requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE idempotency ADD CONSTRAINT idempotency_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES payments (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE idempotency ADD CONSTRAINT idempotency_settlement_id_fkey FOREIGN KEY (settlement_id) REFERENCES settlements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE idempotency ADD CONSTRAINT idempotency_remittance_id_fkey FOREIGN KEY (remittance_id) REFERENCES cod_remittances (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE idempotency_orders ADD CONSTRAINT idempotency_orders_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE auth_tokens ADD CONSTRAINT auth_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE product_questions ADD CONSTRAINT product_questions_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE product_questions ADD CONSTRAINT product_questions_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE product_questions ADD CONSTRAINT product_questions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE clarifications ADD CONSTRAINT clarifications_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE clarifications ADD CONSTRAINT clarifications_bid_id_fkey FOREIGN KEY (bid_id) REFERENCES bids (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE clarifications ADD CONSTRAINT clarifications_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE tickets ADD CONSTRAINT tickets_raised_by_fkey FOREIGN KEY (raised_by) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE tickets ADD CONSTRAINT tickets_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ticket_parties ADD CONSTRAINT ticket_parties_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ticket_messages ADD CONSTRAINT ticket_messages_by_fkey FOREIGN KEY (by) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE campaigns ADD CONSTRAINT campaigns_image_file_id_fkey FOREIGN KEY (image_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_invoice_logo_file_id_fkey FOREIGN KEY (invoice_logo_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_settings ADD CONSTRAINT construction_settings_banner_desktop_image_file_id_fkey FOREIGN KEY (banner_desktop_image_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_settings ADD CONSTRAINT construction_settings_banner_mobile_image_file_id_fkey FOREIGN KEY (banner_mobile_image_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_category_cards ADD CONSTRAINT construction_category_cards_image_file_id_fkey FOREIGN KEY (image_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_featured_vendors ADD CONSTRAINT construction_featured_vendors_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE feature_manager_users ADD CONSTRAINT feature_manager_users_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE commission_rules ADD CONSTRAINT commission_rules_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE commission_rules ADD CONSTRAINT commission_rules_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES delivery_partners (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_refund_id_fkey FOREIGN KEY (refund_id) REFERENCES refunds (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_settlement_id_fkey FOREIGN KEY (settlement_id) REFERENCES settlements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_remittance_id_fkey FOREIGN KEY (remittance_id) REFERENCES cod_remittances (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ledger_postings ADD CONSTRAINT ledger_postings_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ledger_postings ADD CONSTRAINT ledger_postings_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES delivery_partners (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE deliveries ADD CONSTRAINT deliveries_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE deliveries ADD CONSTRAINT deliveries_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE deliveries ADD CONSTRAINT deliveries_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES delivery_partners (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE deliveries ADD CONSTRAINT deliveries_cod_partner_id_fkey FOREIGN KEY (cod_partner_id) REFERENCES delivery_partners (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE delivery_rates ADD CONSTRAINT delivery_rates_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES delivery_partners (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE cod_remittances ADD CONSTRAINT cod_remittances_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES delivery_partners (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE cod_remittance_lines ADD CONSTRAINT cod_remittance_lines_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE settlements ADD CONSTRAINT settlements_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE settlement_lines ADD CONSTRAINT settlement_lines_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES ledger_entries (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE settlement_lines ADD CONSTRAINT settlement_lines_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE vendor_finance ADD CONSTRAINT vendor_finance_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE customer_invoices ADD CONSTRAINT customer_invoices_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE customer_invoices ADD CONSTRAINT customer_invoices_company_logo_file_id_fkey FOREIGN KEY (company_logo_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE customer_invoice_orders ADD CONSTRAINT customer_invoice_orders_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE customer_invoice_sellers ADD CONSTRAINT customer_invoice_sellers_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE customer_invoice_sellers ADD CONSTRAINT customer_invoice_sellers_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_profiles ADD CONSTRAINT construction_profiles_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_profiles ADD CONSTRAINT construction_profiles_cv_file_id_fkey FOREIGN KEY (cv_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE engagements ADD CONSTRAINT engagements_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE engagements ADD CONSTRAINT engagements_customer_user_id_fkey FOREIGN KEY (customer_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_projects ADD CONSTRAINT construction_projects_customer_user_id_fkey FOREIGN KEY (customer_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_projects ADD CONSTRAINT construction_projects_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_projects ADD CONSTRAINT construction_projects_completion_certificate_file_id_fkey FOREIGN KEY (completion_certificate_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_invoices ADD CONSTRAINT construction_invoices_project_id_fkey FOREIGN KEY (project_id) REFERENCES construction_projects (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_invoices ADD CONSTRAINT construction_invoices_engagement_id_fkey FOREIGN KEY (engagement_id) REFERENCES engagements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_invoices ADD CONSTRAINT construction_invoices_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_invoices ADD CONSTRAINT construction_invoices_customer_user_id_fkey FOREIGN KEY (customer_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_invoices ADD CONSTRAINT construction_invoices_supersedes_fkey FOREIGN KEY (supersedes) REFERENCES construction_invoices (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_requirements ADD CONSTRAINT construction_requirements_customer_user_id_fkey FOREIGN KEY (customer_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_requirements ADD CONSTRAINT construction_requirements_accepted_quote_id_fkey FOREIGN KEY (accepted_quote_id) REFERENCES construction_quotes (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_requirements ADD CONSTRAINT construction_requirements_awarded_vendor_id_fkey FOREIGN KEY (awarded_vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_requirement_files ADD CONSTRAINT construction_requirement_files_file_id_fkey FOREIGN KEY (file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_requirement_reports ADD CONSTRAINT construction_requirement_reports_by_fkey FOREIGN KEY (by) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_private ADD CONSTRAINT construction_private_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES construction_requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_private ADD CONSTRAINT construction_private_customer_user_id_fkey FOREIGN KEY (customer_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_quotes ADD CONSTRAINT construction_quotes_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES construction_requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_quotes ADD CONSTRAINT construction_quotes_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_quotes ADD CONSTRAINT construction_quotes_file_id_fkey FOREIGN KEY (file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_quote_revisions ADD CONSTRAINT construction_quote_revisions_file_id_fkey FOREIGN KEY (file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_messages ADD CONSTRAINT construction_messages_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES construction_requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_messages ADD CONSTRAINT construction_messages_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_messages ADD CONSTRAINT construction_messages_from_user_id_fkey FOREIGN KEY (from_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_awards ADD CONSTRAINT construction_awards_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES construction_requirements (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_awards ADD CONSTRAINT construction_awards_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES construction_quotes (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_awards ADD CONSTRAINT construction_awards_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE construction_awards ADD CONSTRAINT construction_awards_customer_user_id_fkey FOREIGN KEY (customer_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE home_banners ADD CONSTRAINT home_banners_desktop_image_file_id_fkey FOREIGN KEY (desktop_image_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE home_banners ADD CONSTRAINT home_banners_mobile_image_file_id_fkey FOREIGN KEY (mobile_image_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE home_sections ADD CONSTRAINT home_sections_image_file_id_fkey FOREIGN KEY (image_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE home_sections ADD CONSTRAINT home_sections_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE home_section_products ADD CONSTRAINT home_section_products_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE home_section_vendors ADD CONSTRAINT home_section_vendors_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE home_section_cards ADD CONSTRAINT home_section_cards_image_file_id_fkey FOREIGN KEY (image_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE promotions ADD CONSTRAINT promotions_logo_file_id_fkey FOREIGN KEY (logo_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE promotions ADD CONSTRAINT promotions_image_file_id_fkey FOREIGN KEY (image_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE promotions ADD CONSTRAINT promotions_mobile_image_file_id_fkey FOREIGN KEY (mobile_image_file_id) REFERENCES files (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE promotions ADD CONSTRAINT promotions_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE promotions ADD CONSTRAINT promotions_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE promotions ADD CONSTRAINT promotions_owner_vendor_id_fkey FOREIGN KEY (owner_vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE promotion_categories ADD CONSTRAINT promotion_categories_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE promo_stats ADD CONSTRAINT promo_stats_promo_id_fkey FOREIGN KEY (promo_id) REFERENCES promotions (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE user_preferences ADD CONSTRAINT user_preferences_id_fkey FOREIGN KEY (id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE user_favourite_categories ADD CONSTRAINT user_favourite_categories_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE user_hidden_categories ADD CONSTRAINT user_hidden_categories_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE user_activity ADD CONSTRAINT user_activity_id_fkey FOREIGN KEY (id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE user_product_views ADD CONSTRAINT user_product_views_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE demand_stats ADD CONSTRAINT demand_stats_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE bulk_offers ADD CONSTRAINT bulk_offers_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE bulk_offers ADD CONSTRAINT bulk_offers_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE bulk_offers ADD CONSTRAINT bulk_offers_buyer_user_id_fkey FOREIGN KEY (buyer_user_id) REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE bulk_offers ADD CONSTRAINT bulk_offers_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX users_roles_idx ON users USING gin (roles);

CREATE INDEX users_status_idx ON users (status);

CREATE INDEX users_organization_id_idx ON users (organization_id);

CREATE INDEX users_vendor_id_idx ON users (vendor_id);

CREATE INDEX user_wishlist_product_id_idx ON user_wishlist (product_id);

CREATE INDEX organization_documents_file_id_idx ON organization_documents (file_id);

CREATE INDEX organization_members_organization_id_idx ON organization_members (organization_id);

CREATE INDEX organization_members_user_id_idx ON organization_members (user_id);

CREATE INDEX vendors_owner_user_id_idx ON vendors (owner_user_id);

CREATE INDEX vendors_registration_number_idx ON vendors (registration_number);

CREATE INDEX vendors_status_idx ON vendors (status);

CREATE INDEX vendors_logo_file_id_idx ON vendors (logo_file_id);

CREATE INDEX vendor_categories_category_id_idx ON vendor_categories (category_id);

CREATE INDEX vendor_documents_vendor_id_idx ON vendor_documents (vendor_id);

CREATE INDEX vendor_documents_file_id_idx ON vendor_documents (file_id);

CREATE INDEX categories_parent_id_idx ON categories (parent_id);

CREATE INDEX categories_image_file_id_idx ON categories (image_file_id);

CREATE INDEX products_vendor_id_idx ON products (vendor_id);

CREATE INDEX products_brand_id_idx ON products (brand_id);

CREATE INDEX products_category_id_idx ON products (category_id);

CREATE INDEX products_status_idx ON products (status);

CREATE INDEX reviews_product_id_idx ON reviews (product_id);

CREATE INDEX reviews_user_id_idx ON reviews (user_id);

CREATE INDEX carts_user_id_idx ON carts (user_id);

CREATE INDEX cart_items_product_id_idx ON cart_items (product_id);

CREATE INDEX cart_items_bulk_offer_id_idx ON cart_items (bulk_offer_id);

CREATE INDEX orders_user_id_idx ON orders (user_id);

CREATE INDEX orders_coupon_code_idx ON orders (coupon_code);

CREATE INDEX orders_coupon_id_idx ON orders (coupon_id);

CREATE INDEX orders_status_idx ON orders (status);

CREATE INDEX orders_checkout_id_idx ON orders (checkout_id);

CREATE INDEX order_items_product_id_idx ON order_items (product_id);

CREATE INDEX order_items_vendor_id_idx ON order_items (vendor_id);

CREATE INDEX order_items_commission_rule_id_idx ON order_items (commission_rule_id);

CREATE INDEX order_items_bulk_offer_id_idx ON order_items (bulk_offer_id);

CREATE INDEX order_vendors_vendor_id_idx ON order_vendors (vendor_id);

CREATE INDEX payments_kind_idx ON payments (kind);

CREATE INDEX payments_target_id_idx ON payments (target_id);

CREATE INDEX payments_gateway_ref_idx ON payments (gateway_ref);

CREATE INDEX payments_order_id_idx ON payments (order_id);

CREATE INDEX payments_invoice_id_idx ON payments (invoice_id);

CREATE INDEX payment_orders_order_id_idx ON payment_orders (order_id);

CREATE INDEX refunds_order_id_idx ON refunds (order_id);

CREATE INDEX refunds_user_id_idx ON refunds (user_id);

CREATE INDEX requirements_owner_user_id_idx ON requirements (owner_user_id);

CREATE INDEX requirements_organization_id_idx ON requirements (organization_id);

CREATE INDEX requirements_category_id_idx ON requirements (category_id);

CREATE INDEX requirements_subcategory_id_idx ON requirements (subcategory_id);

CREATE INDEX requirements_status_idx ON requirements (status);

CREATE INDEX requirements_awarded_bid_id_idx ON requirements (awarded_bid_id);

CREATE INDEX requirements_awarded_vendor_id_idx ON requirements (awarded_vendor_id);

CREATE INDEX requirements_purchase_order_id_idx ON requirements (purchase_order_id);

CREATE INDEX requirement_attachments_file_id_idx ON requirement_attachments (file_id);

CREATE INDEX requirement_invited_vendors_vendor_id_idx ON requirement_invited_vendors (vendor_id);

CREATE INDEX requirement_invitations_requirement_id_idx ON requirement_invitations (requirement_id);

CREATE INDEX requirement_invitations_vendor_id_idx ON requirement_invitations (vendor_id);

CREATE INDEX requirement_questions_requirement_id_idx ON requirement_questions (requirement_id);

CREATE INDEX requirement_questions_vendor_id_idx ON requirement_questions (vendor_id);

CREATE INDEX requirement_amendments_requirement_id_idx ON requirement_amendments (requirement_id);

CREATE INDEX bids_requirement_id_idx ON bids (requirement_id);

CREATE INDEX bids_vendor_id_idx ON bids (vendor_id);

CREATE INDEX bid_documents_file_id_idx ON bid_documents (file_id);

CREATE INDEX bid_revisions_bid_id_idx ON bid_revisions (bid_id);

CREATE INDEX bid_revisions_requirement_id_idx ON bid_revisions (requirement_id);

CREATE INDEX bid_revisions_vendor_id_idx ON bid_revisions (vendor_id);

CREATE INDEX evaluations_requirement_id_idx ON evaluations (requirement_id);

CREATE INDEX evaluations_recommended_bid_id_idx ON evaluations (recommended_bid_id);

CREATE INDEX evaluation_results_bid_id_idx ON evaluation_results (bid_id);

CREATE INDEX evaluation_results_vendor_id_idx ON evaluation_results (vendor_id);

CREATE INDEX evaluation_scores_requirement_id_idx ON evaluation_scores (requirement_id);

CREATE INDEX evaluation_scores_bid_id_idx ON evaluation_scores (bid_id);

CREATE INDEX evaluation_scores_evaluator_id_idx ON evaluation_scores (evaluator_id);

CREATE INDEX approvals_requirement_id_idx ON approvals (requirement_id);

CREATE INDEX approvals_organization_id_idx ON approvals (organization_id);

CREATE INDEX approvals_owner_user_id_idx ON approvals (owner_user_id);

CREATE INDEX approvals_delegated_to_idx ON approvals (delegated_to);

CREATE INDEX approvals_award_bid_id_idx ON approvals (award_bid_id);

CREATE INDEX purchase_orders_requirement_id_idx ON purchase_orders (requirement_id);

CREATE INDEX purchase_orders_bid_id_idx ON purchase_orders (bid_id);

CREATE INDEX purchase_orders_vendor_id_idx ON purchase_orders (vendor_id);

CREATE INDEX purchase_orders_owner_user_id_idx ON purchase_orders (owner_user_id);

CREATE INDEX purchase_orders_organization_id_idx ON purchase_orders (organization_id);

CREATE INDEX goods_receipts_purchase_order_id_idx ON goods_receipts (purchase_order_id);

CREATE INDEX goods_receipt_files_file_id_idx ON goods_receipt_files (file_id);

CREATE INDEX invoices_purchase_order_id_idx ON invoices (purchase_order_id);

CREATE INDEX invoices_order_id_idx ON invoices (order_id);

CREATE INDEX invoices_vendor_id_idx ON invoices (vendor_id);

CREATE INDEX invoices_owner_user_id_idx ON invoices (owner_user_id);

CREATE INDEX invoices_organization_id_idx ON invoices (organization_id);

CREATE INDEX invoices_file_id_idx ON invoices (file_id);

CREATE INDEX notifications_user_id_idx ON notifications (user_id);

CREATE INDEX outbox_user_id_idx ON outbox (user_id);

CREATE INDEX outbox_status_idx ON outbox (status);

CREATE INDEX audit_logs_actor_id_idx ON audit_logs (actor_id);

CREATE INDEX audit_logs_entity_idx ON audit_logs (entity);

CREATE INDEX audit_logs_entity_id_idx ON audit_logs (entity_id);

CREATE INDEX files_owner_user_id_idx ON files (owner_user_id);

CREATE INDEX files_scope_vendor_id_idx ON files (scope_vendor_id);

CREATE INDEX files_procurement_requirement_id_idx ON files (procurement_requirement_id);

CREATE INDEX files_construction_requirement_id_idx ON files (construction_requirement_id);

CREATE INDEX idempotency_payment_id_idx ON idempotency (payment_id);

CREATE INDEX idempotency_settlement_id_idx ON idempotency (settlement_id);

CREATE INDEX idempotency_remittance_id_idx ON idempotency (remittance_id);

CREATE INDEX idempotency_orders_order_id_idx ON idempotency_orders (order_id);

CREATE INDEX auth_tokens_user_id_idx ON auth_tokens (user_id);

CREATE INDEX product_questions_product_id_idx ON product_questions (product_id);

CREATE INDEX product_questions_vendor_id_idx ON product_questions (vendor_id);

CREATE INDEX product_questions_user_id_idx ON product_questions (user_id);

CREATE INDEX clarifications_requirement_id_idx ON clarifications (requirement_id);

CREATE INDEX clarifications_bid_id_idx ON clarifications (bid_id);

CREATE INDEX clarifications_vendor_id_idx ON clarifications (vendor_id);

CREATE INDEX tickets_type_idx ON tickets (type);

CREATE INDEX tickets_raised_by_idx ON tickets (raised_by);

CREATE INDEX tickets_assigned_to_idx ON tickets (assigned_to);

CREATE INDEX ticket_parties_user_id_idx ON ticket_parties (user_id);

CREATE INDEX ticket_messages_by_idx ON ticket_messages (by);

CREATE INDEX campaigns_image_file_id_idx ON campaigns (image_file_id);

CREATE INDEX platform_settings_invoice_logo_file_id_idx ON platform_settings (invoice_logo_file_id);

CREATE INDEX construction_settings_banner_desktop_image_file_id_idx ON construction_settings (banner_desktop_image_file_id);

CREATE INDEX construction_settings_banner_mobile_image_file_id_idx ON construction_settings (banner_mobile_image_file_id);

CREATE INDEX construction_category_cards_image_file_id_idx ON construction_category_cards (image_file_id);

CREATE INDEX construction_featured_vendors_vendor_id_idx ON construction_featured_vendors (vendor_id);

CREATE INDEX feature_manager_users_user_id_idx ON feature_manager_users (user_id);

CREATE INDEX commission_rules_vendor_id_idx ON commission_rules (vendor_id);

CREATE INDEX commission_rules_product_id_idx ON commission_rules (product_id);

CREATE INDEX ledger_entries_order_id_idx ON ledger_entries (order_id);

CREATE INDEX ledger_entries_vendor_id_idx ON ledger_entries (vendor_id);

CREATE INDEX ledger_entries_partner_id_idx ON ledger_entries (partner_id);

CREATE INDEX ledger_entries_refund_id_idx ON ledger_entries (refund_id);

CREATE INDEX ledger_entries_settlement_id_idx ON ledger_entries (settlement_id);

CREATE INDEX ledger_entries_remittance_id_idx ON ledger_entries (remittance_id);

CREATE INDEX ledger_postings_vendor_id_idx ON ledger_postings (vendor_id);

CREATE INDEX ledger_postings_partner_id_idx ON ledger_postings (partner_id);

CREATE INDEX deliveries_vendor_id_idx ON deliveries (vendor_id);

CREATE INDEX deliveries_partner_id_idx ON deliveries (partner_id);

CREATE INDEX deliveries_cod_partner_id_idx ON deliveries (cod_partner_id);

CREATE INDEX delivery_rates_partner_id_idx ON delivery_rates (partner_id);

CREATE INDEX cod_remittances_partner_id_idx ON cod_remittances (partner_id);

CREATE INDEX cod_remittance_lines_order_id_idx ON cod_remittance_lines (order_id);

CREATE INDEX settlements_vendor_id_idx ON settlements (vendor_id);

CREATE INDEX settlement_lines_entry_id_idx ON settlement_lines (entry_id);

CREATE INDEX settlement_lines_order_id_idx ON settlement_lines (order_id);

CREATE INDEX customer_invoices_checkout_id_idx ON customer_invoices (checkout_id);

CREATE INDEX customer_invoices_user_id_idx ON customer_invoices (user_id);

CREATE INDEX customer_invoices_company_logo_file_id_idx ON customer_invoices (company_logo_file_id);

CREATE INDEX customer_invoice_orders_order_id_idx ON customer_invoice_orders (order_id);

CREATE INDEX customer_invoice_sellers_vendor_id_idx ON customer_invoice_sellers (vendor_id);

CREATE INDEX customer_invoice_sellers_order_id_idx ON customer_invoice_sellers (order_id);

CREATE INDEX construction_profiles_cv_file_id_idx ON construction_profiles (cv_file_id);

CREATE INDEX construction_profiles_verification_idx ON construction_profiles (verification);

CREATE INDEX engagements_vendor_id_idx ON engagements (vendor_id);

CREATE INDEX engagements_customer_user_id_idx ON engagements (customer_user_id);

CREATE INDEX construction_projects_customer_user_id_idx ON construction_projects (customer_user_id);

CREATE INDEX construction_projects_vendor_id_idx ON construction_projects (vendor_id);

CREATE INDEX construction_projects_completion_certificate_file_id_idx ON construction_projects (completion_certificate_file_id);

CREATE INDEX construction_invoices_project_id_idx ON construction_invoices (project_id);

CREATE INDEX construction_invoices_engagement_id_idx ON construction_invoices (engagement_id);

CREATE INDEX construction_invoices_vendor_id_idx ON construction_invoices (vendor_id);

CREATE INDEX construction_invoices_customer_user_id_idx ON construction_invoices (customer_user_id);

CREATE INDEX construction_invoices_supersedes_idx ON construction_invoices (supersedes);

CREATE INDEX construction_requirements_customer_user_id_idx ON construction_requirements (customer_user_id);

CREATE INDEX construction_requirements_status_idx ON construction_requirements (status);

CREATE INDEX construction_requirements_accepted_quote_id_idx ON construction_requirements (accepted_quote_id);

CREATE INDEX construction_requirements_awarded_vendor_id_idx ON construction_requirements (awarded_vendor_id);

CREATE INDEX construction_requirement_files_file_id_idx ON construction_requirement_files (file_id);

CREATE INDEX construction_requirement_reports_by_idx ON construction_requirement_reports (by);

CREATE INDEX construction_private_customer_user_id_idx ON construction_private (customer_user_id);

CREATE INDEX construction_quotes_requirement_id_idx ON construction_quotes (requirement_id);

CREATE INDEX construction_quotes_vendor_id_idx ON construction_quotes (vendor_id);

CREATE INDEX construction_quotes_file_id_idx ON construction_quotes (file_id);

CREATE INDEX construction_quote_revisions_file_id_idx ON construction_quote_revisions (file_id);

CREATE INDEX construction_messages_requirement_id_idx ON construction_messages (requirement_id);

CREATE INDEX construction_messages_vendor_id_idx ON construction_messages (vendor_id);

CREATE INDEX construction_messages_from_user_id_idx ON construction_messages (from_user_id);

CREATE INDEX construction_awards_requirement_id_idx ON construction_awards (requirement_id);

CREATE INDEX construction_awards_quote_id_idx ON construction_awards (quote_id);

CREATE INDEX construction_awards_vendor_id_idx ON construction_awards (vendor_id);

CREATE INDEX construction_awards_customer_user_id_idx ON construction_awards (customer_user_id);

CREATE INDEX home_banners_desktop_image_file_id_idx ON home_banners (desktop_image_file_id);

CREATE INDEX home_banners_mobile_image_file_id_idx ON home_banners (mobile_image_file_id);

CREATE INDEX home_sections_image_file_id_idx ON home_sections (image_file_id);

CREATE INDEX home_sections_category_id_idx ON home_sections (category_id);

CREATE INDEX home_section_products_product_id_idx ON home_section_products (product_id);

CREATE INDEX home_section_vendors_vendor_id_idx ON home_section_vendors (vendor_id);

CREATE INDEX home_section_cards_image_file_id_idx ON home_section_cards (image_file_id);

CREATE INDEX promotions_logo_file_id_idx ON promotions (logo_file_id);

CREATE INDEX promotions_image_file_id_idx ON promotions (image_file_id);

CREATE INDEX promotions_mobile_image_file_id_idx ON promotions (mobile_image_file_id);

CREATE INDEX promotions_vendor_id_idx ON promotions (vendor_id);

CREATE INDEX promotions_product_id_idx ON promotions (product_id);

CREATE INDEX promotions_owner_vendor_id_idx ON promotions (owner_vendor_id);

CREATE INDEX promotion_categories_category_id_idx ON promotion_categories (category_id);

CREATE INDEX promo_stats_promo_id_idx ON promo_stats (promo_id);

CREATE INDEX promo_seen_day_idx ON promo_seen (day);

CREATE INDEX user_favourite_categories_category_id_idx ON user_favourite_categories (category_id);

CREATE INDEX user_hidden_categories_category_id_idx ON user_hidden_categories (category_id);

CREATE INDEX user_product_views_product_id_idx ON user_product_views (product_id);

CREATE INDEX demand_stats_day_idx ON demand_stats (day);

CREATE INDEX demand_stats_category_id_idx ON demand_stats (category_id);

CREATE INDEX bulk_offers_product_id_idx ON bulk_offers (product_id);

CREATE INDEX bulk_offers_vendor_id_idx ON bulk_offers (vendor_id);

CREATE INDEX bulk_offers_buyer_user_id_idx ON bulk_offers (buyer_user_id);

CREATE INDEX bulk_offers_order_id_idx ON bulk_offers (order_id);

CREATE INDEX error_logs_day_idx ON error_logs (day);
