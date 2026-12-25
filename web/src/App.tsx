import { lazy, Suspense, useLayoutEffect, type ComponentType, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { DashboardLayout, PublicLayout, dashboardsFor } from './components/layout';
import { Empty, ErrorBox } from './components/ui';
import { FrameSkeleton, PageSkeleton } from './components/skeleton';
import { DoorLayout, WaitingForApproval } from './pages/auth/Door';
import type { Permission } from '@shared/roles';

// Keep the storefront shell eager, but load each workflow only when its route is visited.
const lazyNamed = <M, K extends keyof M,>(load: () => Promise<M>, name: K) =>
  lazy(() => load().then((module) => ({ default: module[name] as ComponentType<any> })));

const Home = lazy(() => import('./pages/public/Home'));
const Shop = lazy(() => import('./pages/public/Shop'));
const ProductDetail = lazy(() => import('./pages/public/ProductDetail'));
const StorePage = lazy(() => import('./pages/public/Store'));
const BulkDeals = lazy(() => import('./pages/public/BulkDeals'));
const AdminAccounts = lazy(() => import('./pages/admin/Accounts'));
const Compare = lazy(() => import('./pages/public/Compare'));
const Cart = lazy(() => import('./pages/public/Cart'));
const Checkout = lazy(() => import('./pages/public/Checkout'));
const ForgotPassword = lazyNamed(() => import('./pages/auth/AuthPages'), 'ForgotPassword');
const Login = lazyNamed(() => import('./pages/auth/AuthPages'), 'Login');
const Register = lazyNamed(() => import('./pages/auth/AuthPages'), 'Register');
const ResetPassword = lazyNamed(() => import('./pages/auth/AuthPages'), 'ResetPassword');
const VerifyEmail = lazyNamed(() => import('./pages/auth/AuthPages'), 'VerifyEmail');
const BuyerOverview = lazyNamed(() => import('./pages/account/Buyer'), 'BuyerOverview');
const RecentlyViewed = lazyNamed(() => import('./pages/account/Buyer'), 'RecentlyViewed');
const RecommendedProducts = lazyNamed(() => import('./pages/account/Buyer'), 'RecommendedProducts');
const RecommendedVendors = lazyNamed(() => import('./pages/account/Buyer'), 'RecommendedVendors');
const TrackOrders = lazyNamed(() => import('./pages/account/Buyer'), 'TrackOrders');
const MyBulkBids = lazyNamed(() => import('./pages/account/Buyer'), 'MyBulkBids');
const MyQuotations = lazyNamed(() => import('./pages/account/Buyer'), 'MyQuotations');
const Messages = lazyNamed(() => import('./pages/account/Buyer'), 'Messages');
const Returns = lazyNamed(() => import('./pages/account/Buyer'), 'Returns');
const MyInvoices = lazyNamed(() => import('./pages/account/Buyer'), 'MyInvoices');
const Personalization = lazyNamed(() => import('./pages/account/Buyer'), 'Personalization');
const BecomeSeller = lazyNamed(() => import('./pages/account/Buyer'), 'BecomeSeller');
const Addresses = lazyNamed(() => import('./pages/account/Account'), 'Addresses');
const MyReviews = lazyNamed(() => import('./pages/account/Account'), 'MyReviews');
const Profile = lazyNamed(() => import('./pages/account/Account'), 'Profile');
const VisitorWishlist = lazyNamed(() => import('./pages/account/Account'), 'VisitorWishlist');
const Wishlist = lazyNamed(() => import('./pages/account/Account'), 'Wishlist');
const About = lazyNamed(() => import('./pages/public/Info'), 'About');
const BulkProcurement = lazyNamed(() => import('./pages/public/Info'), 'BulkProcurement');
const Categories = lazyNamed(() => import('./pages/public/Info'), 'Categories');
const FindSuppliers = lazyNamed(() => import('./pages/public/Info'), 'FindSuppliers');
const Help = lazyNamed(() => import('./pages/public/Info'), 'Help');
const HowItWorks = lazyNamed(() => import('./pages/public/Info'), 'HowItWorks');
const Policy = lazyNamed(() => import('./pages/public/Info'), 'Policy');
const EsewaReturn = lazyNamed(() => import('./pages/public/PaymentReturn'), 'EsewaReturn');
const KhaltiReturn = lazyNamed(() => import('./pages/public/PaymentReturn'), 'KhaltiReturn');
const NewTicket = lazyNamed(() => import('./pages/shared/Support'), 'NewTicket');
const TicketDetail = lazyNamed(() => import('./pages/shared/Support'), 'TicketDetail');
const TicketList = lazyNamed(() => import('./pages/shared/Support'), 'TicketList');
const VendorQuestions = lazy(() => import('./pages/vendor/Questions'));
const OrderDetail = lazyNamed(() => import('./pages/account/Orders'), 'OrderDetail');
const OrdersList = lazyNamed(() => import('./pages/account/Orders'), 'OrdersList');
const RequirementForm = lazy(() => import('./pages/procurement/RequirementForm'));
const RequirementsList = lazy(() => import('./pages/procurement/RequirementsList'));
const RequirementDetail = lazy(() => import('./pages/procurement/RequirementDetail'));
const Approvals = lazy(() => import('./pages/procurement/Approvals'));
const ProcurementOverview = lazy(() => import('./pages/procurement/Overview'));
const PurchaseOrderDetail = lazyNamed(() => import('./pages/procurement/PurchaseOrders'), 'PurchaseOrderDetail');
const PurchaseOrdersList = lazyNamed(() => import('./pages/procurement/PurchaseOrders'), 'PurchaseOrdersList');
const SellerOverview = lazyNamed(() => import('./pages/vendor/Seller'), 'SellerOverview');
const Inventory = lazyNamed(() => import('./pages/vendor/Seller'), 'Inventory');
const Discounts = lazyNamed(() => import('./pages/vendor/Seller'), 'Discounts');
const BulkListings = lazyNamed(() => import('./pages/vendor/Seller'), 'BulkListings');
const BulkBidsReceived = lazyNamed(() => import('./pages/vendor/Seller'), 'BulkBidsReceived');
const BidNegotiations = lazyNamed(() => import('./pages/vendor/Seller'), 'BidNegotiations');
const Fulfilment = lazyNamed(() => import('./pages/vendor/Seller'), 'Fulfilment');
const CustomerReviews = lazyNamed(() => import('./pages/vendor/Seller'), 'CustomerReviews');
const ConstructionQuotations = lazyNamed(() => import('./pages/vendor/Seller'), 'ConstructionQuotations');
const SalesAnalytics = lazyNamed(() => import('./pages/vendor/Seller'), 'SalesAnalytics');
const ProductPerformance = lazyNamed(() => import('./pages/vendor/Seller'), 'ProductPerformance');
const SellerRecommendations = lazyNamed(() => import('./pages/vendor/Seller'), 'SellerRecommendations');
const CommissionHistory = lazyNamed(() => import('./pages/vendor/Seller'), 'CommissionHistory');
const SellerSettings = lazyNamed(() => import('./pages/vendor/Seller'), 'SellerSettings');
const VendorProfile = lazy(() => import('./pages/vendor/Profile'));
const VendorProducts = lazy(() => import('./pages/vendor/Products'));
const VendorOrders = lazy(() => import('./pages/vendor/Orders'));
const Opportunities = lazy(() => import('./pages/vendor/Opportunities'));
const OpportunityDetail = lazy(() => import('./pages/vendor/OpportunityDetail'));
const MyBids = lazy(() => import('./pages/vendor/MyBids'));
const Invoices = lazyNamed(() => import('./pages/finance/Finance'), 'Invoices');
const Payments = lazyNamed(() => import('./pages/finance/Finance'), 'Payments');
const Refunds = lazyNamed(() => import('./pages/finance/Finance'), 'Refunds');
const CommissionPage = lazyNamed(() => import('./pages/finance/Marketplace'), 'CommissionPage');
const DeliveryCodPage = lazyNamed(() => import('./pages/finance/Marketplace'), 'DeliveryCodPage');
const FinanceOverview = lazyNamed(() => import('./pages/finance/Marketplace'), 'FinanceOverview');
const LedgerPage = lazyNamed(() => import('./pages/finance/Marketplace'), 'LedgerPage');
const SettlementsPage = lazyNamed(() => import('./pages/finance/Marketplace'), 'SettlementsPage');
const VendorFinance = lazy(() => import('./pages/vendor/Finance'));
const OrgPage = lazy(() => import('./pages/org/Org'));
const AdminAudit = lazyNamed(() => import('./pages/admin/Admin'), 'AdminAudit');
const AdminCatalog = lazyNamed(() => import('./pages/admin/Admin'), 'AdminCatalog');
const AdminNotifications = lazyNamed(() => import('./pages/admin/Admin'), 'AdminNotifications');
const AdminOrders = lazyNamed(() => import('./pages/admin/Admin'), 'AdminOrders');
const AdminOrgs = lazyNamed(() => import('./pages/admin/Admin'), 'AdminOrgs');
const AdminOverview = lazyNamed(() => import('./pages/admin/Admin'), 'AdminOverview');
const AdminProducts = lazyNamed(() => import('./pages/admin/Admin'), 'AdminProducts');
const AdminSettings = lazyNamed(() => import('./pages/admin/Admin'), 'AdminSettings');
const AdminUsers = lazyNamed(() => import('./pages/admin/Admin'), 'AdminUsers');
const AdminVendors = lazyNamed(() => import('./pages/admin/Admin'), 'AdminVendors');
const AdminCampaigns = lazyNamed(() => import('./pages/admin/Campaigns'), 'AdminCampaigns');
const CampaignForm = lazyNamed(() => import('./pages/admin/Campaigns'), 'CampaignForm');
const HomepageOverview = lazyNamed(() => import('./pages/admin/Homepage'), 'HomepageOverview');
const BannerManagement = lazyNamed(() => import('./pages/admin/Homepage'), 'BannerManagement');
const SectionBuilder = lazyNamed(() => import('./pages/admin/Homepage'), 'SectionBuilder');
const PreviewPage = lazyNamed(() => import('./pages/admin/Homepage'), 'PreviewPage');
const AdminPromotions = lazyNamed(() => import('./pages/admin/Promotions'), 'AdminPromotions');
const CampaignApprovals = lazyNamed(() => import('./pages/admin/Promotions'), 'CampaignApprovals');
const PromotionEditor = lazyNamed(() => import('./pages/admin/Promotions'), 'PromotionEditor');
const PromoAnalytics = lazyNamed(() => import('./pages/admin/Promotions'), 'PromoAnalytics');
const PromoSettingsPage = lazyNamed(() => import('./pages/admin/Promotions'), 'PromoSettingsPage');
const VendorAdvertising = lazy(() => import('./pages/vendor/Advertising'));
const SiteTheme = lazy(() => import('./pages/admin/Theme'));
const AdminFeatures = lazyNamed(() => import('./pages/admin/Features'), 'AdminFeatures');
const ConstructionHome = lazyNamed(() => import('./pages/construction/Public'), 'ConstructionHome');
const ConstructionVendors = lazyNamed(() => import('./pages/construction/Public'), 'ConstructionVendors');
const PostRequirement = lazyNamed(() => import('./pages/construction/Public'), 'PostRequirement');
const MyConstructionRequirements = lazyNamed(() => import('./pages/construction/Customer'), 'MyConstructionRequirements');
const CustomerRequirementDetail = lazyNamed(() => import('./pages/construction/Customer'), 'CustomerRequirementDetail');
const VendorConstruction = lazyNamed(() => import('./pages/construction/Vendor'), 'VendorConstruction');
const VendorRequirementDetail = lazyNamed(() => import('./pages/construction/Vendor'), 'VendorRequirementDetail');
const AdminConstruction = lazyNamed(() => import('./pages/construction/Admin'), 'AdminConstruction');
const Notifications = lazy(() => import('./pages/shared/Notifications'));
const Reports = lazy(() => import('./pages/shared/Reports'));

function RequireAuth({ children, perm }: { children: ReactNode; perm?: Permission | Permission[] }) {
  const { user, ready, can } = useAuth();
  const loc = useLocation();
  if (!ready) return <PageSkeleton />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  const perms = perm ? (Array.isArray(perm) ? perm : [perm]) : [];
  if (perms.length && !perms.some(can)) return <Empty title="You don't have access to this page">Ask an administrator to grant the required role.</Empty>;
  return <>{children}</>;
}

/** Seller pages open only for approved (or suspended, read-mostly) sellers. The API checks the same on every request. */
function SellerGate() {
  const { account, accountReady, reloadAccount } = useAuth();
  if (!accountReady) return <FrameSkeleton />;
  if (!account) return <div className="mx-auto max-w-lg p-8"><ErrorBox message="Your account details could not be loaded." onRetry={reloadAccount} /></div>;
  return account.seller.open ? <DashboardLayout board="vendor" /> : <Navigate to="/account/sell" replace />;
}

/** Post-login landing: staff open their workspace, everyone else the dashboard they used last. */
function HomeDashboard() {
  const { user, ready, can, account, accountReady } = useAuth();
  if (!ready || !accountReady) return <PageSkeleton />;
  if (!user) return <Navigate to="/login" replace />;
  const boards = dashboardsFor(user, can, account);
  const find = (id: string) => boards.find((b) => b.id === id);
  const staff = find('admin') ?? find('finance') ?? find('support');
  const last = account?.dashboard === 'seller' ? find('vendor') : account?.dashboard === 'buyer' ? find('account') : undefined;
  const target = staff ?? last ?? find('vendor') ?? (user.organizationId ? find('procurement') : undefined) ?? boards[0];
  return <Navigate to={target.to} replace />;
}

const dash = (board: string, perm?: Permission | Permission[]) => <RequireAuth perm={perm}><DashboardLayout board={board} /></RequireAuth>;

/** Everything a new account can open before an admin has let it in. The API refuses the rest on its own. */
function DoorRoutes() {
  return (
    <Routes>
      <Route element={<DoorLayout />}>
        <Route path="reset-password" element={<ResetPassword />} />
        <Route path="verify-email" element={<VerifyEmail />} />
        <Route path="terms" element={<Policy kind="terms" />} />
        <Route path="privacy" element={<Policy kind="privacy" />} />
        <Route path="*" element={<WaitingForApproval />} />
      </Route>
    </Routes>
  );
}

/** What people see without an account: the homepage, the pages that explain the site, and a wishlist. The rest asks them to sign in. */
function VisitorRoutes() {
  const loc = useLocation();
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Home />} />
        <Route path="wishlist" element={<VisitorWishlist />} />
        <Route path="how-it-works" element={<HowItWorks />} />
        <Route path="about" element={<About />} />
        <Route path="help" element={<Help />} />
        <Route path="terms" element={<Policy kind="terms" />} />
        <Route path="privacy" element={<Policy kind="privacy" />} />
        <Route path="returns" element={<Policy kind="returns" />} />
      </Route>
      <Route element={<DoorLayout />}>
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="forgot-password" element={<ForgotPassword />} />
        <Route path="reset-password" element={<ResetPassword />} />
        <Route path="verify-email" element={<VerifyEmail />} />
        <Route path="*" element={<Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />} />
      </Route>
    </Routes>
  );
}

/** A newly opened page starts at the top. Going back returns to where the person was, which the browser does itself. */
function useStartAtTop() {
  const { pathname, hash } = useLocation();
  const how = useNavigationType();
  useLayoutEffect(() => { if (how !== 'POP' && !hash) window.scrollTo({ top: 0 }); }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
}

export default function App() {
  useStartAtTop();
  const { user, ready, guest } = useAuth();
  if (!ready) return <FrameSkeleton />;
  const waiting = Boolean(user && user.status !== 'ACTIVE');
  if (waiting) return <DoorRoutes />;
  if (guest) return <VisitorRoutes />;
  return (
    <Suspense fallback={<FrameSkeleton />}>
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Home />} />
        <Route path="shop" element={<Shop />} />
        <Route path="product/:slug" element={<ProductDetail />} />
        <Route path="store/:slug" element={<StorePage />} />
        <Route path="bulk-deals" element={<BulkDeals />} />
        <Route path="compare" element={<Compare />} />
        <Route path="construction" element={<ConstructionHome />} />
        <Route path="construction/post" element={<PostRequirement />} />
        <Route path="construction/vendors" element={<ConstructionVendors />} />
        <Route path="categories" element={<Categories />} />
        <Route path="bulk-procurement" element={<BulkProcurement />} />
        <Route path="suppliers" element={<FindSuppliers />} />
        <Route path="how-it-works" element={<HowItWorks />} />
        <Route path="about" element={<About />} />
        <Route path="help" element={<Help />} />
        <Route path="terms" element={<Policy kind="terms" />} />
        <Route path="privacy" element={<Policy kind="privacy" />} />
        <Route path="returns" element={<Policy kind="returns" />} />
        <Route path="payment/esewa/success" element={<RequireAuth><EsewaReturn /></RequireAuth>} />
        <Route path="payment/esewa/failure" element={<RequireAuth><EsewaReturn failed /></RequireAuth>} />
        <Route path="payment/khalti/return" element={<RequireAuth><KhaltiReturn /></RequireAuth>} />
        <Route path="wishlist" element={<VisitorWishlist />} />
        <Route path="cart" element={<RequireAuth><Cart /></RequireAuth>} />
        <Route path="checkout" element={<RequireAuth><Checkout /></RequireAuth>} />
        <Route path="login" element={<Login />} />
        <Route path="dashboard" element={<HomeDashboard />} />
        <Route path="register" element={<Register />} />
        <Route path="forgot-password" element={<ForgotPassword />} />
        <Route path="reset-password" element={<ResetPassword />} />
        <Route path="verify-email" element={<VerifyEmail />} />
      </Route>

      <Route path="account" element={dash('account')}>
        <Route index element={<BuyerOverview />} />
        <Route path="tracking" element={<TrackOrders />} />
        <Route path="recommended" element={<RecommendedProducts />} />
        <Route path="recommended-vendors" element={<RecommendedVendors />} />
        <Route path="bulk-bids" element={<MyBulkBids />} />
        <Route path="quotations" element={<MyQuotations />} />
        <Route path="messages" element={<Messages side="buyer" />} />
        <Route path="returns" element={<Returns />} />
        <Route path="invoices" element={<MyInvoices />} />
        <Route path="personalization" element={<Personalization />} />
        <Route path="sell" element={<BecomeSeller />} />
        <Route path="orders" element={<OrdersList />} />
        <Route path="orders/:id" element={<OrderDetail />} />
        <Route path="wishlist" element={<Wishlist />} />
        <Route path="recent" element={<RecentlyViewed />} />
        <Route path="reviews" element={<MyReviews />} />
        <Route path="addresses" element={<Addresses />} />
        <Route path="profile" element={<Profile />} />
        <Route path="construction" element={<MyConstructionRequirements />} />
        <Route path="construction/:id" element={<CustomerRequirementDetail />} />
      </Route>
      <Route element={dash('shared')}>
        <Route path="notifications" element={<Notifications />} />
        <Route path="reports" element={<Reports />} />
        <Route path="purchase-orders/:id" element={<PurchaseOrderDetail />} />
        <Route path="support" element={<TicketList />} />
        <Route path="support/new" element={<NewTicket />} />
        <Route path="support/:id" element={<TicketDetail />} />
      </Route>

      <Route path="procurement" element={dash('procurement')}>
        <Route index element={<ProcurementOverview />} />
        <Route path="new" element={<RequirementForm />} />
        <Route path="requirements" element={<RequirementsList />} />
        <Route path="requirements/:id" element={<RequirementDetail />} />
        <Route path="requirements/:id/edit" element={<RequirementForm />} />
        <Route path="approvals" element={<Approvals />} />
        <Route path="purchase-orders" element={<PurchaseOrdersList scope="auto" />} />
      </Route>

      <Route path="vendor" element={<RequireAuth><SellerGate /></RequireAuth>}>
        <Route index element={<SellerOverview />} />
        <Route path="verification" element={<VendorProfile key="verification" view="verification" />} />
        <Route path="products/new" element={<VendorProducts key="new" adding />} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="discounts" element={<Discounts />} />
        <Route path="fulfilment" element={<Fulfilment />} />
        <Route path="reviews" element={<CustomerReviews />} />
        <Route path="messages" element={<Messages side="seller" />} />
        <Route path="bulk-listings" element={<BulkListings />} />
        <Route path="bulk-bids" element={<BulkBidsReceived />} />
        <Route path="bid-negotiations" element={<BidNegotiations />} />
        <Route path="construction-quotations" element={<ConstructionQuotations />} />
        <Route path="analytics" element={<SalesAnalytics />} />
        <Route path="performance" element={<ProductPerformance />} />
        <Route path="recommendations" element={<SellerRecommendations />} />
        <Route path="commission" element={<CommissionHistory />} />
        <Route path="reports" element={<Reports />} />
        <Route path="settings" element={<SellerSettings />} />
        <Route path="profile" element={<VendorProfile />} />
        <Route path="products" element={<VendorProducts />} />
        <Route path="orders" element={<VendorOrders />} />
        <Route path="questions" element={<VendorQuestions />} />
        <Route path="opportunities" element={<Opportunities />} />
        <Route path="opportunities/:id" element={<OpportunityDetail />} />
        <Route path="bids" element={<MyBids />} />
        <Route path="purchase-orders" element={<PurchaseOrdersList scope="vendor" />} />
        <Route path="invoices" element={<Invoices vendorView />} />
        <Route path="finance" element={<VendorFinance />} />
        <Route path="advertising" element={<RequireAuth perm="promotion:submit_own"><VendorAdvertising /></RequireAuth>} />
        <Route path="construction" element={<VendorConstruction />} />
        <Route path="construction/:id" element={<VendorRequirementDetail />} />
      </Route>

      <Route path="finance" element={dash('finance', 'finance:manage')}>
        <Route index element={<Invoices />} />
        <Route path="payments" element={<Payments />} />
        <Route path="refunds" element={<Refunds />} />
        <Route path="marketplace" element={<FinanceOverview />} />
        <Route path="commission" element={<CommissionPage />} />
        <Route path="settlements" element={<SettlementsPage />} />
        <Route path="delivery" element={<DeliveryCodPage />} />
        <Route path="ledger" element={<LedgerPage />} />
      </Route>

      <Route path="org" element={dash('org')}>
        <Route index element={<OrgPage />} />
      </Route>

      <Route path="admin/support" element={dash('admin', 'ticket:handle')}>
        <Route index element={<TicketList queue />} />
        <Route path=":id" element={<TicketDetail queue />} />
      </Route>

      <Route path="admin" element={dash('admin', 'user:manage')}>
        <Route index element={<AdminOverview />} />
        <Route path="accounts" element={<AdminAccounts />} />
        <Route path="users" element={<AdminUsers />} />
        <Route path="organizations" element={<AdminOrgs />} />
        <Route path="vendors" element={<AdminVendors />} />
        <Route path="catalog" element={<AdminCatalog />} />
        <Route path="products" element={<AdminProducts />} />
        <Route path="orders" element={<AdminOrders />} />
        <Route path="notifications" element={<AdminNotifications />} />
        <Route path="audit" element={<AdminAudit />} />
        <Route path="settings" element={<AdminSettings />} />
        <Route path="theme" element={<SiteTheme />} />
        <Route path="homepage" element={<HomepageOverview />} />
        <Route path="homepage/banners" element={<BannerManagement />} />
        <Route path="homepage/sections" element={<SectionBuilder />} />
        <Route path="promotions" element={<AdminPromotions key="all" />} />
        <Route path="promotions/companies" element={<AdminPromotions key="companies" view="companies" />} />
        <Route path="promotions/products" element={<AdminPromotions key="products" view="products" />} />
        <Route path="promotions/approvals" element={<CampaignApprovals />} />
        <Route path="promotions/analytics" element={<PromoAnalytics />} />
        <Route path="promotions/settings" element={<PromoSettingsPage />} />
        <Route path="promotions/new" element={<PromotionEditor key="new" />} />
        <Route path="promotions/:id" element={<PromotionEditor />} />
        <Route path="campaigns" element={<AdminCampaigns />} />
        <Route path="campaigns/new" element={<CampaignForm />} />
        <Route path="campaigns/:id" element={<CampaignForm />} />
        <Route path="features" element={<AdminFeatures />} />
        <Route path="construction" element={<RequireAuth perm="construction:manage"><AdminConstruction /></RequireAuth>} />
        <Route path="construction/requirements/:id" element={<RequireAuth perm="construction:manage"><CustomerRequirementDetail /></RequireAuth>} />
      </Route>

      <Route path="preview" element={<PreviewPage />} />
      <Route element={<PublicLayout />}>
        <Route path="*" element={<Empty title="Page not found">The page you're looking for doesn't exist.</Empty>} />
      </Route>
    </Routes>
    </Suspense>
  );
}
