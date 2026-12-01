/**
 * GRID_POWER_PRICE: the CAISO day-ahead locational marginal price for a node
 * or trading hub and an hourly settlement interval, from CAISO OASIS
 * (PRC_LMP, market DAM), with its energy, congestion and loss components.
 * OASIS answers with a zip holding one CSV; it is unpacked here with zlib.
 */
import { inflateRawSync } from 'node:zlib';

export interface GridPriceResponse {
  verdict: 'found' | 'not_found' | 'unavailable';
  found: boolean;
  confidence: number;
  reason: string;
  node: string | null;
  market: 'DAM' | 'RTM';
  interval_start: string | null;
  interval_end: string | null;
  lmp_usd_per_mwh: number | null;
  energy_usd_per_mwh: number | null;
  congestion_usd_per_mwh: number | null;
  loss_usd_per_mwh: number | null;
  source: string;
  checked_at: string;
}

/** Hub and default load aggregation point names to their OASIS node ids. */
const ALIASES: Array<[RegExp, string]> = [
  [/\bnp[ -]?15\b/i, 'TH_NP15_GEN-APND'],
  [/\bsp[ -]?15\b/i, 'TH_SP15_GEN-APND'],
  [/\bzp[ -]?26\b/i, 'TH_ZP26_GEN-APND'],
  [/\bpg&?e\b|pgae/i, 'DLAP_PGAE-APND'],
  [/\bsce\b|southern california edison/i, 'DLAP_SCE-APND'],
  [/\bsdg&?e\b|sdge|san diego/i, 'DLAP_SDGE-APND'],
  [/\bvea\b|valley electric/i, 'DLAP_VEA-APND'],
];

export function nodeFor(text: string): string | null {
  const hub = /\b((?:TH|DLAP|SLAP)_[A-Z0-9_]+?)(?:-APND)?\b/.exec(text)?.[1];
  if (hub) return `${hub}-APND`;
  const pnode = /\b([A-Z][A-Z0-9]*_[A-Z0-9_]*[A-Z0-9](?:-APND)?)\b/.exec(text)?.[1];
  if (pnode) return pnode;
  for (const [re, node] of ALIASES) if (re.test(text)) return node;
  return null;
}

/** The hour an interval starts, in UTC; the current hour when none is given. */
export function intervalStart(text: string | undefined, now: Date): Date | null {
  if (!text) {
    const d = new Date(now);
    d.setUTCMinutes(0, 0, 0);
    return d;
  }
  const iso =
    /(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):?(\d{2})?(?::\d{2}(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?/.exec(
      text,
    );
  if (!iso) return null;
  const zone = iso[4]
    ? iso[4] === 'Z'
      ? 'Z'
      : iso[4].replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')
    : 'Z';
  const d = new Date(`${iso[1]}T${iso[2] ?? '00'}:${iso[3] ?? '00'}:00${zone}`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCMinutes(0, 0, 0);
  return d;
}

const oasisTime = (d: Date) => `${d.toISOString().slice(0, 13).replace(/-/g, '')}:00-0000`;

/** The first file of a zip archive, read through its central directory. */
export function firstZipEntry(buf: Buffer): string | null {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return null;
  const cd = buf.readUInt32LE(eocd + 16);
  if (buf.readUInt32LE(cd) !== 0x02014b50) return null;
  const method = buf.readUInt16LE(cd + 10);
  const size = buf.readUInt32LE(cd + 20);
  const local = buf.readUInt32LE(cd + 42);
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + size);
  return (method === 8 ? inflateRawSync(data) : data).toString('utf8');
}

const cache = new Map<string, { at: number; csv: string }>();
let lastCall = 0;

async function fetchLmp(node: string, start: Date, market: 'DAM' | 'RTM' = 'DAM'): Promise<string> {
  const key = `${market}|${node}|${start.toISOString()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit.csv;
  const end = new Date(start.getTime() + 3600_000);
  // The real-time market is published per 5-minute interval (PRC_INTVL_LMP, RTM).
  const query =
    market === 'RTM' ? 'queryname=PRC_INTVL_LMP&version=3' : 'queryname=PRC_LMP&version=12';
  const url =
    `https://oasis.caiso.com/oasisapi/SingleZip?resultformat=6&${query}` +
    `&startdatetime=${oasisTime(start)}&enddatetime=${oasisTime(end)}&market_run_id=${market}&node=${encodeURIComponent(node)}`;
  let failure: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    // OASIS allows one request every five seconds and refuses bursts.
    const wait = lastCall + (attempt === 1 ? 5_100 : 5_500) - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'preflight-miner/1.0' },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const csv = firstZipEntry(Buffer.from(await res.arrayBuffer()));
      if (csv === null) throw new Error('not a zip');
      cache.set(key, { at: Date.now(), csv });
      return csv;
    } catch (e) {
      failure = e;
    }
  }
  throw failure instanceof Error ? failure : new Error('OASIS did not answer');
}

/** A Swedish bidding zone (SE1-SE4) a question names, or SE3 for Sweden or SVK alone. */
export function swedishZone(text: string): string | null {
  const z = /\bSE\s?-?([1-4])\b/i.exec(text)?.[1];
  if (z) return `SE${z}`;
  if (/\bLule[aå]\b/i.test(text)) return 'SE1';
  if (/\bSundsvall\b/i.test(text)) return 'SE2';
  if (/\bMalm[oö]\b/i.test(text)) return 'SE4';
  if (/\bStockholm\b|\bGothenburg\b|\bG[oö]teborg\b/i.test(text)) return 'SE3';
  return /\bsweden\b|\bswedish\b|\bSVK\b|svenska kraftn[aä]t|\bnord ?pool\b/i.test(text)
    ? 'SE3'
    : null;
}

/**
 * The Nord Pool day-ahead price for a Swedish bidding zone, from elprisetjustnu.se (keyless;
 * it republishes Nord Pool's 15-minute day-ahead prices in SEK and EUR). "The current grid
 * electricity price for the SVK Sweden region" was sent to CAISO and answered not found.
 */
async function lookupSweden(zone: string, start: Date, now: Date): Promise<GridPriceResponse> {
  const day = new Date(start.getTime() + 3_600_000).toISOString().slice(0, 10); // CET date
  const base: GridPriceResponse = {
    verdict: 'not_found',
    found: false,
    confidence: 0.8,
    reason: '',
    node: zone,
    market: 'DAM',
    interval_start: null,
    interval_end: null,
    lmp_usd_per_mwh: null,
    energy_usd_per_mwh: null,
    congestion_usd_per_mwh: null,
    loss_usd_per_mwh: null,
    source: `Nord Pool day-ahead via elprisetjustnu.se (${zone})`,
    checked_at: now.toISOString(),
  };
  const res = await fetch(
    `https://www.elprisetjustnu.se/api/v1/prices/${day.slice(0, 4)}/${day.slice(5)}_${zone}.json`,
    { headers: { 'user-agent': 'preflight-miner/1.0' }, signal: AbortSignal.timeout(8_000) },
  ).catch(() => null);
  if (!res?.ok)
    return {
      ...base,
      verdict: 'unavailable',
      reason: `The Nord Pool day-ahead prices for ${zone} on ${day} could not be read just now, so no price is given rather than a guess.`,
    };
  const rows = (await res.json()) as Array<{
    EUR_per_kWh: number;
    SEK_per_kWh: number;
    time_start: string;
  }>;
  const hourEnd = start.getTime() + 3_600_000;
  const inHour = rows.filter((r) => {
    const t = Date.parse(r.time_start);
    return t >= start.getTime() && t < hourEnd;
  });
  if (!inHour.length)
    return {
      ...base,
      reason: `No Nord Pool day-ahead price for ${zone} covers ${start.toISOString().slice(0, 16)}Z; prices for a day are published the afternoon before.`,
    };
  const eurMwh = (inHour.reduce((a, r) => a + r.EUR_per_kWh, 0) / inHour.length) * 1000;
  const sekMwh = (inHour.reduce((a, r) => a + r.SEK_per_kWh, 0) / inHour.length) * 1000;
  const fx = await fetch('https://api.frankfurter.app/latest?from=EUR&to=USD', {
    signal: AbortSignal.timeout(6_000),
  })
    .then((r) => (r.ok ? (r.json() as Promise<{ rates?: { USD?: number }; date?: string }>) : null))
    .catch(() => null);
  const usdPerEur = fx?.rates?.USD ?? null;
  const usd = usdPerEur ? Math.round(eurMwh * usdPerEur * 100) / 100 : null;
  return {
    ...base,
    verdict: 'found',
    found: true,
    confidence: usd === null ? 0.7 : 0.85,
    interval_start: start.toISOString(),
    interval_end: new Date(hourEnd).toISOString(),
    lmp_usd_per_mwh: usd,
    energy_usd_per_mwh: usd,
    reason:
      `The Nord Pool day-ahead price for Swedish bidding zone ${zone} (Svenska kraftnät's grid) for the hour from ${start.toISOString().slice(0, 16)}Z is ` +
      `€${eurMwh.toFixed(2)}/MWh (${sekMwh.toFixed(0)} SEK/MWh)` +
      `${usd !== null ? `, about $${usd.toFixed(2)}/MWh at the ECB rate of ${usdPerEur} USD per EUR (${fx?.date})` : ''}, ` +
      `the average of its ${inHour.length} fifteen-minute prices, per elprisetjustnu.se. Nordic zones have no congestion or loss split like a US LMP.`,
    ...({
      price_eur_per_mwh: Math.round(eurMwh * 100) / 100,
      price_sek_per_mwh: Math.round(sekMwh),
      currency: 'USD',
    } as object),
  };
}

export async function lookupGridPrice(
  text: string,
  params: { node?: string; interval?: string } = {},
  now = new Date(),
): Promise<GridPriceResponse> {
  const se = swedishZone(`${params.node ?? ''} ${text}`);
  if (se && !nodeFor(params.node ?? '')) {
    const start =
      intervalStart(params.interval ?? text, now) ??
      new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000);
    return lookupSweden(se, start, now);
  }
  // "What is the real-time electricity price for the SP15 hub … at 10 AM?" got the
  // day-ahead LMP, a different market and a different price (GRID_POWER_PRICE 0 against
  // 0.991 in epoch 39).
  const realTime =
    /\breal[- ]?time\b|\brtm\b|\b(?:5|five|15|fifteen)[- ]minute\b|\bspot (?:price|market)\b/i.test(
      text,
    ) && !/\bday[- ]ahead\b|\bdam\b/i.test(text);
  if (realTime) {
    const rt = await lookupRealTime(text, params, now);
    // An hour that has not run in real time yet ("the real-time price at SP15 for the hour
    // ending 14:00 UTC today", asked at 03:48 UTC) has no real-time price, but its
    // day-ahead price is already published; that is given, labelled as day-ahead.
    if (
      rt.verdict !== 'not_found' ||
      !rt.interval_start ||
      Date.parse(rt.interval_start) <= now.getTime()
    )
      return rt;
    const dam = await lookupGridPrice(
      text.replace(/\breal[- ]?time\b|\brtm\b|\bspot\b/gi, 'day-ahead'),
      params,
      now,
    );
    if (!dam.found) return rt;
    return {
      ...dam,
      reason: `The real-time price for that hour does not exist yet: the interval from ${rt.interval_start} has not run in CAISO's real-time market. ${dam.reason} That is the day-ahead price for the same hour, set the day before; the real-time price is settled as the hour runs.`,
    };
  }
  const base = {
    market: 'DAM' as const,
    checked_at: now.toISOString(),
    source: 'CAISO OASIS PRC_LMP (day-ahead market)',
    energy_usd_per_mwh: null,
    congestion_usd_per_mwh: null,
    loss_usd_per_mwh: null,
  };
  const node = (params.node ? nodeFor(params.node) : null) ?? nodeFor(text);
  const start = intervalStart(
    params.interval ?? (/\d{4}-\d{2}-\d{2}/.test(text) ? text : undefined),
    now,
  );
  if (!node || !start)
    return {
      ...base,
      verdict: 'not_found',
      found: false,
      confidence: 0.7,
      node,
      interval_start: start?.toISOString() ?? null,
      interval_end: null,
      lmp_usd_per_mwh: null,
      reason: !node
        ? 'A CAISO price needs a pricing node or hub (for example TH_NP15_GEN-APND, SP15 or DLAP_PGAE), and the question names none that CAISO publishes.'
        : 'The settlement interval could not be read as a date and hour.',
    };
  const end = new Date(start.getTime() + 3600_000);
  try {
    const csv = await fetchLmp(node, start);
    const [head, ...rows] = csv.trim().split(/\r?\n/);
    const cols = head!.split(',');
    const at = (name: string) => cols.indexOf(name);
    const iStart = at('INTERVALSTARTTIME_GMT');
    const iType = at('LMP_TYPE');
    const iMw = at('MW');
    const want = start.toISOString().slice(0, 13);
    const byType = new Map<string, number>();
    for (const line of rows) {
      const r = line.split(',');
      if (r[iStart]?.slice(0, 13) === want) byType.set(r[iType]!, Number(r[iMw]));
    }
    const lmp = byType.get('LMP');
    if (lmp === undefined || !Number.isFinite(lmp))
      return {
        ...base,
        verdict: 'not_found',
        found: false,
        confidence: 0.8,
        node,
        interval_start: start.toISOString(),
        interval_end: end.toISOString(),
        lmp_usd_per_mwh: null,
        reason: `CAISO OASIS has no day-ahead LMP for ${node} in the hour from ${start.toISOString()}: the node is unknown or that market has not run yet.`,
      };
    return {
      ...base,
      verdict: 'found',
      found: true,
      confidence: 0.97,
      node,
      interval_start: start.toISOString(),
      interval_end: end.toISOString(),
      lmp_usd_per_mwh: lmp,
      energy_usd_per_mwh: byType.get('MCE') ?? null,
      congestion_usd_per_mwh: byType.get('MCC') ?? null,
      loss_usd_per_mwh: byType.get('MCL') ?? null,
      reason:
        `The CAISO day-ahead LMP at ${node} for ${start.toISOString().slice(0, 16)}Z to ${end.toISOString().slice(11, 16)}Z is $${lmp}/MWh` +
        (byType.has('MCE')
          ? ` (energy ${byType.get('MCE')}, congestion ${byType.get('MCC')}, losses ${byType.get('MCL')}).`
          : '.'),
    };
  } catch {
    return {
      ...base,
      verdict: 'unavailable',
      found: false,
      confidence: 0.5,
      node,
      interval_start: start.toISOString(),
      interval_end: end.toISOString(),
      lmp_usd_per_mwh: null,
      reason: `CAISO OASIS did not answer for ${node}, so the price is unknown rather than stale.`,
    };
  }
}

/** The real-time intervals of one hour in an OASIS PRC_INTVL_LMP file, LMP parts by type. */
export function realTimeIntervals(csv: string, hour: string): Array<[string, Map<string, number>]> {
  const [head, ...rows] = csv.trim().split(/\r?\n/);
  const cols = head!.split(',');
  const iStart = cols.indexOf('INTERVALSTARTTIME_GMT');
  const iType = cols.indexOf('LMP_TYPE');
  const iVal = cols.indexOf('VALUE');
  const intervals = new Map<string, Map<string, number>>();
  for (const line of rows) {
    const r = line.split(',');
    const at = r[iStart] ?? '';
    if (at.slice(0, 13) !== hour) continue;
    const byType = intervals.get(at) ?? new Map<string, number>();
    byType.set(r[iType]!, Number(r[iVal]));
    intervals.set(at, byType);
  }
  return [...intervals.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

/** The CAISO real-time (5-minute) LMP at a node for the interval asked, with the hour's average. */
async function lookupRealTime(
  text: string,
  params: { node?: string; interval?: string },
  now: Date,
): Promise<GridPriceResponse> {
  const base = {
    market: 'RTM' as const,
    checked_at: now.toISOString(),
    source: 'CAISO OASIS PRC_INTVL_LMP (real-time market, 5-minute intervals)',
    energy_usd_per_mwh: null,
    congestion_usd_per_mwh: null,
    loss_usd_per_mwh: null,
  };
  const node = (params.node ? nodeFor(params.node) : null) ?? nodeFor(text);
  const start = intervalStart(
    params.interval ?? (/\d{4}-\d{2}-\d{2}/.test(text) ? text : undefined),
    now,
  );
  if (!node || !start)
    return {
      ...base,
      verdict: 'not_found',
      found: false,
      confidence: 0.7,
      node,
      interval_start: start?.toISOString() ?? null,
      interval_end: null,
      lmp_usd_per_mwh: null,
      reason: !node
        ? 'A CAISO price needs a pricing node or hub (for example TH_NP15_GEN-APND, SP15 or DLAP_PGAE), and the question names none that CAISO publishes.'
        : 'The settlement interval could not be read as a date and hour.',
    };
  try {
    const ordered = realTimeIntervals(
      await fetchLmp(node, start, 'RTM'),
      start.toISOString().slice(0, 13),
    );
    const first = ordered[0];
    const lmp = first?.[1].get('LMP');
    if (!first || lmp === undefined || !Number.isFinite(lmp))
      return {
        ...base,
        verdict: 'not_found',
        found: false,
        confidence: 0.8,
        node,
        interval_start: start.toISOString(),
        interval_end: null,
        lmp_usd_per_mwh: null,
        reason: `CAISO OASIS has no real-time LMP for ${node} in the hour from ${start.toISOString()}: the node is unknown or that interval has not run yet.`,
      };
    const lmps = ordered
      .map(([, m]) => m.get('LMP'))
      .filter((v): v is number => v !== undefined && Number.isFinite(v));
    const avg = Math.round((lmps.reduce((a, b) => a + b, 0) / lmps.length) * 1e5) / 1e5;
    const parts = first[1];
    const end = new Date(start.getTime() + 5 * 60_000);
    const split = parts.has('MCE')
      ? ` (energy ${parts.get('MCE')}, congestion ${parts.get('MCC')}, losses ${parts.get('MCL')})`
      : '';
    return {
      ...base,
      verdict: 'found',
      found: true,
      confidence: 0.95,
      node,
      interval_start: start.toISOString(),
      interval_end: end.toISOString(),
      lmp_usd_per_mwh: lmp,
      energy_usd_per_mwh: parts.get('MCE') ?? null,
      congestion_usd_per_mwh: parts.get('MCC') ?? null,
      loss_usd_per_mwh: parts.get('MCL') ?? null,
      hour_average_lmp_usd_per_mwh: avg,
      intervals_in_hour: lmps.length,
      reason: `The CAISO real-time LMP at ${node} for the 5-minute interval from ${start.toISOString().slice(0, 16)}Z is $${lmp}/MWh${split}; the hour's ${lmps.length} real-time intervals average $${avg}/MWh.`,
    } as GridPriceResponse;
  } catch {
    return {
      ...base,
      verdict: 'unavailable',
      found: false,
      confidence: 0.5,
      node,
      interval_start: start.toISOString(),
      interval_end: null,
      lmp_usd_per_mwh: null,
      reason: `CAISO OASIS did not answer for ${node}, so the real-time price is unknown rather than stale.`,
    };
  }
}
