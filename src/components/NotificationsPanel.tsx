import { useState } from 'react';
import { Bell, CheckCheck, Eye, EyeOff, Trash2 } from 'lucide-react';
import type { NotificationRecord } from '../types/orderwise';
import {
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from '../lib/orderService';

interface NotificationsPanelProps {
  notifications: NotificationRecord[];
  onInspectOrderNumber: (orderNumber: string) => void;
  onFeedback: (type: 'success' | 'error', text: string) => void;
}

export function NotificationsPanel({
  notifications,
  onInspectOrderNumber,
  onFeedback,
}: NotificationsPanelProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const visible =
    filter === 'unread' ? notifications.filter((n) => !n.read) : notifications;

  const handleToggleRead = async (item: NotificationRecord) => {
    setBusyId(item.id);
    try {
      await markNotificationRead(item.id, !item.read);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to update notification.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAll = async () => {
    setMarkingAll(true);
    try {
      await markAllNotificationsRead(notifications);
      onFeedback('success', 'All notifications marked as read.');
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to mark notifications read.');
    } finally {
      setMarkingAll(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    try {
      await deleteNotification(id);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to delete notification.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Notifications</h1>
          <p className="text-sm text-slate-600 mt-1">
            Order confirmations, warehouse processing, dispatch, and delivery alerts.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === 'unread' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              disabled={markingAll}
              onClick={handleMarkAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <CheckCheck className="w-3.5 h-3.5 text-blue-600" />
              <span>{markingAll ? 'Updating...' : 'Mark All Read'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {visible.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto text-slate-400">
              <Bell className="w-5 h-5" />
            </div>
            <p className="text-sm font-medium text-slate-900">
              {filter === 'unread' ? 'You are all caught up' : 'No notifications yet'}
            </p>
            <p className="text-xs text-slate-500">
              Notifications are automatically created when orders are placed or updated.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-200">
            {visible.map((notif) => (
              <li
                key={notif.id}
                className={`p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 transition-colors ${
                  notif.read ? 'bg-white' : 'bg-blue-50/35'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-medium text-slate-700">
                      {notif.orderNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {new Date(notif.createdAtMs).toLocaleString()}
                    </span>
                    {!notif.read && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-blue-700">Unread</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900">{notif.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{notif.message}</p>
                  {notif.orderNumber && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!notif.read) void markNotificationRead(notif.id, true);
                        onInspectOrderNumber(notif.orderNumber);
                      }}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 pt-1"
                    >
                      Inspect Order {notif.orderNumber}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === notif.id}
                    onClick={() => void handleToggleRead(notif)}
                    title={notif.read ? 'Mark as unread' : 'Mark as read'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    {notif.read ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Mark Unread</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Mark Read</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === notif.id}
                    onClick={() => void handleDelete(notif.id)}
                    aria-label="Delete notification"
                    className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
