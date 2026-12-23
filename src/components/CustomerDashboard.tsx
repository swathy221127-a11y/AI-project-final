import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowUpDown,
  CheckCircle2,
  Database,
  MessageSquare,
  Package,
  Plus,
  Search,
  User as UserIcon,
} from 'lucide-react';
import {
  DEFAULT_SHIPPING_ADDRESS,
  DELIVERY_STATUS_LABELS,
  formatINR,
  formatINRCompact,
  ORDER_STATUS_META,
  type OrderRecord,
  type OrderStatus,
  type UserProfile,
} from '../types/orderwise';
import { OrderTrackingTimeline } from './OrderTrackingTimeline';
import { seedSampleOrdersForCustomer, updateUserProfile } from '../lib/orderService';

interface CustomerDashboardProps {
  section: 'overview' | 'orders' | 'profile';
  user: User;
  profile: UserProfile | null;
  orders: OrderRecord[];
  ordersLoading: boolean;
  isAdmin: boolean;
  onSelectOrder: (order: OrderRecord) => void;
  onOpenCreateOrder: () => void;
  onOpenAssistant: (prompt?: string) => void;
  onNavigateOrders: () => void;
  onProfileUpdated: (updated: UserProfile) => void;
  onFeedback: (type: 'success' | 'error', text: string) => void;
}

type SortKey = 'newest' | 'oldest' | 'highest' | 'lowest';

const STATUS_FILTERS: Array<{ value: 'all' | OrderStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'processing', label: 'Processing' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'out_for_delivery', label: 'Out for Delivery' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

export function CustomerDashboard({
  section,
  user,
  profile,
  orders,
  ordersLoading,
  isAdmin,
  onSelectOrder,
  onOpenCreateOrder,
  onOpenAssistant,
  onNavigateOrders,
  onProfileUpdated,
  onFeedback,
}: CustomerDashboardProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [seeding, setSeeding] = useState(false);

  // Profile form state
  const [displayName, setDisplayName] = useState(profile?.displayName || user.displayName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [shippingAddress, setShippingAddress] = useState(profile?.shippingAddress || '');

  useEffect(() => {
    setDisplayName(profile?.displayName || user.displayName || '');
    setPhone(profile?.phone || '');
    setShippingAddress(profile?.shippingAddress || '');
  }, [profile, user.displayName]);

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const metrics = useMemo(() => {
    const activeOrders = orders.filter(
      (o) => o.status !== 'delivered' && o.status !== 'cancelled'
    );
    const inTransit = orders.filter(
      (o) => o.status === 'shipped' || o.status === 'out_for_delivery'
    ).length;
    const delivered = orders.filter((o) => o.status === 'delivered').length;
    const nonCancelled = orders.filter((o) => o.status !== 'cancelled');
    const totalSpend = nonCancelled.reduce((sum, o) => sum + o.totalAmount, 0);
    const avgOrderValue = nonCancelled.length > 0 ? totalSpend / nonCancelled.length : 0;

    return {
      active: activeOrders.length,
      inTransit,
      delivered,
      totalSpend,
      avgOrderValue,
    };
  }, [orders]);

  const activeSpotlightOrder = useMemo(() => {
    return (
      orders.find((o) => o.status !== 'delivered' && o.status !== 'cancelled') || orders[0] || null
    );
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.itemSummary.toLowerCase().includes(q) ||
        o.trackingNumber.toLowerCase().includes(q) ||
        o.carrier.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') return a.createdAtMs - b.createdAtMs;
      if (sortBy === 'highest') return b.totalAmount - a.totalAmount;
      if (sortBy === 'lowest') return a.totalAmount - b.totalAmount;
      return b.createdAtMs - a.createdAtMs;
    });
  }, [orders, searchQuery, statusFilter, sortBy]);

  const handleLoadSamples = async () => {
    setSeeding(true);
    try {
      await seedSampleOrdersForCustomer(user, profile);
      onFeedback('success', '2 sample orders added to your account.');
    } catch (err) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'Unable to load sample orders.'
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    if (!displayName.trim()) {
      setProfileMsg({ type: 'error', text: 'Display name cannot be empty.' });
      return;
    }
    setSavingProfile(true);
    try {
      await updateUserProfile(user.uid, {
        displayName: displayName.trim(),
        phone: phone.trim(),
        shippingAddress: shippingAddress.trim(),
      });
      onProfileUpdated({
        uid: user.uid,
        email: profile?.email || user.email || '',
        displayName: displayName.trim(),
        phone: phone.trim(),
        shippingAddress: shippingAddress.trim(),
        createdAtMs: profile?.createdAtMs || Date.now(),
        updatedAtMs: Date.now(),
      });
      setProfileMsg({ type: 'success', text: 'Profile and default shipping address updated.' });
    } catch (err) {
      setProfileMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  if (section === 'profile') {
    return (
      <div className="max-w-3xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Customer Profile</h1>
          <p className="text-sm text-slate-600 mt-1">
            Manage your contact information and default delivery address used for new orders.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-200">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
                <UserIcon className="w-5 h-5" />
              </div>
              <div>
                <p className="font-medium text-slate-900">
                  {profile?.displayName || user.displayName || 'Customer'}
                </p>
                <p className="text-xs text-slate-500">
                  {user.email} · {isAdmin ? 'Admin & Customer Role' : 'Verified Customer'}
                </p>
              </div>
            </div>
            <span className="text-xs font-mono text-slate-500">
              UID: {user.uid.slice(0, 10)}…
            </span>
          </div>

          {profileMsg && (
            <div
              className={`flex items-start gap-2.5 p-3.5 rounded-lg border text-sm ${
                profileMsg.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              {profileMsg.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              )}
              <span>{profileMsg.text}</span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="profile-name"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Full Name
                </label>
                <input
                  id="profile-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="profile-phone"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Phone Number
                </label>
                <input
                  id="profile-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98450 12345"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="profile-address"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Default Shipping Address
              </label>
              <input
                id="profile-address"
                type="text"
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder={DEFAULT_SHIPPING_ADDRESS}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={savingProfile}
                className="px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {savingProfile ? 'Saving Changes...' : 'Save Profile'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Overview KPIs */}
      {section === 'overview' && (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-semibold text-slate-900">
                Welcome back, {profile?.displayName || user.displayName || 'Customer'}
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Track active shipments, inspect order timelines, or ask the AI assistant for status
                updates.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onOpenAssistant('What is the status of my latest order?')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-4 h-4 text-blue-600" />
                <span>Ask AI Assistant</span>
              </button>
              <button
                type="button"
                onClick={onOpenCreateOrder}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Place Order</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500 mb-1">Active Orders</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
                {metrics.active}
              </p>
              <p className="text-xs text-slate-500 mt-1">Awaiting final delivery</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500 mb-1">In Transit</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
                {metrics.inTransit}
              </p>
              <p className="text-xs text-slate-500 mt-1">With courier partner</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500 mb-1">Delivered</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
                {metrics.delivered}
              </p>
              <p className="text-xs text-slate-500 mt-1">Completed shipments</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500 mb-1">Total Spend (INR)</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
                {formatINRCompact(metrics.totalSpend)}
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                Avg {formatINRCompact(metrics.avgOrderValue)} / order
              </p>
            </div>
          </div>

          {/* Current Order Spotlight */}
          {activeSpotlightOrder && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-xs text-slate-500">Current Order Spotlight</p>
                  <div className="flex items-center gap-3 mt-1">
                    <h2 className="font-mono tabular-nums text-lg font-semibold text-slate-900">
                      {activeSpotlightOrder.orderNumber}
                    </h2>
                    <span
                      className={`text-xs font-semibold ${ORDER_STATUS_META[activeSpotlightOrder.status].textClass}`}
                    >
                      {ORDER_STATUS_META[activeSpotlightOrder.status].label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    {activeSpotlightOrder.itemSummary} · {activeSpotlightOrder.carrier} · Tracking{' '}
                    <span className="font-mono">{activeSpotlightOrder.trackingNumber}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectOrder(activeSpotlightOrder)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
                >
                  View Full Timeline
                </button>
              </div>
              <OrderTrackingTimeline
                currentStatus={activeSpotlightOrder.status}
                timeline={activeSpotlightOrder.timeline}
                compact
              />
            </div>
          )}
        </>
      )}

      {/* Orders Table Section */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                {section === 'overview' ? 'Recent Orders' : 'Order History'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {filteredOrders.length} of {orders.length}{' '}
                {orders.length === 1 ? 'record' : 'records'} shown
              </p>
            </div>
            {section === 'overview' && orders.length > 0 && (
              <button
                type="button"
                onClick={onNavigateOrders}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap"
              >
                View All Orders
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search order ID, item, tracking..."
                className="w-full sm:w-64 pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div className="relative flex items-center">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <select
                aria-label="Sort orders"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="pl-8 pr-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="highest">Highest Amount</option>
                <option value="lowest">Lowest Amount</option>
              </select>
            </div>

            {section === 'orders' && (
              <button
                type="button"
                onClick={onOpenCreateOrder}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Order</span>
              </button>
            )}
          </div>
        </div>

        {/* Status Segmented Filter Tabs */}
        <div className="px-6 py-3 border-b border-slate-200 bg-slate-50/70 overflow-x-auto">
          <div className="flex items-center gap-1.5 min-w-max">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => setStatusFilter(f.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === f.value
                    ? 'bg-white text-slate-900 border border-slate-200 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {ordersLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-11 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-10 text-center space-y-4">
            <div className="w-11 h-11 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto text-slate-500">
              <Package className="w-5 h-5" />
            </div>
            <div className="max-w-md mx-auto space-y-1">
              <p className="text-sm font-medium text-slate-900">
                {orders.length === 0 ? 'No orders placed yet' : 'No orders match your filter'}
              </p>
              <p className="text-xs text-slate-500">
                {orders.length === 0
                  ? 'Place a new order or load sample orders to test live tracking, notifications, and the AI Order Status Assistant.'
                  : 'Clear the search box or switch the status filter to see all orders.'}
              </p>
            </div>
            {orders.length === 0 ? (
              <div className="flex items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onOpenCreateOrder}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Place First Order</span>
                </button>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={handleLoadSamples}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>{seeding ? 'Loading...' : 'Load Sample Orders'}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                }}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
              >
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-6 font-medium">Order ID</th>
                  <th className="py-3 px-4 font-medium">Items</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Delivery Stage</th>
                  <th className="py-3 px-4 font-medium">Est. Delivery</th>
                  <th className="py-3 px-6 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(section === 'overview' ? filteredOrders.slice(0, 5) : filteredOrders).map(
                  (order) => {
                    const meta = ORDER_STATUS_META[order.status];
                    return (
                      <tr
                        key={order.id}
                        onClick={() => onSelectOrder(order)}
                        className="hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <td className="py-3.5 px-6 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {order.orderNumber}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 max-w-xs truncate">
                          {order.itemSummary}
                        </td>
                        <td className={`py-3.5 px-4 font-medium whitespace-nowrap ${meta.textClass}`}>
                          {meta.label}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">
                          {DELIVERY_STATUS_LABELS[order.deliveryStatus]}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {order.estimatedDelivery || 'TBD'}
                        </td>
                        <td className="py-3.5 px-6 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {formatINR(order.totalAmount)}
                        </td>
                      </tr>
                    );
                  }
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
