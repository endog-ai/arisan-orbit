// ArisanOrbit core logic — pure, dependency-free, fully unit-tested.
//
// An "arisan" is a rotating savings circle: every round, each member
// contributes a fixed amount to a shared pot, and one member (in rotation)
// receives the whole pot. ArisanOrbit moves the pot onto Stellar so every
// contribution and payout is a public, verifiable transaction instead of a
// notebook entry and a bank-transfer screenshot.

import { createHash } from "node:crypto";

export const STROOPS_PER_XLM = 10_000_000;

export function xlmToStroops(xlm) {
  if (typeof xlm !== "number" || !Number.isFinite(xlm) || xlm <= 0) {
    throw new Error(`Invalid XLM amount: ${xlm}`);
  }
  // Round to whole stroops; Stellar amounts have at most 7 decimals.
  return Math.round(xlm * STROOPS_PER_XLM);
}

export function stroopsToXlm(stroops) {
  return stroops / STROOPS_PER_XLM;
}

/** Format stroops as a Stellar amount string with exactly 7 decimals. */
export function stroopsToAmountString(stroops) {
  if (!Number.isInteger(stroops) || stroops < 0) {
    throw new Error(`Invalid stroops: ${stroops}`);
  }
  const whole = Math.floor(stroops / STROOPS_PER_XLM);
  const frac = String(stroops % STROOPS_PER_XLM).padStart(7, "0");
  return `${whole}.${frac}`;
}

export class ArisanCircle {
  /**
   * @param {object} opts
   * @param {string} opts.name            Circle name, e.g. "Arisan RT 05"
   * @param {string[]} opts.members       Stellar public keys (G...), 2..50
   * @param {number} opts.contributionXlm Fixed contribution per member per round
   * @param {number} [opts.lateFeeBps]    Late fee in basis points (default 0)
   */
  constructor({ name, members, contributionXlm, lateFeeBps = 0 }) {
    if (!name || typeof name !== "string") throw new Error("name is required");
    if (!Array.isArray(members) || members.length < 2 || members.length > 50) {
      throw new Error("A circle needs 2..50 members");
    }
    if (new Set(members).size !== members.length) {
      throw new Error("Members must be unique");
    }
    for (const m of members) {
      if (!/^G[A-Z2-7]{55}$/.test(m)) throw new Error(`Invalid Stellar public key: ${m}`);
    }
    if (!Number.isInteger(lateFeeBps) || lateFeeBps < 0 || lateFeeBps > 10_000) {
      throw new Error("lateFeeBps must be an integer 0..10000");
    }
    this.name = name;
    this.members = [...members];
    this.contributionStroops = xlmToStroops(contributionXlm);
    this.lateFeeBps = lateFeeBps;
    this.round = 1; // 1-based; total rounds == members.length
    this.paidThisRound = new Map(); // member -> {stroops, txHash, late}
    this.receipts = []; // hash-chained audit log, see recordReceipt()
    this.winners = []; // winners[round-1] = public key
  }

  get totalRounds() {
    return this.members.length;
  }

  get isComplete() {
    return this.round > this.totalRounds;
  }

  /** The member who receives the pot this round (fixed rotation order). */
  winnerForRound(round = this.round) {
    if (round < 1 || round > this.totalRounds) throw new Error(`No round ${round}`);
    return this.members[round - 1];
  }

  /** Pot size if everyone pays on time, in stroops. */
  expectedPotStroops() {
    return this.contributionStroops * this.members.length;
  }

  /** Amount a member owes, including the late fee when applicable. */
  amountDueStroops(member, { late = false } = {}) {
    if (!this.members.includes(member)) throw new Error(`Not a member: ${member}`);
    if (!late || this.lateFeeBps === 0) return this.contributionStroops;
    const fee = Math.ceil((this.contributionStroops * this.lateFeeBps) / 10_000);
    return this.contributionStroops + fee;
  }

  /**
   * Record a verified on-chain contribution. Callers must verify the Stellar
   * transaction first (see stellar.js verifyPayment); this method enforces
   * the circle rules: right round, member only, exact amount, no double-pay.
   */
  recordContribution(member, { stroops, txHash, late = false }) {
    if (this.isComplete) throw new Error("Circle is already complete");
    if (!txHash) throw new Error("txHash is required — contributions must be on-chain");
    if (this.paidThisRound.has(member)) {
      throw new Error(`${member} already paid in round ${this.round}`);
    }
    const due = this.amountDueStroops(member, { late });
    if (stroops !== due) {
      throw new Error(
        `Wrong amount from ${member}: got ${stroops} stroops, due ${due} stroops`
      );
    }
    this.paidThisRound.set(member, { stroops, txHash, late });
    return this.recordReceipt("contribution", { member, stroops, txHash, late });
  }

  missingMembers() {
    return this.members.filter((m) => !this.paidThisRound.has(m));
  }

  get roundFullyPaid() {
    return this.missingMembers().length === 0;
  }

  /** Actual pot collected this round (includes any late fees), in stroops. */
  collectedPotStroops() {
    let sum = 0;
    for (const p of this.paidThisRound.values()) sum += p.stroops;
    return sum;
  }

  /**
   * Close the round once everyone has paid. Returns the payout instruction
   * { to, stroops, round } the pot account should execute on Stellar, then
   * advances the rotation. The payout tx hash is attached afterwards with
   * recordPayout() so the audit chain covers money in AND money out.
   */
  closeRound() {
    if (this.isComplete) throw new Error("Circle is already complete");
    if (!this.roundFullyPaid) {
      throw new Error(
        `Round ${this.round} is not fully paid; missing: ${this.missingMembers().join(", ")}`
      );
    }
    const payout = {
      to: this.winnerForRound(),
      stroops: this.collectedPotStroops(),
      round: this.round,
    };
    this.winners.push(payout.to);
    this.paidThisRound = new Map();
    this.round += 1;
    return payout;
  }

  recordPayout({ to, stroops, txHash }) {
    if (!txHash) throw new Error("txHash is required — payouts must be on-chain");
    return this.recordReceipt("payout", { member: to, stroops, txHash });
  }

  /**
   * Append to a SHA-256 hash chain. Each receipt commits to the previous
   * one, so the exported log cannot be edited retroactively without
   * breaking verifyReceiptChain() — the digital equivalent of the arisan
   * notebook, except tamper-evident and anchored to Stellar tx hashes.
   */
  recordReceipt(type, { member, stroops, txHash, late = false }) {
    const prevHash = this.receipts.length
      ? this.receipts[this.receipts.length - 1].hash
      : "0".repeat(64);
    const body = {
      index: this.receipts.length,
      type,
      circle: this.name,
      member,
      stroops,
      txHash,
      late,
      prevHash,
    };
    const hash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
    const receipt = { ...body, hash };
    this.receipts.push(receipt);
    return receipt;
  }

  /** 32-byte memo hash anchoring a receipt on-chain (Stellar MEMO_HASH). */
  static memoHashFor(receipt) {
    return Buffer.from(receipt.hash, "hex");
  }

  toJSON() {
    return {
      name: this.name,
      members: this.members,
      contributionXlm: stroopsToXlm(this.contributionStroops),
      lateFeeBps: this.lateFeeBps,
      round: this.round,
      totalRounds: this.totalRounds,
      winners: this.winners,
      receipts: this.receipts,
    };
  }
}

export function verifyReceiptChain(receipts) {
  let prevHash = "0".repeat(64);
  for (let i = 0; i < receipts.length; i++) {
    const { hash, ...body } = receipts[i];
    if (body.index !== i || body.prevHash !== prevHash) return false;
    const expected = createHash("sha256").update(JSON.stringify(body)).digest("hex");
    if (expected !== hash) return false;
    prevHash = hash;
  }
  return true;
}
