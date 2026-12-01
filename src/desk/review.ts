/**
 * The autonomous listing desk (Season II mission 01, Exchange): a token
 * listing application goes in; the agent buys every check it needs through
 * Telegraph in parallel, paying each with x402, and returns a signed listing
 * risk memo whose every finding cites the receipt that paid for it, with a
 * cost line at the bottom. No human is in the loop between the application
 * and the memo.
 */
import { keccak256, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { lookupChain, rpcCall, hexToBigInt } from '../chain/rpc.js';
import {
  buy,
  declaredMiners,
  secondOpinionMiners,
  type AskBody,
  type PaidFetch,
  type Purchase,
} from './buy.js';
import type { DeskConfig } from './config.js';

export interface Application {
  project: string;
  symbol: string;
  chain: string;
  contract: string;
  issuer: string;
  treasury: string[];
  pool?: string;
  social?: string;
  website?: string;
}

export type Decision = 'APPROVE' | 'REVIEW' | 'REJECT';

export interface Finding {
  check: string;
  intent: string;
  summary: string;
  flag: 'ok' | 'flag' | 'block' | 'unverified';
  purchase: Purchase;
  /** The first answer, when it verified nothing and a second miner was asked. */
  superseded?: Purchase;
  /** Further second opinions that also verified nothing, in the order they were bought. */
  also_tried?: Purchase[];
  /** Requests made for this check, including refused second-opinion attempts. */
  attempts?: number;
}

export interface Memo {
  id: string;
  created_at: string;
  application: Application;
  decision: Decision;
  reasons: string[];
  findings: Finding[];
  paid_requests: number;
  total_cost_usd: number;
  network: string;
  network_label: string;
  boundary: string;
  agent: string;
  memo_hash: string;
  signature: string;
}

export interface Check {
  check: string;
  request: AskBody;
  /** Second opinions go first to miners that claim this: the market or data asked about. */
  prefer?: RegExp;
  /** How many paid second opinions this check may buy. The default is 3. */
  secondOpinions?: number;
  judge(p: Purchase): Pick<Finding, 'summary' | 'flag'>;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : null;
};
const words = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v ?? '')).toLowerCase();

/**
 * An answer about another address than the one asked is not an answer. On the COMP review
 * of 2026-11-27, the holder count came back for USDC (0xA0b8…, 9,587,018 holders) and the
 * Timelock's holdings came back for the token contract (0 COMP, while it held 18.26), and
 * both passed.
 */
function otherAddress(
  p: Purchase,
  field: string,
  asked: string,
  what: string,
): Pick<Finding, 'summary' | 'flag'> | null {
  const said = p.result?.[field];
  if (typeof said !== 'string' || !/^0x[0-9a-f]{40}$/i.test(said.trim())) return null;
  if (said.trim().toLowerCase() === asked.toLowerCase()) return null;
  const symbol = typeof p.result?.token_symbol === 'string' ? ` (${p.result.token_symbol})` : '';
  return {
    flag: 'unverified',
    summary: `${what}: the answer is about ${said.trim()}${symbol}, not ${asked}, so it is not used.`,
  };
}

/** A paid answer that did not deliver, or whose scored field is missing, verifies nothing. */
function unverified(p: Purchase, what: string): Pick<Finding, 'summary' | 'flag'> | null {
  if (!p.ok || !p.result)
    return { flag: 'unverified', summary: `${what}: not verified (${p.error ?? 'no answer'}).` };
  return null;
}

/**
 * The token's total supply read from its own contract (totalSupply / 10^decimals), or null
 * when the chain cannot be read. On the CRV review of 2026-11-29 a paid answer gave
 * 69,581,657,042 CRV, USDC's supply, while the contract reported 2,438,228,995, and passed.
 */
async function onchainSupply(app: Application): Promise<number | null> {
  const info = lookupChain(app.chain);
  if (!info) return null;
  try {
    const call = (data: string) =>
      rpcCall<string>(info, 'eth_call', [{ to: app.contract, data }, 'latest']).then(hexToBigInt);
    const read = Promise.all([call('0x18160ddd'), call('0x313ce567')]).then(
      ([raw, dec]) => Number(raw) / 10 ** Number(dec),
    );
    const giveUp = new Promise<null>((resolve) => setTimeout(() => resolve(null), 6_000).unref());
    const v = await Promise.race([read, giveUp]);
    return v !== null && Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

const POOL_ALIASES: Record<string, string> = { WETH: 'ETH', WBTC: 'BTC', 'USDC.E': 'USDC' };
const poolSide = (s: string) => {
  const u = s.trim().toUpperCase();
  return POOL_ALIASES[u] ?? u;
};

/**
 * The deepest public pool for the pair asked, from DEX Screener's keyless API, or null when
 * it lists none. On the CRV review a paid answer gave CRV/WETH $294,529,149 while DEX
 * Screener's deepest CRV/WETH pool held about $1.16 million, and the answer passed.
 */
async function publicPoolUsd(app: Application): Promise<number | null> {
  const sides = (app.pool ?? '').split('/').map(poolSide);
  if (sides.length !== 2) return null;
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${app.contract}`, {
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      pairs?: Array<{
        chainId?: string;
        baseToken?: { symbol?: string };
        quoteToken?: { symbol?: string };
        liquidity?: { usd?: number };
      }>;
    };
    const chain = app.chain.toLowerCase();
    const usd = (body.pairs ?? [])
      .filter((p) => !p.chainId || p.chainId === chain)
      .filter((p) => {
        const pair = [poolSide(p.baseToken?.symbol ?? ''), poolSide(p.quoteToken?.symbol ?? '')];
        return pair.includes(sides[0]!) && pair.includes(sides[1]!);
      })
      .map((p) => p.liquidity?.usd ?? 0);
    return usd.length ? Math.max(...usd) : null;
  } catch {
    return null;
  }
}

const handle = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/^@/, '').toLowerCase() : '');

/** Total supply judged against the contract's own reading, when there is one. */
export function supplyJudge(p: Purchase, app: Application, chain: number | null) {
  const u = unverified(p, 'Total supply');
  if (u) return u;
  const supply = num(p.result?.total_supply);
  if (supply === null)
    return { flag: 'unverified' as const, summary: 'Total supply: answer carried no figure.' };
  const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (chain !== null && Math.abs(supply - chain) / chain > 0.01)
    return {
      flag: 'unverified' as const,
      summary: `Total supply: the answer of ${fmt(supply)} ${app.symbol} is not the ${fmt(chain)} the contract reports, so it is not used.`,
    };
  return {
    flag: 'ok' as const,
    summary: `Total supply on-chain: ${fmt(supply)} ${app.symbol}${chain !== null ? ', matching the contract' : ''}.`,
  };
}

/** Pool liquidity judged against the deepest public pool for the pair, when there is one. */
export function poolJudge(p: Purchase, app: Application, listed: number | null) {
  const u = unverified(p, 'Pool liquidity');
  if (u) return u;
  const usd = num(p.result?.liquidity_usd);
  if (usd === null)
    return { flag: 'unverified' as const, summary: 'Pool liquidity: answer carried no figure.' };
  const fmt = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
  if (listed !== null && listed > 0 && (usd > listed * 3 || usd < listed / 3))
    return {
      flag: 'unverified' as const,
      summary: `Pool liquidity: the answer of ${fmt(usd)} for ${app.pool} is far from the deepest public ${app.pool} pool (${fmt(listed)} on DEX Screener), so it is not used.`,
    };
  return {
    flag: usd < 250_000 ? ('flag' as const) : ('ok' as const),
    summary: `DEX pool ${app.pool} holds ${fmt(usd)}${usd < 250_000 ? ', below the $250,000 floor: thin liquidity.' : '.'}`,
  };
}

async function latestBlock(chain: string): Promise<number | null> {
  const info = lookupChain(chain);
  if (!info) return null;
  try {
    // Several RPC URLs can each take their full timeout, so cap the whole lookup.
    const read = rpcCall<string>(info, 'eth_blockNumber', []).then((hex) =>
      Number(hexToBigInt(hex)),
    );
    const giveUp = new Promise<null>((resolve) => setTimeout(() => resolve(null), 6_000).unref());
    return await Promise.race([read, giveUp]);
  } catch {
    return null;
  }
}

/**
 * Reads an audit answer's structured risk grade and explicit flags. Words such
 * as "honeypot" appear in clean reports too ("honeypot=False"), so only an
 * affirmed flag or a HIGH/CRITICAL grade blocks.
 */
export function auditJudge(p: Purchase): Pick<Finding, 'summary' | 'flag'> {
  const u = unverified(p, 'Contract audit');
  if (u) return u;
  const r = p.result ?? {};
  const text = words(r);
  const grade =
    /\b(critical|high|medium|low)\b/.exec(words(r.risk ?? r.verdict ?? r.severity ?? ''))?.[1] ??
    /overall risk is (critical|high|medium|low)/.exec(text)?.[1] ??
    null;
  const affirmed = (k: string) => new RegExp(`${k}\\s*[=:]\\s*(true|yes)`).test(text);
  const severe =
    grade === 'critical' ||
    grade === 'high' ||
    affirmed('honeypot') ||
    /\bunsafe\b/.test(words(r.verdict));
  const caution =
    grade === 'medium' ||
    affirmed('proxy') ||
    affirmed('mintable') ||
    /\bcaution\b/.test(words(r.verdict));
  const detail =
    typeof r.answer === 'string' ? r.answer : typeof r.summary === 'string' ? r.summary : '';
  return {
    flag: severe ? 'block' : caution ? 'flag' : grade ? 'ok' : 'unverified',
    summary:
      `Contract audit: ${grade ? `${grade.toUpperCase()} risk` : 'no risk grade given'}. ${detail}`.trim(),
  };
}

export async function plan(app: Application): Promise<Check[]> {
  const [chainSupply, listedPool] = await Promise.all([
    onchainSupply(app),
    app.pool ? publicPoolUsd(app) : Promise.resolve(null),
  ]);
  const checks: Check[] = [
    {
      check: 'Contract audit',
      request: {
        intent: 'SMART_CONTRACT_AUDIT_GENERAL',
        // The intent has no request schema, so the address also goes as params: some
        // Providers read only those and audited "" when it was in the question alone.
        params: { contract_address: app.contract, address: app.contract, chain: app.chain },
        query:
          `Audit the ${app.symbol} token contract ${app.contract} on ${app.chain} for a listing review: owner and admin ` +
          'keys, mint, burn, pause and blacklist powers, upgradeability, reentrancy and known vulnerability classes. ' +
          'Give a verdict (safe, caution or unsafe) and the findings.',
      },
      judge: (p) => auditJudge(p),
    },
    {
      check: 'Total supply',
      request: {
        intent: 'TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL',
        params: { token: `${app.contract} on ${app.chain}` },
      },
      judge: (p) => supplyJudge(p, app, chainSupply),
    },
    {
      check: 'Holder distribution',
      request: {
        intent: 'TOKEN_HOLDER_COUNT_GENERAL',
        params: { token: app.contract, chain: app.chain },
      },
      judge: (p) => {
        const u =
          unverified(p, 'Holder count') ?? otherAddress(p, 'token', app.contract, 'Holder count');
        if (u) return u;
        const holders = num(p.result?.holders_count);
        if (holders === null)
          return { flag: 'unverified', summary: 'Holder count: answer carried no figure.' };
        return {
          flag: holders < 500 ? 'flag' : 'ok',
          summary: `${holders.toLocaleString('en-US')} distinct holders${holders < 500 ? ', below the 500-holder floor: concentration risk.' : '.'}`,
        };
      },
    },
    {
      check: 'Issuer sanctions screen',
      request: { intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', params: { name: app.issuer } },
      judge: (p) => {
        const u = unverified(p, 'Sanctions screen');
        if (u) return u;
        const matched = p.result?.matched;
        const score = num(p.result?.match_score);
        // An answer that doesn't say either way must never read as "no match".
        if (typeof matched !== 'boolean' && !/^"?(true|false)"?$/.test(words(matched)))
          return {
            flag: 'unverified',
            summary: "Sanctions screen: the answer didn't say whether it matched.",
          };
        if (matched === true || words(matched) === 'true')
          return {
            flag: 'block',
            summary: `Issuer "${app.issuer}" matched a sanctions-list entry${score === null ? '' : ` (score ${score})`}.`,
          };
        // A "no match" that names no list, or only one, is not a clean screen: Counterparty
        // Check has read it that way since 23 Nov, and the CRV review passed Sentinel's
        // "matched: false, lists: null" for Curve Finance.
        const lists = Array.isArray(p.result?.lists)
          ? (p.result.lists as unknown[]).filter((l) => typeof l === 'string' && l.trim())
          : typeof p.result?.lists === 'string' && p.result.lists.trim()
            ? p.result.lists.split(/[,;]/).filter((l) => l.trim())
            : [];
        if (lists.length === 0)
          return {
            flag: 'unverified',
            summary: `Issuer "${app.issuer}": no match, but the answer names no list it searched, so it is not a clean screen.`,
          };
        if (lists.length === 1)
          return {
            flag: 'unverified',
            summary: `Issuer "${app.issuer}": no match, but only one list was searched (${String(lists[0])}), so other sanctions lists are unchecked.`,
          };
        return {
          flag: 'ok',
          summary: `Issuer "${app.issuer}": no match on ${lists.join(', ')}.`,
        };
      },
    },
  ];
  if (app.pool)
    checks.push({
      check: 'Pool liquidity',
      request: {
        intent: 'LIQUIDITY_DEPTH_VERIFY_GENERAL',
        params: { pool: app.pool, chain: app.chain },
      },
      judge: (p) => poolJudge(p, app, listedPool),
    });
  // Only the treasury checks pin a block.
  const block = app.treasury.length ? await latestBlock(app.chain) : null;
  for (const address of app.treasury.slice(0, 2))
    if (block !== null)
      checks.push({
        check: `Treasury ${address.slice(0, 10)}…`,
        request: { intent: 'ONCHAIN_METRIC_VERIFY_GENERAL', params: { address, block } },
        judge: (p) => {
          const u =
            unverified(p, 'Treasury balance') ??
            otherAddress(p, 'address', address, 'Treasury balance');
          if (u) return u;
          const gwei = num(p.result?.balance_gwei);
          if (gwei === null)
            return { flag: 'unverified', summary: 'Treasury balance: answer carried no figure.' };
          return {
            flag: 'ok',
            summary: `Treasury ${address} held ${(gwei / 1e9).toLocaleString('en-US', { maximumFractionDigits: 4 })} ETH at block ${block.toLocaleString('en-US')}.`,
          };
        },
      });
  // The native balance shows the address is live, not what it holds of the project's
  // own token: the Lido treasury read 9.303 ETH while it held about 128 million LDO.
  for (const address of app.treasury.slice(0, 2))
    checks.push({
      check: `Treasury holdings ${address.slice(0, 10)}…`,
      request: {
        intent: 'WALLET_BALANCE_CHECK_GENERAL',
        params: { address, chain: app.chain, token: app.contract },
      },
      judge: (p) => {
        const u =
          unverified(p, 'Treasury holdings') ??
          otherAddress(p, 'address', address, 'Treasury holdings') ??
          otherAddress(p, 'token', app.contract, 'Treasury holdings');
        if (u) return u;
        const held = num(p.result?.balance);
        if (held === null)
          return { flag: 'unverified', summary: 'Treasury holdings: answer carried no figure.' };
        const symbol = typeof p.result?.token_symbol === 'string' ? p.result.token_symbol : null;
        // A balance in another coin (the native one, when the token was ignored) is not this.
        if (symbol && symbol.trim().toUpperCase() !== app.symbol.toUpperCase())
          return {
            flag: 'unverified',
            summary: `Treasury holdings: answered in ${symbol}, not ${app.symbol}.`,
          };
        return {
          flag: 'ok',
          summary: `Treasury ${address} holds ${held.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${app.symbol}${held === 0 ? ', none of its own token' : ''}.`,
        };
      },
    });
  for (const address of app.treasury.slice(0, 2))
    checks.push({
      check: `Treasury sanctions ${address.slice(0, 10)}…`,
      request: { intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', params: { name: address } },
      judge: (p) => {
        const u = unverified(p, 'Treasury sanctions screen');
        if (u) return u;
        const said = p.result?.matched;
        if (typeof said !== 'boolean' && !/^"?(true|false)"?$/.test(words(said)))
          return {
            flag: 'unverified',
            summary: "Treasury sanctions screen: the answer didn't say whether it matched.",
          };
        const matched = said === true || words(said) === 'true';
        return matched
          ? { flag: 'block', summary: `Treasury address ${address} matched a sanctions list.` }
          : { flag: 'ok', summary: `Treasury address ${address}: no sanctions-list match.` };
      },
    });
  if (app.social)
    checks.push({
      check: 'Social authenticity',
      request: { intent: 'SOCIAL_BOT_DETECTION_GENERAL', params: { account: app.social } },
      judge: (p) => {
        const u = unverified(p, 'Social authenticity');
        if (u) return u;
        // An answer about another account is not an answer: asked @CurveFinance, TxLens
        // assessed @CurveFi (likely_bot, 0.8) and the flag was used.
        const about = handle(p.result?.account);
        if (about && about !== handle(app.social))
          return {
            flag: 'unverified',
            summary: `Social authenticity: the answer is about @${about}, not ${app.social}, so it is not used.`,
          };
        const score = num(p.result?.bot_score);
        const verdict = words(p.result?.verdict);
        const bot =
          (score !== null && score > 0.5) || /\bbot|inauthentic|coordinated\b/.test(verdict);
        // An answer with neither a verdict nor a score assessed nothing (TxLens on
        // @LidoFinance: verdict null, bot_score null), however it was paid for.
        const inconclusive =
          score === null &&
          (p.result?.verdict === null ||
            p.result?.verdict === undefined ||
            (typeof p.result.verdict === 'string' && !p.result.verdict.trim()) ||
            /inconclusive|unknown|insufficient/.test(verdict));
        return {
          flag: bot ? 'flag' : inconclusive ? 'unverified' : 'ok',
          summary: `Social account ${app.social}: ${typeof p.result?.verdict === 'string' ? p.result.verdict : 'assessed'}${score === null ? '' : ` (bot score ${score})`}.`,
        };
      },
    });
  if (app.website)
    checks.push({
      check: 'Website safety',
      request: { intent: 'URL_SAFE_GENERAL', params: { url: app.website } },
      judge: (p) => {
        const u = unverified(p, 'Website safety');
        if (u) return u;
        const verdict = words(p.result?.verdict ?? p.result?.safe);
        if (/malicious|phish|unsafe|false/.test(verdict))
          return { flag: 'block', summary: `Project website ${app.website} is reported unsafe.` };
        if (/safe|clean|true/.test(verdict))
          return { flag: 'ok', summary: `Project website ${app.website}: no threat reported.` };
        return {
          flag: 'unverified',
          summary: `Project website ${app.website}: the answer gave no clear verdict.`,
        };
      },
    });
  return checks;
}

/** Why an application cannot be reviewed, checked before anything is paid for. */
export function applicationProblem(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'expected a JSON object';
  const a = raw as Record<string, unknown>;
  const address = /^0x[0-9a-fA-F]{40}$/;
  for (const k of ['project', 'symbol', 'chain', 'contract', 'issuer'])
    if (typeof a[k] !== 'string' || !a[k].trim()) return `${k} is required`;
  if (!/^[A-Za-z0-9.$-]{1,16}$/.test(a.symbol as string)) return 'symbol is not a token symbol';
  if (!address.test(a.contract as string)) return 'contract must be a 0x address of 40 hex digits';
  if (!lookupChain(a.chain as string)) return `unknown chain: ${String(a.chain)}`;
  if (!Array.isArray(a.treasury) || a.treasury.length > 2)
    return 'treasury must list 0 to 2 addresses';
  if (a.treasury.some((x) => typeof x !== 'string' || !address.test(x)))
    return 'every treasury entry must be a 0x address';
  if (
    a.website !== undefined &&
    a.website !== '' &&
    (typeof a.website !== 'string' || !/^https?:\/\/[^\s]+$/.test(a.website))
  )
    return 'website must be an http or https URL';
  return null;
}

export interface RunLimits {
  /** Longest a single paid request may take. */
  callTimeoutMs?: number;
  /** Time for the whole run; second opinions stop when too little of it is left. */
  deadlineMs?: number;
  /** Ask another miner as well when the routed request has said nothing for this long. */
  hedgeAfterMs?: number;
}

const RESULT_LIMIT = 16_000;

/**
 * Keeps a stored answer small: some miners return hundreds of kilobytes, which bloats
 * every memo and page. The figures that were judged stay, and the signal hash still
 * identifies the full answer on the network.
 */
export function trimResult(result: Purchase['result']): Purchase['result'] {
  const bytes = JSON.stringify(result ?? null).length;
  if (!result || bytes <= RESULT_LIMIT) return result;
  const size = (v: unknown) => JSON.stringify(v ?? null).length;
  const kept: Record<string, unknown> = {};
  if (typeof result === 'object' && !Array.isArray(result))
    for (const [key, value] of Object.entries(result)) {
      if (size(value) <= 1_000) kept[key] = value;
      else if (Array.isArray(value)) {
        const first = value.slice(0, 3);
        kept[key] = size(first) <= 2_000 ? first : `[${value.length} items omitted]`;
      } else if (typeof value === 'string') kept[key] = `${value.slice(0, 500)}…`;
      else kept[key] = '[omitted]';
    }
  return { ...kept, trimmed_from_bytes: bytes };
}

const trimmed = (p: Purchase): Purchase => ({ ...p, result: trimResult(p.result) });

/**
 * Buys every check through the router; an answer that verifies nothing gets a
 * second opinion from the best-scored other miner, asked directly, and both
 * purchases stay on the record. An answer from a miner that does not declare the
 * intent is never used, whatever it says.
 */
export async function runChecks(
  checks: Check[],
  pay: PaidFetch,
  cfg: DeskConfig,
  limits: RunLimits = {},
): Promise<Finding[]> {
  const started = Date.now();
  const left = () => (limits.deadlineMs ?? Infinity) - (Date.now() - started);
  const timeout = () => Math.min(limits.callTimeoutMs ?? 90_000, left());
  // Reading the miner list also counts against the budget, or a run can outlast its host's limit.
  const lookup = () =>
    limits.deadlineMs === undefined ? undefined : Math.max(1_000, Math.min(5_000, left()));
  const declared = new Map<string, Promise<Set<string> | null>>();
  const declaredFor = (intent: string) => {
    if (!declared.has(intent)) declared.set(intent, declaredMiners(cfg, intent, lookup()));
    return declared.get(intent)!;
  };
  const judge = async (c: Check, p: Purchase): Promise<Pick<Finding, 'summary' | 'flag'>> => {
    const known = p.miner_id ? await declaredFor(c.request.intent) : null;
    if (known && p.miner_id && !known.has(p.miner_id))
      return {
        flag: 'unverified',
        summary: `${c.check}: answered by miner ${p.miner_id}, which does not declare ${c.request.intent}, so the answer is not used.`,
      };
    return c.judge(p);
  };
  // Each check moves on as soon as its own answer arrives, so one slow miner
  // doesn't use up the time another check needs for a second opinion.
  const findings = await Promise.all<Finding>(
    checks.map(async (c) => {
      let routedOk = false;
      const routed = buy(pay, cfg, c.request, undefined, timeout()).then(async (p) => {
        const verdict = await judge(c, p);
        routedOk = verdict.flag !== 'unverified';
        return { p, verdict };
      });
      // A routed request can go quiet for good, so after a while ask someone else as well.
      let hedge: ReturnType<typeof setTimeout> | undefined;
      const quiet =
        limits.hedgeAfterMs === undefined
          ? null
          : new Promise<null>((resolve) => {
              hedge = setTimeout(() => resolve(null), limits.hedgeAfterMs);
            });
      const early = await (quiet ? Promise.race([routed, quiet]) : routed);
      clearTimeout(hedge);
      if (early && early.verdict.flag !== 'unverified')
        return { check: c.check, intent: c.request.intent, ...early.verdict, purchase: early.p };

      const others = await secondOpinionMiners(
        cfg,
        c.request.intent,
        early
          ? early.p.receipt
            ? [early.p.receipt.miner, early.p.miner_id ?? '']
            : [early.p.miner_id ?? '']
          : [],
        c.prefer,
        lookup(),
      );
      // Up to three paid alternatives, stopping at the first that verifies. A
      // miner that cannot take the request is refused before payment, so a refusal
      // costs nothing and does not count.
      const paid: Purchase[] = [];
      let attempts = 1;
      let won: { p: Purchase; verdict: Pick<Finding, 'summary' | 'flag'> } | null = null;
      for (const other of others.slice(0, 8)) {
        if (routedOk || left() < 12_000 || paid.length >= (c.secondOpinions ?? 3)) break;
        const retry = await buy(pay, cfg, c.request, other, timeout());
        attempts++;
        const verdict = await judge(c, retry);
        // A timed-out attempt may have settled, so it stays on the record.
        if (retry.receipt || retry.unconfirmed) paid.push(retry);
        if (verdict.flag !== 'unverified') {
          won = { p: retry, verdict };
          break;
        }
      }

      // Waiting for the routed request keeps its cost on the record, and buy() always ends in time.
      const first = await routed;
      const base = { check: c.check, intent: c.request.intent, attempts };
      // When both verify the routed answer is used, since that is the network's own ranking at work.
      if (first.verdict.flag !== 'unverified')
        return {
          ...base,
          ...first.verdict,
          purchase: first.p,
          ...(paid.length ? { also_tried: paid } : {}),
        };
      const rest = paid.filter((p) => p !== won?.p);
      if (won)
        return {
          ...base,
          ...won.verdict,
          purchase: won.p,
          superseded: first.p,
          ...(rest.length ? { also_tried: rest } : {}),
        };
      const last = rest.pop();
      return {
        ...base,
        ...(last ? await judge(c, last) : first.verdict),
        purchase: last ?? first.p,
        ...(last ? { superseded: first.p } : {}),
        ...(rest.length ? { also_tried: rest } : {}),
      };
    }),
  );
  return findings.map((f) => ({
    ...f,
    purchase: trimmed(f.purchase),
    ...(f.superseded ? { superseded: trimmed(f.superseded) } : {}),
    ...(f.also_tried ? { also_tried: f.also_tried.map(trimmed) } : {}),
  }));
}

/** Every purchase behind a set of findings, including answers a second opinion replaced. */
export function purchasesOf(findings: Finding[]): Purchase[] {
  return findings.flatMap((f) => [
    ...(f.superseded ? [f.superseded] : []),
    ...(f.also_tried ?? []),
    f.purchase,
  ]);
}

export function decide(findings: Pick<Finding, 'check' | 'flag' | 'summary'>[]): {
  decision: Decision;
  reasons: string[];
} {
  const blocks = findings.filter((f) => f.flag === 'block');
  const soft = findings.filter((f) => f.flag === 'flag' || f.flag === 'unverified');
  if (blocks.length) return { decision: 'REJECT', reasons: blocks.map((f) => f.summary) };
  if (soft.length) return { decision: 'REVIEW', reasons: soft.map((f) => f.summary) };
  return { decision: 'APPROVE', reasons: ['Every purchased check passed.'] };
}

/** Canonical JSON (sorted keys) so the memo hash is reproducible. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v);
}

export async function review(
  app: Application,
  pay: PaidFetch,
  cfg: DeskConfig,
  agentKey: `0x${string}`,
  now = new Date(),
  limits: RunLimits = {},
): Promise<Memo> {
  const started = Date.now();
  const checks = await plan(app);
  // Worst case: every check needs all three second opinions.
  const cap = Number(cfg.maxPerCallUusdc) * checks.length * 4;
  if (cap > cfg.budgetPerReviewUusdc)
    throw new Error(
      `${checks.length} checks could cost up to ${cap} uUSDC, over the ${cfg.budgetPerReviewUusdc} per-review budget`,
    );
  // Planning time comes out of the same budget.
  const remaining =
    limits.deadlineMs === undefined
      ? limits
      : { ...limits, deadlineMs: limits.deadlineMs - (Date.now() - started) };
  const findings = await runChecks(checks, pay, cfg, remaining);
  const purchases = purchasesOf(findings);
  const { decision, reasons } = decide(findings);
  const account = privateKeyToAccount(agentKey);
  const paid = purchases.filter((p) => p.receipt);
  const body = {
    id: `${now.toISOString().replace(/[:.]/g, '-')}-${app.symbol.toLowerCase()}`,
    created_at: now.toISOString(),
    application: app,
    decision,
    reasons,
    findings,
    paid_requests: paid.length,
    total_cost_usd:
      Math.round(paid.reduce((s, p) => s + Number(p.receipt!.amount_uusdc) / 1e6, 0) * 1e6) / 1e6,
    network: cfg.network,
    network_label: cfg.networkLabel,
    boundary: cfg.boundary,
    agent: account.address,
  };
  const memo_hash = keccak256(toHex(canonical(body)));
  const signature = await account.signMessage({ message: { raw: memo_hash } });
  return { ...body, memo_hash, signature };
}
