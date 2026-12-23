import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertCircle,
  Bell,
  Bot,
  CheckCircle2,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plus,
  ShieldCheck,
  ShoppingBag,
  User as UserIcon,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  checkIsAdmin,
  ensureUserProfile,
  mapNotificationDoc,
  mapOrderDoc,
} from './lib/orderService';
import type { NotificationRecord, OrderRecord, UserProfile } from './types/orderwise';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthPortal } from './components/AuthPortal';
import { CustomerDashboard } from './components/CustomerDashboard';
import { AiAssistantPanel } from './components/AiAssistantPanel';
import { NotificationsPanel } from './components/NotificationsPanel';
import { AdminDashboard } from './components/AdminDashboard';
import { OrderDetailDrawer } from './components/OrderDetailDrawer';
import { CreateOrderModal } from './components/CreateOrderModal';

type ActiveTab = 'overview' | 'orders' | 'assistant' | 'notifications' | 'profile' | 'admin';

function OrderWiseShell() {
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [customerOrders, setCustomerOrders] = useState<OrderRecord[]>([]);
  const [adminOrders, setAdminOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [createOrderOpen, setCreateOrderOpen] = useState(false);
  const [assistantInitialPrompt, setAssistantInitialPrompt] = useState<string | undefined>(
    undefined
  );

  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showFeedback = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }, []);

  // Auth Readiness Gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      if (!user || !user.emailVerified) {
        setProfile(null);
        setIsAdmin(false);
        setCustomerOrders([]);
        setAdminOrders([]);
        setNotifications([]);
        setAuthReady(true);
        return;
      }

      try {
        const [profRes, adminRes] = await Promise.allSettled([
          ensureUserProfile(user),
          checkIsAdmin(user),
        ]);
        if (profRes.status === 'fulfilled') {
          setProfile(profRes.value);
        } else {
          console.error('Profile initialization warning:', profRes.reason);
        }
        setIsAdmin(adminRes.status === 'fulfilled' ? adminRes.value : false);
      } catch (err) {
        console.error('Session initialization error:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, []);

  const uid = currentUser?.uid;
  const emailVerified = Boolean(currentUser?.emailVerified);

  // Scoped customer orders real-time listener
  useEffect(() => {
    if (!authReady || !uid || !emailVerified) return;
    setOrdersLoading(true);
    const q = query(
      collection(db, 'orders'),
      where('customerId', '==', uid),
      limit(50)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const mapped = snap.docs
          .map((d) => mapOrderDoc(d.id, d.data()))
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setCustomerOrders(mapped);
        setOrdersLoading(false);
      },
      (error) => {
        setOrdersLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'orders');
      }
    );
    return unsubscribe;
  }, [authReady, uid, emailVerified]);

  // Scoped customer notifications real-time listener
  useEffect(() => {
    if (!authReady || !uid || !emailVerified) return;
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', uid),
      limit(50)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const mapped = snap.docs
          .map((d) => mapNotificationDoc(d.id, d.data()))
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setNotifications(mapped);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'notifications');
      }
    );
    return unsubscribe;
  }, [authReady, uid, emailVerified]);

  // Admin-only full orders real-time listener
  useEffect(() => {
    if (!authReady || !uid || !emailVerified || !isAdmin) {
      setAdminOrders([]);
      return;
    }
    const q = query(collection(db, 'orders'), limit(100));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const mapped = snap.docs
          .map((d) => mapOrderDoc(d.id, d.data()))
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setAdminOrders(mapped);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'orders');
      }
    );
    return unsubscribe;
  }, [authReady, uid, emailVerified, isAdmin]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  // Sync open detail drawer with live updates
  const liveSelectedOrder = useMemo(() => {
    if (!selectedOrder) return null;
    const pool = isAdmin ? [...adminOrders, ...customerOrders] : customerOrders;
    return pool.find((o) => o.id === selectedOrder.id) || selectedOrder;
  }, [selectedOrder, isAdmin, adminOrders, customerOrders]);

  const handleAskAssistantAboutOrder = (orderNumber: string) => {
    setAssistantInitialPrompt(`Give me a full status and tracking update for order ${orderNumber}.`);
    setActiveTab('assistant');
  };

  const handleInspectOrderByNumber = (orderNumber: string) => {
    const pool = isAdmin ? [...adminOrders, ...customerOrders] : customerOrders;
    const match = pool.find((o) => o.orderNumber === orderNumber);
    if (match) {
      setSelectedOrder(match);
    } else {
      setActiveTab('orders');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">Loading OrderWise Assistant...</div>
      </div>
    );
  }

  if (!currentUser || !currentUser.emailVerified) {
    return <AuthPortal pendingVerificationUser={currentUser} />;
  }

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'orders', label: 'My Orders', icon: ShoppingBag },
    { id: 'assistant', label: 'AI Assistant', icon: Bot },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: Bell,
      badge: unreadNotificationsCount,
    },
    { id: 'profile', label: 'Profile', icon: UserIcon },
  ];

  if (isAdmin) {
    navItems.push({ id: 'admin', label: 'Admin Console', icon: ShieldCheck });
  }

  const tabTitles: Record<ActiveTab, string> = {
    overview: 'Overview',
    orders: 'My Orders',
    assistant: 'AI Order Status Assistant',
    notifications: 'Notifications',
    profile: 'Customer Profile',
    admin: 'Admin Fulfillment Console',
  };

  const selectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileNavOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-slate-200">
          <Package className="w-5 h-5 text-blue-600 shrink-0" />
          <span className="font-display text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap">
            OrderWise
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="font-mono tabular-nums text-xs font-semibold text-blue-700">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="px-2">
            <p className="text-xs font-medium text-slate-900 truncate">
              {profile?.displayName || currentUser.displayName || 'Customer'}
            </p>
            <p className="text-xs text-slate-500 truncate">
              {currentUser.email} · {isAdmin ? 'Admin' : 'Customer'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <div className="flex items-center gap-2">
                <Package className="w-5 h-5 text-blue-600" />
                <span className="font-display text-lg font-semibold text-slate-900">OrderWise</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-medium rounded-lg ${
                      active ? 'bg-blue-50 text-blue-700' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="font-mono text-xs font-semibold text-blue-700">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">OrderWise</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-medium text-slate-900 truncate">{tabTitles[activeTab]}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('notifications')}
              aria-label="Open notifications"
              className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setCreateOrderOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Place Order</span>
            </button>
          </div>
        </header>

        {/* Feedback Toast */}
        {toast && (
          <div className="px-4 sm:px-8 pt-4">
            <div
              className={`max-w-4xl flex items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${
                toast.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {toast.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{toast.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss notification"
                className="p-1 opacity-70 hover:opacity-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Active Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {(activeTab === 'overview' || activeTab === 'orders' || activeTab === 'profile') && (
            <CustomerDashboard
              section={activeTab}
              user={currentUser}
              profile={profile}
              orders={customerOrders}
              ordersLoading={ordersLoading}
              isAdmin={isAdmin}
              onSelectOrder={setSelectedOrder}
              onOpenCreateOrder={() => setCreateOrderOpen(true)}
              onOpenAssistant={(prompt) => {
                if (prompt) setAssistantInitialPrompt(prompt);
                setActiveTab('assistant');
              }}
              onNavigateOrders={() => setActiveTab('orders')}
              onProfileUpdated={setProfile}
              onFeedback={showFeedback}
            />
          )}

          {activeTab === 'assistant' && (
            <AiAssistantPanel
              user={currentUser}
              orders={isAdmin ? adminOrders : customerOrders}
              isAdmin={isAdmin}
              initialPrompt={assistantInitialPrompt}
              onClearInitialPrompt={() => setAssistantInitialPrompt(undefined)}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsPanel
              notifications={notifications}
              onInspectOrderNumber={handleInspectOrderByNumber}
              onFeedback={showFeedback}
            />
          )}

          {activeTab === 'admin' && isAdmin && (
            <AdminDashboard
              user={currentUser}
              allOrders={adminOrders}
              loading={ordersLoading}
              onSelectOrder={setSelectedOrder}
              onFeedback={showFeedback}
            />
          )}
        </main>
      </div>

      {/* Drawers & Modals */}
      <OrderDetailDrawer
        order={liveSelectedOrder}
        onClose={() => setSelectedOrder(null)}
        onAskAssistant={handleAskAssistantAboutOrder}
        onOrderUpdated={(msg) => showFeedback('success', msg)}
      />

      <CreateOrderModal
        open={createOrderOpen}
        user={currentUser}
        profile={profile}
        onClose={() => setCreateOrderOpen(false)}
        onCreated={(order) => {
          showFeedback(
            'success',
            `Order ${order.orderNumber} placed and confirmation notification sent.`
          );
          setSelectedOrder(order);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <OrderWiseShell />
    </ErrorBoundary>
  );
}
