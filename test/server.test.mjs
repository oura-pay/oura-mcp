// Starts the built server in-process over an in-memory transport and checks the tool set, the guides
// and a few tool calls against a local fake API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { loadConfig } from '../dist/config.js';
import { OuraApi } from '../dist/http.js';
import { registerTools } from '../dist/tools.js';
import { GUIDE_PLATFORMS } from '../dist/guides.js';

const TEST_KEY = 'sk_test_' + 'a'.repeat(30);
const LIVE_KEY = 'sk_live_' + 'b'.repeat(30);
const seen = [];
let server;
let baseUrl;

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.setHeader('content-type', 'application/json');
      if (req.url.startsWith('/v1/payments/pay_missing')) {
        res.statusCode = 404;
        res.setHeader('x-request-id', 'req_42');
        return res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Payment not found' } }));
      }
      if (req.method === 'POST' && req.url === '/v1/payments') {
        res.statusCode = 201;
        return res.end(JSON.stringify({ id: 'pay_1', status: 'created', checkout_url: 'https://checkout.ourapayment.com/pay_1' }));
      }
      res.end(JSON.stringify({ data: [], has_more: false }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

async function connect(key) {
  const config = loadConfig({ OURA_API_KEY: key, OURA_API_URL: baseUrl });
  const mcp = new McpServer({ name: 'ourapayment', version: '0.1.0' });
  registerTools(mcp, new OuraApi(config), config.mode);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([mcp.connect(a), client.connect(b)]);
  return client;
}

const text = (result) => result.content.map((c) => c.text).join('\n');

test('config: default base URL, key checks, https only', () => {
  assert.equal(loadConfig({ OURA_API_KEY: TEST_KEY }).baseUrl, 'https://api.ourapayment.com');
  assert.throws(() => loadConfig({}), /OURA_API_KEY is not set/);
  assert.throws(() => loadConfig({ OURA_API_KEY: 'pk_test_x' }), /not a valid/);
  assert.throws(() => loadConfig({ OURA_API_KEY: TEST_KEY, OURA_API_URL: 'http://api.example.com' }), /https/);
});

test('live key: read-only tools only; nothing for endpoints the API does not have', async () => {
  const client = await connect(LIVE_KEY);
  const names = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    'get_integration_guide',
    'get_merchant_profile',
    'get_payment',
    'get_payment_volume',
    'get_webhook_config',
    'list_payment_methods',
    'list_transactions',
    'list_webhook_deliveries',
  ]);
});

test('test key: adds create_test_payment and cancel_test_payment', async () => {
  const client = await connect(TEST_KEY);
  const names = (await client.listTools()).tools.map((t) => t.name);
  assert.ok(names.includes('create_test_payment') && names.includes('cancel_test_payment'));
  const create = (await client.listTools()).tools.find((t) => t.name === 'create_test_payment');
  assert.deepEqual(create.inputSchema.properties.methods.items.enum, ['esewa', 'khalti', 'fonepay']);
});

test('create_test_payment sends the key, an Idempotency-Key and NPR', async () => {
  const client = await connect(TEST_KEY);
  seen.length = 0;
  const result = await client.callTool({ name: 'create_test_payment', arguments: { amount: 1000, methods: ['esewa'] } });
  assert.ok(!result.isError, text(result));
  assert.match(text(result), /checkout_url/);
  const r = seen[0];
  assert.equal(r.headers.authorization, `Bearer ${TEST_KEY}`);
  assert.match(r.headers['idempotency-key'], /^mcp_/);
  assert.match(r.headers['user-agent'], /^ourapayment-mcp\//);
  assert.deepEqual(JSON.parse(r.body), { amount: 1000, methods: ['esewa'], currency: 'NPR' });
});

test('API errors come back as tool errors with the request id, never the key', async () => {
  const client = await connect(TEST_KEY);
  const result = await client.callTool({ name: 'get_payment', arguments: { payment_id: 'pay_missing' } });
  assert.equal(result.isError, true);
  assert.match(text(result), /HTTP 404, NOT_FOUND.*request id req_42/);
  assert.ok(!text(result).includes(TEST_KEY));
});

test('payment ids are validated before they reach a URL', async () => {
  const client = await connect(TEST_KEY);
  const result = await client.callTool({ name: 'get_payment', arguments: { payment_id: '../merchants/me' } });
  assert.equal(result.isError, true);
});

test('every guide uses current names, methods and domains', async () => {
  const client = await connect(LIVE_KEY);
  for (const platform of GUIDE_PLATFORMS) {
    const guide = text(await client.callTool({ name: 'get_integration_guide', arguments: { platform } }));
    assert.match(guide, /ourapayment/i, platform);
    for (const stale of ['@oura/', 'api.oura.com', 'connectips |', "'ime'", 'balance', 'payout', 'money.oura', 'oura/oura', 'pip install oura\n']) {
      assert.ok(!guide.includes(stale), `${platform} guide mentions ${stale}`);
    }
  }
});
