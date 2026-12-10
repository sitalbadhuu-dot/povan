import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { DashboardLayout, PublicLayout, dashboardsFor } from './components/layout';
import { Empty, Spinner } from './components/ui';
import type { Permission } from '@shared/roles';
import Home from './pages/public/Home';
import Shop from './pages/public/Shop';
import ProductDetail from './pages/public/ProductDetail';
import StorePage from './pages/public/Store';
import Compare from './pages/public/Compare';
import Cart from './pages/public/Cart';
import Checkout from './pages/public/Checkout';
import { ForgotPassword, Login, Register, ResetPassword, VerifyEmail } from './pages/auth/AuthPages';
import { AccountOverview, Addresses, MyReviews, Profile, RecentlyViewed, Wishlist } from './pages/account/Account';
import { About, BulkProcurement, Categories, FindSuppliers, Help, HowItWorks, Policy } from './pages/public/Info';
import { EsewaReturn, KhaltiReturn } from './pages/public/PaymentReturn';
import { NewTicket, TicketDetail, TicketList } from './pages/shared/Support';
import VendorQuestions from './pages/vendor/Questions';
import { OrderDetail, OrdersList } from './pages/account/Orders';
import RequirementForm from './pages/procurement/RequirementForm';
import RequirementsList from './pages/procurement/RequirementsList';
import RequirementDetail from './pages/procurement/RequirementDetail';
import Approvals from './pages/procurement/Approvals';
import ProcurementOverview from './pages/procurement/Overview';
import { PurchaseOrderDetail, PurchaseOrdersList } from './pages/procurement/PurchaseOrders';
import VendorOverview from './pages/vendor/Overview';
import VendorProfile from './pages/vendor/Profile';
import VendorProducts from './pages/vendor/Products';
import VendorOrders from './pages/vendor/Orders';
import Opportunities from './pages/vendor/Opportunities';
import OpportunityDetail from './pages/vendor/OpportunityDetail';
import MyBids from './pages/vendor/MyBids';
import { Invoices, Payments, Refunds } from './pages/finance/Finance';
import { CommissionPage, DeliveryCodPage, FinanceOverview, LedgerPage, SettlementsPage } from './pages/finance/Marketplace';
import VendorFinance from './pages/vendor/Finance';
import OrgPage from './pages/org/Org';
import { AdminAudit, AdminCatalog, AdminNotifications, AdminOrders, AdminOrgs, AdminOverview, AdminProducts, AdminSettings, AdminUsers, AdminVendors } from './pages/admin/Admin';
import { AdminCampaigns, CampaignForm } from './pages/admin/Campaigns';
import Notifications from './pages/shared/Notifications';
import Reports from './pages/shared/Reports';

function RequireAuth({ children, perm }: { children: ReactNode; perm?: Permission | Permission[] }) {
  const { user, ready, can } = useAuth();
  const loc = useLocation();
  if (!ready) return <Spinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  const perms = perm ? (Array.isArray(perm) ? perm : [perm]) : [];
  if (perms.length && !perms.some(can)) return <Empty title="You don't have access to this page">Ask an administrator to grant the required role.</Empty>;
  return <>{children}</>;
}

/** Post-login landing: the user's most specific workspace (admin > procurement/vendor/finance/org > customer). */
function HomeDashboard() {
  const { user, ready, can } = useAuth();
  if (!ready) return <Spinner />;
  if (!user) return <Navigate to="/login" replace />;
  const boards = dashboardsFor(user, can);
  const target = boards.find((b) => b.id === 'admin') ?? boards.find((b) => b.id !== 'account') ?? boards[0];
  return <Navigate to={target?.to ?? '/account'} replace />;
}

const dash = (board: string, perm?: Permission | Permission[]) => <RequireAuth perm={perm}><DashboardLayout board={board} /></RequireAuth>;

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Home />} />
        <Route path="shop" element={<Shop />} />
        <Route path="product/:slug" element={<ProductDetail />} />
        <Route path="store/:slug" element={<StorePage />} />
        <Route path="compare" element={<Compare />} />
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
        <Route index element={<AccountOverview />} />
        <Route path="orders" element={<OrdersList />} />
        <Route path="orders/:id" element={<OrderDetail />} />
        <Route path="wishlist" element={<Wishlist />} />
        <Route path="recent" element={<RecentlyViewed />} />
        <Route path="reviews" element={<MyReviews />} />
        <Route path="addresses" element={<Addresses />} />
        <Route path="profile" element={<Profile />} />
      </Route>
      <Route element={dash('account')}>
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

      <Route path="vendor" element={dash('vendor', ['vendor:register', 'vendor:bid'])}>
        <Route index element={<VendorOverview />} />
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
        <Route path="users" element={<AdminUsers />} />
        <Route path="organizations" element={<AdminOrgs />} />
        <Route path="vendors" element={<AdminVendors />} />
        <Route path="catalog" element={<AdminCatalog />} />
        <Route path="products" element={<AdminProducts />} />
        <Route path="orders" element={<AdminOrders />} />
        <Route path="notifications" element={<AdminNotifications />} />
        <Route path="audit" element={<AdminAudit />} />
        <Route path="settings" element={<AdminSettings />} />
        <Route path="campaigns" element={<AdminCampaigns />} />
        <Route path="campaigns/new" element={<CampaignForm />} />
        <Route path="campaigns/:id" element={<CampaignForm />} />
      </Route>

      <Route element={<PublicLayout />}>
        <Route path="*" element={<Empty title="Page not found">The page you're looking for doesn't exist.</Empty>} />
      </Route>
    </Routes>
  );
}
