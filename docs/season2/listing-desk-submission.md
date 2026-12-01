# Autonomous Listing Desk: submission kit (Apps & Agents, mission 01 Exchange)

**Demo film (2:01, all products, real receipts):** https://youtu.be/HeNDF5LbJs4

Live: https://telegraph-topaz.vercel.app/desk
Try it: https://telegraph-topaz.vercel.app/desk/new
Agent wallet (Ethereum Sepolia): `0x9B3c9555c28CA6cc1D07085d5fE81D9d229f0975`
Code: `src/desk/`, `scripts/desk-review.ts`, `desk/config.*.json`

Rules last read 2026-11-06. Apps are scored on technical quality and mainnet readiness (35, minimum
24), commercial viability (25), independent adoption (10), network integration (5), reproducibility
(5) and organic growth (20). The deadline is December 1, 23:59 UTC.

## Short public summary

The Listing Desk turns a token listing application into a signed risk memo in about a minute. It
buys each check through Telegraph, pays per request with x402, and cites the receipt behind every
finding. If an answer verifies nothing, it buys a second opinion instead of guessing, and a check
that stays unverified sends the token to human review. It runs on Ethereum Sepolia test USDC.

## Commercial summary

**Problem.** A listing review takes an analyst team days to weeks and leans on whichever vendors the
desk licenses. The memo rarely shows what each conclusion cost or where it came from.

**Buyer.** Listing and risk teams at spot venues. No exchange has used this yet. The mission names
Kraken, Gate.io and Binance as example buyers, and we have no contact with them.

**Cost.** Network fees were $0.07 to $0.09 per memo on testnet across the first 8 memos, against analyst time. Pricing
would be a per-memo fee or a desk subscription on top of pass-through cost. These are our estimates,
not customer quotes.

**Why it holds up.** The desk owns the review logic: which checks to buy, the decision rules and the
second-opinion policy. As miners improve, memos improve with no vendor contracts to renegotiate.

## Mission acceptance: how a reviewer checks it

| Step | How |
|---|---|
| Run it | Open `/desk/new`, keep the prefilled Lido example or enter any ERC-20, and submit. 11 of 11 production runs returned a memo on 2026-11-07 after a fix, and 3 of 3 after a later change, in 35 to 48 seconds. If the hourly limit is reached, use the CLI below. |
| Check it | The memo shows APPROVE, REVIEW or REJECT, why, and each finding. |
| Inspect it | Each spend panel row links its settlement tx, receipt and signal. Raw JSON is on the page. |
| Break it | Enter contract `0xdead`: HTTP 400 with `charged: false`, nothing bought. Enter a real address that isn't a token: checks come back unverified and the memo says REVIEW. |
| Reproduce it | Follow the steps below. |

### Run it yourself

Prerequisites: Node 22 or later, and a Sepolia wallet holding test USDC (`0xcc19…Ae17`, public mint).

```bash
npm install
echo 0xYOUR_TEST_KEY > ~/.listing-desk-key && chmod 600 ~/.listing-desk-key
npx tsx scripts/desk-review.ts desk/applications/uni.json
```

Expected: one line per check with miner, cost and tx, then the decision and the cost line. The memo
is written to `desk/runs/`.

Limits: $0.05 per request and $3.00 per review, both enforced before payment and set in
`desk/config.sepolia.json`. The page allows 12 live runs per server instance per hour. On a real
network it also needs `DESK_RUN_TOKEN`.

Troubleshooting: a paid request takes 15 to 40 seconds. A `TOKEN_TOTAL_SUPPLY` request sometimes never replies, and in 5 of those 8 runs a request timed out, most often this one. That check then shows unverified, and the memo still arrives. A web run has about 48 seconds of paid-request time, so a check may
show unverified when time runs out; the CLI allows longer.

### Known limitations

- Answer quality depends on who the network routes to. Paid answers are often off-topic, which is why
  most memos end in REVIEW. That is the desk working, not a clean bill of health.
- A web run isn't stored; save the raw memo from the page. Memos on the board come from the CLI.
- Its treasury check reads native ETH balances, not token balances.
- **A web run can stall after it has finished.** In a measured batch on the evening of 2026-11-07, 2 to 3 of every 7 production runs across all three apps finished normally and sent their status, but the body then arrived over a minute late or never (the caller gave up at 240 s). The run itself isn't what's slow: the status arrives at the usual 25 to 50 s. Response size and the run logic were ruled out, and one attempted fix didn't help, so the cause is still unknown. The paid checks still settle on chain either way. If it happens, run it again or use the CLI, which isn't affected.
- `ok` means an answer passed the desk's rules, not that it's correct. The holder check only applies a 500-holder floor: for CRV, one miner reported 108,592 holders and another 2,850,000, and both passed.
- A web run stops waiting for requests still pending when time runs out, and a signed payment can still settle after that. We saw this on 2026-11-06, when one allocator run showed $0.01 and six payments left the wallet. The panel now marks those requests and warns that spend may be higher, so reconcile against the wallet's history for an exact total. The memos on the board had no such requests.

## Mainnet readiness

Chain id, USDC address, node, explorer and spend caps are all in config.
`desk/config.mainnet.example.json` is the mainnet version; no code changes. **This has not been run
on mainnet.** The boundary line is on every page.

## Evidence to attach

| Item | Where |
|---|---|
| First settled paid request | Sepolia tx `0x30e27ab0271add3d94608e08bd24b219da23e6eaf3d9c24ca45cb2102b08d537` (2026-11-04) |
| Memos with spend panels | `/desk` |
| All settlement hashes | `jq -r '.findings[].purchase.receipt.tx_hash // empty' desk/runs/*.json` |
| Signature check | EIP-191 over keccak256 of the memo's canonical JSON |

## Video

Being re-recorded after the fix: `ops/state/videos/listing-desk.mp4`. Script: `docs/season2/video/listing-desk.json`. Rebuild it with `scripts/record-demo.mjs`. It uses a
synthetic voice; replace it with your own if you prefer.

## Before submitting

- [x] Set `DESK_AGENT_KEY` in Vercel.
- [ ] Run fresh memos near the deadline, using the `website` field the applications now have.
- [ ] Re-record the video.
- [x] Fix the `/desk/new` timeouts.
- [ ] Submit through the H2 website. Disclose related teams and wallets.
- [ ] Add teammate Manan Chaudhary (GitHub Manan0708) in the submission form's teammate field.
