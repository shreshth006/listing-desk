# Allocation Agent: submission kit (Apps & Agents, mission 12 Mining and Power)

**Demo film (2:01, all products, real receipts):** https://youtu.be/HeNDF5LbJs4

Live: https://telegraph-topaz.vercel.app/allocator
Try it: https://telegraph-topaz.vercel.app/allocator/new
Agent wallet (Ethereum Sepolia): `0x9B3c9555c28CA6cc1D07085d5fE81D9d229f0975`, shared with the Listing Desk
Code: `src/allocator/`, `scripts/allocator-run.ts`, `allocator/sites/`

## Short public summary

Every megawatt at a mining site is a live choice: hash, lease to AI compute, or switch off. For a
site, this agent buys hashprice at a pinned block, the BTC price and the day-ahead power price at the
site's node through Telegraph, then signs a call with a receipt behind every number. If an input can't
be verified it holds and says why. It costs about $0.04 a call in Sepolia test USDC.

## How the call is made

- Revenue per MWh = hashprice in USD per PH/s per day ÷ (0.024 × fleet J/TH), since 1 PH/s at E J/TH
  draws E kW.
- Hashing margin = revenue − power − other costs. Lease margin = lease value − power − other costs.
- **LEASE** if leasing beats hashing and makes money. **HASH** if hashing makes money. **CURTAIL**
  otherwise. **HOLD** if any input is unverified.

The hashprice in USD is worked out from the sats figure and the BTC price the agent bought. Power is
read only when it's in US dollars for the asked node.

## Commercial summary

**Problem.** The hash-or-lease decision is made in spreadsheets and phone calls and reviewed monthly.
It is hard to audit afterwards, which matters most when the call turns out wrong.

**Buyer.** Mining and AI compute operators; the mission names American Bitcoin, Hut 8 and CleanSpark as
examples. We have no contact with them, and no operator has used this.

**Cost.** About $0.04 per call on testnet, or under $30 a month for one site called hourly at that
price. This is our estimate. Pricing would be per site per month.

## Mission acceptance: how a reviewer checks it

| Step | How |
|---|---|
| Run it | `/allocator/new`: enter any node, size and efficiency. The agent's test key is set on the server. If the hourly limit is reached, use the CLI. |
| Check it | Recompute revenue per MWh from the inputs on the page using the formula above. |
| Inspect it | Each spend panel row links its settlement tx, receipt and signal. Raw JSON is on the page. |
| Break it | Enter node `nope nope`: HTTP 400 with `charged: false`. Enter a node nobody can price: the run returns HOLD with the reason. |
| Reproduce it | `npx tsx scripts/allocator-run.ts allocator/sites/sp15-25mw.json`, with a key as in the Listing Desk kit. |

## Known limitations, stated plainly

- **A web run can stall after it has finished.** In a measured batch on the evening of 2026-11-07, 2 to 3 of every 7 production runs across all three apps finished normally and sent their status, but the body then arrived over a minute late or never (the caller gave up at 240 s). The run itself isn't what's slow: the status arrives at the usual 25 to 50 s. Response size and the run logic were ruled out, and one attempted fix didn't help, so the cause is still unknown. The paid checks still settle on chain either way. If it happens, run it again or use the CLI, which isn't affected.
- **Web runs sometimes end in HOLD.** Some routed requests never reply. After a fix on 2026-11-07 that asks a second miner when a request goes quiet, 7 of 8 production runs made a real call and 1 held; before it, 1 of 6 did. HOLD is the intended result when an input can't be verified. The fallback can buy an extra answer, so a run can cost a little more.
- A web run cancels requests still pending when time runs out, and a signed payment can still settle after that. One run on 2026-11-06 showed $0.01 while six payments left the wallet. The panel now warns when this happens, so reconcile against the wallet's history for an exact total. The calls on the board had no such requests.

- **Nothing switches real hardware.** It produces a call, not a control signal. The bundled sites are
  samples, and the lease value is the operator's own figure, not bought.
- **CAISO only.** That is what the intent's scored field covers. Other markets return HOLD.
- **It relies on our own miner for power prices.** In the first runs the router sent the power request
  to German and UK feeds that returned no CAISO figure, and our miner was the first second opinion
  to answer correctly. Those rows are labelled related party and aren't independent demand.
- The hourly call in the mission's example isn't running. Calls are made by hand, or on a schedule if one is switched on (`scripts/allocator-cycle.sh`).
- It doesn't use forward power curves or AI lease comparables: we found no Intent for them it could buy.

## Evidence to attach

| Item | Where |
|---|---|
| Signed calls, spend panels | `/allocator` |
| Settlement hashes | `jq -r '.findings[].purchase.receipt.tx_hash // empty' allocator/runs/*.json` |
| Tests of the decision rule and what it refuses | `tests/unit/allocator.test.ts` |

## Video

Recorded, 3 min 10 s, not yet published: `ops/state/videos/allocation-agent.mp4`. Script:
`docs/season2/video/allocation-agent.json`. It uses a synthetic voice; replace it with your own if you prefer.


## Before submitting

- [ ] Submit through the H2 website. Disclose related teams and wallets.
- [ ] Add teammate Manan Chaudhary (GitHub Manan0708) in the submission form's teammate field.
