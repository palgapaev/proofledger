// ProofLedger – built-in test wallet (devnet only, no browser extension needed)
//
// A Solana key is created in this browser and kept in localStorage. It behaves like a
// wallet-standard wallet, so the rest of the app treats it like Phantom or MetaMask.
// It is meant for devnet testing and the class demo – never put real money on it.

import {
  createKeyPairSignerFromPrivateKeyBytes,
  getTransactionDecoder,
  getTransactionEncoder,
  signTransaction,
} from '@solana/kit'
import { toHex } from './ledger.js'

const STORAGE_KEY = 'proofledger-test-wallet-key'

function fromHex(hex) {
  return new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)))
}

function loadOrCreateSeed() {
  let hex = null
  try {
    hex = localStorage.getItem(STORAGE_KEY)
  } catch {
    // storage blocked: a new key every visit
  }
  if (!hex || !/^[0-9a-f]{64}$/.test(hex)) {
    hex = toHex(crypto.getRandomValues(new Uint8Array(32)))
    try {
      localStorage.setItem(STORAGE_KEY, hex)
    } catch {
      // ignore
    }
  }
  return fromHex(hex)
}

// Returns { wallet, account } – the same shape connectWallet() returns
export async function connectTestWallet() {
  const signer = await createKeyPairSignerFromPrivateKeyBytes(loadOrCreateSeed())
  const account = {
    address: signer.address,
    publicKey: new Uint8Array(32),
    chains: ['solana:devnet'],
    features: ['solana:signTransaction'],
  }
  const wallet = {
    version: '1.0.0',
    name: 'Built-in test wallet',
    icon: 'data:image/svg+xml;base64,PHN2Zy8+',
    chains: ['solana:devnet'],
    accounts: [account],
    isTestWallet: true,
    features: {
      'solana:signTransaction': {
        version: '1.0.0',
        supportedTransactionVersions: ['legacy', 0],
        signTransaction: async (...inputs) =>
          Promise.all(
            inputs.map(async ({ transaction }) => {
              const tx = getTransactionDecoder().decode(transaction)
              const signed = await signTransaction([signer.keyPair], tx)
              return { signedTransaction: new Uint8Array(getTransactionEncoder().encode(signed)) }
            })
          ),
      },
    },
  }
  return { wallet, account }
}
