# AGENTS.md — ArisanOrbit

Judges: clone, then run exactly this (Node.js 18+, no secrets, no real funds — Stellar testnet only):

```bash
npm install
npm test        # 7 unit tests, offline
npm run demo    # full arisan round on Stellar testnet (Friendbot-funded)
npm start       # dashboard at http://localhost:3000
```

- `src/arisan.js` — core rotating-savings logic (pure, tested).
- `src/stellar.js` — Friendbot funding, MEMO_HASH-anchored payments, Horizon verification.
- `demo-output.json` — record of a real testnet run (2026-12-24) with transaction hashes; `npm run demo` regenerates it with fresh accounts.
- Optional env: `HORIZON_URL`, `NETWORK_PASSPHRASE`, `FRIENDBOT_URL`, `PORT` (defaults: testnet).
