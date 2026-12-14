// Domain types for the Integrated Commerce Platform.
// Role names in the database stay backwards compatible:
// admin = Admin/Owner, kasir = Cashier, user = Customer.

export type Role = "admin" | "kasir" | "user";
export type Channel = "online" | "pos" | "admin";
export type FulfillmentType = "pickup" | "delivery";
export type OrderStatus =
  | "PENDING_APPROVAL"
  | "PENDING_PAYMENT"
  | "CONFIRMED"
  | "PROCESSING"
  | "READY_FOR_PICKUP"
  | "SHIPPED"
  | "DELIVERED"
  | "COMPLETED"
  | "CANCELLED"
  | "FAILED"
  | "RETURN_REQUESTED"
  | "RETURNED";
export type PaymentStatus = "PENDING" | "PAID" | "EXPIRED" | "FAILED" | "CANCELLED" | "REFUNDED";
export type RefundStatus = "REQUESTED" | "APPROVED" | "PROCESSING" | "SUCCEEDED" | "FAILED";

export interface ProfileRow {
  id: string;
  display_name: string;
  username: string;
  role: Role;
  is_active: boolean;
  phone?: string | null;
  avatar_url?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parent_id: string | null;
  is_active: boolean;
  created_at: string;
}

export type AdminCategory = CategoryRow;

export interface ProductRow {
  id: number;
  nama: string;
  harga: number;
  stok: number;
  kategori: string;
  foto_url: string | null;
  sku: string | null;
  barcode: string | null;
  description: string | null;
  weight_gram: number;
  is_active: boolean;
  category_id: string | null;
  min_stock: number;
  created_at: string;
  updated_at: string;
}

export interface ProductVariantRow {
  id: string;
  product_id: number;
  name: string;
  sku: string | null;
  price_adjustment: number;
  is_active: boolean;
}

export interface InventoryRow {
  product_id: number;
  on_hand: number;
  reserved: number;
  updated_at: string;
}

export interface InventoryMovementRow {
  id: string;
  product_id: number;
  variant_id: string | null;
  change_amount: number;
  movement_type: "in" | "out" | "reserve" | "release" | "adjustment";
  reference_type: string | null;
  reference_id: string | null;
  reason: string | null;
  actor_id: string | null;
  created_at: string;
}

export interface AddressRow {
  id: string;
  customer_id: string;
  label: string;
  recipient_name: string;
  phone: string;
  address_line: string;
  city: string;
  postal_code: string;
  location_place_id: string | null;
  latitude: number | null;
  longitude: number | null;
  is_default: boolean;
  created_at: string;
}

export interface CartItemInput {
  product_id: number;
  variant_id?: string | null;
  quantity: number;
}

export interface CartItemRow extends CartItemInput {
  id: string;
  cart_id: string;
  product?: ProductRow | null;
}

export interface OrderItemRow {
  id: string;
  order_id: string;
  product_id: number | null;
  variant_id: string | null;
  product_name: string;
  sku: string | null;
  variant_name: string | null;
  quantity: number;
  unit_price: number;
  discount_total: number;
  line_total: number;
}

export interface OrderRow {
  id: string;
  order_number: string;
  customer_id: string | null;
  cashier_id: string | null;
  cashier_session_id: string | null;
  channel: Channel;
  fulfillment_type: FulfillmentType;
  shipping_address_snapshot: Record<string, unknown> | null;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  shipping_cost: number;
  shipping_distance_km?: number | null;
  service_fee: number;
  grand_total: number;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
  pickup_token: string | null;
  idempotency_key: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  order_items?: OrderItemRow[];
}

export interface PaymentRow {
  id: string;
  order_id: string;
  provider: "xendit" | "cash" | "other" | "midtrans";
  payment_method: string;
  provider_order_id: string | null;
  provider_transaction_id: string | null;
  gross_amount: number;
  transaction_status: string;
  fraud_status: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RefundRow {
  id: string;
  order_id: string;
  payment_id: string | null;
  amount: number;
  reason: string;
  status: RefundStatus;
  provider_refund_id: string | null;
  requested_by: string | null;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReceiptRow {
  id: string;
  order_id: string;
  receipt_number: string;
  public_token: string;
  channel: Channel;
  cashier_name: string | null;
  store_name: string;
  total: number;
  payment_status: PaymentStatus;
  issued_at: string;
}

export interface CashierSessionRow {
  id: string;
  cashier_id: string;
  opening_cash: number;
  expected_closing_cash: number | null;
  actual_closing_cash: number | null;
  cash_sales_total: number;
  non_cash_sales_total: number;
  difference: number | null;
  status: "OPEN" | "CLOSED";
  opened_at: string;
  closed_at: string | null;
  notes: string | null;
  approved_by: string | null;
}

export interface CouponRow {
  id: string;
  code: string;
  type: "percent" | "fixed" | "free_shipping";
  value: number;
  min_subtotal: number;
  max_discount: number | null;
  usage_limit: number | null;
  used_count: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
}

export interface StoreSettings {
  store_name: string;
  address: string;
  shipping_origin_place_id?: string | null;
  shipping_origin_latitude?: number | null;
  shipping_origin_longitude?: number | null;
  phone: string;
  email: string;
  tax_percent: number;
  service_fee: number;
  shipping_flat: number;
  currency: string;
  receipt_footer: string;
  pickup_enabled: boolean;
  delivery_enabled: boolean;
}

export interface ApiResponse<T> {
  data: T | null;
  error: string | null;
  meta: { request_id: string; [key: string]: unknown };
}

export interface CheckoutPreview {
  subtotal: number;
  discount_total: number;
  tax_total: number;
  shipping_cost: number;
  service_fee: number;
  grand_total: number;
  items: Array<{
    product_id: number;
    product_name: string;
    sku: string | null;
    variant_id: string | null;
    variant_name: string | null;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
}
