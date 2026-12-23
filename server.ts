import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
}

const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig: FirebaseAppletConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const BOOTSTRAPPED_ADMIN_EMAIL = 'swathy221127@gmail.com';

interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  idToken: string;
  isAdmin: boolean;
}

interface AuthedRequest extends Request {
  authUser?: AuthenticatedUser;
}

// --- Firestore REST API Helpers (authenticated as the user, enforced by firestore.rules) ---
function firestoreBaseUrl(): string {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}

function decodeFirestoreValue(val: Record<string, unknown> | undefined): unknown {
  if (!val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const arr = (val.arrayValue as { values?: Record<string, unknown>[] })?.values ?? [];
    return arr.map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const fields = (val.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields ?? {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function decodeFirestoreDoc(doc: { name?: string; fields?: Record<string, Record<string, unknown>> }): Record<string, unknown> {
  const parts = (doc.name || '').split('/');
  const id = parts[parts.length - 1] || '';
  const out: Record<string, unknown> = { id };
  if (doc.fields) {
    for (const [k, v] of Object.entries(doc.fields)) {
      out[k] = decodeFirestoreValue(v);
    }
  }
  return out;
}

async function checkIsAdminViaFirestore(uid: string, email: string, emailVerified: boolean, idToken: string): Promise<boolean> {
  if (!emailVerified) return false;
  if (email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  try {
    const res = await fetch(`${firestoreBaseUrl()}/admins/${encodeURIComponent(uid)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function queryOrdersViaRest(
  authUser: AuthenticatedUser,
  options: { orderNumber?: string; status?: string; limit?: number } = {}
): Promise<Record<string, unknown>[]> {
  const filters: Array<Record<string, unknown>> = [];
  if (!authUser.isAdmin) {
    filters.push({
      fieldFilter: {
        field: { fieldPath: 'customerId' },
        op: 'EQUAL',
        value: { stringValue: authUser.uid },
      },
    });
  }
  if (options.orderNumber) {
    filters.push({
      fieldFilter: {
        field: { fieldPath: 'orderNumber' },
        op: 'EQUAL',
        value: { stringValue: options.orderNumber.trim().toUpperCase() },
      },
    });
  }
  if (options.status) {
    filters.push({
      fieldFilter: {
        field: { fieldPath: 'status' },
        op: 'EQUAL',
        value: { stringValue: options.status.trim().toLowerCase() },
      },
    });
  }

  let where: Record<string, unknown> | undefined;
  if (filters.length === 1) {
    where = filters[0];
  } else if (filters.length > 1) {
    where = {
      compositeFilter: {
        op: 'AND',
        filters,
      },
    };
  }

  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: 'orders' }],
    limit: options.limit ?? 25,
  };
  if (where) {
    structuredQuery.where = where;
  }

  const res = await fetch(`${firestoreBaseUrl()}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${authUser.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore order query failed (${res.status}): ${errText}`);
  }

  const rows = (await res.json()) as Array<{ document?: { name?: string; fields?: Record<string, Record<string, unknown>> } }>;
  const docs = rows.filter((r) => Boolean(r.document)).map((r) => decodeFirestoreDoc(r.document!));
  docs.sort((a, b) => {
    const ta = typeof a.createdAt === 'string' ? Date.parse(a.createdAt) : 0;
    const tb = typeof b.createdAt === 'string' ? Date.parse(b.createdAt) : 0;
    return tb - ta;
  });
  return docs;
}

async function queryNotificationsViaRest(authUser: AuthenticatedUser): Promise<Record<string, unknown>[]> {
  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: 'notifications' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'userId' },
        op: 'EQUAL',
        value: { stringValue: authUser.uid },
      },
    },
    limit: 20,
  };

  const res = await fetch(`${firestoreBaseUrl()}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${authUser.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore notifications query failed (${res.status}): ${errText}`);
  }

  const rows = (await res.json()) as Array<{ document?: { name?: string; fields?: Record<string, Record<string, unknown>> } }>;
  const docs = rows.filter((r) => Boolean(r.document)).map((r) => decodeFirestoreDoc(r.document!));
  docs.sort((a, b) => {
    const ta = typeof a.createdAt === 'string' ? Date.parse(a.createdAt) : 0;
    const tb = typeof b.createdAt === 'string' ? Date.parse(b.createdAt) : 0;
    return tb - ta;
  });
  return docs;
}

// --- Express Auth Middleware ---
async function requireVerifiedAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Invalid authorization token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.email_verified) {
      res.status(403).json({
        error: 'Email verification is required before accessing order records. Please verify your email address.',
      });
      return;
    }
    const email = decoded.email || '';
    const isAdmin = await checkIsAdminViaFirestore(decoded.uid, email, Boolean(decoded.email_verified), idToken);
    req.authUser = {
      uid: decoded.uid,
      email,
      emailVerified: Boolean(decoded.email_verified),
      name: (typeof decoded.name === 'string' && decoded.name) || email.split('@')[0] || 'Customer',
      idToken,
      isAdmin,
    };
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Token verification failed';
    res.status(401).json({ error: `Session expired or invalid: ${message}` });
  }
}

// --- Gemini Client ---
function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const ASSISTANT_TOOLS = [
  {
    type: 'function' as const,
    name: 'lookup_order_by_number',
    description:
      'Retrieve full details, tracking number, carrier, items, and status timeline for a specific order ID / order number (e.g. ORD-2026-4821) belonging to the authenticated user (or any customer if the caller is an admin).',
    parameters: {
      type: 'object',
      properties: {
        orderNumber: {
          type: 'string',
          description: 'The unique order number such as ORD-2026-4821',
        },
      },
      required: ['orderNumber'],
    },
  },
  {
    type: 'function' as const,
    name: 'list_customer_orders',
    description:
      'List recent orders from the database for the authenticated customer (or all recent orders if the caller is an admin). Optionally filter by status.',
    parameters: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description:
            'Optional status filter: confirmed, processing, shipped, out_for_delivery, delivered, or cancelled.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'list_customer_notifications',
    description:
      'Retrieve the authenticated user’s recent in-app order notifications (confirmations, processing, shipped, delivered updates).',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function' as const,
    name: 'get_order_analytics_summary',
    description:
      'Calculate exact order totals in INR, status breakdown counts, average order value, and the next scheduled delivery from live database records.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
];

async function createAppServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'OrderWise Assistant',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/auth/session', requireVerifiedAuth, (req: AuthedRequest, res: Response) => {
    const u = req.authUser!;
    res.json({
      uid: u.uid,
      email: u.email,
      name: u.name,
      role: u.isAdmin ? 'admin' : 'customer',
      emailVerified: u.emailVerified,
    });
  });

  app.post('/api/assistant/chat', requireVerifiedAuth, async (req: AuthedRequest, res: Response) => {
    const authUser = req.authUser!;
    const { message, history } = req.body as {
      message?: unknown;
      history?: Array<{ role?: string; text?: string }>;
    };

    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({ error: 'Please enter a question about your orders.' });
      return;
    }
    const cleanMessage = message.trim().slice(0, 1500);

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'The AI Order Status Assistant requires a Gemini API key. Configure GEMINI_API_KEY in Settings > Secrets and try again.',
      });
      return;
    }

    const sanitizedHistory = Array.isArray(history)
      ? history
          .slice(-8)
          .filter(
            (item) =>
              item &&
              (item.role === 'user' || item.role === 'assistant') &&
              typeof item.text === 'string' &&
              item.text.trim().length > 0
          )
          .map((item) => ({
            type: item.role === 'user' ? ('user_input' as const) : ('model_output' as const),
            content: [{ type: 'text' as const, text: item.text!.trim().slice(0, 1500) }],
          }))
      : [];

    const systemInstruction = [
      'You are the OrderWise Assistant, a precise, helpful order-status support specialist.',
      `Current authenticated user: ${authUser.name} (${authUser.email}), Role: ${authUser.isAdmin ? 'Admin' : 'Customer'}.`,
      'Rules:',
      '1. ALWAYS call the database tools (lookup_order_by_number, list_customer_orders, list_customer_notifications, or get_order_analytics_summary) before answering questions about orders, deliveries, spend totals, or notifications.',
      '2. NEVER invent, guess, or fabricate order IDs, tracking numbers, dates, items, or statuses. Only cite exact facts returned by the tools.',
      '3. If the database returns no matching order, state clearly that no matching order was found for this account and suggest checking the order number format (e.g., ORD-2026-XXXX) or placing a new order from the dashboard.',
      '4. Customers can only view their own orders; if an order is inaccessible, explain politely that only orders belonging to their signed-in account can be retrieved.',
      '5. Always display all prices, totals, and monetary amounts in Indian Rupees (₹ / INR, e.g., ₹18,999.00) using Indian numbering commas.',
      '6. Keep answers concise, clear, and well-structured with exact order numbers, current status, delivery status, carrier, tracking number, and estimated delivery when available.',
    ].join('\n');

    const compactOrderForList = (o: Record<string, unknown>) => ({
      orderNumber: o.orderNumber,
      status: o.status,
      deliveryStatus: o.deliveryStatus,
      carrier: o.carrier,
      trackingNumber: o.trackingNumber,
      estimatedDelivery: o.estimatedDelivery,
      totalAmount: o.totalAmount,
      itemSummary: o.itemSummary,
      shippingAddress: o.shippingAddress,
      createdAt: o.createdAt,
      ...(authUser.isAdmin
        ? { customerName: o.customerName, customerEmail: o.customerEmail }
        : {}),
    });

    const runInteractionTurn = async (stepsInput: unknown[], preferredModel?: string) => {
      const candidates: Array<{ model: string; thinking: 'minimal' | 'low' }> =
        preferredModel === 'gemini-helium'
          ? [
              { model: 'gemini-helium', thinking: 'low' },
              { model: 'gemini-3.5-flash-lite', thinking: 'minimal' },
            ]
          : [
              { model: 'gemini-3.5-flash-lite', thinking: 'minimal' },
              { model: 'gemini-helium', thinking: 'low' },
            ];

      let lastError: unknown;
      for (let i = 0; i < candidates.length; i += 1) {
        const candidate = candidates[i];
        // Strip thought steps if switching away from a previous turn's model
        const sanitizedSteps =
          i > 0 && preferredModel && candidate.model !== preferredModel
            ? stepsInput.filter((s) => (s as { type?: string })?.type !== 'thought')
            : stepsInput;

        try {
          const res = await ai.interactions.create(
            {
              model: candidate.model,
              input: sanitizedSteps as never,
              system_instruction: systemInstruction,
              tools: ASSISTANT_TOOLS,
              generation_config: { thinking_level: candidate.thinking },
              store: false,
            },
            { timeout: 15000, maxRetries: 0 }
          );
          return { interaction: res, usedModel: candidate.model };
        } catch (err) {
          lastError = err;
          const errText = err instanceof Error ? err.message : String(err);
          const isTransient =
            errText.includes('503') ||
            errText.includes('500') ||
            errText.includes('429') ||
            errText.includes('service_unavailable') ||
            errText.includes('RESOURCE_EXHAUSTED') ||
            errText.toLowerCase().includes('timeout') ||
            errText.toLowerCase().includes('aborted');
          if (!isTransient) {
            throw err;
          }
          console.warn(
            `Model ${candidate.model} unavailable (${errText.slice(0, 120)}), trying fallback...`
          );
        }
      }
      throw lastError;
    };

    const initialInput = [
      ...sanitizedHistory,
      { type: 'user_input' as const, content: [{ type: 'text' as const, text: cleanMessage }] },
    ];

    try {
      const toolsUsed = new Set<string>();
      let currentSteps: unknown[] = [...initialInput];
      let { interaction, usedModel } = await runInteractionTurn(currentSteps);

      let iterations = 0;
      while (iterations < 3) {
        const functionCalls = (interaction.steps ?? []).filter(
          (step): step is Extract<typeof step, { type: 'function_call' }> => step.type === 'function_call'
        );
        if (functionCalls.length === 0) {
          break;
        }
        iterations += 1;

        const resultSteps = await Promise.all(
          functionCalls.map(async (call) => {
            const args = (call.arguments ?? {}) as Record<string, unknown>;
            toolsUsed.add(call.name);
            try {
              if (call.name === 'lookup_order_by_number') {
                const orderNumber = typeof args.orderNumber === 'string' ? args.orderNumber : '';
                const orders = await queryOrdersViaRest(authUser, { orderNumber, limit: 5 });
                return {
                  type: 'function_result' as const,
                  call_id: call.id,
                  name: call.name,
                  result: JSON.stringify({
                    found: orders.length > 0,
                    orders,
                  }),
                };
              }
              if (call.name === 'list_customer_orders') {
                const status = typeof args.status === 'string' ? args.status : undefined;
                const orders = await queryOrdersViaRest(authUser, { status, limit: 25 });
                return {
                  type: 'function_result' as const,
                  call_id: call.id,
                  name: call.name,
                  result: JSON.stringify({
                    count: orders.length,
                    orders: orders.map(compactOrderForList),
                  }),
                };
              }
              if (call.name === 'list_customer_notifications') {
                const notifications = await queryNotificationsViaRest(authUser);
                return {
                  type: 'function_result' as const,
                  call_id: call.id,
                  name: call.name,
                  result: JSON.stringify({
                    count: notifications.length,
                    notifications,
                  }),
                };
              }
              if (call.name === 'get_order_analytics_summary') {
                const orders = await queryOrdersViaRest(authUser, { limit: 50 });
                const byStatus: Record<string, number> = {};
                let totalInr = 0;
                let nonCancelledCount = 0;
                const upcomingActive: Array<{ orderNumber: string; estimatedDelivery: string; status: string }> = [];

                for (const o of orders) {
                  const st = String(o.status || 'confirmed');
                  byStatus[st] = (byStatus[st] || 0) + 1;
                  if (st !== 'cancelled') {
                    totalInr += Number(o.totalAmount || 0);
                    nonCancelledCount += 1;
                  }
                  if (st !== 'delivered' && st !== 'cancelled') {
                    upcomingActive.push({
                      orderNumber: String(o.orderNumber || ''),
                      estimatedDelivery: String(o.estimatedDelivery || ''),
                      status: st,
                    });
                  }
                }
                upcomingActive.sort((a, b) => a.estimatedDelivery.localeCompare(b.estimatedDelivery));

                return {
                  type: 'function_result' as const,
                  call_id: call.id,
                  name: call.name,
                  result: JSON.stringify({
                    currency: 'INR',
                    totalOrders: orders.length,
                    activeOrders: upcomingActive.length,
                    totalSpendInr: Number(totalInr.toFixed(2)),
                    averageOrderValueInr:
                      nonCancelledCount > 0 ? Number((totalInr / nonCancelledCount).toFixed(2)) : 0,
                    statusCounts: byStatus,
                    nextUpcomingDelivery: upcomingActive[0] || null,
                  }),
                };
              }
              return {
                type: 'function_result' as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ error: `Unknown tool: ${call.name}` }),
              };
            } catch (toolErr) {
              const errMsg = toolErr instanceof Error ? toolErr.message : 'Database lookup failed';
              return {
                type: 'function_result' as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ error: errMsg }),
              };
            }
          })
        );

        currentSteps = [...currentSteps, ...(interaction.steps ?? []), ...resultSteps];
        ({ interaction, usedModel } = await runInteractionTurn(currentSteps, usedModel));
      }

      const replyText =
        interaction.output_text?.trim() ||
        'I checked your order records, but could not generate a summary right now. Please try asking again.';

      res.json({
        reply: replyText,
        toolsUsed: Array.from(toolsUsed),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('AI Assistant error:', msg);
      if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
        res.status(502).json({
          error: 'Gemini API authentication failed. Please check GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        res.status(429).json({
          error: 'AI service rate limit reached. Please wait a few seconds and try again.',
        });
        return;
      }
      if (msg.includes('503') || msg.includes('service_unavailable') || msg.toLowerCase().includes('high demand')) {
        res.status(503).json({
          error: 'The AI service is temporarily busy due to high demand. Please retry in a few seconds.',
        });
        return;
      }
      if (msg.toLowerCase().includes('timeout') || msg.toLowerCase().includes('aborted')) {
        res.status(504).json({
          error: 'The AI assistant took too long to respond. Please try your question again.',
        });
        return;
      }
      res.status(500).json({
        error: 'Unable to reach the AI Order Status Assistant right now. Please try again in a moment.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OrderWise Assistant server listening on http://0.0.0.0:${PORT}`);
  });
}

createAppServer().catch((err) => {
  console.error('Failed to start OrderWise Assistant server:', err);
  process.exit(1);
});
