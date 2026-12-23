# OrderWise Assistant — System Architecture & Walkthrough

OrderWise Assistant is a full-stack order tracking, fulfillment console, and AI customer support application built with **React 19 + TypeScript**, **Express**, **Firebase Auth & Cloud Firestore**, and **Gemini AI function calling**. All monetary values and shipping workflows are localized in **Indian Rupees (`₹` / INR)** with **18% GST (9% CGST + 9% SGST)** invoice breakdowns.

---

## 1. High-Level Request Flow

1. **Client SPA (`src/`)**
   - Users sign in via Firebase Authentication (Email/Password or Google Sign-In) inside `src/components/AuthPortal.tsx`.
   - Real-time Firestore listeners (`subscribeCustomerOrders`, `subscribeAllOrders`, `subscribeNotifications`) keep customer orders, admin queues, and in-app notifications synced live without page refreshes.
2. **Backend API (`server.ts`)**
   - Serves the Vite/React frontend on port `3000` and exposes protected `/api/*` endpoints.
   - Verifies Firebase ID tokens with `firebase-admin/auth` (`requireVerifiedAuth` middleware).
   - Queries Firestore on the user's behalf by forwarding their own `Authorization: Bearer <idToken>` to the Firestore REST API so database security rules apply identically on both client and server.

---

## 2. Folder & File Guide (Easy to Explain)

| Path | Responsibility |
| :--- | :--- |
| `server.ts` | Express server, Firebase token verification, Firestore REST queries, and Gemini AI function-calling loop (`POST /api/assistant/chat`). |
| `firestore.rules` | Database security rules enforcing strict customer ownership, verified-email checks, admin role checks, and schema validation. |
| `firebase-blueprint.json` | Schema definition of `users`, `orders`, `notifications`, and `admins` collections. |
| `src/types/orderwise.ts` | Shared TypeScript interfaces, INR formatters (`formatINR`, `formatINRCompact`), Indian carrier defaults, and the product catalog. |
| `src/lib/firebase.ts` | Initializes Firebase Auth and Firestore using `firebase-applet-config.json`. |
| `src/lib/orderService.ts` | Clean CRUD & batch helpers: atomic order + notification creation, single & bulk status updates (`adminBulkUpdateOrders`), profile saves, and admin role management. |
| `src/App.tsx` | Top-level authenticated shell, view switcher (Customer Portal / Admin Console / Notifications / AI Assistant), and active user role guard. |
| `src/components/AuthPortal.tsx` | Customer & Admin login, signup, email verification resend, and password reset workflows. |
| `src/components/CustomerDashboard.tsx` | Customer KPIs (INR spend, average order value), search/filter/sort, order cards, and Indian shipping profile form. |
| `src/components/CreateOrderModal.tsx` | Multi-item checkout modal supporting catalog search, custom line items (SKU, unit INR, qty), shipping address, and GST calculation. |
| `src/components/OrderDetailDrawer.tsx` | Slide-over shipment view with delivery timeline, 9% CGST + 9% SGST tax invoice breakdown, downloadable PDF tax invoice (`src/lib/invoicePdf.ts`), and print support. |
| `src/components/AdminDashboard.tsx` | Fulfillment console with KPIs, pipeline bars, 7-day order chart, multi-select bulk updates, CSV export, and customer role toggles. |
| `src/components/AiAssistantPanel.tsx` | Conversational AI Order Status Assistant with clickable order quick-chips and database tool-verification traces. |
| `src/components/NotificationsPanel.tsx` | Real-time notification feed with read/unread toggles and "Mark all read" batch updates. |

---

## 3. Security & Role-Based Access Control (RBAC)

- **No Secrets on the Client:** `GEMINI_API_KEY` stays strictly in server-side `process.env`. Client components never call Gemini directly.
- **Verified Identity Required:** `firestore.rules` requires `request.auth != null && request.auth.token.email_verified == true` before any profile, order, or notification read/write.
- **Customer Isolation:** Customers can only read or create orders where `resource.data.customerId == request.auth.uid`, and cannot alter fulfillment status or pricing fields after creation.
- **Admin Privileges:** Granted to the bootstrapped owner email (`swathy221127@gmail.com`) or users listed in the `admins/{uid}` collection. Only admins can view all customer orders, trigger single/bulk status transitions, or toggle roles for other users.
- **Zero Privilege Bypass in AI:** When `server.ts` executes an AI tool call, it queries Firestore with the signed-in caller's own Bearer token. A customer cannot trick the AI into reading another customer's order.

---

## 4. How the AI Order Status Assistant Works

1. The user sends a question (or clicks an order number chip) in `AiAssistantPanel.tsx`.
2. `POST /api/assistant/chat` attaches the user's Firebase ID token and validates it on `server.ts`.
3. `server.ts` calls `ai.interactions.create(...)` (`gemini-3.5-flash-lite` for sub-2s tool responses with automatic fallback to `gemini-helium`, `store: false`) with **4 strict database tools**:
   - `lookup_order_by_number`: Fetches items, carrier, tracking code, ETA, and timeline checkpoints for an order ID.
   - `list_customer_orders`: Lists recent orders with optional status filter.
   - `list_customer_notifications`: Fetches recent order & delivery alerts.
   - `get_order_analytics_summary`: Computes exact INR totals, average order value, status counts, and next delivery date.
4. Up to 3 tool-call iterations run server-side against live Firestore records, then Gemini returns a grounded INR response along with `toolsUsed[]` so the UI displays which live queries verified the answer.

---

## 5. Running Locally

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables in .env (see .env.example)
# GEMINI_API_KEY="your_gemini_api_key"
# APP_URL="http://localhost:3000"

# 3. Start full-stack dev server (Express + Vite on port 3000)
npm run dev

# 4. Type-check, lint, and build for production
npm run lint
npm run build
npm start
```
