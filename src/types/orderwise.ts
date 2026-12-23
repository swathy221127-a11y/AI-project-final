export type OrderStatus =
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type DeliveryStatus =
  | 'label_created'
  | 'in_warehouse'
  | 'in_transit'
  | 'local_courier'
  | 'delivered'
  | 'cancelled';

export type NotificationType =
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'system';

export interface OrderItem {
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface OrderTimelineEvent {
  status: OrderStatus;
  label: string;
  location: string;
  timestamp: string;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  shippingAddress: string;
  itemSummary: string;
  items: OrderItem[];
  totalAmount: number;
  status: OrderStatus;
  deliveryStatus: DeliveryStatus;
  carrier: string;
  trackingNumber: string;
  estimatedDelivery: string;
  notes?: string;
  timeline: OrderTimelineEvent[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  phone: string;
  shippingAddress: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AdminRecord {
  uid: string;
  email: string;
  grantedBy: string;
  createdAtMs: number;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  orderId: string;
  orderNumber: string;
  type: NotificationType;
  title: string;
  message: string;
  read: boolean;
  createdAtMs: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  toolsUsed?: string[];
  isError?: boolean;
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrCompactFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

/** Formats a numeric amount in Indian Rupees (e.g. ₹18,999.00). */
export function formatINR(amount: number): string {
  return inrFormatter.format(Number.isFinite(amount) ? amount : 0);
}

/** Formats a numeric amount in whole Indian Rupees (e.g. ₹18,999) for KPI tiles. */
export function formatINRCompact(amount: number): string {
  return inrCompactFormatter.format(Number.isFinite(amount) ? amount : 0);
}

export const DEFAULT_SHIPPING_ADDRESS =
  '42 Residency Road, Ashok Nagar, Bengaluru, KA 560025';

export const SUPPORTED_CARRIERS = [
  'OrderWise Priority',
  'BlueDart Express',
  'Delhivery Air',
  'DTDC Surface',
];

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; textClass: string; barClass: string; stepIndex: number }
> = {
  confirmed: {
    label: 'Confirmed',
    textClass: 'text-blue-700',
    barClass: 'bg-blue-600',
    stepIndex: 0,
  },
  processing: {
    label: 'Processing',
    textClass: 'text-amber-700',
    barClass: 'bg-amber-500',
    stepIndex: 1,
  },
  shipped: {
    label: 'Shipped',
    textClass: 'text-indigo-700',
    barClass: 'bg-indigo-600',
    stepIndex: 2,
  },
  out_for_delivery: {
    label: 'Out for Delivery',
    textClass: 'text-sky-700',
    barClass: 'bg-sky-600',
    stepIndex: 3,
  },
  delivered: {
    label: 'Delivered',
    textClass: 'text-emerald-700',
    barClass: 'bg-emerald-600',
    stepIndex: 4,
  },
  cancelled: {
    label: 'Cancelled',
    textClass: 'text-rose-700',
    barClass: 'bg-rose-500',
    stepIndex: -1,
  },
};

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  label_created: 'Label Created',
  in_warehouse: 'In Fulfillment Warehouse',
  in_transit: 'In Carrier Transit',
  local_courier: 'With Local Courier',
  delivered: 'Delivered to Recipient',
  cancelled: 'Shipment Cancelled',
};

export const DEFAULT_DELIVERY_FOR_ORDER_STATUS: Record<OrderStatus, DeliveryStatus> = {
  confirmed: 'label_created',
  processing: 'in_warehouse',
  shipped: 'in_transit',
  out_for_delivery: 'local_courier',
  delivered: 'delivered',
  cancelled: 'cancelled',
};

export const CATALOG_PRODUCTS: OrderItem[] = [
  { sku: 'OW-DOCK-01', name: 'Precision Thunderbolt 4 Hub', quantity: 1, unitPrice: 18999 },
  { sku: 'OW-KEYB-02', name: 'Tactile Aluminum Mechanical Keyboard', quantity: 1, unitPrice: 12499 },
  { sku: 'OW-MON-03', name: 'Articulating Dual-Arm Monitor Mount', quantity: 1, unitPrice: 9499 },
  { sku: 'OW-LAMP-04', name: 'Architectural Asymmetric Desk Light', quantity: 1, unitPrice: 6499 },
  { sku: 'OW-MATT-05', name: 'Merino Wool & Leather Desk Mat', quantity: 1, unitPrice: 3499 },
  { sku: 'OW-WEBC-06', name: '4K Studio Optics Conference Camera', quantity: 1, unitPrice: 14999 },
];
