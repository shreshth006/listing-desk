# Listing Desk

Checks a token before an exchange lists it. The desk buys each fact through [Telegraph](https://telegraphprotocol.com), pays per request, and cites the receipt behind every finding in a signed memo: **LIST / REVIEW / REJECT**. If an answer verifies nothing it buys a second opinion instead of guessing, and a check that stays unverified sends the token to human review.

Telegraph Hackathon Season II, Apps & Agents track, mission 01 Exchange.

**Live memos:** https://telegraph-topaz.vercel.app/desk · **Try it:** https://telegraph-topaz.vercel.app/desk/new · **Film (2:01):** https://youtu.be/HeNDF5LbJs4

This repository was split out of [preflight-apps](https://github.com/shreshth006/preflight-apps) on 8 Dec 2026 so the app has a home of its own. The commit history before that date is the shared history of that repository.

## Run it

```sh
npm install
npm test                       # 9 unit tests, no network
export DESK_AGENT_KEY=0x...    # agent wallet; or put it in ~/.listing-desk-key
npm run desk:review -- desk/applications/crv.json
```

- **Network:** Ethereum Sepolia testnet. Payments are test USDC from Telegraph escrow (`desk/config.sepolia.json`).
- **Moving to mainnet:** chain, token, node and price caps are configuration. Point `DESK_CONFIG` at `desk/config.mainnet.example.json` with real values.
- **Spending limits:** a per-call cap and a per-run budget, both in the config.
- **Records:** every past memo is kept as found in `desk/runs` (and `desk/archive`), including the ones that went wrong. Each holds the requests, the receipts, the decision and the agent's signature. Check a signature with:

  ```sh
  cast wallet verify --address <agent> <memo_hash> <signature>
  ```

## Layout

- `src/desk/`: the review plan, the buying and escrow code, the decision rules and the page.
- `src/chain/`: on-chain reads used to cross-check answers.
- `scripts/desk-review.ts`: the command-line entry.
- `desk/applications/`: sample listing applications. `desk/runs/`: signed memos.
- `docs/season2/listing-desk-submission.md`: commercial summary, acceptance steps and limits.

## Limits, stated plainly

- Testnet only (Ethereum Sepolia). Test USDC has no monetary value.
- Our own miner, PREFLIGHT (20260828), competes for these asks like any other provider. Wherever it answers, the answer is labelled **related party**.
