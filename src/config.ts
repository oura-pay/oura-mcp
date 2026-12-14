/**
 * Configuration comes exclusively from the environment. The API key is never
 * accepted as a tool argument and never echoed back — it must not enter the
 * model's context.
 */

export type KeyMode = 'test' | 'live';

export interface Config {
  apiKey: string;
  mode: KeyMode;
  baseUrl: string;
}

const KEY_PATTERN = /^sk_(test|live)_[A-Za-z0-9]{20,}$/;
const DEFAULT_BASE_URL = 'https://api.ourapayment.com';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const apiKey = (env.OURA_API_KEY ?? '').trim();
  if (!apiKey) {
    throw new Error(
      'OURA_API_KEY is not set. Create a key in the OuraPayment dashboard (Developers → API keys) and export it. Use an sk_test_ key for development.'
    );
  }
  const match = apiKey.match(KEY_PATTERN);
  if (!match) {
    // Do not include the presented value in the error — it may be a secret for another service.
    throw new Error('OURA_API_KEY is not a valid OuraPayment secret key (expected sk_test_… or sk_live_…).');
  }

  const baseUrl = (env.OURA_API_URL ?? DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  const isLocalhost = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(baseUrl);
  if (!/^https:\/\//i.test(baseUrl) && !isLocalhost) {
    throw new Error('OURA_API_URL must use https (plain http is allowed only for localhost).');
  }

  return { apiKey, mode: match[1] as KeyMode, baseUrl };
}
