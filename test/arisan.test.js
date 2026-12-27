import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ArisanCircle,
  verifyReceiptChain,
  xlmToStroops,
  stroopsToAmountString,
} from "../src/arisan.js";

// Deterministic, valid-format public keys for offline tests.
const A = "G" + "A".repeat(55);
const B = "G" + "B".repeat(55);
const C = "G" + "C".repeat(55);

function makeCircle(overrides = {}) {
  return new ArisanCircle({
    name: "Test Circle",
    members: [A, B, C],
    contributionXlm: 10,
    lateFeeBps: 100,
    ...overrides,
  });
}

function payAll(circle, round) {
  for (const m of circle.members) {
    circle.recordContribution(m, {
      stroops: circle.amountDueStroops(m),
      txHash: `tx-r${round}-${m[1]}`,
    });
  }
}

test("amount conversions are exact", () => {
  assert.equal(xlmToStroops(10), 100_000_000);
  assert.equal(xlmToStroops(0.0000001), 1);
  assert.equal(stroopsToAmountString(100_000_000), "10.0000000");
  assert.equal(stroopsToAmountString(1), "0.0000001");
  assert.throws(() => xlmToStroops(0));
  assert.throws(() => xlmToStroops(-5));
});

test("circle validation rejects bad input", () => {
  assert.throws(() => makeCircle({ members: [A] }), /2\.\.50/);
  assert.throws(() => makeCircle({ members: [A, A] }), /unique/);
  assert.throws(() => makeCircle({ members: [A, "not-a-key"] }), /Invalid Stellar/);
  assert.throws(() => makeCircle({ contributionXlm: 0 }));
});

test("rotation pays each member exactly once, in order", () => {
  const circle = makeCircle();
  const winners = [];
  for (let round = 1; round <= 3; round++) {
    payAll(circle, round);
    const payout = circle.closeRound();
    assert.equal(payout.stroops, 300_000_000); // 3 × 10 XLM pot
    winners.push(payout.to);
  }
  assert.deepEqual(winners, [A, B, C]);
  assert.equal(circle.isComplete, true);
  assert.throws(() => circle.closeRound(), /complete/);
});

test("double payment and wrong amount are rejected", () => {
  const circle = makeCircle();
  circle.recordContribution(A, { stroops: 100_000_000, txHash: "tx1" });
  assert.throws(
    () => circle.recordContribution(A, { stroops: 100_000_000, txHash: "tx2" }),
    /already paid/
  );
  assert.throws(
    () => circle.recordContribution(B, { stroops: 99_000_000, txHash: "tx3" }),
    /Wrong amount/
  );
  assert.throws(
    () => circle.recordContribution(B, { stroops: 100_000_000 }),
    /txHash is required/
  );
});

test("round cannot close until everyone has paid", () => {
  const circle = makeCircle();
  circle.recordContribution(A, { stroops: 100_000_000, txHash: "tx1" });
  assert.deepEqual(circle.missingMembers(), [B, C]);
  assert.throws(() => circle.closeRound(), /not fully paid/);
});

test("late fee is added to the amount due and flows into the pot", () => {
  const circle = makeCircle(); // 1% late fee on 10 XLM = 0.1 XLM
  assert.equal(circle.amountDueStroops(A, { late: true }), 101_000_000);
  circle.recordContribution(A, { stroops: 101_000_000, txHash: "tx-late", late: true });
  circle.recordContribution(B, { stroops: 100_000_000, txHash: "tx-b" });
  circle.recordContribution(C, { stroops: 100_000_000, txHash: "tx-c" });
  const payout = circle.closeRound();
  assert.equal(payout.stroops, 301_000_000); // pot includes the late fee
});

test("receipt hash chain verifies and detects tampering", () => {
  const circle = makeCircle();
  payAll(circle, 1);
  const payout = circle.closeRound();
  circle.recordPayout({ to: payout.to, stroops: payout.stroops, txHash: "tx-payout" });
  assert.equal(circle.receipts.length, 4);
  assert.equal(verifyReceiptChain(circle.receipts), true);

  const tampered = structuredClone(circle.receipts);
  tampered[1].stroops = 1; // quietly shrink a contribution
  assert.equal(verifyReceiptChain(tampered), false);

  const reordered = structuredClone(circle.receipts).reverse();
  assert.equal(verifyReceiptChain(reordered), false);
});
