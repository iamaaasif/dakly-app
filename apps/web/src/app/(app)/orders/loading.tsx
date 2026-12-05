import { OrdersLoading } from '@/features/orders/components/orders-loading';

export default function OrdersRouteLoading() {
  return (
    <main className="p-4 md:p-8">
      <OrdersLoading label="orders" />
    </main>
  );
}
