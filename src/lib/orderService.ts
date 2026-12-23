import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  DEFAULT_DELIVERY_FOR_ORDER_STATUS,
  DEFAULT_SHIPPING_ADDRESS,
  formatINR,
  type AdminRecord,
  type DeliveryStatus,
  type NotificationRecord,
  type NotificationType,
  type OrderItem,
  type OrderRecord,
  type OrderStatus,
  type OrderTimelineEvent,
  type UserProfile,
} from '../types/orderwise';

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (ts && typeof ts === 'object' && 'seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? Date.now() : parsed;
  }
  return Date.now();
}

function clampStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}

export function generateUniqueOrderNumber(): string {
  const year = new Date().getFullYear();
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `ORD-${year}-${suffix}`;
}

export function generateTrackingNumber(carrier: string): string {
  const prefix = carrier.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'OWX';
  const digits = Math.floor(100000000 + Math.random() * 900000000);
  return `${prefix}-${digits}`;
}

export function defaultEstimatedDelivery(daysFromNow = 4): string {
  const target = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  return target.toISOString().slice(0, 10);
}

export function mapOrderDoc(id: string, data: Record<string, unknown>): OrderRecord {
  const items = Array.isArray(data.items)
    ? (data.items as OrderItem[]).map((i) => ({
        sku: String(i.sku || 'SKU-001'),
        name: String(i.name || 'Item'),
        quantity: Number(i.quantity || 1),
        unitPrice: Number(i.unitPrice || 0),
      }))
    : [];

  const timeline = Array.isArray(data.timeline)
    ? (data.timeline as OrderTimelineEvent[]).map((t) => ({
        status: (t.status || 'confirmed') as OrderStatus,
        label: String(t.label || 'Order updated'),
        location: String(t.location || 'Fulfillment Center'),
        timestamp: String(t.timestamp || new Date().toISOString()),
      }))
    : [];

  return {
    id,
    orderNumber: String(data.orderNumber || id),
    customerId: String(data.customerId || ''),
    customerName: String(data.customerName || 'Customer'),
    customerEmail: String(data.customerEmail || ''),
    shippingAddress: String(data.shippingAddress || ''),
    itemSummary: String(data.itemSummary || ''),
    items,
    totalAmount: Number(data.totalAmount || 0),
    status: (data.status || 'confirmed') as OrderStatus,
    deliveryStatus: (data.deliveryStatus || 'label_created') as DeliveryStatus,
    carrier: String(data.carrier || 'OrderWise Priority'),
    trackingNumber: String(data.trackingNumber || ''),
    estimatedDelivery: String(data.estimatedDelivery || ''),
    notes: typeof data.notes === 'string' ? data.notes : undefined,
    timeline,
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export function mapNotificationDoc(id: string, data: Record<string, unknown>): NotificationRecord {
  return {
    id,
    userId: String(data.userId || ''),
    orderId: String(data.orderId || ''),
    orderNumber: String(data.orderNumber || ''),
    type: (data.type || 'system') as NotificationType,
    title: String(data.title || ''),
    message: String(data.message || ''),
    read: Boolean(data.read),
    createdAtMs: toMillis(data.createdAt),
  };
}

export function mapUserProfileDoc(id: string, data: Record<string, unknown>): UserProfile {
  return {
    uid: String(data.uid || id),
    email: String(data.email || ''),
    displayName: String(data.displayName || 'Customer'),
    phone: typeof data.phone === 'string' ? data.phone : '',
    shippingAddress: typeof data.shippingAddress === 'string' ? data.shippingAddress : '',
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export async function checkIsAdmin(user: User): Promise<boolean> {
  if (!user.emailVerified) return false;
  if (user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function ensureUserProfile(user: User, preferredName?: string): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return mapUserProfileDoc(snap.id, snap.data());
    }
    const email = clampStr(user.email || 'user@orderwise.app', 200);
    const displayName = clampStr(
      preferredName || user.displayName || email.split('@')[0] || 'Customer',
      100
    );
    await setDoc(ref, {
      uid: user.uid,
      email,
      displayName,
      phone: '',
      shippingAddress: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const createdSnap = await getDoc(ref);
    if (createdSnap.exists()) {
      return mapUserProfileDoc(createdSnap.id, createdSnap.data());
    }
    return {
      uid: user.uid,
      email,
      displayName,
      phone: '',
      shippingAddress: '',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: { displayName: string; phone: string; shippingAddress: string }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: clampStr(updates.displayName, 100) || 'Customer',
      phone: clampStr(updates.phone, 40),
      shippingAddress: clampStr(updates.shippingAddress, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createOrderWithNotification(
  user: User,
  profile: UserProfile | null,
  input: {
    items: OrderItem[];
    shippingAddress: string;
    carrier?: string;
    notes?: string;
  }
): Promise<OrderRecord> {
  const sanitizedItems = input.items
    .slice(0, 20)
    .filter((item) => item.name.trim().length > 0 && item.quantity > 0 && item.unitPrice > 0)
    .map((item) => ({
      sku: clampStr(item.sku || 'OW-CUSTOM', 32),
      name: clampStr(item.name, 120),
      quantity: Math.min(99, Math.max(1, Math.round(item.quantity))),
      unitPrice: Number(item.unitPrice.toFixed(2)),
    }));

  if (sanitizedItems.length === 0) {
    throw new Error('Please add at least one valid item to your order.');
  }

  const totalAmount = Number(
    sanitizedItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0).toFixed(2)
  );
  const itemSummary = clampStr(
    sanitizedItems.map((i) => `${i.quantity}x ${i.name}`).join(', '),
    250
  );
  const orderNumber = generateUniqueOrderNumber();
  const carrier = clampStr(input.carrier || 'OrderWise Priority', 80);
  const trackingNumber = generateTrackingNumber(carrier);
  const estimatedDelivery = defaultEstimatedDelivery(4);
  const customerName = clampStr(profile?.displayName || user.displayName || 'Customer', 100);
  const customerEmail = clampStr(user.email || profile?.email || '', 200);
  const shippingAddress = clampStr(input.shippingAddress, 300);

  if (shippingAddress.length < 4) {
    throw new Error('Please provide a valid shipping address (at least 4 characters).');
  }

  const nowIso = new Date().toISOString();
  const initialTimeline: OrderTimelineEvent[] = [
    {
      status: 'confirmed',
      label: 'Order confirmed and queued for fulfillment',
      location: 'Bengaluru Distribution Hub',
      timestamp: nowIso,
    },
  ];

  const orderRef = doc(collection(db, 'orders'));
  const notifRef = doc(collection(db, 'notifications'));

  const orderPayload: Record<string, unknown> = {
    orderNumber,
    customerId: user.uid,
    customerName,
    customerEmail,
    shippingAddress,
    itemSummary,
    items: sanitizedItems,
    totalAmount,
    status: 'confirmed',
    deliveryStatus: 'label_created',
    carrier,
    trackingNumber,
    estimatedDelivery,
    timeline: initialTimeline,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.notes && input.notes.trim()) {
    orderPayload.notes = clampStr(input.notes, 500);
  }

  const notifPayload = {
    userId: user.uid,
    orderId: orderRef.id,
    orderNumber,
    type: 'confirmed' as NotificationType,
    title: `Order ${orderNumber} Confirmed`,
    message: `Your order for ${itemSummary} (${formatINR(totalAmount)}) has been confirmed. Tracking: ${trackingNumber}.`,
    read: false,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(orderRef, orderPayload);
    batch.set(notifRef, notifPayload);
    await batch.commit();

    return {
      id: orderRef.id,
      orderNumber,
      customerId: user.uid,
      customerName,
      customerEmail,
      shippingAddress,
      itemSummary,
      items: sanitizedItems,
      totalAmount,
      status: 'confirmed',
      deliveryStatus: 'label_created',
      carrier,
      trackingNumber,
      estimatedDelivery,
      notes: input.notes?.trim() ? clampStr(input.notes, 500) : undefined,
      timeline: initialTimeline,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orders/${orderRef.id}`);
  }
}

export async function cancelCustomerOrder(order: OrderRecord, reason?: string): Promise<void> {
  const orderPath = `orders/${order.id}`;
  const nowIso = new Date().toISOString();
  const nextTimeline = [
    ...order.timeline.slice(-11),
    {
      status: 'cancelled' as OrderStatus,
      label: 'Order cancelled by customer before dispatch',
      location: 'Customer Portal',
      timestamp: nowIso,
    },
  ];

  const notifRef = doc(collection(db, 'notifications'));
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', order.id), {
      status: 'cancelled',
      deliveryStatus: 'cancelled',
      timeline: nextTimeline,
      notes: clampStr(reason || order.notes || 'Cancelled by customer', 500),
      updatedAt: serverTimestamp(),
    });
    batch.set(notifRef, {
      userId: order.customerId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      type: 'cancelled',
      title: `Order ${order.orderNumber} Cancelled`,
      message: `Your order ${order.orderNumber} has been cancelled as requested.`,
      read: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, orderPath);
  }
}

function buildStatusNotificationCopy(
  orderNumber: string,
  status: OrderStatus,
  carrier: string,
  trackingNumber: string,
  estimatedDelivery: string
): { title: string; message: string } {
  switch (status) {
    case 'confirmed':
      return {
        title: `Order ${orderNumber} Confirmed`,
        message: `Order ${orderNumber} is confirmed and awaiting warehouse intake.`,
      };
    case 'processing':
      return {
        title: `Order ${orderNumber} Processing`,
        message: `Items for ${orderNumber} are being picked and packed for ${carrier}.`,
      };
    case 'shipped':
      return {
        title: `Order ${orderNumber} Shipped`,
        message: `Dispatched via ${carrier} (Tracking ${trackingNumber}). Estimated delivery: ${estimatedDelivery}.`,
      };
    case 'out_for_delivery':
      return {
        title: `Order ${orderNumber} Out for Delivery`,
        message: `Your ${carrier} courier is out for delivery today with order ${orderNumber}.`,
      };
    case 'delivered':
      return {
        title: `Order ${orderNumber} Delivered`,
        message: `Order ${orderNumber} has been delivered to your shipping address.`,
      };
    case 'cancelled':
      return {
        title: `Order ${orderNumber} Cancelled`,
        message: `Order ${orderNumber} has been cancelled by operations.`,
      };
  }
}

export async function adminUpdateOrderStatus(
  order: OrderRecord,
  updates: {
    status: OrderStatus;
    deliveryStatus?: DeliveryStatus;
    carrier: string;
    trackingNumber: string;
    estimatedDelivery: string;
    location: string;
    notes?: string;
  }
): Promise<void> {
  const orderPath = `orders/${order.id}`;
  const resolvedDelivery =
    updates.deliveryStatus || DEFAULT_DELIVERY_FOR_ORDER_STATUS[updates.status];
  const carrier = clampStr(updates.carrier || order.carrier, 80);
  const trackingNumber = clampStr(updates.trackingNumber || order.trackingNumber, 80);
  const estimatedDelivery = clampStr(updates.estimatedDelivery || order.estimatedDelivery, 40);
  const location = clampStr(updates.location || 'Regional Transit Hub', 100);
  const nowIso = new Date().toISOString();

  const statusChanged = updates.status !== order.status;
  const label = statusChanged
    ? `Status updated to ${updates.status.replace(/_/g, ' ')}`
    : `Shipment details updated (${resolvedDelivery.replace(/_/g, ' ')})`;

  const nextTimeline = [
    ...order.timeline.slice(-11),
    {
      status: updates.status,
      label: clampStr(label, 120),
      location,
      timestamp: nowIso,
    },
  ];

  const { title, message } = buildStatusNotificationCopy(
    order.orderNumber,
    updates.status,
    carrier,
    trackingNumber,
    estimatedDelivery
  );

  const notifRef = doc(collection(db, 'notifications'));
  const updatePayload: Record<string, unknown> = {
    status: updates.status,
    deliveryStatus: resolvedDelivery,
    carrier,
    trackingNumber,
    estimatedDelivery,
    timeline: nextTimeline,
    updatedAt: serverTimestamp(),
  };

  if (typeof updates.notes === 'string') {
    updatePayload.notes = clampStr(updates.notes, 500);
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', order.id), updatePayload);
    batch.set(notifRef, {
      userId: order.customerId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      type: updates.status,
      title: clampStr(title, 120),
      message: clampStr(message, 400),
      read: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, orderPath);
  }
}

/**
 * Updates multiple orders to a target fulfillment status and notifies each customer.
 * Uses parallel updates over adminUpdateOrderStatus so every order maintains full timeline integrity.
 */
export async function adminBulkUpdateOrders(
  orders: OrderRecord[],
  targetStatus: OrderStatus,
  location = 'Bengaluru Distribution Hub'
): Promise<number> {
  if (orders.length === 0) return 0;
  await Promise.all(
    orders.map((order) =>
      adminUpdateOrderStatus(order, {
        status: targetStatus,
        deliveryStatus: DEFAULT_DELIVERY_FOR_ORDER_STATUS[targetStatus],
        carrier: order.carrier,
        trackingNumber: order.trackingNumber,
        estimatedDelivery: order.estimatedDelivery,
        location,
        notes: order.notes,
      })
    )
  );
  return orders.length;
}

export async function markNotificationRead(notificationId: string, read: boolean): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(notifications: NotificationRecord[]): Promise<void> {
  const unread = notifications.filter((n) => !n.read).slice(0, 50);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const notif of unread) {
      batch.update(doc(db, 'notifications', notif.id), { read: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

export async function deleteNotification(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await deleteDoc(doc(db, 'notifications', notificationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAllCustomerProfiles(): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'users'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapUserProfileDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function fetchAllAdmins(): Promise<AdminRecord[]> {
  try {
    const q = query(collection(db, 'admins'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      uid: String(d.data().uid || d.id),
      email: String(d.data().email || ''),
      grantedBy: String(d.data().grantedBy || ''),
      createdAtMs: toMillis(d.data().createdAt),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admins');
  }
}

export async function grantAdminRole(
  targetUid: string,
  targetEmail: string,
  grantedByUid: string
): Promise<void> {
  const path = `admins/${targetUid}`;
  try {
    await setDoc(doc(db, 'admins', targetUid), {
      uid: targetUid,
      email: clampStr(targetEmail, 200),
      grantedBy: grantedByUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeAdminRole(targetUid: string): Promise<void> {
  const path = `admins/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedSampleOrdersForCustomer(user: User, profile: UserProfile | null): Promise<void> {
  const existing = await getDocs(
    query(collection(db, 'orders'), where('customerId', '==', user.uid), limit(1))
  );
  if (!existing.empty) {
    throw new Error('You already have orders on this account.');
  }

  const address = clampStr(
    profile?.shippingAddress || DEFAULT_SHIPPING_ADDRESS,
    300
  );
  const customerName = clampStr(profile?.displayName || user.displayName || 'Customer', 100);
  const customerEmail = clampStr(user.email || 'customer@orderwise.app', 200);
  const now = Date.now();

  const samples: Array<{
    items: OrderItem[];
    carrier: string;
    notes: string;
    daysOffset: number;
  }> = [
    {
      items: [
        { sku: 'OW-DOCK-01', name: 'Precision Thunderbolt 4 Hub', quantity: 1, unitPrice: 18999 },
        { sku: 'OW-MATT-05', name: 'Merino Wool & Leather Desk Mat', quantity: 1, unitPrice: 3499 },
      ],
      carrier: 'OrderWise Priority',
      notes: 'Deliver to main reception desk.',
      daysOffset: 3,
    },
    {
      items: [
        { sku: 'OW-KEYB-02', name: 'Tactile Aluminum Mechanical Keyboard', quantity: 1, unitPrice: 12499 },
      ],
      carrier: 'BlueDart Express',
      notes: 'Call before arrival.',
      daysOffset: 5,
    },
  ];

  try {
    const batch = writeBatch(db);
    for (let i = 0; i < samples.length; i += 1) {
      const sample = samples[i];
      const orderRef = doc(collection(db, 'orders'));
      const notifRef = doc(collection(db, 'notifications'));
      const orderNumber = generateUniqueOrderNumber();
      const trackingNumber = generateTrackingNumber(sample.carrier);
      const totalAmount = Number(
        sample.items.reduce((s, item) => s + item.quantity * item.unitPrice, 0).toFixed(2)
      );
      const itemSummary = sample.items.map((it) => `${it.quantity}x ${it.name}`).join(', ');
      const estimatedDelivery = defaultEstimatedDelivery(sample.daysOffset);
      const timeline: OrderTimelineEvent[] = [
        {
          status: 'confirmed',
          label: 'Order confirmed and queued for fulfillment',
          location: 'Bengaluru Distribution Hub',
          timestamp: new Date(now - i * 3600000).toISOString(),
        },
      ];

      batch.set(orderRef, {
        orderNumber,
        customerId: user.uid,
        customerName,
        customerEmail,
        shippingAddress: address,
        itemSummary,
        items: sample.items,
        totalAmount,
        status: 'confirmed',
        deliveryStatus: 'label_created',
        carrier: sample.carrier,
        trackingNumber,
        estimatedDelivery,
        notes: sample.notes,
        timeline,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(notifRef, {
        userId: user.uid,
        orderId: orderRef.id,
        orderNumber,
        type: 'confirmed',
        title: `Order ${orderNumber} Confirmed`,
        message: `Your sample order (${itemSummary}) has been confirmed. Tracking: ${trackingNumber}.`,
        read: false,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'orders');
  }
}
