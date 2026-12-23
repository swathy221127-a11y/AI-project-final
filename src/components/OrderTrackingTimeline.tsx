import { Check, Clock, PackageCheck, Truck, XCircle } from 'lucide-react';
import {
  ORDER_STATUS_META,
  type OrderStatus,
  type OrderTimelineEvent,
} from '../types/orderwise';

const STEPS: Array<{ status: OrderStatus; title: string }> = [
  { status: 'confirmed', title: 'Confirmed' },
  { status: 'processing', title: 'Processing' },
  { status: 'shipped', title: 'Shipped' },
  { status: 'out_for_delivery', title: 'Out for Delivery' },
  { status: 'delivered', title: 'Delivered' },
];

interface OrderTrackingTimelineProps {
  currentStatus: OrderStatus;
  timeline: OrderTimelineEvent[];
  compact?: boolean;
}

export function OrderTrackingTimeline({
  currentStatus,
  timeline,
  compact = false,
}: OrderTrackingTimelineProps) {
  const activeIndex = ORDER_STATUS_META[currentStatus].stepIndex;
  const isCancelled = currentStatus === 'cancelled';

  return (
    <div className="space-y-5">
      {isCancelled ? (
        <div className="flex items-center gap-3 p-3.5 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-800">
          <XCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>This order was cancelled and will not be dispatched.</span>
        </div>
      ) : (
        <div className="grid grid-cols-5 gap-2">
          {STEPS.map((step, idx) => {
            const completed = idx <= activeIndex;
            const current = idx === activeIndex;
            return (
              <div key={step.status} className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium shrink-0 border ${
                      completed
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white border-slate-300 text-slate-400'
                    }`}
                  >
                    {idx < activeIndex || currentStatus === 'delivered' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : current ? (
                      step.status === 'shipped' || step.status === 'out_for_delivery' ? (
                        <Truck className="w-3.5 h-3.5" />
                      ) : step.status === 'processing' ? (
                        <Clock className="w-3.5 h-3.5" />
                      ) : (
                        <PackageCheck className="w-3.5 h-3.5" />
                      )
                    ) : (
                      idx + 1
                    )}
                  </span>
                  {idx < STEPS.length - 1 && (
                    <div
                      className={`h-0.5 flex-1 rounded ${
                        idx < activeIndex ? 'bg-blue-600' : 'bg-slate-200'
                      }`}
                    />
                  )}
                </div>
                <p
                  className={`text-xs leading-tight ${
                    current
                      ? 'font-semibold text-slate-900'
                      : completed
                        ? 'font-medium text-slate-700'
                        : 'text-slate-400'
                  }`}
                >
                  {step.title}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {!compact && timeline.length > 0 && (
        <div className="pt-4 border-t border-slate-200">
          <h4 className="text-xs font-semibold text-slate-700 mb-3">Tracking Event Log</h4>
          <ol className="space-y-3">
            {[...timeline].reverse().map((event, idx) => (
              <li
                key={`${event.timestamp}-${idx}`}
                className="flex items-start justify-between gap-4 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-medium text-slate-900">{event.label}</p>
                  <p className="text-slate-500">{event.location}</p>
                </div>
                <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                  {new Date(event.timestamp).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
