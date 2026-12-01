/**
 * The allocation agent (Season II mission 12, Mining and Power). Every megawatt
 * is a live choice between hashing and leasing to AI compute. For a site, the
 * agent buys the inputs through Telegraph (hashprice at a pinned block, BTC price,
 * the day-ahead power price at the site's node), pays each with x402, and signs a
 * call: HASH, LEASE, CURTAIL, or HOLD when an input could not be verified. Every
 * number on the call cites the receipt that paid for it.
 */
import { keccak256, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { PaidFetch, Purchase } from '../desk/buy.js';
import { lookupGridPrice } from '../intents/gridPrice.js';
import type { DeskConfig } from '../desk/config.js';
import {
  canonical,
  purchasesOf,
  runChecks,
  type Check,
  type Finding,
  type RunLimits,
} from '../desk/review.js';

export interface Site {
  name: string;
  /** CAISO pricing node, for example TH_SP15_GEN-APND. */
  node: string;
  megawatts: number;
  /** Fleet efficiency in joules per terahash. */
  efficiency_j_per_th: number;
  /** Everything but power, per MWh: maintenance, hosting, pool fees. */
  opex_usd_per_mwh: number;
  /** The operator's own AI compute contract value per MWh, if there is one. Never bought. */
  lease_usd_per_mwh?: number;
  /** True when the site is an illustration rather than a real operator's. */
  sample?: boolean;
}

export type Call = 'HASH' | 'LEASE' | 'CURTAIL' | 'HOLD';

export interface Economics {
  revenue_usd_per_mwh: number;
  margin_hash_usd_per_mwh: number;
  margin_lease_usd_per_mwh: number | null;
  breakeven_power_usd_per_mwh: number;
  best_usd_per_hour: number;
}

export interface AllocationRun {
  id: string;
  created_at: string;
  site: Site;
  call: Call;
  reasons: string[];
  inputs: {
    block_height: number;
    interval_start: string;
    hashprice_sats_per_ph_day: number | null;
    btc_usd: number | null;
    lmp_usd_per_mwh: number | null;
  };
  economics: Economics | null;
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

/** 1 PH/s at E J/TH draws E kW, which is 0.024 x E MWh a day. */
export function revenuePerMwh(hashpriceUsdPerPhDay: number, efficiencyJPerTh: number): number {
  return hashpriceUsdPerPhDay / (0.024 * efficiencyJPerTh);
}

export function allocate(
  site: Pick<Site, 'megawatts' | 'efficiency_j_per_th' | 'opex_usd_per_mwh' | 'lease_usd_per_mwh'>,
  hashpriceUsdPerPhDay: number,
  lmp: number,
): { call: Exclude<Call, 'HOLD'>; economics: Economics; reason: string } {
  const revenue = revenuePerMwh(hashpriceUsdPerPhDay, site.efficiency_j_per_th);
  const hash = revenue - lmp - site.opex_usd_per_mwh;
  const lease =
    site.lease_usd_per_mwh === undefined
      ? null
      : site.lease_usd_per_mwh - lmp - site.opex_usd_per_mwh;
  const money = (n: number) => `$${n.toFixed(2)}`;
  const leaseWins = lease !== null && lease > hash && lease > 0;
  const call = leaseWins ? 'LEASE' : hash > 0 ? 'HASH' : 'CURTAIL';
  const best = Math.max(hash, lease ?? -Infinity, 0);
  return {
    call,
    economics: {
      revenue_usd_per_mwh: round(revenue),
      margin_hash_usd_per_mwh: round(hash),
      margin_lease_usd_per_mwh: lease === null ? null : round(lease),
      breakeven_power_usd_per_mwh: round(revenue - site.opex_usd_per_mwh),
      best_usd_per_hour: round(best * site.megawatts),
    },
    reason:
      call === 'CURTAIL'
        ? `Power at ${money(lmp)}/MWh is above the ${money(revenue - site.opex_usd_per_mwh)}/MWh breakeven, so every hashing MWh loses ${money(-hash)}.`
        : call === 'LEASE'
          ? `Leasing nets ${money(lease ?? 0)}/MWh against ${money(hash)}/MWh for hashing at ${money(lmp)}/MWh power.`
          : `Hashing nets ${money(hash)}/MWh: ${money(revenue)} of revenue against ${money(lmp)} of power and ${money(site.opex_usd_per_mwh)} of other cost.`,
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Why a site cannot be run, checked before anything is paid for. */
export function siteProblem(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'expected a JSON object';
  const s = raw as Record<string, unknown>;
  if (typeof s.name !== 'string' || !s.name.trim()) return 'name is required';
  if (typeof s.node !== 'string' || !/^[A-Z0-9_-]{3,40}$/.test(s.node))
    return 'node must be a CAISO pricing node such as TH_SP15_GEN-APND';
  const inRange = (k: string, lo: number, hi: number) =>
    typeof s[k] === 'number' && s[k] >= lo && s[k] <= hi;
  if (!inRange('megawatts', 0.1, 5000)) return 'megawatts must be from 0.1 to 5000';
  if (!inRange('efficiency_j_per_th', 5, 200)) return 'efficiency_j_per_th must be from 5 to 200';
  if (!inRange('opex_usd_per_mwh', 0, 500)) return 'opex_usd_per_mwh must be from 0 to 500';
  if (s.lease_usd_per_mwh !== undefined && !inRange('lease_usd_per_mwh', 0, 5000))
    return 'lease_usd_per_mwh must be from 0 to 5000';
  return null;
}

const asNumber = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

const failed = (p: Purchase, what: string): Pick<Finding, 'summary' | 'flag'> | null =>
  p.ok && p.result ? null : { flag: 'unverified', summary: `${what}: ${p.error ?? 'no answer'}.` };

/** What this run buys. A reading off another market, node or currency is not this site's. */
export function checksFor(
  site: Site,
  block: number,
  hour: string,
  published: PublicPrice | null = null,
): Check[] {
  return [
    {
      check: 'Hashprice',
      request: { intent: 'MINING_HASHPRICE_VERIFY_GENERAL', params: { block_height: block } },
      judge: (p) => {
        const u = failed(p, 'Hashprice');
        if (u) return u;
        const sats = asNumber(p.result?.hashprice_sats_per_ph_day);
        if (sats === null || sats < 1_000 || sats > 1_000_000)
          return {
            flag: 'unverified',
            summary: 'Hashprice: the answer carried no credible figure.',
          };
        const at = asNumber(p.result?.block_height);
        if (at !== null && at !== block)
          return {
            flag: 'unverified',
            summary: `Hashprice: answered for block ${at}, not ${block}.`,
          };
        return {
          flag: 'ok',
          summary:
            at === null
              ? `${sats.toLocaleString('en-US')} sats per PH/s per day; asked for block ${block}, and the answer stated no block.`
              : `${sats.toLocaleString('en-US')} sats per PH/s per day at block ${block}.`,
        };
      },
    },
    {
      check: 'BTC price',
      request: { intent: 'CRYPTO_PRICE_USD', params: { symbol: 'BTC' } },
      judge: (p) => {
        const u = failed(p, 'BTC price');
        if (u) return u;
        const price = asNumber(p.result?.price_usd);
        return price === null || price < 1_000
          ? { flag: 'unverified', summary: 'BTC price: the answer carried no credible figure.' }
          : { flag: 'ok', summary: `BTC at $${price.toLocaleString('en-US')}.` };
      },
    },
    {
      check: 'Power price',
      prefer: /caiso|oasis/i,
      request: {
        intent: 'GRID_POWER_PRICE_GENERAL',
        params: { node_or_zone: site.node, interval_start: hour },
      },
      judge: (p) => {
        const u = failed(p, 'Power price');
        if (u) return u;
        const lmp = asNumber(p.result?.lmp_usd_per_mwh);
        if (lmp === null)
          return { flag: 'unverified', summary: 'Power price: the answer carried no figure.' };
        const node = p.result?.node_or_zone;
        if (typeof node === 'string' && node && node !== site.node)
          return {
            flag: 'unverified',
            summary: `Power price: answered for ${node}, not ${site.node}.`,
          };
        const currency = p.result?.currency;
        if (typeof currency === 'string' && currency && !/^usd$/i.test(currency))
          return {
            flag: 'unverified',
            summary: `Power price: quoted in ${currency}, not US dollars.`,
          };
        // Judged here, not after the run, so a far-off answer buys a second opinion from
        // another Provider instead of holding the site on one bad answer (ChainSight answered
        // $45.20 for SP15 on 27 Nov 17:00 against a day-ahead $0.93).
        const off = outsidePublic(lmp, published);
        if (off) return { flag: 'unverified', summary: `Power price: ${off}` };
        return {
          flag: 'ok',
          summary: `$${lmp}/MWh at ${site.node} for the hour starting ${hour}.`,
        };
      },
    },
  ];
}

/** The operator's own published price for the node and hour, read free of charge. */
export interface PublicPrice {
  market: string;
  /** The first 5-minute interval's LMP, or the day-ahead LMP. */
  lmp: number;
  /** The hour's average of the 5-minute LMPs published so far, when real-time. */
  hourAverage: number | null;
  source: string;
}

async function publicPrice(node: string, hour: string): Promise<PublicPrice | null> {
  // The intent's scored field is the CAISO day-ahead LMP for the interval, so that is what a
  // paid answer is held to. Holding answers to the real-time price wrongly held 11 runs from
  // 24 to 29 Nov whose paid figures equalled the day-ahead price to the cent.
  const r = await lookupGridPrice('day-ahead price', { node, interval: hour }).catch(() => null);
  if (!r || r.lmp_usd_per_mwh === null) return null;
  const avg = (r as { hour_average_lmp_usd_per_mwh?: unknown }).hour_average_lmp_usd_per_mwh;
  return {
    market: r.market,
    lmp: r.lmp_usd_per_mwh,
    hourAverage: typeof avg === 'number' ? avg : null,
    source: r.source,
  };
}

const usd = (x: number) => `$${Math.round(x * 100) / 100}/MWh`;

/**
 * Why a paid LMP is not used: it lies more than 20% outside the operator's own published
 * price for the hour. A Provider answered $41.20/MWh for NP15 at every hour asked on
 * 2026-11-22 and 23 while CAISO's day-ahead prices were $64.45, $59.77, $84.20 and $70.00,
 * and the allocator made its call on the stale figure. Null when it agrees or nothing was read.
 */
export function outsidePublic(paid: number, ref: PublicPrice | null): string | null {
  if (!ref) return null;
  const points = [ref.lmp, ...(ref.hourAverage === null ? [] : [ref.hourAverage])];
  const low = Math.min(...points);
  const high = Math.max(...points);
  const band = (x: number) => Math.max(Math.abs(x) * 0.2, 5);
  if (paid >= low - band(low) && paid <= high + band(high)) return null;
  const published =
    ref.hourAverage === null
      ? usd(ref.lmp)
      : `${usd(ref.lmp)} for the first interval and ${usd(ref.hourAverage)} on average so far`;
  return `the answer of ${usd(paid)} is far from the ${ref.market === 'RTM' ? 'real-time' : 'day-ahead'} price the operator published for that hour (${published}; ${ref.source}), so no call is made on it.`;
}

const figure = (f: Finding | undefined, field: string): number | null =>
  f?.flag === 'ok' ? asNumber(f.purchase.result?.[field]) : null;

export async function runAllocation(
  site: Site,
  block: number,
  pay: PaidFetch,
  cfg: DeskConfig,
  agentKey: `0x${string}`,
  now = new Date(),
  limits: RunLimits = {},
  reference: (node: string, hour: string) => Promise<PublicPrice | null> = publicPrice,
): Promise<AllocationRun> {
  const hour = `${now.toISOString().slice(0, 13)}:00:00Z`;
  // The operator's own price is free, so it is read first and every paid answer is held to it.
  const published = await reference(site.node, hour).catch(() => null);
  const findings = await runChecks(checksFor(site, block, hour, published), pay, cfg, limits);
  const sats = figure(findings[0], 'hashprice_sats_per_ph_day');
  const btc = figure(findings[1], 'price_usd');
  const lmp = figure(findings[2], 'lmp_usd_per_mwh');
  const held = findings.filter((f) => f.flag !== 'ok').map((f) => f.summary);
  const decided =
    sats !== null && btc !== null && lmp !== null ? allocate(site, (sats / 1e8) * btc, lmp) : null;
  const purchases = purchasesOf(findings).filter((p) => p.receipt);
  const account = privateKeyToAccount(agentKey);
  const body = {
    id: `${now.toISOString().replace(/[:.]/g, '-')}-${site.node.toLowerCase()}`,
    created_at: now.toISOString(),
    site,
    call: decided?.call ?? ('HOLD' as Call),
    reasons: decided
      ? [decided.reason]
      : ['Holding the last setpoint: no call is made on an unverified input.', ...held],
    inputs: {
      block_height: block,
      interval_start: hour,
      hashprice_sats_per_ph_day: sats,
      btc_usd: btc,
      lmp_usd_per_mwh: lmp,
    },
    economics: decided?.economics ?? null,
    findings,
    paid_requests: purchases.filter((p) => p.receipt).length,
    total_cost_usd:
      Math.round(
        purchases.reduce((s, p) => s + Number(p.receipt?.amount_uusdc ?? 0) / 1e6, 0) * 1e6,
      ) / 1e6,
    network: cfg.network,
    network_label: cfg.networkLabel,
    boundary: cfg.boundary,
    agent: account.address,
  };
  const memo_hash = keccak256(toHex(canonical(body)));
  const signature = await account.signMessage({ message: { raw: memo_hash } });
  return { ...body, memo_hash, signature };
}
