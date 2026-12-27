// End-to-end demo on the Stellar TESTNET (free, valueless XLM).
//
//   npm run demo
//
// What it does, for real, against horizon-testnet.stellar.org:
//   1. Creates 3 member accounts + 1 pot account, funded by Friendbot.
//   2. Round 1: every member contributes 10 testnet XLM to the pot,
//      each payment anchored with a MEMO_HASH receipt.
//   3. Every contribution is independently re-verified through Horizon.
//   4. The pot pays the full 30 XLM to the round-1 winner.
//   5. Prints all transaction hashes + explorer links and writes
//      demo-output.json (public keys + hashes only, never secrets).

import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { ArisanCircle, verifyReceiptChain, stroopsToXlm } from "./arisan.js";
import {
  createFundedAccount,
  sendPayment,
  verifyPayment,
  getXlmBalance,
  explorerTxUrl,
  explorerAccountUrl,
} from "./stellar.js";

const CONTRIBUTION_XLM = 10;
const MEMBER_NAMES = ["Sari (Banyuwangi)", "Budi (Surabaya)", "Rina (Jakarta)"];

async function main() {
  console.log("ArisanOrbit demo — Stellar testnet (free XLM, no real funds)\n");

  console.log("1) Creating + funding accounts via Friendbot…");
  const memberKeypairs = [];
  for (const name of MEMBER_NAMES) {
    const kp = await createFundedAccount();
    memberKeypairs.push(kp);
    console.log(`   ${name}: ${kp.publicKey()}  (${await getXlmBalance(kp.publicKey())} XLM)`);
  }
  const pot = await createFundedAccount();
  console.log(`   Pot account: ${pot.publicKey()}`);
  console.log(`   ${explorerAccountUrl(pot.publicKey())}\n`);

  const circle = new ArisanCircle({
    name: "Arisan Orbit RT 05",
    members: memberKeypairs.map((kp) => kp.publicKey()),
    contributionXlm: CONTRIBUTION_XLM,
    lateFeeBps: 100, // 1% late fee, enforced by the core logic
  });

  console.log(`2) Round 1 — each member contributes ${CONTRIBUTION_XLM} XLM to the pot…`);
  const contributionTxs = [];
  for (let i = 0; i < memberKeypairs.length; i++) {
    const kp = memberKeypairs[i];
    const stroops = circle.amountDueStroops(kp.publicKey());
    // Anchor the contribution intent on-chain: MEMO_HASH of
    // circle|round|member, so the payment is self-describing to any auditor.
    const memoHash = createHash("sha256")
      .update(`${circle.name}|round-${circle.round}|${kp.publicKey()}`)
      .digest();
    const txHash = await sendPayment({ fromKeypair: kp, to: pot.publicKey(), stroops, memoHash });
    const check = await verifyPayment({
      txHash,
      from: kp.publicKey(),
      to: pot.publicKey(),
      stroops,
    });
    if (!check.ok) throw new Error(`Verification failed for ${MEMBER_NAMES[i]}: ${check.reason}`);
    circle.recordContribution(kp.publicKey(), { stroops, txHash });
    contributionTxs.push(txHash);
    console.log(`   ${MEMBER_NAMES[i]} paid — tx ${txHash}`);
    console.log(`     ${explorerTxUrl(txHash)} (verified via Horizon, ledger ${check.ledger})`);
  }

  console.log("\n3) Closing round 1 and paying the winner…");
  const payout = circle.closeRound();
  const winnerName = MEMBER_NAMES[circle.members.indexOf(payout.to)];
  console.log(
    `   Winner: ${winnerName} receives ${stroopsToXlm(payout.stroops)} XLM (the full pot)`
  );
  const payoutTx = await sendPayment({
    fromKeypair: pot,
    to: payout.to,
    stroops: payout.stroops,
  });
  const payoutCheck = await verifyPayment({
    txHash: payoutTx,
    from: pot.publicKey(),
    to: payout.to,
    stroops: payout.stroops,
  });
  if (!payoutCheck.ok) throw new Error(`Payout verification failed: ${payoutCheck.reason}`);
  circle.recordPayout({ to: payout.to, stroops: payout.stroops, txHash: payoutTx });
  console.log(`   Payout tx ${payoutTx}`);
  console.log(`     ${explorerTxUrl(payoutTx)} (verified via Horizon, ledger ${payoutCheck.ledger})`);

  console.log("\n4) Audit checks…");
  console.log(`   Receipt hash chain valid: ${verifyReceiptChain(circle.receipts)}`);
  console.log(`   Winner balance now: ${await getXlmBalance(payout.to)} XLM`);
  console.log(`   Next round winner: ${MEMBER_NAMES[circle.members.indexOf(circle.winnerForRound())]}`);

  const output = {
    network: "stellar-testnet",
    circle: circle.toJSON(),
    memberNames: MEMBER_NAMES,
    potAccount: pot.publicKey(),
    contributionTxs,
    payoutTx,
    explorer: {
      pot: explorerAccountUrl(pot.publicKey()),
      contributions: contributionTxs.map(explorerTxUrl),
      payout: explorerTxUrl(payoutTx),
    },
    ranAt: new Date().toISOString(),
  };
  writeFileSync(new URL("../demo-output.json", import.meta.url), JSON.stringify(output, null, 2));
  console.log("\nWrote demo-output.json — run `npm start` to view the dashboard.");
}

main().catch((err) => {
  console.error("\nDemo failed:", err.message);
  process.exit(1);
});
