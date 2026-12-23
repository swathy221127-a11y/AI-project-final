import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertCircle, Minus, Plus, Search, ShoppingBag, Trash2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  CATALOG_PRODUCTS,
  DEFAULT_SHIPPING_ADDRESS,
  formatINR,
  SUPPORTED_CARRIERS,
  type OrderItem,
  type OrderRecord,
  type UserProfile,
} from '../types/orderwise';
import { createOrderWithNotification } from '../lib/orderService';

interface CreateOrderModalProps {
  open: boolean;
  user: User;
  profile: UserProfile | null;
  onClose: () => void;
  onCreated: (order: OrderRecord) => void;
}

export function CreateOrderModal({
  open,
  user,
  profile,
  onClose,
  onCreated,
}: CreateOrderModalProps) {
  const [quantities, setQuantities] = useState<Record<string, number>>({
    'OW-DOCK-01': 1,
  });
  const [catalogSearch, setCatalogSearch] = useState('');
  const [customItems, setCustomItems] = useState<OrderItem[]>([]);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customSku, setCustomSku] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [customQty, setCustomQty] = useState('1');

  const [shippingAddress, setShippingAddress] = useState(
    profile?.shippingAddress || DEFAULT_SHIPPING_ADDRESS
  );
  const [carrier, setCarrier] = useState(SUPPORTED_CARRIERS[0]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (profile?.shippingAddress) {
      setShippingAddress(profile.shippingAddress);
    }
  }, [profile?.shippingAddress]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return CATALOG_PRODUCTS;
    return CATALOG_PRODUCTS.filter(
      (p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
    );
  }, [catalogSearch]);

  if (!open) return null;

  const catalogSelected: OrderItem[] = CATALOG_PRODUCTS.filter(
    (p) => (quantities[p.sku] || 0) > 0
  ).map((p) => ({
    ...p,
    quantity: quantities[p.sku],
  }));

  const selectedItems: OrderItem[] = [...catalogSelected, ...customItems];

  const totalAmount = selectedItems.reduce(
    (sum, item) => sum + item.quantity * item.unitPrice,
    0
  );
  const taxableValue = totalAmount / 1.18;
  const gstIncluded = totalAmount - taxableValue;

  const adjustQty = (sku: string, delta: number) => {
    setQuantities((prev) => {
      const next = Math.max(0, Math.min(20, (prev[sku] || 0) + delta));
      return { ...prev, [sku]: next };
    });
  };

  const handleAddCustomItem = () => {
    setErrorMsg('');
    const name = customName.trim();
    const unitPrice = Number(customPrice);
    const quantity = Math.max(1, Math.min(99, Math.round(Number(customQty) || 1)));

    if (!name) {
      setErrorMsg('Enter a name for the custom item.');
      return;
    }
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      setErrorMsg('Enter a valid unit price in INR greater than 0.');
      return;
    }
    if (selectedItems.length >= 20) {
      setErrorMsg('Maximum 20 line items allowed per order.');
      return;
    }

    const sku =
      customSku.trim().toUpperCase().slice(0, 24) ||
      `CUST-${Math.floor(100 + Math.random() * 900)}`;

    setCustomItems((prev) => [...prev, { sku, name: name.slice(0, 120), quantity, unitPrice }]);
    setCustomName('');
    setCustomSku('');
    setCustomPrice('');
    setCustomQty('1');
    setShowCustomForm(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (selectedItems.length === 0) {
      setErrorMsg('Select at least one product or add a custom item to place an order.');
      return;
    }
    if (shippingAddress.trim().length < 4) {
      setErrorMsg('Please enter a complete shipping address.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await createOrderWithNotification(user, profile, {
        items: selectedItems,
        shippingAddress: shippingAddress.trim(),
        carrier,
        notes: notes.trim(),
      });
      onCreated(created);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Create new order"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-blue-600" />
            <h2 className="font-display text-lg font-semibold text-slate-900">Place New Order</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6 overflow-y-auto">
          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-700">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-700">
                  Hardware Catalog & Line Items
                </h3>
                <p className="text-xs text-slate-500">Prices inclusive of 18% GST</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Filter catalog..."
                    className="w-40 pl-8 pr-2.5 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowCustomForm((prev) => !prev)}
                  className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
                >
                  {showCustomForm ? 'Close Custom' : '+ Custom Item'}
                </button>
              </div>
            </div>

            {showCustomForm && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg grid sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Item Name
                  </label>
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="Standing Desk Frame"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">SKU</label>
                  <input
                    type="text"
                    value={customSku}
                    onChange={(e) => setCustomSku(e.target.value)}
                    placeholder="OW-DSK"
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Price (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={customPrice}
                    onChange={(e) => setCustomPrice(e.target.value)}
                    placeholder="8999"
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Qty</label>
                  <input
                    type="number"
                    min="1"
                    max="99"
                    value={customQty}
                    onChange={(e) => setCustomQty(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddCustomItem}
                    className="w-full px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap"
                  >
                    Add Item
                  </button>
                </div>
              </div>
            )}

            <div className="border border-slate-200 rounded-lg divide-y divide-slate-200">
              {filteredCatalog.map((product) => {
                const qty = quantities[product.sku] || 0;
                return (
                  <div
                    key={product.sku}
                    className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-medium text-slate-900">{product.name}</p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        {product.sku} · {formatINR(product.unitPrice)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => adjustQty(product.sku, -1)}
                        aria-label={`Decrease quantity for ${product.name}`}
                        className="w-7 h-7 flex items-center justify-center rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-6 text-center font-mono tabular-nums text-slate-900">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustQty(product.sku, 1)}
                        aria-label={`Increase quantity for ${product.name}`}
                        className="w-7 h-7 flex items-center justify-center rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {customItems.map((item, idx) => (
                <div
                  key={`${item.sku}-${idx}`}
                  className="flex items-center justify-between gap-4 px-4 py-3 text-sm bg-blue-50/35"
                >
                  <div>
                    <p className="font-medium text-slate-900">
                      {item.name} <span className="text-xs text-blue-700">(Custom)</span>
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {item.sku} · {item.quantity} x {formatINR(item.unitPrice)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCustomItems((prev) => prev.filter((_, i) => i !== idx))
                    }
                    aria-label={`Remove ${item.name}`}
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="order-address"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Shipping Address
              </label>
              <input
                id="order-address"
                type="text"
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder="Street, Locality, City, State, PIN Code"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                required
              />
            </div>

            <div>
              <label
                htmlFor="order-carrier"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Shipping Carrier
              </label>
              <select
                id="order-carrier"
                value={carrier}
                onChange={(e) => setCarrier(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                {SUPPORTED_CARRIERS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="order-notes"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Delivery Instructions (Optional)
              </label>
              <input
                id="order-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Security gate pass, reception desk, etc."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span>Taxable: {formatINR(taxableValue)}</span>
                <span aria-hidden="true">·</span>
                <span>GST (18%): {formatINR(gstIncluded)}</span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 font-medium">Free Priority Shipping</span>
              </div>
              <p className="font-mono tabular-nums text-xl font-semibold text-slate-900">
                {formatINR(totalAmount)}
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || selectedItems.length === 0}
                className="px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {submitting ? 'Placing Order...' : 'Confirm & Place Order'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
