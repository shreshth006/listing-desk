# PREFLIGHT apps on Telegraph

Three agents that buy ranked intelligence through [Telegraph](https://telegraphprotocol.com) before they act. Every answer they use comes with a receipt, and every run is signed by the agent.

Telegraph Hackathon Season II, Apps & Agents track.

**Film (2:01):** https://youtu.be/HeNDF5LbJs4 · **Live:** https://telegraph-topaz.vercel.app

| App | Mission | What it decides | Live runs |
|---|---|---|---|
| **Counterparty Check** | 03 Institutional Markets, 04 Legal | Vets a company before a deal: STOP / REVIEW / PROCEED | [/diligence](https://telegraph-topaz.vercel.app/diligence) |
| **Listing Desk** | 01 Exchange | Checks a token before it is listed: LIST / REVIEW / REJECT | [/desk](https://telegraph-topaz.vercel.app/desk) |
| **Allocation Agent** | 12 Mining and Power | Decides whether a bitcoin mining site hashes or sells its power, each hour | [/allocator](https://telegraph-topaz.vercel.app/allocator) |

Each app's submission kit, with the commercial summary, the acceptance steps and its limits, is in `docs/season2/`.

## Run it

```sh
npm install
npm test                       # 50 unit tests, no network
export DESK_AGENT_KEY=0x...    # agent wallet; or put it in ~/.listing-desk-key
npm run allocator:run          # sample sites in allocator/sites/
npm run desk:review -- desk/applications/<file>.json
npm run diligence:run -- <subject>.json
```

- **Network:** Ethereum Sepolia testnet. Payments are test USDC from Telegraph escrow (`desk/config.sepolia.json`).
- **Moving to mainnet:** chain, token, node and price caps are configuration. Point `DESK_CONFIG` at `desk/config.mainnet.example.json` with real values.
- **Spending limits:** a per-call cap and a per-run budget, both in the config.
- **Records:** every past run is kept as found in `allocator/runs`, `desk/runs` and `diligence/runs`, including the ones that went wrong. Each holds the requests, the receipts, the decision and the agent's signature. Check a signature with:

  ```sh
  cast wallet verify --address <agent> <memo_hash> <signature>
  ```

## Limits, stated plainly

- Testnet only. Test USDC has no monetary value.
- Our own miner, PREFLIGHT (20260828), competes for these asks like any other provider. Wherever it answers, the answer is labelled **related party**.
- Between about 23:45 UTC on 30 Nov and 09:18 UTC on 1 Dec, this wallet's escrow was empty on the current Diamond (`0x72a70e94…aa08b`): a top-up had gone to the retired Diamond by mistake. Runs in that window hold with nothing bought, and they are kept in the records. Paid runs resumed at 09:18 UTC after a deposit to the current Diamond (tx 0x45ccaf75…8564).

## Related

- Supplier Mind (two Minds on hellominds): https://github.com/shreshth006/supplier-mind
- nat-telegraph (NVIDIA NeMo tools and the price-per-correct-answer benchmark): https://github.com/shreshth006/nat-telegraph
- PREFLIGHT miner config: https://github.com/shreshth006/preflight-miner-config
