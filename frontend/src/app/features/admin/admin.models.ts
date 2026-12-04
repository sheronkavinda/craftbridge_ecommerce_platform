export interface ApiResponse<T> {
  data: T;
  error?: string;
  message?: string;
}

export interface AdminOrderSummary {
  id: number;
  status: string;
  payment_status: string;
  grand_total_cents: number;
  currency: string;
  created_at: string;
  seller_order_count: number;
}

export interface AdminOrderPage {
  items: AdminOrderSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminOrderDetail {
  id: number; status: string; payment_status: string; subtotal_cents: number;
  shipping_total_cents: number; grand_total_cents: number; currency: string;
  created_at: string; seller_orders: AdminSellerOrderDetail[]; payment: AdminOrderPayment;
}

export interface AdminSellerOrderDetail {
  id: number; shop_id: number; shop_name: string; status: string;
  subtotal_cents: number; shipping_cents: number;
  shipment_status: string | null; carrier: string | null; tracking_reference: string | null;
  items: AdminOrderItemDetail[];
}

export interface AdminOrderItemDetail {
  id: number; product_id: number; title: string; unit_price_cents: number;
  quantity: number; line_total_cents: number;
}

export interface AdminOrderPayment {
  provider_reference: string | null; captured_amount_cents: number;
  completed_refund_total_cents: number; net_captured_cents: number;
  remaining_refundable_cents: number; refunds: AdminOrderRefund[];
}

export interface AdminOrderRefund {
  id: string; amount_cents: number; status: string; reason: string; date: string;
}

export interface PendingProduct {
  id: number;
  title: string;
  description: string;
  status: string;
  shop_name: string;
  category_name: string;
  price_cents: number;
  currency: string;
  image_url: string;
  submitted_at: string;
  available_qty: number;
}

export interface PendingProductPage {
  items: PendingProduct[];
  total: number;
  limit: number;
  offset: number;
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: 'BUYER' | 'SELLER' | 'ADMIN' | string;
  status: 'ACTIVE' | 'DISABLED' | string;
  created_at: string;
}

export interface UpdateUserStatusPayload {
  status: 'ACTIVE' | 'DISABLED';
  reason?: string;
}

export type UserRole = 'BUYER' | 'SELLER' | 'ADMIN';

export interface UpdateUserRolePayload {
  role: UserRole;
}

export interface SellerApplication {
  id: string;
  user_id: string;
  user_name?: string;
  user_email?: string;
  store_name: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | string;
  notes: string;
  submitted_at: string;
  reviewed_at?: string;
}

export interface UpdateSellerStatusPayload {
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  notes?: string;
}

export interface RefundRecord {
  id: string;
  order_id: string;
  amount: number;
  amount_cents?: number;
  currency?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'PROCESSED' | 'COMPLETED' | string;
  reason: string;
  created_at: string;
  reviewed_at?: string;
  decided_at?: string;
}

export interface UpdateRefundStatusPayload {
  status: 'REJECTED';
  reason?: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  is_active: boolean;
  created_at: string;
}

export interface CategoryPayload {
  name: string;
  slug?: string;
  description?: string;
  is_active?: boolean;
}

export interface RevenueSummary {
  gross_verified_payments: number;
  total_refunds: number;
  net_revenue: number;
  verified_payment_count: number;
  refund_count: number;
  start_date?: string;
  end_date?: string;
  generated_at: string;
}

export interface DailyRevenuePoint {
  date: string;
  verified_payments: number;
  refunds: number;
  net_revenue: number;
}

export interface SellerSalesReport {
  seller_id: string;
  store_name: string;
  order_count: number;
  verified_payments: number;
  refunds: number;
  net_revenue: number;
}

export interface AuditLog {
  id: number;
  actor_id: string;
  actor_name: string;
  action: string;
  target: string;
  outcome: 'SUCCESS' | 'FAILURE' | string;
  request_id: string;
  details: string;
  created_at: string;
}

export interface DashboardUserRoleCounts {
  BUYER: number;
  SELLER: number;
  ADMIN: number;
}

export interface DashboardUserStats {
  total: number;
  active: number;
  suspended: number;
  by_role: DashboardUserRoleCounts;
}

export interface DashboardSellerStats {
  pending: number;
  approved: number;
  rejected: number;
  suspended: number;
}

export interface DashboardRefundStats {
  pending_count: number;
  pending_amount: number;
}

export interface DashboardCategoryStats {
  total: number;
  active: number;
}

export interface DashboardSummary {
  users: DashboardUserStats;
  sellers: DashboardSellerStats;
  refunds: DashboardRefundStats;
  categories: DashboardCategoryStats;
  revenue: RevenueSummary;
  recent_activity: AuditLog[];
  generated_at: string;
}
