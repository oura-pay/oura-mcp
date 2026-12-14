# @ourapayment/mcp

MCP server for [OuraPayment](https://ourapayment.com). It lets AI coding agents (Claude Code, Claude
Desktop, Cursor and others) add OuraPayment checkout to an app from the official guides, create test
payments, debug webhooks and answer questions about a merchant's payments. What it may do depends on the
API key you give it.

| Key | Tools |
| --- | --- |
| `sk_test_…` | All read tools, plus `create_test_payment` and `cancel_test_payment` (test mode: no real money) |
| `sk_live_…` | Read tools only. No tool that changes anything is even registered. |

This split is a second line of defence: the API itself scopes every request to the key's mode, so a test key
can never touch live data.

## Setup

Needs Node 20 or later. Claude Code (`.mcp.json` in your project):

```json
{
  "mcpServers": {
    "ourapayment": {
      "command": "npx",
      "args": ["-y", "@ourapayment/mcp"],
      "env": { "OURA_API_KEY": "sk_test_..." }
    }
  }
}
```

`OURA_API_URL` defaults to `https://api.ourapayment.com`; plain `http` is allowed only for localhost. The
server refuses to start with a malformed key. Use a test key unless you need live data.

## Tools

**Integration guides:** `get_integration_guide(platform)` returns the official guide for `nextjs`, `node`,
`react`, `python`, `php` or `other` (the REST contract and every SDK), so the agent writes the integration
from it instead of guessing the API.

**Test payments** (test key only): `create_test_payment`, `cancel_test_payment`, and `get_payment` to check
the status.

**Webhook debugging:** `get_webhook_config`, `list_webhook_deliveries` (delivery status, attempts, next
retry and the payload sent; filter by `payment_id` to trace one payment).

**Merchant data (read-only):** `list_transactions` (status, method and date filters), `get_payment_volume`
("how much came through Khalti this week?"), `get_merchant_profile`, `list_payment_methods`.

Amounts are integer paisa (NPR 10.00 = `1000`).

## Security

- The API key is read only from the `OURA_API_KEY` environment variable. It is never a tool argument and
  never appears in tool output or errors, so it can't enter the model's context.
- Live keys get read tools only.
- No tool returns the webhook signing secret, and there is deliberately no tool to change the webhook URL
  (that is dashboard-only).
- IDs are checked against a strict pattern and URL-encoded; redirects are refused; requests time out after
  15 s. No tool fetches arbitrary URLs.

## Development

```bash
npm install
npm test          # builds, then runs the tool and guide tests against a local fake API
```

## Links

* Docs: <https://docs.ourapayment.com/mcp/>
* Report a security issue: security@ourapayment.com (please don't open a public issue)

MIT licensed. Contributions are welcome.
