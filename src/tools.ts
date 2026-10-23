import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { KeyMode } from './config.js';
import { OuraApi, OuraApiError } from './http.js';
import { GUIDE_PLATFORMS, getGuide } from './guides.js';

const METHODS = ['esewa', 'khalti', 'ime', 'connectips', 'fonepay'] as const;
const STATUSES = ['created', 'pending', 'processing', 'succeeded', 'failed', 'expired', 'cancelled'] as const;

// IDs are interpolated into URL paths — restrict to safe charset (no / ? # etc).
const paymentId = z.string().regex(/^pay_[A-Za-z0-9_-]{1,64}$/, 'expected a pay_… id');
const payoutId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'invalid payout id');

function ok(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

function fail(e: unknown) {
  const text =
    e instanceof OuraApiError
      ? `Oura API error (HTTP ${e.status}, ${e.code}): ${e.message}`
      : e instanceof Error
        ? e.message
        : 'Unknown error';
  return { content: [{ type: 'text' as const, text }], isError: true };
}

async function run(fn: () => Promise<unknown>) {
  try {
    return ok(await fn());
  } catch (e) {
    return fail(e);
  }
}

/**
 * Registers tools according to key mode. Live keys get read-only tools; write
 * tools (create/cancel payments) are only registered for test keys. The real
 * boundary is server-side — the API scopes every request to the key's mode —
 * this gating is defense-in-depth so an agent holding a live key cannot even
 * attempt a mutation.
 */
export function registerTools(server: McpServer, api: OuraApi, mode: KeyMode) {
  const readOnly = { readOnlyHint: true, openWorldHint: false };

  // ---- Merchant data (read-only, works in both modes; data is scoped to the key's mode) ----

  server.registerTool(
    'get_payment',
    {
      title: 'Get payment',
      description: `Fetch one payment by id (status, amount in paisa, method_used, timestamps). Reads ${mode}-mode data.`,
      inputSchema: { payment_id: paymentId },
      annotations: readOnly,
    },
    (args) => run(() => api.request('GET', `/v1/payments/${encodeURIComponent(args.payment_id)}`))
  );

  server.registerTool(
    'list_transactions',
    {
      title: 'List transactions',
      description: `List payments with filters (status, method, date range) and cursor pagination. Amounts are integer paisa. Reads ${mode}-mode data.`,
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional(),
        starting_after: paymentId.optional().describe('cursor: last payment id of the previous page'),
        status: z.enum(STATUSES).optional(),
        method: z.enum(METHODS).optional(),
        from: z.string().datetime({ offset: true }).optional().describe('ISO 8601, e.g. 2026-06-25T00:00:00Z'),
        to: z.string().datetime({ offset: true }).optional(),
      },
      annotations: readOnly,
    },
    (args) => run(() => api.request('GET', '/v1/merchants/me/transactions', { query: { ...args } }))
  );

  server.registerTool(
    'get_payment_volume',
    {
      title: 'Get payment volume',
      description: `Total succeeded volume and count for the current day/week/month, optionally for one payment method (e.g. "how much came via Khalti this week?"). Amounts are integer paisa. Reads ${mode}-mode data.`,
      inputSchema: {
        period: z.enum(['day', 'week', 'month']),
        method: z.enum(METHODS).optional(),
      },
      annotations: readOnly,
    },
    (args) =>
      run(async () => {
        const res = (await api.request('GET', '/v1/merchants/me/transactions', {
          query: { limit: 1, volume_period: args.period, method: args.method },
        })) as { volume?: unknown };
        return res?.volume ?? { error: 'no volume data returned' };
      })
  );

  server.registerTool(
    'get_balance',
    {
      title: 'Get balance',
      description: `Merchant balance (available, pending — integer paisa, NPR). Reads ${mode}-mode data.`,
      inputSchema: {},
      annotations: readOnly,
    },
    () => run(() => api.request('GET', '/v1/merchants/me/balance'))
  );

  server.registerTool(
    'list_payouts',
    {
      title: 'List payouts',
      description: `Settlement (payout) history. Reads ${mode}-mode data.`,
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional(),
        offset: z.number().int().min(0).optional(),
      },
      annotations: readOnly,
    },
    (args) => run(() => api.request('GET', '/v1/merchants/me/payouts', { query: { ...args } }))
  );

  server.registerTool(
    'get_payout',
    {
      title: 'Get payout',
      description: 'Payout detail including the payments it settled.',
      inputSchema: { payout_id: payoutId },
      annotations: readOnly,
    },
    (args) => run(() => api.request('GET', `/v1/merchants/me/payouts/${encodeURIComponent(args.payout_id)}`))
  );

  server.registerTool(
    'get_merchant_profile',
    {
      title: 'Get merchant profile',
      description: 'Merchant account: business name, KYC status, fee percent, webhook configured, enabled platforms.',
      inputSchema: {},
      annotations: readOnly,
    },
    () => run(() => api.request('GET', '/v1/merchants/me'))
  );

  server.registerTool(
    'list_payment_methods',
    {
      title: 'List payment methods',
      description: `Which payment methods (eSewa, Khalti, IME Pay, ConnectIPS, FonePay) are enabled for ${mode} mode.`,
      inputSchema: {},
      annotations: readOnly,
    },
    () => run(() => api.request('GET', '/v1/merchants/me/payment-methods'))
  );

  // ---- Webhook debugging (read-only) ----

  server.registerTool(
    'get_webhook_config',
    {
      title: 'Get webhook config',
      description: 'The configured webhook endpoint URL and whether one is set. The signing secret is never returned.',
      inputSchema: {},
      annotations: readOnly,
    },
    () => run(() => api.request('GET', '/v1/merchants/me/webhook'))
  );

  server.registerTool(
    'list_webhook_deliveries',
    {
      title: 'List webhook deliveries',
      description: `Recent outbound webhook deliveries with status (pending/delivered/failed), attempt count, retry schedule, and the event payload that was sent — use this to debug "my webhook never fired". Filter by payment_id to trace one payment. Reads ${mode}-mode data.`,
      inputSchema: {
        limit: z.number().int().min(1).max(50).optional(),
        status: z.enum(['pending', 'delivered', 'failed']).optional(),
        payment_id: paymentId.optional(),
      },
      annotations: readOnly,
    },
    (args) => run(() => api.request('GET', '/v1/merchants/me/webhook/deliveries', { query: { ...args } }))
  );

  // ---- Integration scaffolding ----

  server.registerTool(
    'get_integration_guide',
    {
      title: 'Get integration guide',
      description:
        'Official, security-reviewed guide for adding Oura checkout to an app (install, create payment, redirect, verify webhooks). Use this before writing any Oura integration code — do not improvise the API.',
      inputSchema: {
        platform: z
          .enum(GUIDE_PLATFORMS)
          .describe('nextjs | node (Express) | react (SPA frontend) | python | other (REST contract + all SDKs)'),
      },
      annotations: readOnly,
    },
    (args) => ({ content: [{ type: 'text' as const, text: getGuide(args.platform) }] })
  );

  // ---- Write tools: test keys only ----

  if (mode !== 'test') return;

  server.registerTool(
    'create_test_payment',
    {
      title: 'Create test payment',
      description:
        'Create a TEST-mode payment (no real money). Amount is integer paisa (NPR 10.00 = 1000). Returns the payment with checkout_url for the sandbox checkout flow. An Idempotency-Key is generated automatically.',
      inputSchema: {
        amount: z.number().int().positive().max(1_000_000_000).describe('integer paisa'),
        methods: z.array(z.enum(METHODS)).min(1),
        reference: z.string().max(128).optional().describe('your order id'),
        description: z.string().max(500).optional(),
        return_url: z.string().url().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args) =>
      run(() =>
        api.request('POST', '/v1/payments', {
          body: { ...args, currency: 'NPR' },
          idempotencyKey: `mcp_${randomUUID()}`,
        })
      )
  );

  server.registerTool(
    'cancel_test_payment',
    {
      title: 'Cancel test payment',
      description: 'Cancel a TEST-mode payment that has not succeeded yet.',
      inputSchema: { payment_id: paymentId },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    (args) => run(() => api.request('POST', `/v1/payments/${encodeURIComponent(args.payment_id)}/cancel`))
  );
}
