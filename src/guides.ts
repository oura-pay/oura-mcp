/**
 * Integration guides returned by the get_integration_guide tool. Content mirrors
 * the official SDKs in oura-sdk/ — if the SDK contract changes, update these.
 */

const SHARED_CONTRACT = `
## Oura essentials (all platforms)

- Amounts are **integer paisa** (NPR 10.00 = \`1000\`), currency is \`NPR\`.
- Payment methods: \`esewa | khalti | ime | connectips | fonepay\`.
- The secret key (\`sk_test_…\` / \`sk_live_…\`) lives ONLY on the server, in an
  environment variable (e.g. \`OURA_SECRET_KEY\`). Never ship it to a browser,
  mobile app, or repository. Test keys can never touch live data.
- Flow: server creates a payment → redirect the customer to \`payment.checkout_url\`
  (Oura's hosted checkout) → customer pays → Oura calls your webhook →
  fulfil the order from the webhook, never from the browser redirect alone.
- \`POST /v1/payments\` requires an \`Idempotency-Key\` header; every SDK
  auto-generates one, or pass your own (e.g. your order id) for retry safety.
- Webhooks are signed: \`X-Oura-Signature: t=<unix>,v1=<hex hmac_sha256>\` over
  \`"{t}.{rawBody}"\` keyed by your webhook secret (shown once when you set the
  webhook URL in the dashboard). Always verify against the RAW request body
  using the SDK helper — it uses constant-time comparison and replay protection.
`;

const GUIDES: Record<string, string> = {
  nextjs: `# Add Oura checkout to a Next.js app

\`\`\`bash
npm install @oura/nextjs @oura/react
\`\`\`

Set env vars (server-side only, e.g. in \`.env.local\` — never \`NEXT_PUBLIC_\`):

\`\`\`
OURA_SECRET_KEY=sk_test_...
OURA_WEBHOOK_SECRET=whsec-from-dashboard
\`\`\`

## 1. Create the payment (server action)

\`\`\`ts
'use server';
import { Oura } from '@oura/nextjs';

const oura = new Oura(process.env.OURA_SECRET_KEY!);

export async function startCheckout() {
  const payment = await oura.payments.create({
    amount: 1000, // paisa -> NPR 10.00
    methods: ['esewa', 'khalti'],
    return_url: 'https://your-site.com/checkout/return',
  });
  return payment.checkout_url;
}
\`\`\`

## 2. Redirect the customer (client component)

\`\`\`tsx
'use client';
import { OuraCheckoutButton } from '@oura/react';
import { startCheckout } from './actions';

export function PayButton() {
  return <OuraCheckoutButton target={startCheckout}>Pay with Oura</OuraCheckoutButton>;
}
\`\`\`

## 3. Webhook route (fulfil orders here)

\`\`\`ts
// app/api/webhooks/oura/route.ts
import { ouraWebhookRoute } from '@oura/nextjs';

export const runtime = 'nodejs'; // signature verification needs node:crypto

export const POST = ouraWebhookRoute({
  secret: process.env.OURA_WEBHOOK_SECRET!,
  onEvent: async (event) => {
    if (event.type === 'payment.succeeded') {
      // fulfil order — event.data.payment_id
    }
  },
});
\`\`\`

Then set the webhook URL in the Oura dashboard (Developers → Webhooks) to
\`https://your-site.com/api/webhooks/oura\` and save the secret it shows once.
${SHARED_CONTRACT}`,

  node: `# Add Oura checkout to a Node.js (Express) app

\`\`\`bash
npm install @oura/sdk
\`\`\`

\`\`\`ts
import express from 'express';
import { Oura, webhooks, OuraError } from '@oura/sdk';

const oura = new Oura(process.env.OURA_SECRET_KEY!); // sk_test_… in dev
const app = express();

// 1. Create a payment and send the customer to hosted checkout
app.post('/checkout', express.json(), async (req, res) => {
  const payment = await oura.payments.create({
    amount: 1000, // paisa -> NPR 10.00
    methods: ['esewa', 'khalti'],
    reference: req.body.orderId,
    return_url: 'https://your-site.com/checkout/return',
  });
  res.json({ checkout_url: payment.checkout_url });
});

// 2. Webhook — use express.raw so the signature verifies against the raw body
app.post('/webhooks/oura', express.raw({ type: 'application/json' }), (req, res) => {
  try {
    const event = webhooks.constructEvent(
      req.body.toString('utf8'),
      req.header('X-Oura-Signature') ?? '',
      process.env.OURA_WEBHOOK_SECRET!
    );
    if (event.type === 'payment.succeeded') {
      // fulfil order — event.data.payment_id
    }
    res.sendStatus(200);
  } catch {
    res.sendStatus(400); // bad signature — do not process
  }
});
\`\`\`

Other calls: \`oura.payments.retrieve(id)\`, \`oura.payments.list({ limit })\`,
\`oura.payments.cancel(id)\`, \`oura.balance.retrieve()\`.
${SHARED_CONTRACT}`,

  react: `# Add Oura checkout to a React SPA

The browser NEVER holds a secret key. Your backend creates the payment
(see the \`node\`, \`nextjs\`, or \`python\` guide) and returns \`checkout_url\`
(or \`{ paymentId, clientSecret }\`); React only redirects.

\`\`\`bash
npm install @oura/react
\`\`\`

\`\`\`tsx
import { OuraCheckoutButton } from '@oura/react';

function PayButton({ orderId }: { orderId: string }) {
  return (
    <OuraCheckoutButton
      target={async () => {
        const res = await fetch('/api/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId }),
        });
        const { checkout_url } = await res.json();
        return checkout_url;
      }}
    >
      Pay with Oura
    </OuraCheckoutButton>
  );
}
\`\`\`

Or imperatively: \`const pay = useOuraCheckout(target); pay();\`

Fulfil orders from your backend webhook, never from the browser.
${SHARED_CONTRACT}`,

  python: `# Add Oura checkout to a Python app

\`\`\`bash
pip install oura
\`\`\`

\`\`\`python
from oura import Oura

oura = Oura(os.environ["OURA_SECRET_KEY"])  # sk_test_… in dev

payment = oura.payments.create({
    "amount": 1000,                        # paisa -> NPR 10.00
    "methods": ["esewa", "khalti"],
    "return_url": "https://your-site.com/checkout/return",
})
# redirect the customer to payment["checkout_url"]
\`\`\`

Webhook (Flask):

\`\`\`python
from oura import webhooks
from oura.errors import OuraError

@app.post("/webhooks/oura")
def oura_webhook():
    try:
        event = webhooks.construct_event(
            request.get_data(as_text=True),          # RAW body
            request.headers.get("X-Oura-Signature", ""),
            os.environ["OURA_WEBHOOK_SECRET"],
        )
    except OuraError:
        return "", 400
    if event["type"] == "payment.succeeded":
        pass  # fulfil order — event["data"]["payment_id"]
    return "", 200
\`\`\`

Other calls: \`oura.payments.retrieve(id)\`, \`oura.payments.list(limit=20)\`,
\`oura.payments.cancel(id)\`, \`oura.balance()\`.
${SHARED_CONTRACT}`,

  other: `# Oura integration — any language

Official SDKs (all wrap the same REST API identically): TypeScript/Node
\`@oura/sdk\`, React \`@oura/react\`, Next.js \`@oura/nextjs\`, Vue \`@oura/vue\`,
Angular \`@oura/angular\`, Python \`oura\`, PHP \`oura/oura\`, Java
\`money.oura:oura-java\`, Go \`github.com/oura/oura-go\`, Ruby \`oura\`,
.NET \`Oura\`. Prefer the SDK for your stack; each package README shows the
same flow in its idiom.

Raw REST (base \`https://api.oura.com\`, auth \`Authorization: Bearer sk_…\`):

| Call | Endpoint |
| --- | --- |
| Create payment | \`POST /v1/payments\` (requires \`Idempotency-Key\` header) |
| Get payment | \`GET /v1/payments/:id\` |
| List payments | \`GET /v1/payments?limit=&starting_after=\` |
| Cancel payment | \`POST /v1/payments/:id/cancel\` |
| Balance | \`GET /v1/merchants/me/balance\` |

Create-payment body:

\`\`\`json
{ "amount": 1000, "currency": "NPR", "methods": ["esewa", "khalti"], "return_url": "https://your-site.com/return" }
\`\`\`

The response includes \`checkout_url\` — redirect the customer there.
Errors are \`{ "error": { "code", "message" } }\`.
${SHARED_CONTRACT}`,
};

export const GUIDE_PLATFORMS = ['nextjs', 'node', 'react', 'python', 'other'] as const;

export function getGuide(platform: string): string {
  return GUIDES[platform] ?? GUIDES.other;
}
