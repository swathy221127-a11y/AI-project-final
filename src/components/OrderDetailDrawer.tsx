import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  MapPin,
  MessageSquare,
  Package,
  Printer,
  Truck,
  X,
} from 'lucide-react';
import {
  DELIVERY_STATUS_LABELS,
  formatINR,
  ORDER_STATUS_META,
  type OrderRecord,
} from '../types/orderwise';
import { OrderTrackingTimeline } from './OrderTrackingTimeline';
import { cancelCustomerOrder } from '../lib/orderService';
import { downloadOrderInvoicePdf } from '../lib/invoicePdf';

interface OrderDetailDrawerProps {
  order: OrderRecord | null;
  onClose: () => void;
  onAskAssistant: (orderNumber: string) => void;
  onOrderUpdated?: (message: string) => void;
}

export function OrderDetailDrawer({
  order,
  onClose,
  onAskAssistant,
  onOrderUpdated,
}: OrderDetailDrawerProps) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setConfirmingCancel(false);
    setErrorMsg('');
    setCopiedTracking(false);
  }, [order?.id]);

  useEffect(() => {
    if (!order) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [order, onClose]);

  if (!order) return null;

  const statusMeta = ORDER_STATUS_META[order.status];
  const deliveryLabel = DELIVERY_STATUS_LABELS[order.deliveryStatus];
  const canCancel = order.status === 'confirmed';
  const taxableValue = order.totalAmount / 1.18;
  const gstAmount = order.totalAmount - taxableValue;
  const cgst = gstAmount / 2;
  const sgst = gstAmount / 2;

  const handleCancelOrder = async () => {
    setCancelling(true);
    setErrorMsg('');
    try {
      await cancelCustomerOrder(order, 'Cancelled by customer from order detail view');
      setConfirmingCancel(false);
      onOrderUpdated?.(`Order ${order.orderNumber} was cancelled.`);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to cancel order.');
    } finally {
      setCancelling(false);
    }
  };

  const handleCopyTracking = async () => {
    if (!order.trackingNumber) return;
    try {
      await navigator.clipboard.writeText(order.trackingNumber);
      setCopiedTracking(true);
      window.setTimeout(() => setCopiedTracking(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleDownloadPdfInvoice = () => {
    downloadOrderInvoicePdf(order);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Order details for ${order.orderNumber}`}
    >
      <div className="w-full max-w-xl bg-white h-full overflow-y-auto border-l border-slate-200 flex flex-col">
        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-200 sticky top-0 bg-white z-10">
          <div>
            <p className="text-xs text-slate-500">Order & Tax Invoice Record</p>
            <h2 className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
              {order.orderNumber}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdfInvoice}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PDF Invoice</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close order details"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-7 flex-1">
          {/* Status Summary */}
          <div className="grid grid-cols-2 gap-4 pb-6 border-b border-slate-200">
            <div>
              <p className="text-xs text-slate-500 mb-1">Order Status</p>
              <p className={`text-sm font-semibold ${statusMeta.textClass}`}>
                {statusMeta.label}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Delivery Stage</p>
              <p className="text-sm font-medium text-slate-900">{deliveryLabel}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Carrier & Tracking</p>
              <div className="flex items-center gap-2">
                <p className="text-sm text-slate-900 font-mono tabular-nums truncate">
                  {order.carrier} · {order.trackingNumber || 'Pending'}
                </p>
                {order.trackingNumber && (
                  <button
                    type="button"
                    onClick={() => void handleCopyTracking()}
                    aria-label="Copy tracking number"
                    className="p-1 text-slate-500 hover:text-blue-600 rounded transition-colors shrink-0"
                  >
                    {copiedTracking ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Estimated Delivery</p>
              <p className="text-sm font-medium font-mono tabular-nums text-slate-900">
                {order.estimatedDelivery || 'TBD'}
              </p>
            </div>
          </div>

          {/* Tracking Timeline */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-4 flex items-center gap-2">
              <Truck className="w-4 h-4 text-slate-500" />
              <span>Fulfillment & Tracking Timeline</span>
            </h3>
            <OrderTrackingTimeline currentStatus={order.status} timeline={order.timeline} />
          </div>

          {/* Line Items & CGST/SGST Invoice Breakdown */}
          <div className="pt-6 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900 mb-3 flex items-center gap-2">
              <Package className="w-4 h-4 text-slate-500" />
              <span>Items & Tax Summary ({order.items.length})</span>
            </h3>
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Item</th>
                    <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                    <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {order.items.map((item, idx) => (
                    <tr key={`${item.sku}-${idx}`}>
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-slate-900">{item.name}</p>
                        <p className="text-xs font-mono text-slate-500">
                          {item.sku} · {formatINR(item.unitPrice)} each
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {item.quantity}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                        {formatINR(item.quantity * item.unitPrice)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 border-t border-slate-200 text-xs">
                  <tr>
                    <td colSpan={2} className="pt-2.5 pb-1 px-3 text-slate-500">
                      Taxable Value
                    </td>
                    <td className="pt-2.5 pb-1 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatINR(taxableValue)}
                    </td>
                  </tr>
                  <tr>
                    <td colSpan={2} className="py-0.5 px-3 text-slate-500">
                      CGST (9%) + SGST (9%)
                    </td>
                    <td className="py-0.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatINR(cgst)} + {formatINR(sgst)}
                    </td>
                  </tr>
                  <tr>
                    <td colSpan={2} className="pt-1.5 pb-2.5 px-3 font-semibold text-slate-800">
                      Grand Total (INR)
                    </td>
                    <td className="pt-1.5 pb-2.5 px-3 text-right font-mono tabular-nums text-sm font-semibold text-slate-900">
                      {formatINR(order.totalAmount)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Shipping Info */}
          <div className="pt-6 border-t border-slate-200 space-y-2">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-slate-500" />
              <span>Shipping Destination</span>
            </h3>
            <p className="text-sm text-slate-700">{order.customerName}</p>
            <p className="text-sm text-slate-600">{order.shippingAddress}</p>
            {order.notes && (
              <p className="text-xs text-slate-500 pt-1">Delivery note: {order.notes}</p>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-700">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {confirmingCancel && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg space-y-3">
              <p className="text-sm font-medium text-rose-900">
                Confirm cancellation for {order.orderNumber}?
              </p>
              <p className="text-xs text-rose-700">
                This action cannot be undone once cancelled.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={handleCancelOrder}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-rose-600 rounded-md hover:bg-rose-700 disabled:opacity-50 whitespace-nowrap"
                >
                  {cancelling ? 'Cancelling...' : 'Yes, Cancel Order'}
                </button>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => setConfirmingCancel(false)}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  Keep Order
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          {canCancel && !confirmingCancel ? (
            <button
              type="button"
              onClick={() => setConfirmingCancel(true)}
              className="px-4 py-2 text-xs font-medium text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50 transition-colors whitespace-nowrap shrink-0"
            >
              Cancel Order
            </button>
          ) : (
            <span className="text-xs text-slate-500">
              Placed {new Date(order.createdAtMs).toLocaleDateString('en-IN')}
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onAskAssistant(order.orderNumber);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Ask AI About This Order</span>
          </button>
        </div>
      </div>
    </div>
  );
}
