// ProofLedger – Solana helpers (devnet)
// Wallet: wallet-standard (Phantom or any Solana wallet). Transactions: @solana/kit.
// Each posted entry is one transaction with one memo (SPL Memo program).

import { getWallets } from '@wallet-standard/app'
import { StandardConnect, StandardDisconnect } from '@wallet-standard/features'
import { SolanaSignTransaction, SolanaSignAndSendTransaction } from '@solana/wallet-standard-features'
import {
  SOLANA_ERROR__TRANSACTION_ERROR__ACCOUNT_NOT_FOUND,
  SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND,
  SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_FEE,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createSolanaRpc,
  createTransactionMessage,
  getBase58Decoder,
  getBase58Encoder,
  getBase64Decoder,
  getBase64EncodedWireTransaction,
  getTransactionDecoder,
  getTransactionEncoder,
  lamports,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  signature as toSignature,
} from '@solana/kit'

export const CHAIN = 'solana:devnet'
// Wallets name devnet in one of two ways: Phantom uses 'solana:devnet', MetaMask uses the
// CAIP-2 id made from devnet's genesis hash.
export const DEVNET_IDS = ['solana:devnet', 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1']

// The wallet's own name for devnet, or null if it does not offer devnet
export function devnetChainOf(wallet, account) {
  return [...(account?.chains || []), ...(wallet?.chains || [])].find((c) => DEVNET_IDS.includes(c)) || null
}
export const RPC_URL = 'https://api.devnet.solana.com'
export const FAUCET_URL = 'https://faucet.solana.com'
export const rpc = createSolanaRpc(RPC_URL)

// Timing of the last seal (for "sealed in 0.9 s"): when it was sent and when Solana confirmed it
export let lastSendStartedAt = 0
export let lastConfirmedAt = 0

// Memo programs we know, newest naming first. Devnet told us (7 Dec 2026) that the classic
// MemoSq4… program does not exist there, so the app asks devnet which one does and uses it.
export const MEMO_PROGRAMS = [
  'MemoSq4gqABAXKb96qnH8TysNcWJMyWCqXgDLGmfcHr', // SPL Memo v2 (classic)
  'Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH', // new memo program (@solana-program/memo 0.16)
  'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo', // SPL Memo v1 (legacy)
]

let memoProgramPromise = null
// The first memo program that really exists (is executable) on devnet
export function getMemoProgram() {
  if (!memoProgramPromise) {
    memoProgramPromise = (async () => {
      const { value } = await rpc
        .getMultipleAccounts(MEMO_PROGRAMS.map((a) => address(a)), { encoding: 'base64', commitment: 'confirmed' })
        .send()
      const index = value.findIndex((acc) => acc && acc.executable)
      console.log('[ProofLedger] memo programs on devnet:', MEMO_PROGRAMS.map((a, i) => `${a}: ${value[i]?.executable ? 'yes' : 'no'}`))
      if (index === -1) throw new Error('NO_MEMO_PROGRAM')
      return address(MEMO_PROGRAMS[index])
    })().catch((err) => {
      memoProgramPromise = null // try again next time
      throw err
    })
  }
  return memoProgramPromise
}

// ---------- Wallet ----------
const registry = getWallets()

export function findSolanaWallets() {
  return registry.get().filter((w) => w.chains.some((c) => c.startsWith('solana:')) && StandardConnect in w.features)
}

// Calls back when a wallet extension finishes loading after the page
export function onWalletsChanged(callback) {
  registry.on('register', callback)
}

// Connects to Phantom or MetaMask if present, otherwise to the first Solana wallet found
export async function connectWallet() {
  const wallets = findSolanaWallets()
  const withDevnet = wallets.filter((w) => devnetChainOf(w))
  const pick = (list) =>
    list.find((w) => /phantom/i.test(w.name)) ?? list.find((w) => /metamask/i.test(w.name)) ?? list[0]
  const wallet = pick(withDevnet) ?? pick(wallets)
  if (!wallet) throw new Error('NO_WALLET')
  const { accounts } = await wallet.features[StandardConnect].connect()
  const account = accounts[0]
  if (!account) throw new Error('NO_ACCOUNT')
  return { wallet, account }
}

export async function disconnectWallet(connection) {
  try {
    await connection?.wallet.features[StandardDisconnect]?.disconnect()
  } catch {
    // not important
  }
}

// ---------- Building the transaction ----------
export async function memoInstruction(text) {
  return { programAddress: await getMemoProgram(), data: new TextEncoder().encode(text) }
}

async function compile(signerAddress, instructions) {
  // A 'finalized' blockhash is known to every devnet server (a very fresh one sometimes is
  // not, and then the send fails with "Blockhash not found"). It stays valid for ~1 minute.
  const { value: latestBlockhash } = await rpc.getLatestBlockhash({ commitment: 'finalized' }).send()
  return pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(address(signerAddress), m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
    compileTransaction
  )
}

// Dry run without signing: would the network accept it? Returns a short reason or null.
export async function simulateMemo(signerAddress, text) {
  const transaction = await compile(signerAddress, [await memoInstruction(text)])
  const wire = getBase64EncodedWireTransaction(transaction)
  const { value } = await rpc
    .simulateTransaction(wire, {
      encoding: 'base64',
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: 'confirmed', // see SOL from the faucet right away, not only after ~15 s
    })
    .send()
  if (!value.err) return null
  const err = JSON.stringify(value.err, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
  console.warn('[ProofLedger] simulation said:', err, value.logs)
  if (/AccountNotFound|InsufficientFunds|InvalidAccountForFee/i.test(err)) {
    // Double-check: if the wallet does have SOL, let the real transaction decide
    const sol = await getBalanceSol(signerAddress).catch(() => 0)
    return sol > 0 ? null : 'NO_SOL'
  }
  return err
}

// Asks the wallet to sign, then sends to devnet ourselves (so it always goes to devnet).
// Falls back to "sign and send" for wallets that cannot only sign. Returns the signature.
export async function sendMemo({ wallet, account }, text, onSigned) {
  // Always tell the wallet it is devnet – otherwise it may check the transaction on mainnet
  const chain = devnetChainOf(wallet, account)
  if (!chain) throw new Error('WALLET_NO_DEVNET')
  const transaction = await compile(account.address, [await memoInstruction(text)])
  const bytes = new Uint8Array(getTransactionEncoder().encode(transaction))

  const signFeature = wallet.features[SolanaSignTransaction]
  if (signFeature) {
    const [output] = await signFeature.signTransaction({ account, chain, transaction: bytes })
    if (!output) throw new Error('NO_SIGNATURE')
    onSigned?.()
    const signed = getTransactionDecoder().decode(output.signedTransaction)
    const wire = getBase64Decoder().decode(output.signedTransaction)
    lastSendStartedAt = performance.now()
    try {
      await rpc.sendTransaction(wire, { encoding: 'base64', preflightCommitment: 'confirmed' }).send()
    } catch (err) {
      throw explainSendError(err)
    }
    const sig = signed.signatures[account.address]
    return getBase58Decoder().decode(sig)
  }

  const sendFeature = wallet.features[SolanaSignAndSendTransaction]
  if (!sendFeature) throw new Error('WALLET_CANNOT_SIGN')
  lastSendStartedAt = performance.now()
  const [output] = await sendFeature.signAndSendTransaction({ account, chain, transaction: bytes })
  if (!output) throw new Error('NO_SIGNATURE')
  onSigned?.()
  return getBase58Decoder().decode(output.signature)
}

// Turns Solana's "Transaction simulation failed" into the actual reason (+ logs in the console).
// The published site only gets error NUMBERS from @solana/kit, so we check the codes.
const NAMED_CODES = {
  [SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND]: 'BLOCKHASH',
  [SOLANA_ERROR__TRANSACTION_ERROR__ACCOUNT_NOT_FOUND]: 'NO_SOL',
  [SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_FEE]: 'NO_SOL',
}
function explainSendError(err) {
  const causeCode = err?.cause?.context?.__code
  const logs = err?.context?.logs || []
  console.error('[ProofLedger] Solana rejected the transaction. Code:', causeCode ?? err?.context?.__code, 'Logs:', logs, err)
  if (NAMED_CODES[causeCode]) return new Error(NAMED_CODES[causeCode])
  const reason = err?.cause?.message || err?.message || String(err)
  if (/program that does not exist|ProgramAccountNotFound/i.test(reason)) memoProgramPromise = null
  if (/blockhash not found/i.test(reason)) return new Error('BLOCKHASH')
  const lastLog = logs.length ? ` (${logs[logs.length - 1]})` : ''
  return new Error(`Solana rejected the transaction: error ${causeCode ?? err?.context?.__code ?? reason}${lastLog}.`)
}

// Waits until the transaction is confirmed. Returns its block time (unix seconds) or null.
export async function waitForConfirmation(sig, timeoutMs = 45000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const { value } = await rpc.getSignatureStatuses([toSignature(sig)]).send()
    const status = value[0]
    if (status?.err) throw new Error('TX_FAILED')
    if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) {
      lastConfirmedAt = performance.now()
      try {
        const time = await rpc.getBlockTime(status.slot).send()
        return time == null ? Math.floor(Date.now() / 1000) : Number(time)
      } catch {
        return Math.floor(Date.now() / 1000)
      }
    }
    await new Promise((r) => setTimeout(r, 400)) // check often, so the measured time is accurate
  }
  throw new Error('TIMEOUT')
}

// ---------- Reading ----------
export async function getBalanceSol(walletAddress) {
  const { value } = await rpc.getBalance(address(walletAddress), { commitment: 'confirmed' }).send()
  return Number(value) / 1e9
}

// Every transaction of an address, with its memo, newest first (pages through all)
export async function getAllSignatures(walletAddress) {
  const all = []
  let before
  for (let page = 0; page < 20; page++) {
    const options = { commitment: 'confirmed', limit: 1000 }
    if (before) options.before = before
    const batch = await rpc.getSignaturesForAddress(address(walletAddress), options).send()
    all.push(...batch)
    if (batch.length < 1000) break
    before = batch[batch.length - 1].signature
  }
  return all
}

// Fills in .memo for transactions where the RPC did not (it only does that for the memo
// programs it knows). Reads those transactions one by one.
export async function fillMissingMemos(signatureInfos) {
  const b58 = getBase58Encoder()
  for (const info of signatureInfos) {
    if (info.memo || info.err) continue
    try {
      const tx = await rpc
        .getTransaction(toSignature(String(info.signature)), {
          commitment: 'confirmed',
          encoding: 'json',
          maxSupportedTransactionVersion: 0,
        })
        .send()
      if (!tx) continue
      const keys = tx.transaction.message.accountKeys.map(String)
      const memos = tx.transaction.message.instructions
        .filter((ix) => MEMO_PROGRAMS.includes(keys[Number(ix.programIdIndex)]))
        .map((ix) => new TextDecoder().decode(b58.encode(String(ix.data))))
      if (memos.length) info.memo = memos.join('; ')
    } catch (err) {
      console.warn('[ProofLedger] could not read transaction', String(info.signature), err)
    }
  }
  return signatureInfos
}

// Asks devnet for 1 free test SOL (the public faucet is often rate-limited)
export async function requestTestSol(walletAddress) {
  const sig = await rpc.requestAirdrop(address(walletAddress), lamports(1_000_000_000n), { commitment: 'confirmed' }).send()
  await waitForConfirmation(sig, 30000)
}

export function isValidAddress(text) {
  try {
    address(text.trim())
    return true
  } catch {
    return false
  }
}

export function explorerTxUrl(sig) {
  return `https://explorer.solana.com/tx/${sig}?cluster=devnet`
}

export function explorerAddressUrl(addr) {
  return `https://explorer.solana.com/address/${addr}?cluster=devnet`
}

export function shortAddress(addr) {
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`
}
