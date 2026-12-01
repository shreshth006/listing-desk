/**
 * Counterparty Check (Season II missions 04 Legal and 03 Institutional Markets).
 * For a company about to become a client or a counterparty, the agent buys each
 * fact through Telegraph: the registry record, sanctions screens, regulatory
 * filings, adverse media and, when asked, a client's claim and a market figure.
 * It signs a pack in which every fact shows its source, retrieval time, price and
 * settlement receipt. It screens named sources, and a clean screen isn't clearance.
 */
import { keccak256, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { PaidFetch, Purchase } from '../desk/buy.js';
import type { DeskConfig } from '../desk/config.js';
import {
  canonical,
  purchasesOf,
  runChecks,
  type Check,
  type Finding,
  type RunLimits,
} from '../desk/review.js';

export interface Subject {
  /** Legal name of the company being checked. */
  name: string;
  /** ISO country code, optionally with a region: US, GB, US-TX. */
  jurisdiction?: string;
  /** Up to two directors or officers to screen. */
  officers?: string[];
  /** Something the company says about itself, to fact-check. */
  claim?: string;
  /** Ticker, when it is listed or has a token. */
  ticker?: string;
  /** True when this is an illustration rather than a real engagement. */
  sample?: boolean;
}

export type PackDecision = 'NO_HITS' | 'REVIEW' | 'STOP';

export interface Pack {
  id: string;
  created_at: string;
  subject: Subject;
  decision: PackDecision;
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

export function subjectProblem(raw: unknown): string | null {
  const s = raw as Partial<Record<keyof Subject, unknown>> | null;
  if (!s || typeof s !== 'object') return 'the request must be a JSON object';
  if (typeof s.name !== 'string' || s.name.trim().length < 2 || s.name.length > 120)
    return 'name must be 2 to 120 characters';
  if (
    s.jurisdiction !== undefined &&
    s.jurisdiction !== '' &&
    (typeof s.jurisdiction !== 'string' ||
      !/^[A-Za-z]{2}(-[A-Za-z0-9]{1,3})?$/.test(s.jurisdiction))
  )
    return 'jurisdiction must be a country code such as US, GB or US-TX';
  if (s.officers !== undefined) {
    if (!Array.isArray(s.officers) || s.officers.length > 2)
      return 'officers must list at most 2 names';
    if (s.officers.some((o) => typeof o !== 'string' || !o.trim() || o.length > 80))
      return 'every officer must be a name of at most 80 characters';
  }
  if (s.claim !== undefined && s.claim !== '') {
    if (typeof s.claim !== 'string' || s.claim.length > 300)
      return 'claim must be at most 300 characters';
  }
  if (
    s.ticker !== undefined &&
    s.ticker !== '' &&
    (typeof s.ticker !== 'string' || !/^[A-Za-z0-9.-]{1,10}$/.test(s.ticker))
  )
    return 'ticker must be at most 10 letters or digits';
  return null;
}

const SUFFIXES = new Set(
  'inc incorporated corp corporation co company ltd limited llc llp lp plc gmbh ag sa nv bv oy ou spa srl pte pty'.split(
    ' ',
  ),
);

/** The words that identify a company, without punctuation or its legal form. */
export function nameTokens(name: string): string[] {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !SUFFIXES.has(w));
}

/** The name as people write it, for searching: "Coinbase Global, Inc." reads "Coinbase Global". */
export function shortName(name: string): string {
  const words = name.trim().split(/\s+/);
  const isLegalForm = (w: string) => SUFFIXES.has(w.toLowerCase().replace(/[^a-z0-9]/g, ''));
  while (words.length > 1 && isLegalForm(words.at(-1) ?? '')) words.pop();
  return words.join(' ').replace(/[,.\s]+$/, '');
}

/** Registries match loosely, so the record they return may be a different company. */
export function compareNames(asked: string, returned: string): 'same' | 'partial' | 'different' {
  const a = nameTokens(asked);
  const r = nameTokens(returned);
  if (!a.length || !r.length) return 'different';
  if (a.every((w) => r.includes(w))) return a.length === r.length ? 'same' : 'partial';
  return r.every((w) => a.includes(w)) ? 'partial' : 'different';
}

const failed = (p: Purchase, what: string): Pick<Finding, 'summary' | 'flag'> | null =>
  p.ok && p.result ? null : { flag: 'unverified', summary: `${what}: ${p.error ?? 'no answer'}.` };

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

const asNumber = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

const asBoolean = (v: unknown): boolean | null => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string' && /^(true|false)$/i.test(v.trim()))
    return v.trim().toLowerCase() === 'true';
  return null;
};

function screen(check: string, who: string): Check {
  return {
    check,
    request: { intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', params: { name: who } },
    // Missing a sanctioned party is the costliest mistake here, so keep looking for longer.
    prefer: /sanction|ofac/i,
    secondOpinions: 5,
    judge: (p) => {
      const u = failed(p, check);
      if (u) return u;
      const matched = asBoolean(p.result?.matched);
      const score = asNumber(p.result?.match_score);
      // An answer that doesn't say either way must never read as "no match". A high score
      // with the result left empty has been a real match, so a person should look.
      if (matched === null) {
        if (score !== null && score >= 0.9)
          return {
            flag: 'block',
            summary: `"${who}" is a possible match: the answer gave a match score of ${score} but left the result empty. A person needs to confirm it.`,
          };
        return {
          flag: 'unverified',
          summary: `${check}: the answer didn't say whether it matched.`,
        };
      }
      const listed = Array.isArray(p.result?.lists)
        ? (p.result.lists as unknown[]).map(String)
        : [];
      const lists = listed.length ? listed.join(', ') : 'the lists consulted';
      // "matched: false" beside the same name listed at a high score is a hit (a Provider
      // answered Hikvision that way to Supplier Mind on 2026-11-21).
      const named = Array.isArray(p.result?.matches)
        ? (p.result.matches as unknown[])
            .map((m) => (typeof m === 'string' ? m : text((m as { name?: unknown })?.name)))
            .filter((m): m is string => !!m)
        : [];
      if (!matched && named.length && score !== null && score >= 0.85)
        return {
          flag: 'block',
          summary: `"${who}" was answered as no match, but the same answer lists "${named[0]}" at match score ${score} on ${lists}. A name that close is a possible match until a person checks which list it is on.`,
        };
      // One list searched is not a clean screen: Hikvision came back "no match on OFAC SDN"
      // and passed, while it sits on US non-SDN lists. A single-list answer asks for more.
      if (!matched && listed.length === 1)
        return {
          flag: 'unverified',
          summary: `${check}: no match, but only one list was searched (${listed[0]}), so other sanctions and export-control lists are unchecked.`,
        };
      // An answer that names no list says nothing about which were searched (the rerun got
      // "matched: false, lists: null" and passed it as "no match on the lists consulted").
      if (!matched && !listed.length)
        return {
          flag: 'unverified',
          summary: `${check}: no match, but the answer names no list it searched, so it is not a clean screen.`,
        };
      if (matched) {
        return {
          flag: 'block',
          summary: `"${who}" is a possible match on ${lists}${score === null ? '' : ` (score ${score})`}. A name match needs a person to confirm it.`,
        };
      }
      return { flag: 'ok', summary: `"${who}": no match on ${lists}.` };
    },
  };
}

const RISK =
  /\b(lawsuit|sued|suing|fraud|fraudulent|investigat\w*|charged|indict\w*|penalt\w*|fined|sanction\w*|bankrupt\w*|insolven\w*|scandal|launder\w*|complaint|misconduct|settlement)\b/i;

/** Federal documents that name companies on national-security or sanctions grounds. */
const DESIGNATION =
  /\bdesignation of chinese military compan|\bchinese military[- ]industrial complex|\bnational security threats?\b|\bentity list\b|\bcovered list\b|\bdenied persons\b|\bmilitary end[- ]user\b|\bsanction(?:s|ed)\b|\bblocked persons?\b|\bforced labor\b|\buyghur\b/i;

const clean = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The risk words added to the company's name for the adverse-media search. */
const MEDIA_TERMS = 'lawsuit fraud investigation sanctions';

/** What this pack buys. Only the facts the requester asked about are paid for. */
export function checksFor(subject: Subject): Check[] {
  const name = subject.name.trim();
  const short = shortName(name);
  const tokens = nameTokens(name);
  const distinctive = [...tokens].sort((a, b) => b.length - a.length)[0] ?? name.toLowerCase();
  const checks: Check[] = [
    {
      check: 'Registry record',
      request: {
        intent: 'CORPORATE_REGISTRY_LOOKUP_GENERAL',
        params: {
          company: name,
          ...(subject.jurisdiction ? { jurisdiction: subject.jurisdiction } : {}),
        },
      },
      prefer: /gleif|registry|legal.entity/i,
      judge: (p) => {
        const u = failed(p, 'Registry record');
        if (u) return u;
        const legal = text(p.result?.legal_name) ?? text(p.result?.name);
        if (!legal)
          return {
            flag: 'unverified',
            summary:
              p.result?.found === false ||
              // A written answer: "No legal entity matching '…' was found in GLEIF."
              /\bno (?:legal )?(?:entity|company|record)\b[^.]{0,80}\b(?:found|matching)\b|\bnot found\b/i.test(
                text(p.result?.answer) ?? '',
              )
                ? `Registry record: no registered entity found under "${name}".`
                : 'Registry record: no legal name given.',
          };
        const match = compareNames(name, legal);
        if (match === 'different')
          return {
            flag: 'unverified',
            summary: `Registry record: answered for "${legal}", not "${name}".`,
          };
        const id = text(p.result?.registration_id) ?? text(p.result?.lei);
        const where = text(p.result?.jurisdiction);
        const wanted = subject.jurisdiction?.slice(0, 2).toUpperCase();
        const about = `"${legal}"${id ? `, registration ${id}` : ''}${where ? `, ${where}` : ''}`;
        if (wanted && where && where.slice(0, 2).toUpperCase() !== wanted)
          return {
            flag: 'flag',
            summary: `Registry record: ${about} is registered outside ${wanted}.`,
          };
        const active = asBoolean(p.result?.active);
        if (active === false)
          return { flag: 'flag', summary: `Registry record: ${about} isn't shown as active.` };
        if (active === null)
          return { flag: 'flag', summary: `Registry record: ${about}, with no status given.` };
        if (match === 'partial')
          return {
            flag: 'flag',
            summary: `Registry record: the closest name is ${about}. Confirm it's the intended company.`,
          };
        return { flag: 'ok', summary: `Registry record: ${about} is active.` };
      },
    },
    screen('Company sanctions screen', name),
    ...(subject.officers ?? []).map((o) => screen(`Officer sanctions screen: ${o}`, o.trim())),
    {
      check: 'Regulatory filings',
      request: {
        intent: 'REGULATORY_FILING_MONITOR_GENERAL',
        params: { entity: short, period: 'the last 12 months' },
      },
      prefer: /federal register|filing|regulat/i,
      judge: (p) => {
        const u = failed(p, 'Regulatory filings');
        if (u) return u;
        // A miner passing the Federal Register's reply straight through calls this field count.
        const about = text(p.result?.description)?.toLowerCase().includes(distinctive);
        const count =
          asNumber(p.result?.filing_count) ?? (about ? asNumber(p.result?.count) : null);
        if (count === null)
          return { flag: 'unverified', summary: 'Regulatory filings: the answer gave no count.' };
        const list = p.result?.filings;
        const recent = Array.isArray(list) ? text(list[0]) : null;
        // A filing that designates companies on national-security grounds is a finding
        // for a person to read, not a mention: Hikvision's five included the DoD's
        // "Designation of Chinese Military Companies" and the FCC's covered-equipment rule,
        // and the pack passed them as a count.
        const titles = Array.isArray(list) ? list.map((f) => clean(text(f) ?? '')) : [];
        const designations = titles.filter((t) => DESIGNATION.test(t));
        if (designations.length)
          return {
            flag: 'flag',
            summary: `Regulatory filings: ${designations.length} of the ${count} filings mentioning "${short}" in the last 12 months are national-security designations or restrictions, so a person should read whether the company is named in them: ${designations
              .slice(0, 3)
              .map((t) => `"${t}"`)
              .join('; ')}.`,
          };
        return {
          flag: 'ok',
          summary: `Regulatory filings: ${count} mentioning "${short}" in the last 12 months${recent ? `. One of them: "${clean(recent)}"` : ''}. A count of mentions isn't a finding against anyone.`,
        };
      },
    },
    {
      check: 'Adverse media',
      request: {
        intent: 'WEB_SEARCH_GENERAL',
        params: { query: `${short} ${MEDIA_TERMS}` },
      },
      prefer: /search|news/i,
      judge: (p) => {
        const u = failed(p, 'Adverse media');
        if (u) return u;
        const about = (body: string) => body.toLowerCase().includes(distinctive) && RISK.test(body);
        // Miners answer either with a list of results or with one written answer.
        const results = p.result?.results;
        if (Array.isArray(results) && results.length) {
          const hits = (results as { title?: unknown; snippet?: unknown; url?: unknown }[]).filter(
            (r) => about(clean(`${text(r.title) ?? ''} ${text(r.snippet) ?? ''}`)),
          );
          if (!hits.length)
            return {
              flag: 'ok',
              summary: `Adverse media: none of the ${results.length} results links "${short}" to a risk term. This covers only those results.`,
            };
          const titles = hits
            .slice(0, 3)
            .map(
              (r) =>
                `"${clean(text(r.title) ?? 'untitled')}"${text(r.url) ? ` (${text(r.url)})` : ''}`,
            )
            .join('; ');
          return {
            flag: 'flag',
            summary: `Adverse media: ${hits.length} of ${results.length} results link "${short}" to a risk term, so a person should read them: ${titles}.`,
          };
        }
        const written = clean(text(p.result?.answer) ?? text(p.result?.brief) ?? '');
        // An answer that is only the search terms sent back ("Alfa Laval AB lawsuit fraud
        // investigation sanctions") holds the risk words because we typed them.
        const bare = (x: string) =>
          x
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ')
            .trim();
        if (written && bare(written) === bare(`${short} ${MEDIA_TERMS}`))
          return {
            flag: 'unverified',
            summary: `Adverse media: the answer only repeated the search terms, so there are no results to read for "${short}".`,
          };
        if (written && about(written))
          return {
            flag: 'flag',
            summary: `Adverse media: a search answer links "${short}" to a risk term, so a person should read it: "${written.slice(0, 220)}".`,
          };
        return {
          flag: 'unverified',
          summary: `Adverse media: the answer gave no results to read for "${short}".`,
        };
      },
    },
  ];
  if (subject.claim?.trim()) {
    const claim = subject.claim.trim();
    checks.push({
      check: 'Claim check',
      request: { intent: 'FACT_CHECK_GENERAL', params: { claim } },
      prefer: /fact|claim/i,
      judge: (p) => {
        const u = failed(p, 'Claim check');
        if (u) return u;
        const verdict = text(p.result?.verdict);
        const why = text(p.result?.reasoning) ?? text(p.result?.reason) ?? '';
        const v = verdict?.toLowerCase() ?? '';
        if (/false|untrue|mislead|refut|disput/.test(v))
          return { flag: 'flag', summary: `Claim "${claim}" came back ${verdict}. ${why}`.trim() };
        // "Mostly True" (a fact-check rating) was left unused on the DJI run of 2026-11-27.
        if (/^(?:mostly\s+)?(true|likely|supported|verified|correct|accurate)/.test(v))
          return { flag: 'ok', summary: `Claim "${claim}" came back ${verdict}. ${why}`.trim() };
        return {
          flag: 'unverified',
          summary:
            `Claim "${claim}": ${verdict ? `came back ${verdict}` : 'no verdict given'}. ${why}`.trim(),
        };
      },
    });
  }
  if (subject.ticker?.trim()) {
    const ticker = subject.ticker.trim().toUpperCase();
    checks.push({
      check: 'Market figure',
      request: { intent: 'FINANCIAL_DATA_GENERAL', params: { asset: ticker } },
      prefer: /market.?cap|coingecko|shares/i,
      judge: (p) => {
        const u = failed(p, 'Market figure');
        if (u) return u;
        const cap = asNumber(p.result?.market_cap_usd);
        if (cap === null)
          return { flag: 'unverified', summary: 'Market figure: the answer gave no market value.' };
        // A figure that doesn't say what it measures can't be used, however plausible it looks.
        const said = [p.result?.symbol, p.result?.asset, p.result?.ticker]
          .map((v) => text(v)?.toUpperCase())
          .find(Boolean);
        if (!said)
          return {
            flag: 'unverified',
            summary: "Market figure: the answer didn't say which asset it measures.",
          };
        if (said !== ticker)
          return {
            flag: 'unverified',
            summary: `Market figure: answered for ${said}, not ${ticker}.`,
          };
        const listed = text(p.result?.name);
        // A bare symbol is shared across markets: "ALFA" came back as a $218,897 token,
        // not Alfa Laval AB. Without a name, a figure too small for a listed company
        // can't be tied to this one.
        if (!listed && cap < 50e6)
          return {
            flag: 'unverified',
            summary: `Market figure: the answer gives $${Math.round(cap).toLocaleString('en-US')} for the symbol ${ticker} without naming the asset, too small to take as ${name}'s listing (a token or another market may share the symbol).`,
          };
        if (listed && compareNames(name, listed) === 'different')
          return {
            flag: 'flag',
            summary: `Market figure: ${ticker} belongs to "${listed}", not "${name}".`,
          };
        return {
          flag: 'ok',
          summary: `Market figure: ${ticker} is valued at about $${Math.round(cap).toLocaleString('en-US')}.`,
        };
      },
    });
  }
  return checks;
}

export function decidePack(findings: Pick<Finding, 'flag' | 'summary'>[]): {
  decision: PackDecision;
  reasons: string[];
} {
  const stops = findings.filter((f) => f.flag === 'block');
  if (stops.length) return { decision: 'STOP', reasons: stops.map((f) => f.summary) };
  const soft = findings.filter((f) => f.flag === 'flag' || f.flag === 'unverified');
  if (soft.length) return { decision: 'REVIEW', reasons: soft.map((f) => f.summary) };
  // Not "clear": a keyword match over a few results can't rule anything out.
  return {
    decision: 'NO_HITS',
    reasons: [
      "No hits in the sources bought. This isn't clearance: a person should still review the company.",
    ],
  };
}

/** Where a fact came from, as far as the answer says. */
export function sourceOf(p: Purchase): string | null {
  const r = p.result;
  if (!r) return null;
  const direct = text(r.source) ?? text(r.url);
  if (direct) return direct;
  const first = Array.isArray(r.results) ? (r.results[0] as { url?: unknown } | undefined) : null;
  const url = text(first?.url);
  if (url) return url;
  return Array.isArray(r.lists) ? r.lists.join(', ') : null;
}

export async function runDiligence(
  subject: Subject,
  pay: PaidFetch,
  cfg: DeskConfig,
  agentKey: `0x${string}`,
  now = new Date(),
  limits: RunLimits = {},
): Promise<Pack> {
  const checks = checksFor(subject);
  // Worst case: every check buys all of its second opinions.
  const cap =
    Number(cfg.maxPerCallUusdc) * checks.reduce((n, c) => n + 1 + (c.secondOpinions ?? 3), 0);
  if (cap > cfg.budgetPerReviewUusdc)
    throw new Error(
      `${checks.length} checks could cost up to ${cap} uUSDC, over the ${cfg.budgetPerReviewUusdc} budget`,
    );
  const findings = await runChecks(checks, pay, cfg, limits);
  const { decision, reasons } = decidePack(findings);
  const paid = purchasesOf(findings).filter((p) => p.receipt);
  const account = privateKeyToAccount(agentKey);
  const slug = nameTokens(subject.name).join('-').slice(0, 40) || 'subject';
  const body = {
    id: `${now.toISOString().replace(/[:.]/g, '-')}-${slug}`,
    created_at: now.toISOString(),
    subject,
    decision,
    reasons,
    findings,
    paid_requests: paid.length,
    total_cost_usd:
      Math.round(paid.reduce((s, p) => s + Number(p.receipt?.amount_uusdc ?? 0) / 1e6, 0) * 1e6) /
      1e6,
    network: cfg.network,
    network_label: cfg.networkLabel,
    boundary: cfg.boundary,
    agent: account.address,
  };
  const memo_hash = keccak256(toHex(canonical(body)));
  const signature = await account.signMessage({ message: { raw: memo_hash } });
  return { ...body, memo_hash, signature };
}
