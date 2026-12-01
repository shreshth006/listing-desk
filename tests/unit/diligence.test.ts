import { describe, expect, it } from 'vitest';
import type { Purchase } from '../../src/desk/buy.js';
import type { DeskConfig } from '../../src/desk/config.js';
import {
  checksFor,
  compareNames,
  decidePack,
  shortName,
  sourceOf,
  subjectProblem,
  type Pack,
  type Subject,
} from '../../src/diligence/agent.js';
import { packPage } from '../../src/diligence/page.js';

const answered = (result: Record<string, unknown>): Purchase => ({
  intent: 'X',
  request: { intent: 'X' },
  ok: true,
  status: 200,
  miner_id: '1',
  miner_name: 'm',
  result,
  field_status: null,
  cost_usd: 0.01,
  signal_hash: null,
  receipt: null,
  duration_ms: 1,
  error: null,
});

const subject: Subject = {
  name: 'Coinbase Global, Inc.',
  jurisdiction: 'US',
  officers: ['Brian Armstrong'],
  claim: 'Coinbase Global is listed on Nasdaq.',
  ticker: 'COIN',
};
const judge = (check: string, result: Record<string, unknown>, s = subject) => {
  const c = checksFor(s).find((x) => x.check.startsWith(check));
  if (!c) throw new Error(`no check ${check}`);
  return c.judge(answered(result));
};

describe('company names', () => {
  it('ignores legal form and punctuation, but not the words that identify a company', () => {
    expect(compareNames('Coinbase Global, Inc.', 'COINBASE GLOBAL INC')).toBe('same');
    expect(compareNames('Coinbase', 'Coinbase Global, Inc.')).toBe('partial');
    expect(compareNames('Coinbase Global', 'Coinbase Custody Trust')).toBe('different');
    expect(compareNames('Acme', 'Globex')).toBe('different');
  });
});

describe('short names', () => {
  it('drops the legal form for searching', () => {
    expect(shortName('Coinbase Global, Inc.')).toBe('Coinbase Global');
    expect(shortName('Standard Chartered PLC')).toBe('Standard Chartered');
    expect(shortName('Garantex Europe OU')).toBe('Garantex Europe');
    expect(shortName('Inc')).toBe('Inc');
  });
});

describe('registry record', () => {
  const good = { legal_name: 'Coinbase Global, Inc.', registration_id: 'LEI1', active: true };

  it('passes the right company when it is active and in the right place', () => {
    expect(judge('Registry', { ...good, jurisdiction: 'US-TX' }).flag).toBe('ok');
  });
  it('never accepts a record for another company', () => {
    expect(judge('Registry', { ...good, legal_name: 'Globex Corp' }).flag).toBe('unverified');
  });
  it('asks a person when the name is only close', () => {
    expect(judge('Registry', { ...good, legal_name: 'Coinbase Global Holdings Inc' }).flag).toBe(
      'flag',
    );
  });
  it('reads a written "not found" as no registered entity', () => {
    const v = judge('Registry', {
      answer: "No legal entity matching 'Coinbase Global, Inc.' was found in GLEIF.",
    });
    expect(v.flag).toBe('unverified');
    expect(v.summary).toContain('no registered entity found');
  });
  it('flags another jurisdiction, an inactive entity and a missing status', () => {
    expect(judge('Registry', { ...good, jurisdiction: 'KY' }).flag).toBe('flag');
    expect(judge('Registry', { ...good, active: false }).flag).toBe('flag');
    expect(judge('Registry', { legal_name: good.legal_name }).flag).toBe('flag');
  });
});

describe('sanctions screens', () => {
  it('stops on a possible match and says a person must confirm it', () => {
    const v = judge('Company sanctions', { matched: true, match_score: 1, lists: ['OFAC SDN'] });
    expect(v.flag).toBe('block');
    expect(v.summary).toContain('possible match');
  });
  it('passes only on an explicit no that names the lists it searched', () => {
    const lists = ['OFAC SDN', 'UK Sanctions List'];
    expect(judge('Company sanctions', { matched: false, lists }).flag).toBe('ok');
    expect(judge('Officer sanctions', { matched: 'false', lists }).flag).toBe('ok');
    // No list named says nothing about which were searched.
    expect(judge('Company sanctions', { matched: false }).flag).toBe('unverified');
  });
  it('treats a high score with an empty result as a possible match', () => {
    // A real answer for Garantex Europe OU, which is on the OFAC SDN list.
    const v = judge('Company sanctions', { name: null, matched: null, match_score: 1 });
    expect(v.flag).toBe('block');
    expect(judge('Company sanctions', { matched: null, match_score: 0 }).flag).toBe('unverified');
  });
  it('never reads a silent answer as no match', () => {
    expect(judge('Company sanctions', { name: 'Coinbase' }).flag).toBe('unverified');
    expect(judge('Company sanctions', { matched: null }).flag).toBe('unverified');
  });
});

describe('adverse media', () => {
  const hit = { title: 'Coinbase sued by regulator', snippet: '', url: 'https://news.test/a' };

  it('flags a result that links this company to a risk term, and cites it', () => {
    const v = judge('Adverse', { results: [hit] });
    expect(v.flag).toBe('flag');
    expect(v.summary).toContain('https://news.test/a');
  });
  it('ignores a risk term about somebody else', () => {
    const v = judge('Adverse', { results: [{ title: 'Globex sued', snippet: 'fraud' }] });
    expect(v.flag).toBe('ok');
    expect(v.summary).toContain('only those results');
  });
  it('does not call an empty search clean', () => {
    expect(judge('Adverse', { results: [] }).flag).toBe('unverified');
    expect(judge('Adverse', { answer: 'Wikipedia returned no source pages.' }).flag).toBe(
      'unverified',
    );
  });
  it('does not read the search terms sent back as a finding', () => {
    const v = judge('Adverse', { answer: 'Coinbase Global lawsuit fraud investigation sanctions' });
    expect(v.flag).toBe('unverified');
    expect(v.summary).toContain('only repeated the search terms');
  });
  it('reads a written answer too', () => {
    const v = judge('Adverse', { answer: 'Treasury sanctioned Coinbase on Thursday.' });
    expect(v.flag).toBe('flag');
  });
});

describe('claim check and market figure', () => {
  it('reads the verdict without mistaking false for true', () => {
    expect(judge('Claim', { verdict: 'True', reasoning: 'x' }).flag).toBe('ok');
    expect(judge('Claim', { verdict: 'False' }).flag).toBe('flag');
    expect(judge('Claim', { verdict: 'Untrue' }).flag).toBe('flag');
    expect(judge('Claim', { verdict: 'Mostly True' }).flag).toBe('ok');
    expect(judge('Claim', { verdict: 'Mostly False' }).flag).toBe('flag');
    expect(judge('Claim', { verdict: 'Uncertain' }).flag).toBe('unverified');
  });
  it('refuses a figure for another ticker, and flags one belonging to another company', () => {
    expect(judge('Market', { market_cap_usd: 5e10, symbol: 'COIN' }).flag).toBe('ok');
    // A real answer: "ALFA" as a $218,897 token, given for Alfa Laval AB.
    expect(judge('Market', { asset: 'COIN', market_cap_usd: 218897 }).flag).toBe('unverified');
    // A real answer: $1.35T with no asset named, which turned out not to be this company.
    expect(judge('Market', { asset: null, market_cap_usd: 1.35e12 }).flag).toBe('unverified');
    expect(judge('Market', { market_cap_usd: 5, symbol: 'AAPL' }).flag).toBe('unverified');
    expect(judge('Market', { market_cap_usd: 5, symbol: 'COIN', name: 'Globex' }).flag).toBe(
      'flag',
    );
    expect(judge('Market', { symbol: 'COIN' }).flag).toBe('unverified');
  });
});

describe('asking for filings', () => {
  it('sends the required period, and searches without the legal form', () => {
    const c = checksFor(subject).find((x) => x.check === 'Regulatory filings');
    expect(c?.request.params).toEqual({ entity: 'Coinbase Global', period: 'the last 12 months' });
    expect(judge('Regulatory', { filing_count: 43, filings: ['A rule'] }).flag).toBe('ok');
    expect(judge('Regulatory', { entity: 'x' }).flag).toBe('unverified');
    expect(
      judge('Regulatory', { count: 204, description: "Documents matching 'Coinbase'" }).flag,
    ).toBe('ok');
    expect(judge('Regulatory', { count: 204, description: 'Something else' }).flag).toBe(
      'unverified',
    );
  });
});

describe('what a pack buys', () => {
  it('pays only for what was asked', () => {
    expect(checksFor({ name: 'Acme Corp' }).map((c) => c.check)).toEqual([
      'Registry record',
      'Company sanctions screen',
      'Regulatory filings',
      'Adverse media',
    ]);
    expect(checksFor(subject)).toHaveLength(7);
  });
});

describe('decisions', () => {
  it('stops on a block, reviews anything soft, and never calls a company clear', () => {
    const ok = { flag: 'ok', summary: 'a' } as const;
    expect(decidePack([ok, { flag: 'block', summary: 'b' }]).decision).toBe('STOP');
    expect(decidePack([ok, { flag: 'unverified', summary: 'b' }]).decision).toBe('REVIEW');
    expect(decidePack([ok, { flag: 'flag', summary: 'b' }]).decision).toBe('REVIEW');
    const none = decidePack([ok]);
    expect(none.decision).toBe('NO_HITS');
    expect(none.reasons[0]).toContain("isn't clearance");
  });
});

describe('input checks', () => {
  it('refuses bad input before anything is bought', () => {
    expect(subjectProblem(null)).not.toBeNull();
    expect(subjectProblem({ name: 'x' })).not.toBeNull();
    expect(subjectProblem({ name: 'Acme', jurisdiction: 'not a code' })).not.toBeNull();
    expect(subjectProblem({ name: 'Acme', officers: ['a', 'b', 'c'] })).not.toBeNull();
    expect(subjectProblem({ name: 'Acme', ticker: 'way too long ticker' })).not.toBeNull();
    expect(subjectProblem(subject)).toBeNull();
  });
});

describe('the pack page', () => {
  const cfg = {
    explorer: 'https://explorer.test',
    node: 'https://node.test',
    networkLabel: 'Test',
    boundary: 'b',
    usdcSymbol: 'U',
    network: 'n',
  } as unknown as DeskConfig;
  const pack: Pack = {
    id: 'p1',
    created_at: '2026-11-07T00:00:00.000Z',
    subject: { name: '<script>alert(1)</script>' },
    decision: 'REVIEW',
    reasons: ['Needs a look.'],
    findings: [
      {
        check: 'Registry record',
        intent: 'X',
        flag: 'ok',
        summary: 'Fine.',
        purchase: answered({ source: 'https://search.gleif.org/#/record/1' }),
      },
    ],
    paid_requests: 1,
    total_cost_usd: 0.01,
    network: 'n',
    network_label: 'Test',
    boundary: 'b',
    agent: '0xabc',
    memo_hash: '0x1',
    signature: '0x2',
  };

  it('escapes what the requester typed, cites sources and says what it is not', () => {
    const html = packPage(pack, cfg);
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('search.gleif.org');
    expect(html).toContain('not legal advice');
    expect(sourceOf(pack.findings[0]!.purchase)).toContain('gleif');
  });
});

describe('sanctions and designations, from the Hikvision runs', () => {
  it('reads a one-list screen as unchecked and a listed name at a high score as a hit', () => {
    expect(
      judge('Company sanctions', { matched: false, lists: ['OFAC SDN list (treasury.gov)'] }).flag,
    ).toBe('unverified');
    expect(
      judge('Company sanctions', {
        matched: false,
        matches: ['COINBASE GLOBAL, INC.'],
        match_score: 1,
        lists: ['OFAC SDN'],
      }).flag,
    ).toBe('block');
    expect(
      judge('Company sanctions', { matched: false, lists: ['OFAC SDN', 'UK Sanctions List'] }).flag,
    ).toBe('ok');
  });
  it('flags a national-security designation among the filings', () => {
    const v = judge('Regulatory filings', {
      filing_count: 5,
      filings: [
        'Federal Acquisition Regulation: Overhaul Parts 1, 2, 4',
        'Notice of Availability of Designation of Chinese Military Companies',
      ],
    });
    expect(v.flag).toBe('flag');
    expect(v.summary).toContain('Designation of Chinese Military Companies');
  });
});
