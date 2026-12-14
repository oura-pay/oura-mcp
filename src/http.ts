import type { Config } from './config.js';

const REQUEST_TIMEOUT_MS = 15_000;

export class OuraApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId?: string
  ) {
    super(message);
    this.name = 'OuraApiError';
  }
}

export class OuraApi {
  constructor(private readonly config: Config) {}

  async request(
    method: 'GET' | 'POST',
    path: string,
    opts: { query?: Record<string, string | number | undefined>; body?: unknown; idempotencyKey?: string } = {}
  ): Promise<unknown> {
    const url = new URL(this.config.baseUrl + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          'User-Agent': 'ourapayment-mcp/0.1.0',
          ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal,
        redirect: 'error',
      });
    } catch (e) {
      // Normalize network failures without leaking request internals (the
      // Authorization header must never surface in tool output).
      const reason = e instanceof Error && e.name === 'AbortError' ? 'timed out' : 'failed';
      throw new OuraApiError(0, 'NETWORK_ERROR', `Request to the OuraPayment API ${reason} (${method} ${path}).`);
    } finally {
      clearTimeout(timer);
    }

    let parsed: unknown = null;
    const text = await res.text();
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      const err = (parsed as { error?: { code?: string; message?: string } } | null)?.error;
      throw new OuraApiError(
        res.status,
        err?.code ?? 'UNKNOWN',
        err?.message ?? `OuraPayment API returned HTTP ${res.status}.`,
        res.headers.get('x-request-id') ?? undefined
      );
    }

    return parsed;
  }
}
