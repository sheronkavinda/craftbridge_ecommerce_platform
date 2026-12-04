# Member 04 — Cart, Checkout, Orders & Fulfillment

**Owner**: Member 04 (Shalinda)

---

## 1. Overview & Purpose

Member 04 owns the end-to-end shopping cart, multi-vendor checkout, buyer order lifecycle, seller shipping rate configuration, and seller order fulfillment / shipment tracking:

- **Shopping Cart**: Buyer cart backed by PostgreSQL (`carts`, `cart_items`) with live stock and product/shop availability checks.
- **Multi-Vendor Checkout**: Idempotent (`Idempotency-Key`) checkout that validates U.S.-only shipping addresses, locks inventory (`stock_reservations`), computes per-shop shipping (`seller_shipping_rates`), creates one parent `orders` row (`pending_payment` / `pending`, 30-minute expiry) and one `seller_orders` + `order_items` group per shop.
- **Buyer Order Tracking & Cancellation**: Buyers view their order history, inspect per-seller shipment timelines, and cancel `pending_payment` orders (releasing reserved stock).
- **Seller Fulfillment**: Sellers view paid `seller_orders` belonging to their shops, enter carrier & tracking numbers, mark shipments as `shipped` and `delivered`, and automatically transition the parent order to `completed` once all suborders are delivered.

---

## 2. API Endpoints

All routes are mounted under `/api/v1` and require `Authorization: Bearer <token>` (`RequireAuthenticatedUser()`).

### Buyer Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/me/cart` | Return cart items grouped metadata, live `is_available` / `available_qty`, and `subtotal_cents` |
| `POST` | `/api/v1/me/cart/items` | Add item (`{"product_id", "quantity"}`, quantity `1..99`) |
| `PATCH` | `/api/v1/me/cart/items/:id` | Update cart item quantity (`{"quantity": 1..99}`) |
| `DELETE` | `/api/v1/me/cart/items/:id` | Remove an item from the cart |
| `POST` | `/api/v1/checkout` | Create pending order (`Idempotency-Key` header required, body `{"address_id": <id>}`), returns `{"message", "order"}` |
| `GET` | `/api/v1/me/orders` | List buyer's orders (`{"items": OrderSummary[]}`) |
| `GET` | `/api/v1/me/orders/:id` | Get full order detail with `seller_orders` and `items` (`{"order": Order}`) |
| `POST` | `/api/v1/me/orders/:id/cancel` | Cancel a `pending_payment` order and release stock reservations |
| `GET` | `/api/v1/me/orders/:id/tracking` | Get per-seller shipment carrier, tracking number, and `events` (`{"shipments": TrackingInfo[]}`) |

### Seller Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/seller/orders` | List paid `seller_orders` for the seller's shops with items, `refunded_cents`, address snapshot, and tracking (`{"items": SellerOrderView[]}`) |
| `GET` | `/api/v1/seller/orders/:id` | Get a single paid `seller_order` owned by the seller (`{"item": SellerOrderView}`, including `refunded_cents`) |
| `PATCH` | `/api/v1/seller/orders/:id/fulfillment` | Update fulfillment (`{"status": "shipped"\|"delivered", "carrier", "tracking_number", "note"}`) |
| `GET` | `/api/v1/seller/shipping-rates` | Get the seller shop's US shipping rate |
| `PUT` | `/api/v1/seller/shipping-rates` | Create/update the seller shop's US shipping rate (`base_fee_cents`, `additional_item_fee_cents`) |

---

## 3. Order, Payment & Shipping Status Flow

1. **Checkout**:
   - `orders.status = 'pending_payment'`, `orders.payment_status = 'pending'`, `orders.expires_at = NOW() + 30 minutes`.
   - `seller_orders.status = 'pending_payment'`.
   - `stock_reservations.status = 'reserved'`.
2. **Payment Verification (Member 05 Integration)**:
   - Member 05's `OrderServiceNotifier` (`backend/internal/modules/payment/order_notifier.go`) calls `order.Service.MarkPaidTx(ctx, tx, orderID)` inside a `pgx.Tx` when a PayHere webhook or reconciliation confirms `SUCCESS`.
   - `MarkPaidTx` locks `orders FOR UPDATE`, confirms stock reservations (`committed`), and updates `orders.payment_status = 'paid'`, `orders.status = 'processing'`, and `seller_orders.status = 'processing'`.
   - Late payments on `cancelled`/`expired` orders return `order.ErrInvalidTransition` (logged as a warning without crashing or retrying forever).
3. **Fulfillment**:
   - `seller_orders.status`: `processing` -> `shipped` (creates/updates `shipments` with `carrier` + `tracking_number`) -> `delivered`.
   - **Refund Guard**: Before transitioning to `shipped` or `delivered`, `UpdateFulfillment` sums `COMPLETED` refunds attributed to the seller order (`refunds.seller_id = sellerUserID`, or empty `seller_id` on a single-seller order). If `completed_refund_cents >= subtotal_cents + shipping_cents`, the request is rejected with `409 Conflict` (`"order has been fully refunded and cannot be shipped"`). Partial refunds remain shippable.
   - `SellerOrderView` includes `refunded_cents` (integer USD cents) so the seller UI displays `Refunded` / `Partially refunded` status and disables shipping on fully refunded orders.
   - When all `seller_orders` for a parent order reach `delivered`, `orders.status` transitions to `completed`.
4. **Expiry / Cancellation**:
   - Buyer cancellation or the order expiry worker (`ORDER_EXPIRY_ENABLED=1`) transitions `pending_payment` orders to `cancelled`/`expired` and releases `stock_reservations`.

---

## 4. Frontend Routes

- **Buyer Routes** (`authGuard`):
  - `/cart` — Multi-vendor cart (`CartPage`)
  - `/checkout` — U.S. address selection/creation & idempotent checkout (`CheckoutComponent`)
  - `/orders` — Buyer orders list (`OrdersListComponent`)
  - `/orders/:id` — Buyer order detail, shipment tracking & cancellation (`OrderDetailComponent`)
- **Seller Routes** (`authGuard` + `roleGuard('seller')` + `shopOwner`):
  - `/seller/orders` — Seller fulfillment orders list (`SellerOrders`)
  - `/seller/orders/:id` — Seller suborder fulfillment & "Mark as shipped" (`SellerOrderDetail`)

---

## 5. Test Commands

```powershell
# Backend
cd backend
go build ./...
go vet ./...
go test ./internal/modules/order/... ./internal/modules/shipping/...

# Frontend
cd frontend
npx tsc --noEmit -p tsconfig.spec.json
npx ng build
npm test -- --watch=false --browsers=ChromeHeadless
```
