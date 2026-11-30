export interface CartItem {
  id: number;
  product_id: number;
  shop_id: number;
  shop_name: string;
  title: string;
  quantity: number;
  unit_price_cents: number;
  line_total_cents: number;
  available_qty: number;
  is_available: boolean;
}

export interface CartSummary {
  items: CartItem[] | null;
  subtotal_cents: number;
  currency: string;
}

export interface MessageResponse {
  message: string;
}

export interface BuyerAddress {
  id: number;
  label: string;
  full_name: string;
  phone: string;
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  postal_code: string;
  country_code: string;
  is_default: boolean;
}

export interface CreateAddressRequest {
  label: string;
  full_name: string;
  phone: string;
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  postal_code: string;
  country_code: string;
  is_default: boolean;
}

export interface ListAddressesResponse {
  addresses: BuyerAddress[];
}

export interface AddressSnapshot {
  id?: number;
  label?: string;
  full_name?: string;
  phone?: string;
  address_line1?: string;
  address_line2?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  country_code?: string;
}

export type OrderStatus =
  | 'pending_payment'
  | 'processing'
  | 'completed'
  | 'cancelled'
  | 'expired';

export type OrderPaymentStatus = 'pending' | 'paid' | 'failed';

export type SellerOrderStatus =
  | 'pending_payment'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface OrderItem {
  id: number;
  product_id: number;
  title: string;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
}

export interface SellerOrder {
  id: number;
  shop_id: number;
  shop_name: string;
  subtotal_cents: number;
  shipping_cents: number;
  status: SellerOrderStatus | string;
  items: OrderItem[];
}

export interface Order {
  id: number;
  buyer_id: number;
  address_id: number;
  address_snapshot: AddressSnapshot | null;
  subtotal_cents: number;
  shipping_total_cents: number;
  grand_total_cents: number;
  currency: string;
  payment_status: OrderPaymentStatus | string;
  status: OrderStatus | string;
  expires_at: string;
  created_at: string;
  seller_orders: SellerOrder[];
}

export interface OrderSummary {
  id: number;
  grand_total_cents: number;
  payment_status: OrderPaymentStatus | string;
  status: OrderStatus | string;
  created_at: string;
}

export interface CheckoutResponse {
  message: string;
  order: Order;
}

export interface ListOrdersResponse {
  items: OrderSummary[];
}

export interface GetOrderResponse {
  order: Order;
}

export interface ShipmentEvent {
  status: string;
  note: string;
  created_at: string;
}

export interface TrackingInfo {
  seller_order_id: number;
  shop_name: string;
  fulfillment_status: string;
  carrier: string | null;
  tracking_number: string | null;
  events: ShipmentEvent[];
}

export interface GetTrackingResponse {
  shipments: TrackingInfo[];
}
