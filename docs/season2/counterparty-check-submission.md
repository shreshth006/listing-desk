# Counterparty Check: submission kit (Apps & Agents, missions 04 Legal and 03 Institutional Markets)

**Demo film (2:01, all products, real receipts):** https://youtu.be/HeNDF5LbJs4

Live: https://telegraph-topaz.vercel.app/diligence
Try it: https://telegraph-topaz.vercel.app/diligence/new
Agent wallet (Ethereum Sepolia): `0x9B3c9555c28CA6cc1D07085d5fE81D9d229f0975`
Code: `src/diligence/`, `scripts/diligence-run.ts`, `diligence/subjects/`, `tests/unit/diligence.test.ts`

It follows two briefs from the mission pages: Legal's "overnight diligence pack" and Institutional
Markets' "pre-trade diligence between strangers". One app can cover several missions, but it counts as one app.

## Short public summary

Counterparty Check turns a company name into a signed diligence pack in under a minute. It buys each fact
through Telegraph: the registry record, sanctions screens, regulatory filings and adverse media, plus a
claim check and a market figure when asked. Every fact shows its source, retrieval time, price and
settlement receipt. A possible sanctions match stops the pack, and anything unclear goes to a person. It
runs on Ethereum Sepolia test USDC.

## Commercial summary

**Problem.** Client onboarding and counterparty checks are billed by the hour and delivered in days, and
it's hard to show afterwards where each fact came from and when.

**Buyer.** Onboarding teams at law firms and counterparty risk teams at institutional desks. **No firm has
used this yet**, and we have no contact with the buyers named on the mission pages.

**Cost.** Network fees were $0.06 to $0.11 per pack on testnet across the three sample packs. Pricing would
be a per-pack fee on top of pass-through cost. These are our estimates, not customer quotes. We don't have
real figures for what firms charge, so we make no comparison.

**Why it holds up.** The pack is evidence a person can check, not a verdict to trust. As miners improve,
packs improve with no vendor contracts to renegotiate.

## Mission acceptance: how a reviewer checks it

| Step | How |
|---|---|
| Run it | Open `/diligence/new`, keep the prefilled example or enter any company, and submit. If the hourly limit is reached, use the CLI below. |
| Check it | The pack shows NO HITS, REVIEW or STOP, why, and each fact. |
| Inspect it | Each fact links its source and settlement tx. The invoice lists every request, including unused answers. Raw JSON is on the page. |
| Break it | Send a one-letter name: HTTP 400 with `charged: false`, nothing bought. Enter a company that doesn't exist: the registry check says so and the pack says REVIEW. |
| Known bad case | `Garantex Europe OU`, on the public OFAC SDN list, should come back STOP. The stored sample did. A web run has less time and may end in REVIEW if miners return empty fields, which also sends it to a person. |
| Reproduce it | Follow the steps below. |

### Run it yourself

Prerequisites: Node 22 or later, and a Sepolia wallet holding test USDC (`0xcc19…Ae17`, public mint).

```bash
npm install
echo 0xYOUR_TEST_KEY > ~/.listing-desk-key && chmod 600 ~/.listing-desk-key
npx tsx scripts/diligence-run.ts diligence/subjects/garantex.json
```

Expected: one line per check with miner and tx, then the decision and the cost line. The pack is written
to `diligence/runs/`.

Limits: $0.05 per request and $3.00 per pack, both enforced before payment and set in
`desk/config.sepolia.json`. The page allows 12 live runs per server instance per hour, shared with the
other apps. On a real network it also needs `DESK_RUN_TOKEN`.

Troubleshooting: a paid request takes 15 to 40 seconds. A web run has about 48 seconds of paid-request
time, so a slow check may show unverified. The CLI allows longer. A sanctions screen may buy up to six
answers, because miners often return empty fields.

### Known limitations

- **It's screening, not legal advice,** and a person has to review it. A clean result covers only the
  sources shown.
- **`ok` means an answer passed the rules, not that it's correct.** One miner valued Coinbase at $1.35
  trillion with no asset named. The check now refuses a figure that doesn't say what it measures, but a
  wrong figure that names the right asset would still pass.
- **Sanctions matches are by name,** so a match can be a different party, which is why the pack says a
  person has to confirm it. Which lists are checked depends on the miner that answers.
- **Registry coverage is partial.** Our own miner reads GLEIF, which has no record of Garantex Europe OU, for example.
- **Filings are a count of mentions,** mostly from the US Federal Register, and not a finding against anyone.
- **Adverse media is a keyword match** over a few search results. It misses things and flags stories that
  aren't really about the company. There is no litigation search yet.
- **Claim checks often come back Unverified,** even for true claims like Nasdaq listings. The pack then says REVIEW.
- **NO HITS doesn't mean clean.** HSBC and JPMorgan both came back NO HITS on 2026-11-07, and both have public enforcement histories, because the adverse media check only reads a few search results. It's labelled NO HITS rather than clear for that reason.
- A web run stops waiting when time runs out, and a signed payment can still settle after that. The panel
  warns when it happens.
- A web run isn't stored; save the raw pack from the page. Packs on the board come from the CLI.
- **A web run can stall after it has finished.** In a measured batch on the evening of 2026-11-07, 2 to 3 of every 7 production runs across all three apps finished normally and sent their status, but the body then arrived over a minute late or never (the caller gave up at 240 s). The run itself isn't what's slow: the status arrives at the usual 25 to 50 s. Response size and the run logic were ruled out, and one attempted fix didn't help, so the cause is still unknown. The paid checks still settle on chain either way. If it happens, run it again or use the CLI, which isn't affected.
- Our own miner answers some checks, and the page labels it related party.

## Mainnet readiness

Chain id, USDC address, node, explorer and spend caps are all in config, shared with the Listing Desk.
**This has not been run on mainnet.** The boundary line is on every page.

## Video

Recorded, not yet published: `ops/state/videos/counterparty-check.mp4`. Script:
`docs/season2/video/counterparty-check.json`. It uses a synthetic voice; replace it with your own if you prefer.

## Before submitting

- [ ] Run fresh packs near the deadline.
- [ ] Publish the video.
- [ ] Say in the entry which missions it covers: Legal and Institutional Markets.
- [ ] Submit through the H2 website. Disclose related teams and wallets.
- [ ] Add teammate Manan Chaudhary (GitHub Manan0708) in the submission form's teammate field.
