// ProofLedger – demo faucet: gives a new wallet a little devnet SOL, so nobody needs
// the public faucet (which now asks for a GitHub login) before trying the app.
//
// DEVNET ONLY. The sponsor wallet's key is in this public file on purpose: the app has no
// server, and devnet SOL has no value. Anyone could use this key to spend the sponsor's
// test SOL; then the app simply falls back to the normal devnet airdrop until the sponsor
// is refilled at https://faucet.solana.com. Never do this with real (mainnet) money.

import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createKeyPairSignerFromPrivateKeyBytes,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransaction,
} from '@solana/kit'
import { rpc, waitForConfirmation } from './solana.js'

export const SPONSOR_ADDRESS = '6mctkMhK1owztEwDSzEX9fAKtvXS9grVjevoAxVZvXZh'
const SPONSOR_SEED = 'c17711947906036744b43f4222d28e037ac8513ddb6a1f43a41ccded4ff81231'
const GIFT_LAMPORTS = 20_000_000n // 0.02 SOL ≈ 4,000 entries
const SYSTEM_PROGRAM = address('11111111111111111111111111111111')
const GIVEN_KEY = (addr) => `proofledger-sponsored-${addr}`

function fromHex(hex) {
  return new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)))
}

// System Program "transfer": instruction number 2, then the amount (both little-endian)
function transferData(lamports) {
  const data = new Uint8Array(12)
  const view = new DataView(data.buffer)
  view.setUint32(0, 2, true)
  view.setBigUint64(4, lamports, true)
  return data
}

// Has this browser already received SOL from the sponsor for this wallet?
export function alreadyGiven(walletAddress) {
  try {
    return localStorage.getItem(GIVEN_KEY(walletAddress)) === '1'
  } catch {
    return false
  }
}

// Sends 0.02 devnet SOL from the sponsor to the wallet and waits until Solana confirms it
export async function giveTestSol(walletAddress) {
  const sponsor = await createKeyPairSignerFromPrivateKeyBytes(fromHex(SPONSOR_SEED))
  const { value: latestBlockhash } = await rpc.getLatestBlockhash({ commitment: 'finalized' }).send()
  const transfer = {
    programAddress: SYSTEM_PROGRAM,
    accounts: [
      { address: sponsor.address, role: AccountRole.WRITABLE_SIGNER },
      { address: address(walletAddress), role: AccountRole.WRITABLE },
    ],
    data: transferData(GIFT_LAMPORTS),
  }
  const transaction = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(sponsor.address, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    (m) => appendTransactionMessageInstructions([transfer], m),
    compileTransaction
  )
  const signed = await signTransaction([sponsor.keyPair], transaction)
  const sig = await rpc
    .sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64', preflightCommitment: 'confirmed' })
    .send()
  await waitForConfirmation(sig, 30000)
  try {
    localStorage.setItem(GIVEN_KEY(walletAddress), '1')
  } catch {
    // ignore
  }
}
