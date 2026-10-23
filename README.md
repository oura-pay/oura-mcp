# @oura/mcp

Official [Oura](../basic-oura.md) MCP server. Lets AI agents (Claude Code,
Claude Desktop, Cursor, …) scaffold Oura integrations, create test payments,
debug webhooks, and answer merchant-data questions — with permissions decided
by the API key you give it.

One server, two postures, separated by key mode:

| Key | Tools registered |
| --- | --- |
| `sk_test_…` | Everything: read tools **plus** `create_test_payment` / `cancel_test_payment` (sandbox only, no real money) |
| `sk_live_…` | **Read-only**: transactions, volume, balance, payouts, webhook deliveries, profile. No mutation tool is even registered. |

The MCP-side gating is defense-in-depth — the real boundary is the Oura API
itself, which scopes every request to the key's mode server-side (a test key
can never touch live data, and vice versa).

## Setup

```bash
cd oura-mcp && npm install && npm run build
```

Claude Code (`.mcp.json` in your project):

```json
{
  "mcpServers": {
    "oura": {
      "command": "node",
      "args": ["/path/to/oura-mcp/dist/index.js"],
      "env": {
        "OURA_API_KEY": "sk_test_...",
        "OURA_API_URL": "http://localhost:8080"
      }
    }
  }
}
```

`OURA_API_URL` defaults to `https://api.oura.com`; plain `http` is allowed only
for localhost. The server refuses to start with a malformed key.

## Tools

**Scaffolding** — `get_integration_guide(platform)` returns the official,
security-reviewed integration guide (Next.js, Node/Express, React, Python, or
the generic REST contract), so "Claude, add Oura checkout to my app" produces
correct code with zero lines written by hand.

**Test payments** (test key only) — `create_test_payment`,
`cancel_test_payment`, plus `get_payment` to poll status.

**Webhook debugging** — `get_webhook_config`, `list_webhook_deliveries`
(delivery status, attempt counts, retry schedule, sent payload; filter by
`payment_id` to trace one payment).

**Merchant data (read-first)** — `list_transactions` (status/method/date
filters), `get_payment_volume` ("how much came via Khalti this week?"),
`get_balance`, `list_payouts`, `get_payout`, `get_merchant_profile`,
`list_payment_methods`.

All amounts are integer paisa (NPR 10.00 = `1000`).

## Security model

- The API key is read **only** from the `OURA_API_KEY` environment variable —
  never accepted as a tool argument, never echoed in output or errors, so it
  cannot enter the model's context or conversation logs.
- Live keys get a read-only tool set; write tools exist only in test mode.
- The webhook signing secret is never retrievable through any tool, and there
  is deliberately no tool to change the webhook URL (that rotates the secret
  and could redirect events — dashboard only).
- IDs are validated against a strict charset and URL-encoded before use in
  request paths; redirects are refused; requests time out after 15s.
- No tool fetches arbitrary URLs.
