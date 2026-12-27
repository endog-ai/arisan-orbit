# 🪐 ArisanOrbit — Rotating Savings Circles on Stellar

**ArisanOrbit brings the *arisan* — Indonesia's beloved rotating savings circle — onto Stellar, so the shared pot is transparent and every payment is verifiable on-chain instead of living in a notebook and a pile of bank-transfer screenshots.**

Built for **Stellar Hacks: Full Orbit** (the 2026 year-in-review hackathon).

## The problem

Across Indonesia (and much of Southeast Asia, Africa, and Latin America — *arisan*, *hui*, *tontine*, *susu*, *chama*), millions of people save through rotating savings circles: every round, each member contributes a fixed amount, and one member takes the whole pot, rotating until everyone has received it once.

It works because of trust — and it breaks because of trust. The organizer holds the cash, records payments in a notebook or spreadsheet, and disputes are common: *"I already paid."* *"The pot was short this month."* *"Why did she get her turn before me?"* There is no shared, tamper-proof record, and the organizer is a single point of failure.

## What ArisanOrbit does

- **A transparent pot on Stellar.** Contributions and payouts are real Stellar payments to/from a dedicated pot account. Anyone can audit the full history on a block explorer.
- **Self-describing payments.** Each contribution carries a `MEMO_HASH` anchoring `circle | round | member`, so a payment explains itself to any auditor.
- **Independent verification.** Every contribution is re-verified through Horizon (sender, recipient, exact amount, success) before it counts. Wrong amount, double-pay, or a non-member payment is rejected by the core logic.
- **Enforced rotation & rules.** Fixed rotation order (everyone wins exactly once), a round cannot close until everyone has paid, and an optional late fee (basis points) flows into the pot.
- **Tamper-evident receipts.** Every contribution and payout is appended to a SHA-256 hash-chained receipt log anchored to its Stellar transaction hash. Editing history breaks the chain — `verifyReceiptChain()` proves it.
- **A simple dashboard** showing the circle, members, and live testnet transactions with explorer links.

## Who it is for

Neighborhood, family, office, and community savings groups — starting with Indonesian *arisan* groups, who already understand the model perfectly and only need the trust layer fixed. Stellar fits: near-zero fees, ~5-second finality, and stablecoins (USDC) available when a group wants dollar-denominated pots.

## How to run

Requirements: Node.js 18+ (tested on Node 24). No API keys, no secrets, no real funds — the demo runs entirely on the **Stellar testnet** with free Friendbot XLM.

```bash
npm install
npm test        # 7 unit tests for the circle logic (offline)
npm run demo    # full round on Stellar testnet: fund → contribute → verify → payout
npm start       # dashboard at http://localhost:3000
```

`npm run demo` creates three member accounts and a pot account, funds them via Friendbot, collects a 10 XLM contribution from each member, verifies every payment through Horizon, pays the 30 XLM pot to the round-1 winner, checks the receipt hash chain, and writes `demo-output.json` (public keys and transaction hashes only — never secrets).

Optional environment variables (defaults are testnet): `HORIZON_URL`, `NETWORK_PASSPHRASE`, `FRIENDBOT_URL`, `PORT`.

## Proof it runs on Stellar (testnet)

A real demo run on 2026-12-24 produced these verifiable transactions
(full record in [`demo-output.json`](demo-output.json)):

| Event | Transaction |
| --- | --- |
| Pot account | [`GC6UZWOW…Q2VR7`](https://stellar.expert/explorer/testnet/account/GC6UZWOWL6NE7VN62BFEHH5KYXGEJCV2Q2LMZDZ67SF6ITKAME7Q2VR7) |
| Contribution — Sari (Banyuwangi), 10 XLM | [`24d441b7…0cff4`](https://stellar.expert/explorer/testnet/tx/24d441b7a3c8171ed3368a1e5ecc36666c8bc4a5253750d62b186525daf0cff4) |
| Contribution — Budi (Surabaya), 10 XLM | [`d6f38612…e261`](https://stellar.expert/explorer/testnet/tx/d6f38612b77e1a1a02e7107b14a801dbdeb1cb7b5e28310edaf4f616a2bfe261) |
| Contribution — Rina (Jakarta), 10 XLM | [`28a0f8f0…85b1`](https://stellar.expert/explorer/testnet/tx/28a0f8f051f7ed2a57d3f4caceaf5d90ca39ebc662e92b93ca8ea45a6e8785b1) |
| **Payout — winner receives the full 30 XLM pot** | [`1bedfa65…27e`](https://stellar.expert/explorer/testnet/tx/1bedfa65fa679b5e7c07d59dadf273652949b276966aa79a8e6bef3d4afd327e) |

Re-running `npm run demo` creates fresh accounts and a fresh round every time.

## Architecture

```
src/arisan.js   Core circle logic — pure, dependency-free, unit-tested.
                Rotation, amounts (stroops), late fees, hash-chained receipts.
src/stellar.js  Stellar integration — Friendbot funding, payments with
                MEMO_HASH anchors, Horizon verification of payments.
src/demo.js     End-to-end testnet demo (one full round, real transactions).
src/server.js   Zero-dependency dashboard server.
public/         Dashboard UI (reads demo-output.json).
test/           Node test-runner unit tests (7 tests, all passing).
```

Design choices worth noting:

- **Money is integer stroops everywhere** — no floating-point amounts ever touch a payment.
- **The core logic never trusts the caller**: a contribution only counts with a transaction hash, the exact amount due, from a member who hasn't paid yet.
- **Verification is independent**: `verifyPayment()` asks Horizon, not local state, whether the money actually moved.

## Honest status / roadmap

What works today: the full contribution → verification → payout round on testnet, the rule engine, the receipt chain, tests, and the dashboard.

What is **not** built yet (next steps, in order):

1. **Soroban escrow contract** so the pot is held by a contract with multi-sig / threshold release instead of a single pot account key.
2. **Wallet connect** (Freighter/Varial, MetaMask) so members pay from their own wallets instead of demo keypairs.
3. **USDC pots** and IDR on/off-ramp guidance for Indonesian groups.
4. Reminders (WhatsApp/Telegram), bidding-order arisan variants, and missed-payment handling.

## License

MIT
