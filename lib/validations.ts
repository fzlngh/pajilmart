import { z } from "zod";

const uuid = z.string().uuid();
const money = z.number().int().nonnegative().max(9_007_199_254_740_991);
const positiveInt = z.number().int().positive().max(100_000);

export const registerSchema = z.object({
  full_name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  phone: z.string().trim().max(30).optional().nullable(),
});

export const cartItemSchema = z.object({
  product_id: z.number().int().positive(),
  variant_id: uuid.optional().nullable(),
  quantity: positiveInt,
});

export const cartItemsSchema = z.array(cartItemSchema).min(1).max(100);

export const checkoutPreviewSchema = z.object({
  items: cartItemsSchema,
  fulfillment_type: z.enum(["pickup", "delivery"]).default("pickup"),
  address_id: uuid.optional().nullable(),
  coupon_code: z.string().trim().max(40).optional().nullable(),
});

export const checkoutSchema = checkoutPreviewSchema.extend({
  idempotency_key: z.string().trim().min(8).max(120),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const paymentCreateSchema = z.object({
  order_id: uuid,
  payment_method: z.string().trim().min(1).max(60).optional().nullable(),
});

export const posTransactionSchema = z.object({
  items: cartItemsSchema,
  payment_method: z.enum(["cash", "xendit", "other"]),
  paid_amount: money.default(0),
  customer_id: uuid.optional().nullable(),
  session_id: uuid.optional().nullable(),
  idempotency_key: z.string().trim().min(8).max(120),
  discount: money.optional().default(0),
});

export const openSessionSchema = z.object({
  opening_cash: money,
  notes: z.string().trim().max(300).optional().nullable(),
});

export const closeSessionSchema = z.object({
  session_id: uuid,
  actual_closing_cash: money,
  notes: z.string().trim().max(300).optional().nullable(),
});

export const cashMovementSchema = z.object({
  session_id: uuid,
  type: z.enum(["in", "out"]),
  amount: money.refine((v) => v > 0, "Amount must be positive"),
  reason: z.string().trim().min(3).max(200),
});

export const createCashierSchema = z.object({
  full_name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(255),
  username: z.string().trim().regex(/^[a-z0-9_]{3,32}$/),
  password: z.string().min(8).max(128),
  role: z.enum(["admin", "kasir"]).default("kasir"),
});

export const updateCashierSchema = z.object({
  user_id: uuid,
  full_name: z.string().trim().min(1).max(100).optional(),
  role: z.enum(["admin", "kasir", "user"]).optional(),
  is_active: z.boolean().optional(),
});

export const productSchema = z.object({
  nama: z.string().trim().min(1).max(200),
  harga: money,
  stok: z.number().int().nonnegative().optional(),
  kategori: z.string().trim().min(1).max(100).default("Umum"),
  category_id: uuid.optional().nullable(),
  foto_url: z.string().trim().max(2048).optional().nullable(),
  sku: z.string().trim().max(80).optional().nullable(),
  barcode: z.string().trim().max(80).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  weight_gram: z.number().int().nonnegative().max(1_000_000).optional(),
  is_active: z.boolean().optional(),
  min_stock: z.number().int().nonnegative().optional(),
});

export const categorySchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: z.string().trim().regex(/^[a-z0-9-]{1,100}$/),
  description: z.string().trim().max(500).optional().nullable(),
  parent_id: uuid.optional().nullable(),
  is_active: z.boolean().optional(),
});

export const stockAdjustSchema = z.object({
  product_id: z.number().int().positive(),
  change_amount: z.number().int().refine((v) => v !== 0, "Amount cannot be zero"),
  reason: z.string().trim().min(3).max(200),
});

export const addressSchema = z.object({
  label: z.string().trim().min(1).max(50),
  recipient_name: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(6).max(30),
  address_line: z.string().trim().min(5).max(300),
  city: z.string().trim().min(2).max(100),
  postal_code: z.string().trim().max(20),
  location_place_id: z.string().trim().min(1).max(255).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  is_default: z.boolean().optional(),
});

export const refundSchema = z.object({
  order_id: uuid,
  amount: money.refine((v) => v > 0, "Amount must be positive"),
  reason: z.string().trim().min(5).max(500),
  action: z.enum(["request", "approve", "process"]).default("request"),
});

export const couponSchema = z.object({
  code: z.string().trim().min(3).max(40).regex(/^[A-Z0-9_-]+$/),
  type: z.enum(["percent", "fixed", "free_shipping"]),
  value: z.number().int().nonnegative(),
  min_subtotal: money.optional(),
  max_discount: money.optional().nullable(),
  usage_limit: z.number().int().positive().optional().nullable(),
  starts_at: z.string().datetime().optional().nullable(),
  ends_at: z.string().datetime().optional().nullable(),
  is_active: z.boolean().optional(),
});

export const storeSettingsSchema = z.object({
  store_name: z.string().trim().min(1).max(100),
  address: z.string().trim().max(300),
  shipping_origin_place_id: z.string().trim().min(1).max(255).optional().nullable(),
  shipping_origin_latitude: z.number().min(-90).max(90).optional().nullable(),
  shipping_origin_longitude: z.number().min(-180).max(180).optional().nullable(),
  phone: z.string().trim().max(30),
  email: z.string().trim().email().max(255),
  tax_percent: z.number().min(0).max(100),
  service_fee: money,
  shipping_flat: money,
  receipt_footer: z.string().trim().max(300),
  pickup_enabled: z.boolean(),
  delivery_enabled: z.boolean(),
});

export const orderStatusSchema = z.object({
  order_id: uuid,
  order_status: z.enum([
    "PENDING_APPROVAL", "PENDING_PAYMENT", "CONFIRMED", "PROCESSING", "READY_FOR_PICKUP",
    "SHIPPED", "DELIVERED", "COMPLETED", "CANCELLED", "FAILED",
    "RETURN_REQUESTED", "RETURNED",
  ]),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const shippingApprovalSchema = z.object({
  distance_km: z.number().positive().max(1000),
});

export const shippingQuoteSchema = z.object({
  address_id: uuid,
  items: cartItemsSchema,
  coupon_code: z.string().trim().max(40).optional().nullable(),
});

export const cancelOrderSchema = z.object({
  order_id: uuid,
  reason: z.string().trim().max(300).optional().nullable(),
});

export const profileSchema = z.object({
  display_name: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(30).optional().nullable(),
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type PosTransactionInput = z.infer<typeof posTransactionSchema>;
