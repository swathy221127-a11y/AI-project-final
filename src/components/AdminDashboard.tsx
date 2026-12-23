import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowUpDown,
  CheckCircle2,
  Download,
  Edit3,
  Search,
  Shield,
  ShieldOff,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_DELIVERY_FOR_ORDER_STATUS,
  DELIVERY_STATUS_LABELS,
  formatINR,
  formatINRCompact,
  ORDER_STATUS_META,
  SUPPORTED_CARRIERS,
  type AdminRecord,
  type DeliveryStatus,
  type OrderRecord,
  type OrderStatus,
  type UserProfile,
} from '../types/orderwise';
import {
  adminBulkUpdateOrders,
  adminUpdateOrderStatus,
  fetchAllAdmins,
  fetchAllCustomerProfiles,
  grantAdminRole,
  revokeAdminRole,
} from '../lib/orderService';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../lib/firebase';

interface AdminDashboardProps {
  user: User;
  allOrders: OrderRecord[];
  loading: boolean;
  onSelectOrder: (order: OrderRecord) => void;
  onFeedback: (type: 'success' | 'error', text: string) => void;
}

type SortKey = 'newest' | 'oldest' | 'highest' | 'lowest';

const ORDER_STATUSES: OrderStatus[] = [
  'confirmed',
  'processing',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
];

const DELIVERY_STATUSES: DeliveryStatus[] = [
  'label_created',
  'in_warehouse',
  'in_transit',
  'local_courier',
  'delivered',
  'cancelled',
];

export function AdminDashboard({
  user,
  allOrders,
  loading,
  onSelectOrder,
  onFeedback,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<'orders' | 'customers'>('orders');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [editingOrder, setEditingOrder] = useState<OrderRecord | null>(null);

  // Edit fulfillment form state
  const [editStatus, setEditStatus] = useState<OrderStatus>('processing');
  const [editDeliveryStatus, setEditDeliveryStatus] = useState<DeliveryStatus>('in_warehouse');
  const [editCarrier, setEditCarrier] = useState('');
  const [editTracking, setEditTracking] = useState('');
  const [editEta, setEditEta] = useState('');
  const [editLocation, setEditLocation] = useState('Bengaluru Sort Facility');
  const [editNotes, setEditNotes] = useState('');
  const [savingOrder, setSavingOrder] = useState(false);

  // Customer directory & admin role state
  const [customers, setCustomers] = useState<UserProfile[]>([]);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [roleBusyUid, setRoleBusyUid] = useState<string | null>(null);

  // Bulk fulfillment selection state
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  const loadDirectory = async () => {
    setLoadingDirectory(true);
    try {
      const [cList, aList] = await Promise.all([
        fetchAllCustomerProfiles(),
        fetchAllAdmins(),
      ]);
      setCustomers(cList);
      setAdmins(aList);
    } catch (err) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'Unable to load customer directory.'
      );
    } finally {
      setLoadingDirectory(false);
    }
  };

  useEffect(() => {
    void loadDirectory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!editingOrder) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingOrder(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingOrder]);

  const stats = useMemo(() => {
    const activeNonCancelled = allOrders.filter((o) => o.status !== 'cancelled');
    const revenue = activeNonCancelled.reduce((s, o) => s + o.totalAmount, 0);
    const pending = allOrders.filter(
      (o) => o.status === 'confirmed' || o.status === 'processing'
    ).length;
    const inTransit = allOrders.filter(
      (o) => o.status === 'shipped' || o.status === 'out_for_delivery'
    ).length;
    const delivered = allOrders.filter((o) => o.status === 'delivered').length;
    const avgOrder = activeNonCancelled.length > 0 ? revenue / activeNonCancelled.length : 0;

    return {
      revenue,
      avgOrder,
      totalOrders: allOrders.length,
      pending,
      inTransit,
      delivered,
      customerCount: customers.length,
    };
  }, [allOrders, customers.length]);

  // Fulfillment pipeline breakdown per status
  const pipelineBreakdown = useMemo(() => {
    const maxCount = Math.max(1, allOrders.length);
    return ORDER_STATUSES.map((status) => {
      const matching = allOrders.filter((o) => o.status === status);
      const amount = matching.reduce((s, o) => s + o.totalAmount, 0);
      return {
        status,
        label: ORDER_STATUS_META[status].label,
        barClass: ORDER_STATUS_META[status].barClass,
        count: matching.length,
        percent: Math.round((matching.length / maxCount) * 100),
        amount,
      };
    });
  }, [allOrders]);

  // Simple 7-day order volume & revenue series
  const dailyVolume = useMemo(() => {
    const days: Array<{ key: string; label: string; count: number; total: number }> = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date(Date.now() - offset * 86400000);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-IN', { weekday: 'short' });
      days.push({ key, label, count: 0, total: 0 });
    }
    for (const order of allOrders) {
      const orderDay = new Date(order.createdAtMs).toISOString().slice(0, 10);
      const bucket = days.find((d) => d.key === orderDay);
      if (bucket) {
        bucket.count += 1;
        if (order.status !== 'cancelled') {
          bucket.total += order.totalAmount;
        }
      }
    }
    return days;
  }, [allOrders]);

  const maxDailyCount = useMemo(
    () => Math.max(1, ...dailyVolume.map((d) => d.count)),
    [dailyVolume]
  );

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerEmail.toLowerCase().includes(q) ||
        o.trackingNumber.toLowerCase().includes(q) ||
        o.itemSummary.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') return a.createdAtMs - b.createdAtMs;
      if (sortBy === 'highest') return b.totalAmount - a.totalAmount;
      if (sortBy === 'lowest') return a.totalAmount - b.totalAmount;
      return b.createdAtMs - a.createdAtMs;
    });
  }, [allOrders, searchQuery, statusFilter, sortBy]);

  useEffect(() => {
    const validIds = new Set(allOrders.map((o) => o.id));
    setSelectedOrderIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [allOrders]);

  const selectedIdSet = useMemo(() => new Set(selectedOrderIds), [selectedOrderIds]);

  const allFilteredSelected =
    filteredOrders.length > 0 && filteredOrders.every((o) => selectedIdSet.has(o.id));

  const toggleOrderSelection = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredOrders.map((o) => o.id));
      setSelectedOrderIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const merged = new Set(selectedOrderIds);
      for (const order of filteredOrders) {
        merged.add(order.id);
      }
      setSelectedOrderIds(Array.from(merged));
    }
  };

  const handleBulkUpdate = async (targetStatus: OrderStatus) => {
    const targetOrders = allOrders.filter((o) => selectedIdSet.has(o.id));
    if (targetOrders.length === 0) return;
    setBulkBusy(true);
    try {
      const updatedCount = await adminBulkUpdateOrders(
        targetOrders,
        targetStatus,
        'Bengaluru Sort Facility'
      );
      setSelectedOrderIds([]);
      onFeedback(
        'success',
        `Updated ${updatedCount} ${updatedCount === 1 ? 'order' : 'orders'} to ${
          ORDER_STATUS_META[targetStatus].label
        } and notified customers.`
      );
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Bulk update failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleExportCsv = () => {
    if (filteredOrders.length === 0) {
      onFeedback('error', 'No orders available to export.');
      return;
    }
    const escapeCell = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const headers = [
      'Order ID',
      'Customer Name',
      'Customer Email',
      'Status',
      'Delivery Stage',
      'Carrier',
      'Tracking Number',
      'Total (INR)',
      'Est. Delivery',
      'Created Date',
    ];
    const rows = filteredOrders.map((o) =>
      [
        o.orderNumber,
        o.customerName,
        o.customerEmail,
        ORDER_STATUS_META[o.status].label,
        DELIVERY_STATUS_LABELS[o.deliveryStatus],
        o.carrier,
        o.trackingNumber,
        o.totalAmount.toFixed(2),
        o.estimatedDelivery,
        new Date(o.createdAtMs).toISOString(),
      ]
        .map(escapeCell)
        .join(',')
    );
    const csv = [headers.map(escapeCell).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `orderwise-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    onFeedback('success', `Exported ${filteredOrders.length} orders to CSV.`);
  };

  const openManageOrder = (order: OrderRecord) => {
    setEditingOrder(order);
    setEditStatus(order.status);
    setEditDeliveryStatus(order.deliveryStatus);
    setEditCarrier(order.carrier);
    setEditTracking(order.trackingNumber);
    setEditEta(order.estimatedDelivery);
    setEditLocation('Bengaluru Sort Facility');
    setEditNotes(order.notes || '');
  };

  const handleStatusChange = (nextStatus: OrderStatus) => {
    setEditStatus(nextStatus);
    setEditDeliveryStatus(DEFAULT_DELIVERY_FOR_ORDER_STATUS[nextStatus]);
  };

  const handleSaveOrderUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    setSavingOrder(true);
    try {
      await adminUpdateOrderStatus(editingOrder, {
        status: editStatus,
        deliveryStatus: editDeliveryStatus,
        carrier: editCarrier,
        trackingNumber: editTracking,
        estimatedDelivery: editEta,
        location: editLocation,
        notes: editNotes,
      });
      onFeedback(
        'success',
        `Order ${editingOrder.orderNumber} updated to ${ORDER_STATUS_META[editStatus].label} and customer notified.`
      );
      setEditingOrder(null);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to update order.');
    } finally {
      setSavingOrder(false);
    }
  };

  const adminUidSet = useMemo(() => new Set(admins.map((a) => a.uid)), [admins]);

  const handleToggleAdmin = async (customer: UserProfile) => {
    if (customer.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
      onFeedback('error', 'Primary bootstrapped admin cannot be revoked here.');
      return;
    }
    setRoleBusyUid(customer.uid);
    try {
      if (adminUidSet.has(customer.uid)) {
        await revokeAdminRole(customer.uid);
        onFeedback('success', `Removed admin access for ${customer.email}.`);
      } else {
        await grantAdminRole(customer.uid, customer.email, user.uid);
        onFeedback('success', `Granted admin access to ${customer.email}.`);
      }
      await loadDirectory();
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Failed to update role.');
    } finally {
      setRoleBusyUid(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Admin Fulfillment Console
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Monitor operations metrics in INR, advance delivery milestones, export logs, and manage
            customer roles.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'orders' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
            }`}
          >
            All Orders ({allOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('customers')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'customers' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
            }`}
          >
            Customers & Roles ({customers.length})
          </button>
        </div>
      </div>

      {/* Admin KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">Gross Volume</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-slate-900">
            {formatINRCompact(stats.revenue)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">Avg Order Value</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-slate-900">
            {formatINRCompact(stats.avgOrder)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">Total Orders</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-slate-900">
            {stats.totalOrders}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">Needs Action</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-amber-700">
            {stats.pending}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">In Transit</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-blue-700">
            {stats.inTransit}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">Delivered</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-emerald-700">
            {stats.delivered}
          </p>
        </div>
      </div>

      {/* Operations Analytics Row */}
      {tab === 'orders' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Fulfillment Pipeline Distribution
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {allOrders.length} orders total
              </span>
            </div>
            <div className="space-y-3">
              {pipelineBreakdown.map((stage) => (
                <div key={stage.status} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{stage.label}</span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {stage.count} · {formatINRCompact(stage.amount)}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${stage.barClass}`}
                      style={{ width: `${stage.percent}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  7-Day Order Intake
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">Daily order volume across all accounts</p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {customers.length} customers
              </span>
            </div>

            <div className="h-44 flex items-end justify-between gap-2 pt-4 border-t border-slate-100">
              {dailyVolume.map((day) => {
                const heightPercent = day.count > 0 ? Math.max(12, Math.round((day.count / maxDailyCount) * 100)) : 4;
                return (
                  <div
                    key={day.key}
                    className="flex-1 flex flex-col items-center justify-end h-full gap-2"
                    title={`${day.key}: ${day.count} orders (${formatINRCompact(day.total)})`}
                  >
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">
                      {day.count > 0 ? day.count : ''}
                    </span>
                    <div className="w-full max-w-[32px] flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-md transition-all ${
                          day.count > 0 ? 'bg-blue-600' : 'bg-slate-200'
                        }`}
                        style={{ height: `${heightPercent}%` }}
                      />
                    </div>
                    <span className="text-[11px] text-slate-500">{day.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {tab === 'orders' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search order ID, customer, email, tracking..."
                  className="w-full sm:w-72 pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div className="relative flex items-center">
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                <select
                  aria-label="Sort admin orders"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="pl-8 pr-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                >
                  <option value="newest">Newest First</option>
                  <option value="oldest">Oldest First</option>
                  <option value="highest">Highest INR</option>
                  <option value="lowest">Lowest INR</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between lg:justify-end gap-3">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                    statusFilter === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  All
                </button>
                {ORDER_STATUSES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                      statusFilter === st
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {ORDER_STATUS_META[st].label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {selectedOrderIds.length > 0 && (
            <div className="px-6 py-3 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold text-blue-900 tabular-nums">
                {selectedOrderIds.length} {selectedOrderIds.length === 1 ? 'order' : 'orders'} selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkUpdate('processing')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors"
                >
                  Mark Processing
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkUpdate('shipped')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors"
                >
                  Mark Shipped
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkUpdate('delivered')}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                >
                  {bulkBusy ? 'Updating...' : 'Mark Delivered'}
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setSelectedOrderIds([])}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((r) => (
                <div key={r} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No customer orders match the current filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 pl-6 pr-2 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all filtered orders"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAllFiltered}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                      />
                    </th>
                    <th className="py-3 px-4 font-medium">Order ID</th>
                    <th className="py-3 px-4 font-medium">Customer</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Carrier / Tracking</th>
                    <th className="py-3 px-4 font-medium text-right">Total (INR)</th>
                    <th className="py-3 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredOrders.map((order) => {
                    const meta = ORDER_STATUS_META[order.status];
                    const isSelected = selectedIdSet.has(order.id);
                    return (
                      <tr
                        key={order.id}
                        className={`transition-colors ${
                          isSelected ? 'bg-blue-50/40 hover:bg-blue-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3.5 pl-6 pr-2">
                          <input
                            type="checkbox"
                            aria-label={`Select order ${order.orderNumber}`}
                            checked={isSelected}
                            onChange={() => toggleOrderSelection(order.id)}
                            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onSelectOrder(order)}
                            className="font-mono tabular-nums font-medium text-blue-600 hover:text-blue-700"
                          >
                            {order.orderNumber}
                          </button>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-slate-900">{order.customerName}</p>
                          <p className="text-xs text-slate-500">{order.customerEmail}</p>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <p className={`text-xs font-semibold ${meta.textClass}`}>{meta.label}</p>
                          <p className="text-xs text-slate-500">
                            {DELIVERY_STATUS_LABELS[order.deliveryStatus]}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <p className="text-xs font-medium text-slate-800">{order.carrier}</p>
                          <p className="text-xs font-mono text-slate-500">
                            {order.trackingNumber}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {formatINR(order.totalAmount)}
                        </td>
                        <td className="py-3.5 px-6 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openManageOrder(order)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Update Status</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-500" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                Registered Customers & Access Roles
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void loadDirectory()}
              className="text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              Refresh Directory
            </button>
          </div>

          {loadingDirectory ? (
            <div className="p-6 space-y-3">
              {[1, 2].map((r) => (
                <div key={r} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : customers.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No registered customer profiles found yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-6 font-medium">Customer</th>
                    <th className="py-3 px-4 font-medium">Shipping Address</th>
                    <th className="py-3 px-4 font-medium text-right">Orders</th>
                    <th className="py-3 px-4 font-medium text-right">Spend (INR)</th>
                    <th className="py-3 px-4 font-medium">Role</th>
                    <th className="py-3 px-6 font-medium text-right">Access Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {customers.map((c) => {
                    const custOrders = allOrders.filter((o) => o.customerId === c.uid);
                    const custSpend = custOrders
                      .filter((o) => o.status !== 'cancelled')
                      .reduce((sum, o) => sum + o.totalAmount, 0);
                    const isPrimaryAdmin =
                      c.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
                    const hasAdmin = isPrimaryAdmin || adminUidSet.has(c.uid);
                    return (
                      <tr key={c.uid} className="hover:bg-slate-50">
                        <td className="py-3.5 px-6">
                          <p className="font-medium text-slate-900">{c.displayName}</p>
                          <p className="text-xs text-slate-500">
                            {c.email} {c.phone ? `· ${c.phone}` : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 max-w-xs truncate">
                          {c.shippingAddress || 'No address saved'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900">
                          {custOrders.length}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900">
                          {formatINRCompact(custSpend)}
                        </td>
                        <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                          {hasAdmin ? (
                            <span className="font-semibold text-blue-700 inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Admin
                            </span>
                          ) : (
                            <span className="text-slate-600">Customer</span>
                          )}
                        </td>
                        <td className="py-3.5 px-6 text-right whitespace-nowrap">
                          {isPrimaryAdmin ? (
                            <span className="text-xs text-slate-400">Primary Owner</span>
                          ) : (
                            <button
                              type="button"
                              disabled={roleBusyUid === c.uid}
                              onClick={() => void handleToggleAdmin(c)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50"
                            >
                              {hasAdmin ? (
                                <>
                                  <ShieldOff className="w-3.5 h-3.5 text-rose-600" />
                                  <span>Revoke Admin</span>
                                </>
                              ) : (
                                <>
                                  <Shield className="w-3.5 h-3.5 text-blue-600" />
                                  <span>Grant Admin</span>
                                </>
                              )}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Manage Order Status Modal */}
      {editingOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={`Manage order ${editingOrder.orderNumber}`}
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Update Fulfillment Status</p>
                <h3 className="font-mono text-base font-semibold text-slate-900">
                  {editingOrder.orderNumber} · {editingOrder.customerName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                aria-label="Close fulfillment modal"
                className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveOrderUpdate} className="p-6 space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="admin-order-status"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Order Status
                  </label>
                  <select
                    id="admin-order-status"
                    value={editStatus}
                    onChange={(e) => handleStatusChange(e.target.value as OrderStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  >
                    {ORDER_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {ORDER_STATUS_META[st].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="admin-delivery-status"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Delivery Stage
                  </label>
                  <select
                    id="admin-delivery-status"
                    value={editDeliveryStatus}
                    onChange={(e) => setEditDeliveryStatus(e.target.value as DeliveryStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  >
                    {DELIVERY_STATUSES.map((ds) => (
                      <option key={ds} value={ds}>
                        {DELIVERY_STATUS_LABELS[ds]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="admin-carrier"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Carrier
                  </label>
                  <input
                    id="admin-carrier"
                    type="text"
                    list="carrier-suggestions"
                    value={editCarrier}
                    onChange={(e) => setEditCarrier(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    required
                  />
                  <datalist id="carrier-suggestions">
                    {SUPPORTED_CARRIERS.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label
                    htmlFor="admin-tracking"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Tracking Number
                  </label>
                  <input
                    id="admin-tracking"
                    type="text"
                    value={editTracking}
                    onChange={(e) => setEditTracking(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-eta"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Estimated Delivery (YYYY-MM-DD)
                  </label>
                  <input
                    id="admin-eta"
                    type="date"
                    value={editEta}
                    onChange={(e) => setEditEta(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-location"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Checkpoint Location
                  </label>
                  <input
                    id="admin-location"
                    type="text"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    placeholder="Mumbai Bhiwandi Hub"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    required
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-notes"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Operations Note (Optional)
                </label>
                <input
                  id="admin-notes"
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingOrder(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingOrder}
                  className="px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
                >
                  {savingOrder ? 'Saving & Notifying...' : 'Save Update & Notify Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
