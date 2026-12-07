import { PageHeader } from '../../components/ui';
import { OrdersTable } from '../account/Orders';

export default function VendorOrders() {
  return <div><PageHeader title="Marketplace orders" subtitle="Confirm, process, dispatch and deliver customer orders." /><OrdersTable scope="vendor" /></div>;
}
