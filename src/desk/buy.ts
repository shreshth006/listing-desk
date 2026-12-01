/**
 * One paid Telegraph request through x402: the agent signs a USDC payment to
 * the node's payTo, the node settles it on chain, routes to the top-ranked
 * miner and returns the answer with a receipt (miner, amount, tx hash) and a
 * signal hash anyone can re-derive.
 */
import { wrapFetchWithPaymentFromConfig } from '@x402/fetch';
import { ExactEvmScheme } from '@x402/evm';
import { escrowFetch } from './escrow.js';
import { privateKeyToAccount } from 'viem/accounts';
import type { DeskConfig } from './config.js';

export interface AskBody {
  intent: string;
  params?: Record<string, unknown>;
  query?: string;
}

export interface Receipt {
  receipt_hash: string;
  rail: string;
  payer: string;
  miner: string;
  intent: string;
  amount_uusdc: string;
  epoch_id: number;
  settlement: string;
  chain: string;
  tx_hash: string | null;
  timestamp: number;
}

export interface Purchase {
  intent: string;
  request: AskBody;
  /** Set when the desk asked a chosen miner directly (a second opinion) instead of the router. */
  direct_miner?: string;
  ok: boolean;
  status: number;
  miner_id: string | null;
  miner_name: string | null;
  result: Record<string, unknown> | null;
  field_status: Record<string, string> | null;
  cost_usd: number | null;
  signal_hash: string | null;
  receipt: Receipt | null;
  duration_ms: number;
  error: string | null;
  /** The request ended on our side with no reply. A signed payment can still settle after that. */
  unconfirmed?: boolean;
}

function errorText(body: Record<string, unknown>, status: number): string {
  const e = body.error ?? body.message;
  return typeof e === 'string' ? e : e ? JSON.stringify(e) : `HTTP ${status}`;
}

export type PaidFetch = (input: string, init?: RequestInit) => Promise<Response>;

export function paidFetch(privateKey: `0x${string}`, cfg: DeskConfig): PaidFetch {
  const x402 = x402Fetch(privateKey, cfg);
  if (cfg.payment === 'escrow') return escrowFetch(privateKey, cfg.network);
  if (cfg.payment === 'auto') return escrowFetch(privateKey, cfg.network, x402);
  return x402;
}

function x402Fetch(privateKey: `0x${string}`, cfg: DeskConfig): PaidFetch {
  const account = privateKeyToAccount(privateKey);
  return wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network: cfg.network, client: new ExactEvmScheme(account) }],
    spendControls: {
      allowedAssets: [cfg.usdc, ...(cfg.usdcAlternates ?? [])].map((asset) => ({
        network: cfg.network,
        asset,
        maxAmountPerPayment: cfg.maxPerCallUusdc,
      })),
    },
  }) as PaidFetch;
}

export async function buy(
  pay: PaidFetch,
  cfg: DeskConfig,
  request: AskBody,
  minerId?: string,
  timeoutMs = 90_000,
): Promise<Purchase> {
  const started = Date.now();
  const base = { intent: request.intent, request, ...(minerId ? { direct_miner: minerId } : {}) };
  // The abort signal alone isn't enough: in production a request occasionally ignored it and
  // hung until the host killed the whole run. This timer holds whatever the request does.
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  const hardStop = new Promise<never>((_, reject) => {
    giveUp = setTimeout(
      () => reject(new DOMException('The request got no reply in time', 'TimeoutError')),
      timeoutMs,
    );
  });
  const attempt = async () => {
    const res = await pay(`${cfg.node}/engine/v1/ask${minerId ? `/${minerId}` : ''}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    // x402 answers carry x-telegraph-receipt; an escrow-paid ask, X-PAYMENT-RESPONSE.
    const header = res.headers.get('x-telegraph-receipt') ?? res.headers.get('x-payment-response');
    const receipt = header
      ? (JSON.parse(Buffer.from(header, 'base64').toString('utf8')) as Receipt)
      : null;
    return {
      ...base,
      ok: res.ok,
      status: res.status,
      miner_id: (body.miner_id as string) ?? null,
      miner_name: (body.miner_name as string) ?? null,
      result: (body.result as Record<string, unknown>) ?? null,
      field_status: (body.field_status as Record<string, string>) ?? null,
      cost_usd: typeof body.cost_usd === 'number' ? body.cost_usd : null,
      signal_hash: (body.signal_hash as string) ?? null,
      receipt,
      duration_ms: Date.now() - started,
      error: res.ok ? null : errorText(body, res.status),
    };
  };
  try {
    return await Promise.race([attempt(), hardStop]);
  } catch (e) {
    return {
      ...base,
      ok: false,
      status: 0,
      miner_id: null,
      miner_name: null,
      result: null,
      field_status: null,
      cost_usd: null,
      signal_hash: null,
      receipt: null,
      duration_ms: Date.now() - started,
      error: e instanceof Error ? e.message : String(e),
      unconfirmed: true,
    };
  } finally {
    clearTimeout(giveUp);
  }
}

interface ListedMiner {
  id: string;
  slug: string;
  activation_status: string;
  scores?: Array<{ intent_id: string; epoch_id: number; score: number }>;
  total_requests_served?: number | null;
  base_url?: string;
  name?: string;
  description?: string;
  endpoints?: Array<{ description?: string }>;
}

async function listMiners(
  cfg: DeskConfig,
  intent: string,
  timeoutMs = 15_000,
): Promise<ListedMiner[] | null> {
  try {
    const res = await fetch(
      `${cfg.node}/api/miners?intent=${encodeURIComponent(intent)}&status=active&limit=200`,
      { signal: AbortSignal.timeout(timeoutMs) },
    );
    const body = (await res.json()) as ListedMiner[] | { miners?: ListedMiner[] };
    return Array.isArray(body) ? body : (body.miners ?? []);
  } catch {
    return null;
  }
}

/** Ids of the miners that declare this intent, or null when the list could not be read. */
export async function declaredMiners(
  cfg: DeskConfig,
  intent: string,
  timeoutMs?: number,
): Promise<Set<string> | null> {
  const miners = await listMiners(cfg, intent, timeoutMs);
  return miners ? new Set(miners.map((m) => String(m.id))) : null;
}

/**
 * Active miners for an intent, best-scored first, without those excluded. Those
 * that say they cover what `prefer` names go ahead of the rest, because a score
 * earned on another market says little here. Miners sharing a server count once.
 */
export async function secondOpinionMiners(
  cfg: DeskConfig,
  intent: string,
  exclude: string[],
  prefer?: RegExp,
  timeoutMs?: number,
): Promise<string[]> {
  const miners = (await listMiners(cfg, intent, timeoutMs)) ?? [];
  const skip = new Set([...exclude, ...(cfg.excludeMiners ?? [])].map(String));
  const scoreOf = (m: ListedMiner) =>
    (m.scores ?? [])
      .filter((s) => s.intent_id === intent)
      .sort((a, b) => b.epoch_id - a.epoch_id)[0]?.score ?? -1;
  const claims = (m: ListedMiner) => {
    const text = [
      m.slug,
      m.name,
      m.description,
      ...(m.endpoints ?? []).map((e) => e.description),
    ].join(' ');
    return prefer?.test(text) ? 1 : 0;
  };
  const skippedHosts = new Set(
    miners.filter((m) => skip.has(String(m.id))).map((m) => m.base_url ?? ''),
  );
  const seen = new Set<string>();
  return miners
    .filter((m) => m.activation_status === 'active' && !skip.has(String(m.id)))
    .sort(
      (a, b) =>
        claims(b) - claims(a) ||
        scoreOf(b) - scoreOf(a) ||
        (b.total_requests_served ?? 0) - (a.total_requests_served ?? 0),
    )
    .filter((m) => {
      const host = m.base_url ?? String(m.id);
      // A server that just gave the refused answer would give it again.
      if (seen.has(host) || (host && skippedHosts.has(host) && !cfg.relatedHosts?.includes(host)))
        return false;
      seen.add(host);
      return true;
    })
    .map((m) => String(m.id));
}
