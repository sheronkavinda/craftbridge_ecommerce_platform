export interface Shop {
  name: string;
  slug: string;
  description: string;
  contact_email: string | null;
  profile_image_url: string | null;
  banner_image_url: string | null;
}
export interface Dashboard {
  shop: Shop;
  total_products: number;
  published_products: number;
  draft_products: number;
  archived_products: number;
  low_stock_products: number;
  available_units: number;
}
export interface ProductDetails {
  category_id: number;
  title: string;
  description: string;
  price_cents: number;
}
export interface Product extends ProductDetails {
  id: number;
  status: 'draft' | 'pending_review' | 'rejected' | 'published' | 'archived';
  updated_at?: string;
  submitted_at?: string;
  reviewed_at?: string;
  rejection_reason?: string;
  currency: string;
  available_qty: number;
  reserved_qty: number;
}
export interface Category {
  id: number;
  name: string;
}
export interface Photo {
  id: number;
  image_url: string;
  alt_text: string;
}
export interface Movement {
  id: number;
  created_at: string;
  reason: string;
  available_delta: number;
  reserved_delta: number;
  actor_user_id: number | null;
}

export interface SellerOrderItem {
  id: number;
  product_id: number;
  title: string;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
}

export interface SellerAddressSnapshot {
  full_name?: string;
  phone?: string;
  address_line1?: string;
  address_line2?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  country_code?: string;
}

export interface SellerShipmentEvent {
  status: string;
  note: string;
  created_at: string;
}

export interface SellerOrder {
  id: number;
  order_id: number;
  shop_id: number;
  shop_name: string;
  subtotal_cents: number;
  shipping_cents: number;
  refunded_cents?: number;
  currency: string;
  status: 'pending_payment' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | string;
  payment_status: 'pending' | 'paid' | 'failed' | string;
  buyer_name: string;
  created_at: string;
  address_snapshot: SellerAddressSnapshot | null;
  items: SellerOrderItem[];
  carrier?: string | null;
  tracking_number?: string | null;
  shipped_at?: string | null;
  delivered_at?: string | null;
  events: SellerShipmentEvent[];
}

export interface UpdateFulfillmentRequest {
  status: 'shipped' | 'delivered';
  carrier?: string;
  tracking_number?: string;
  note?: string;
}
export function toCents(text: string): number | null {
  const parts = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!parts) return null;
  const cents = Number(parts[1] + (parts[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}
