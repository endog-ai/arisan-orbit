// Stellar testnet integration: Friendbot funding, payments with memo-hash
// anchors, and independent verification of a payment through Horizon.
//
// Everything here targets the public testnet (free, valueless XLM) unless
// HORIZON_URL / NETWORK_PASSPHRASE env vars point elsewhere. No real funds
// are ever required to run the demo.

import {
  Keypair,
  Networks,
  TransactionBuilder,
  Operation,
  Asset,
  Memo,
  Horizon,
  BASE_FEE,
} from "@stellar/stellar-sdk";
import { stroopsToAmountString } from "./arisan.js";

export const HORIZON_URL =
  process.env.HORIZON_URL || "https://horizon-testnet.stellar.org";
export const NETWORK_PASSPHRASE =
  process.env.NETWORK_PASSPHRASE || Networks.TESTNET;
export const FRIENDBOT_URL =
  process.env.FRIENDBOT_URL || "https://friendbot.stellar.org";

export const server = new Horizon.Server(HORIZON_URL);

export function explorerTxUrl(hash) {
  const net = NETWORK_PASSPHRASE === Networks.PUBLIC ? "public" : "testnet";
  return `https://stellar.expert/explorer/${net}/tx/${hash}`;
}

export function explorerAccountUrl(publicKey) {
  const net = NETWORK_PASSPHRASE === Networks.PUBLIC ? "public" : "testnet";
  return `https://stellar.expert/explorer/${net}/account/${publicKey}`;
}

/** Create a fresh keypair and fund it with free testnet XLM via Friendbot. */
export async function createFundedAccount() {
  const keypair = Keypair.random();
  const res = await fetch(
    `${FRIENDBOT_URL}?addr=${encodeURIComponent(keypair.publicKey())}`
  );
  if (!res.ok) {
    throw new Error(`Friendbot failed (${res.status}): ${await res.text()}`);
  }
  return keypair;
}

export async function getXlmBalance(publicKey) {
  const account = await server.loadAccount(publicKey);
  const native = account.balances.find((b) => b.asset_type === "native");
  return native ? native.balance : "0";
}

/**
 * Send a native XLM payment. When `memoHash` (32-byte Buffer) is given it is
 * attached as MEMO_HASH, anchoring an ArisanOrbit receipt on-chain.
 * Returns the transaction hash.
 */
export async function sendPayment({ fromKeypair, to, stroops, memoHash = null }) {
  const account = await server.loadAccount(fromKeypair.publicKey());
  const builder = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  }).addOperation(
    Operation.payment({
      destination: to,
      asset: Asset.native(),
      amount: stroopsToAmountString(stroops),
    })
  );
  if (memoHash) builder.addMemo(Memo.hash(memoHash));
  const tx = builder.setTimeout(60).build();
  tx.sign(fromKeypair);
  const result = await server.submitTransaction(tx);
  return result.hash;
}

/**
 * Independently verify, via Horizon, that `txHash` is a successful native
 * payment of exactly `stroops` from `from` to `to`. This is what lets any
 * circle member (or judge) audit a contribution without trusting the app.
 */
export async function verifyPayment({ txHash, from, to, stroops }) {
  const tx = await server.transactions().transaction(txHash).call();
  if (!tx.successful) return { ok: false, reason: "transaction failed on-chain" };
  const ops = await server.operations().forTransaction(txHash).call();
  const payment = ops.records.find(
    (op) =>
      op.type === "payment" &&
      op.asset_type === "native" &&
      op.from === from &&
      op.to === to &&
      op.amount === stroopsToAmountString(stroops)
  );
  if (!payment) {
    return { ok: false, reason: "no matching payment operation in transaction" };
  }
  let ledger = tx.ledger;
  if (typeof ledger === "function") {
    try { ledger = (await tx.ledger()).sequence; } catch { ledger = null; }
  }
  return { ok: true, ledger, createdAt: tx.created_at };
}
