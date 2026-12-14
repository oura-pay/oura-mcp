/**
 * Integration guides returned by the get_integration_guide tool. They mirror the SDK READMEs
 * (oura-js, oura-python, oura-php, ...) and docs.ourapayment.com: if the API or an SDK changes,
 * update these too.
 */

const SHARED_CONTRACT = `
## OuraPayment essentials (all platforms)

- Amounts are **integer paisa** (NPR 10.00 = \`1000\`); currency is \`NPR\`.
- Payment methods: \`esewa | khalti | fonepay\`. Through \`khalti\` the customer can also pay with
  connectIPS, mobile banking or a card. Checkout shows only the methods the merchant can take right now.
- The secret key (\`sk_test_…\` / \`sk_live_…\`) lives ONLY on the server, in an environment variable
  (e.g. \`OURA_SECRET_KEY\`). Never put it in a browser, a mobile app or a repository.
- Flow: the server creates a payment → redirect the customer to \`payment.checkout_url\` → the customer
  pays with the wallet → OuraPayment calls your webhook → mark the order paid from the webhook.
  OuraPayment never holds the money: it goes from the customer's wallet to the merchant's own account.
- \`POST /v1/payments\` needs an \`Idempotency-Key\` header. Every SDK generates one; pass your order ID
  so a retry returns the same payment instead of making a second one.
- Webhooks are signed: \`X-Oura-Signature: t=<unix>,v1=<hex>\` (HMAC-SHA256 of \`"{t}.{rawBody}"\` with
  the webhook secret, shown once when the merchant sets the webhook URL in the dashboard). While a
  secret is being rotated the header carries one \`v1\` per secret. Verify against the RAW request body
  with the SDK helper. Make fulfilment idempotent and check \`data.amount\` matches the order.
- The return URL gets signed query parameters (\`payment_id, status, amount, currency, method,
  reference, timestamp, signature\`). Check them with the SDK's return helper before showing "paid",
  and find the order by \`payment_id\` or \`reference\`, never by a parameter you added yourself.
- Use an \`sk_test_\` key until the integration works; live keys need an approved account.
- Docs: https://docs.ourapayment.com
`;

const GUIDES: Record<string, string> = {
  nextjs: `# Add OuraPayment checkout to a Next.js app

\`\`\`bash
npm install @ourapayment/nextjs
\`\`\`

Server-only env vars (e.g. \`.env.local\`, never \`NEXT_PUBLIC_\`):

\`\`\`
OURA_SECRET_KEY=sk_test_...
OURA_WEBHOOK_SECRET=whsec_...
\`\`\`

## 1. Create the payment and redirect (server action)

\`\`\`ts
// app/checkout/actions.ts
'use server';
import { redirect } from 'next/navigation';
import { Oura } from '@ourapayment/nextjs';

const oura = new Oura(process.env.OURA_SECRET_KEY!);

export async function startCheckout(orderId: string) {
  const amount = 125050; // paisa: look the total up from your own order, never trust the browser
  const payment = await oura.payments.create(
    {
      amount,
      methods: ['esewa', 'khalti', 'fonepay'],
      reference: orderId,
      return_url: 'https://your-site.com/oura/return',
    },
    { idempotencyKey: orderId },
  );
  redirect(payment.checkout_url);
}
\`\`\`

\`\`\`tsx
// app/checkout/page.tsx
import { startCheckout } from './actions';

export default function Checkout() {
  return (
    <form action={startCheckout.bind(null, 'order_1234')}>
      <button type="submit">Pay with eSewa, Khalti or Fonepay</button>
    </form>
  );
}
\`\`\`

## 2. Webhook route (mark orders paid here)

\`\`\`ts
// app/api/webhooks/oura/route.ts
import { ouraWebhookRoute } from '@ourapayment/nextjs';

export const runtime = 'nodejs'; // signature verification needs node:crypto

export const POST = ouraWebhookRoute({
  secret: process.env.OURA_WEBHOOK_SECRET!,
  onEvent: async (event) => {
    if (event.type === 'payment.succeeded') {
      // Mark order event.data.reference paid, once; check event.data.amount.
    }
  },
});
\`\`\`

Set the webhook URL in the dashboard (Developers → Webhooks) to \`https://your-site.com/api/webhooks/oura\`
and store the secret it shows once.

## 3. Return page

\`\`\`tsx
// app/oura/return/page.tsx
import { verifyReturn } from '@ourapayment/nextjs';

export default async function ReturnPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const params = new URLSearchParams(await searchParams);
  if (!verifyReturn(params, process.env.OURA_WEBHOOK_SECRET!)) return <p>Invalid return link.</p>;
  return <p>Payment {params.get('status')}</p>; // display only; the webhook marks the order paid
}
\`\`\`
${SHARED_CONTRACT}`,

  node: `# Add OuraPayment checkout to a Node.js (Express) app

\`\`\`bash
npm install @ourapayment/node
\`\`\`

\`\`\`ts
import express from 'express';
import { Oura, webhooks, verifyReturn } from '@ourapayment/node';

const oura = new Oura(process.env.OURA_SECRET_KEY!); // sk_test_… in development
const app = express();

// 1. Create a payment and send the customer to the hosted payment page
app.post('/checkout/:orderId', async (req, res) => {
  const amount = 125050; // paisa: look the total up from your own order
  const payment = await oura.payments.create(
    {
      amount,
      methods: ['esewa', 'khalti', 'fonepay'],
      reference: req.params.orderId,
      return_url: 'https://your-site.com/oura/return',
    },
    { idempotencyKey: req.params.orderId },
  );
  res.redirect(303, payment.checkout_url);
});

// 2. Webhook: express.raw so the signature is checked against the raw body
app.post('/oura/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  let event;
  try {
    event = webhooks.constructEvent(req.body.toString('utf8'), req.header('x-oura-signature') ?? '', process.env.OURA_WEBHOOK_SECRET!);
  } catch {
    return res.sendStatus(400);
  }
  if (event.type === 'payment.succeeded') {
    // Mark order event.data.reference paid, once; check event.data.amount.
  }
  res.sendStatus(200);
});

// 3. Return page
app.get('/oura/return', (req, res) => {
  const params = new URL(req.originalUrl, 'https://your-site.com').searchParams;
  if (!verifyReturn(params, process.env.OURA_WEBHOOK_SECRET!)) return res.status(400).send('Invalid return');
  res.send(\`Payment \${params.get('status')}\`); // display only
});
\`\`\`

Other calls: \`oura.payments.retrieve(id)\`, \`oura.payments.list({ limit, starting_after })\`,
\`oura.payments.cancel(id)\`, \`oura.refunds.create(paymentId, { amount, reason })\`,
\`oura.refunds.list(paymentId)\`. Errors throw \`OuraError\` (\`code\`, \`status\`, \`message\`, \`requestId\`).
${SHARED_CONTRACT}`,

  react: `# Add OuraPayment checkout to a React SPA

The browser NEVER holds the secret key. Your backend creates the payment (see the \`node\`, \`nextjs\`,
\`python\` or \`php\` guide) and returns \`checkout_url\`; React only redirects.

\`\`\`bash
npm install @ourapayment/react
\`\`\`

\`\`\`tsx
import { useState } from 'react';
import { OuraCheckoutButton } from '@ourapayment/react';

function Pay({ orderId }: { orderId: string }) {
  const [checkoutUrl, setCheckoutUrl] = useState<string>();
  if (!checkoutUrl) {
    return (
      <button
        onClick={async () => {
          const res = await fetch(\`/api/checkout/\${orderId}\`, { method: 'POST' });
          setCheckoutUrl((await res.json()).checkout_url);
        }}
      >
        Continue to payment
      </button>
    );
  }
  return <OuraCheckoutButton checkoutUrl={checkoutUrl}>Pay with eSewa, Khalti or Fonepay</OuraCheckoutButton>;
}
\`\`\`

Custom UI: \`const go = useOuraCheckout({ checkoutUrl }); go();\`. Vue (\`@ourapayment/vue\`) and Angular
(\`@ourapayment/angular\`) have the same component.

Mark orders paid from the backend webhook, never from the browser.
${SHARED_CONTRACT}`,

  python: `# Add OuraPayment checkout to a Python app

\`\`\`bash
pip install ourapayment
\`\`\`

\`\`\`python
import os
from flask import Flask, redirect, request
from ourapayment import Oura, OuraError, verify_return, webhooks

oura = Oura(os.environ["OURA_SECRET_KEY"])  # sk_test_... in development
app = Flask(__name__)

@app.post("/checkout/<order_id>")
def checkout(order_id):
    payment = oura.payments.create(
        {
            "amount": 125050,  # paisa: look the total up from your own order
            "methods": ["esewa", "khalti", "fonepay"],
            "reference": order_id,
            "return_url": "https://your-site.com/oura/return",
        },
        idempotency_key=order_id,
    )
    return redirect(payment["checkout_url"], 303)

@app.post("/oura/webhook")
def oura_webhook():
    try:
        event = webhooks.construct_event(request.get_data(), request.headers.get("X-Oura-Signature", ""), os.environ["OURA_WEBHOOK_SECRET"])
    except OuraError:
        return "", 400
    if event["type"] == "payment.succeeded":
        ...  # mark order event["data"]["reference"] paid, once; check event["data"]["amount"]
    return "", 200

@app.get("/oura/return")
def oura_return():
    if not verify_return(request.args, os.environ["OURA_WEBHOOK_SECRET"]):
        return "Invalid return", 400
    return f"Payment {request.args['status']}"  # display only
\`\`\`

Django: \`verify_return(request.GET, secret)\` and \`request.body\` for the webhook. Other calls:
\`oura.payments.retrieve(id)\`, \`oura.payments.list(limit=20)\`, \`oura.payments.cancel(id)\`,
\`oura.refunds.create(payment_id, amount, reason=...)\`, \`oura.refunds.list(payment_id)\`.
${SHARED_CONTRACT}`,

  php: `# Add OuraPayment checkout to a PHP app

\`\`\`bash
composer require ourapayment/ourapayment-php
\`\`\`

\`\`\`php
// checkout.php
use OuraPayment\\Client;

$oura = new Client(getenv('OURA_SECRET_KEY')); // sk_test_... in development
$payment = $oura->payments->create([
    'amount'     => 125050, // paisa: look the total up from your own order
    'methods'    => ['esewa', 'khalti', 'fonepay'],
    'reference'  => $orderId,
    'return_url' => 'https://your-site.com/oura/return.php',
], $orderId); // Idempotency-Key
header('Location: ' . $payment['checkout_url'], true, 303);
\`\`\`

\`\`\`php
// webhook.php
use OuraPayment\\OuraError;
use OuraPayment\\Webhooks;

try {
    $event = Webhooks::constructEvent(file_get_contents('php://input'), $_SERVER['HTTP_X_OURA_SIGNATURE'] ?? '', getenv('OURA_WEBHOOK_SECRET'));
} catch (OuraError $e) {
    http_response_code(400);
    exit;
}
if ($event['type'] === 'payment.succeeded') {
    // Mark order $event['data']['reference'] paid, once; check $event['data']['amount'].
}
http_response_code(200);
\`\`\`

\`\`\`php
// return.php
use OuraPayment\\Returns;

if (!Returns::verify($_GET, getenv('OURA_WEBHOOK_SECRET'))) {
    http_response_code(400);
    exit('Invalid return');
}
echo 'Payment ' . htmlspecialchars($_GET['status']); // display only
\`\`\`

Shops on WooCommerce, Magento, PrestaShop, OpenCart or CS-Cart can use the ready-made plugins instead:
https://docs.ourapayment.com
${SHARED_CONTRACT}`,

  other: `# OuraPayment integration: any language

SDKs (all wrap the same REST API): Node/TypeScript \`@ourapayment/node\`, Next.js \`@ourapayment/nextjs\`,
React \`@ourapayment/react\`, Vue \`@ourapayment/vue\`, Angular \`@ourapayment/angular\`, Python
\`ourapayment\`, PHP \`ourapayment/ourapayment-php\`, Ruby \`ourapayment\`, Go
\`github.com/oura-pay/oura-go\`, Java \`com.ourapayment:ourapayment-java\`, .NET \`OuraPayment\`. Prefer the
SDK for your stack.

Raw REST (base \`https://api.ourapayment.com\`, auth \`Authorization: Bearer sk_…\`):

| Call | Endpoint |
| --- | --- |
| Create payment | \`POST /v1/payments\` (needs an \`Idempotency-Key\` header) |
| Get payment | \`GET /v1/payments/:id\` |
| List payments | \`GET /v1/payments?limit=&starting_after=\` → \`{ data, has_more }\` |
| Cancel payment | \`POST /v1/payments/:id/cancel\` |
| Refund | \`POST /v1/payments/:id/refunds\` \`{ amount, reason? }\` (needs an \`Idempotency-Key\`) |
| List refunds | \`GET /v1/payments/:id/refunds\` |

Create-payment body:

\`\`\`json
{
  "amount": 125050,
  "currency": "NPR",
  "methods": ["esewa", "khalti", "fonepay"],
  "reference": "order_1234",
  "return_url": "https://your-site.com/oura/return",
  "expires_in": 1800
}
\`\`\`

The response includes \`checkout_url\`: redirect the customer there. Errors are
\`{ "error": { "code", "message", "details"? } }\` with an \`x-request-id\` header.

Return URL check without an SDK: HMAC-SHA256 (hex) of
\`payment_id|status|amount|currency|method|reference|timestamp\` (missing values are empty strings) with
the webhook secret must equal \`signature\` (constant-time compare), and \`timestamp\` must be within 10
minutes.
${SHARED_CONTRACT}`,
};

export const GUIDE_PLATFORMS = ['nextjs', 'node', 'react', 'python', 'php', 'other'] as const;

export function getGuide(platform: string): string {
  return GUIDES[platform] ?? GUIDES.other;
}
