// ProofLedger – the accounting logic (no Solana, no page code: easy to test)
//
// How an entry is sealed:
//   1. The entry is written in one fixed text form ("canonical"), so the same entry
//      always gives the same fingerprint.
//   2. Its fingerprint (SHA-256) also includes the fingerprint of the entry before it
//      and the ledger's secret key. So the entries form a chain, like a mini blockchain,
//      and nobody can guess an entry's content from the public fingerprint.
//   3. The fingerprint is written into Solana as a memo:
//        ProofLedger v1 <ledgerId> #<entry number> <fingerprint>
//
// Only fingerprints go on the blockchain – never amounts, names or descriptions.

export const MEMO_PREFIX = 'ProofLedger v1'
export const FILE_FORMAT = 'proofledger'
export const LATE_DAYS = 31 // entries posted more than this many days after their date are flagged

// Common accounts, offered as suggestions in the form (any name is allowed)
export const COMMON_ACCOUNTS = [
  'Bank',
  'Cash',
  'Accounts receivable',
  'Accounts payable',
  'Sales revenue',
  'Service revenue',
  'Rent expense',
  'Salaries expense',
  'Equipment',
  'Office supplies expense',
  'Transport expense',
  'Marketing expense',
  'VAT payable',
  'VAT receivable',
  'Loan payable',
  'Share capital',
]

// ---------- Small helpers ----------
export function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function randomHex(byteCount) {
  return toHex(crypto.getRandomValues(new Uint8Array(byteCount)))
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text)
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
}

// "1 200,5" / "1200.5" / 1200.5 → "1200.50" (or null if not a positive amount)
export function normalizeAmount(value) {
  const text = String(value).trim().replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null
  const cents = Math.round(parseFloat(text) * 100)
  if (!(cents > 0)) return null
  return (cents / 100).toFixed(2)
}

export function formatAmount(amount) {
  return Number(amount).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
}

// ---------- A new, empty ledger ----------
export function createLedger(company, wallet) {
  return {
    format: FILE_FORMAT,
    version: 1,
    company: company.trim(),
    ledgerId: randomHex(4), // 8 characters, shown on the blockchain
    secret: randomHex(16), // stays in the ledger file, never on the blockchain
    wallet,
    createdAt: new Date().toISOString(),
    entries: [],
  }
}

// ---------- Fingerprints ----------
// The fixed text form of an entry. The order of the fields never changes.
export function canonical(entry) {
  return JSON.stringify([
    entry.n,
    entry.date,
    entry.debit,
    entry.credit,
    entry.amount,
    entry.description,
    entry.reverses ?? 0,
  ])
}

// The "previous fingerprint" of entry #1
export function genesisHash(ledger) {
  return sha256Hex(`ProofLedger genesis|${ledger.ledgerId}|${ledger.secret}`)
}

// The chained fingerprint of one entry
export function entryHash(secret, previousHash, entry) {
  return sha256Hex(`${secret}|${previousHash}|${canonical(entry)}`)
}

// Fingerprint for the next entry the bookkeeper is about to post
export async function nextEntryHash(ledger, entry) {
  const last = ledger.entries[ledger.entries.length - 1]
  const previous = last ? last.hash : await genesisHash(ledger)
  return entryHash(ledger.secret, previous, entry)
}

// ---------- Memos (what is written into Solana) ----------
export function memoText(ledgerId, n, hash) {
  return `${MEMO_PREFIX} ${ledgerId} #${n} ${hash}`
}

const MEMO_PATTERN = /ProofLedger v1 ([0-9a-f]{8}) #(\d+) ([0-9a-f]{64})/g

// Turns the list from getSignaturesForAddress into seals of ONE ledger,
// oldest first. Failed transactions are ignored.
export function sealsFromSignatures(signatureInfos, ledgerId) {
  const seals = []
  for (const info of signatureInfos) {
    if (info.err || !info.memo) continue
    for (const match of String(info.memo).matchAll(MEMO_PATTERN)) {
      if (match[1] !== ledgerId) continue
      seals.push({
        n: Number(match[2]),
        hash: match[3],
        signature: String(info.signature),
        blockTime: info.blockTime == null ? null : Number(info.blockTime),
        slot: Number(info.slot),
      })
    }
  }
  return seals.sort((a, b) => a.slot - b.slot)
}

// ---------- Reading a ledger file ----------
// Returns the ledger, or throws an Error with a message for the user
export function parseLedgerFile(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('This is not a ProofLedger file (it is not valid JSON).')
  }
  if (!data || data.format !== FILE_FORMAT || !Array.isArray(data.entries)) {
    throw new Error('This is not a ProofLedger file.')
  }
  if (!/^[0-9a-f]{8}$/.test(data.ledgerId || '') || !/^[0-9a-f]{32}$/.test(data.secret || '')) {
    throw new Error('The ledger file is damaged: its ledger ID or secret key is missing.')
  }
  for (const e of data.entries) {
    if (!e || !Number.isInteger(e.n) || e.n < 1) {
      throw new Error('The ledger file is damaged: an entry has no valid number.')
    }
  }
  return data
}

// ---------- The audit ----------
// Compares the ledger file with the seals on Solana, entry by entry.
// Each row gets a status:
//   ok          – unchanged since it was posted
//   late        – unchanged, but posted long after its date (possible backdating)
//   future      – unchanged, but dated after the day it was posted
//   resealed    – unchanged, but the same number was sealed again later (suspicious)
//   changed     – the entry was edited after it was posted
//   rewritten   – matches a LATER seal, not the original one: replaced after posting
//   missing     – sealed on Solana, but removed from the file
//   not-posted  – in the file, but never sealed: added later
export async function auditLedger(ledger, seals) {
  const sealsByN = new Map()
  for (const seal of seals) {
    if (!sealsByN.has(seal.n)) sealsByN.set(seal.n, [])
    sealsByN.get(seal.n).push(seal) // already oldest first
  }

  const rowsByN = new Map()
  const duplicates = new Set()
  for (const entry of ledger.entries) {
    if (rowsByN.has(entry.n)) duplicates.add(entry.n)
    else rowsByN.set(entry.n, entry)
  }

  const maxN = Math.max(0, ...rowsByN.keys(), ...sealsByN.keys())
  const genesis = await genesisHash(ledger)
  const results = []

  for (let n = 1; n <= maxN; n++) {
    const entry = rowsByN.get(n) || null
    const entrySeals = sealsByN.get(n) || []
    const original = entrySeals[0] || null
    if (!entry && !original) continue

    // The previous fingerprint is taken from the BLOCKCHAIN (the original seal of n-1),
    // so a change in one row does not make every row after it look changed.
    let previous = genesis
    if (n > 1) {
      const previousSeal = (sealsByN.get(n - 1) || [])[0]
      if (previousSeal) previous = previousSeal.hash
      else if (rowsByN.get(n - 1)?.hash) previous = rowsByN.get(n - 1).hash
    }

    const row = { n, entry, seal: original, status: 'ok', note: '' }

    if (!entry) {
      row.status = 'missing'
      row.note = 'This entry was posted on the blockchain but has been removed from the file.'
    } else if (!original) {
      row.status = 'not-posted'
      row.note = 'This entry was never posted on the blockchain. It may have been added to the file later.'
    } else {
      const expected = await entryHash(ledger.secret, previous, entry)
      const later = entrySeals.slice(1).find((s) => s.hash === expected)
      if (expected === original.hash) {
        row.status = 'ok'
        if (entrySeals.length > 1) {
          row.status = 'resealed'
          row.note = `Matches the original seal, but entry #${n} was sealed again later. Ask the company why.`
        } else {
          checkDates(row, entry, original)
        }
      } else if (later) {
        row.status = 'rewritten'
        row.seal = later
        row.note = 'This version was sealed later. The original entry posted under this number was different, so it was replaced after posting.'
      } else {
        row.status = 'changed'
        row.note = 'This entry has been changed after it was posted (amount, accounts, date or description).'
      }
    }
    if (entry && duplicates.has(n)) {
      row.status = row.status === 'ok' ? 'changed' : row.status
      row.note = `The file contains entry #${n} more than once. ` + row.note
    }
    results.push(row)
  }

  return { rows: results, summary: summarize(results) }
}

function checkDates(row, entry, seal) {
  if (seal.blockTime == null || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return
  const entryDay = Date.parse(entry.date + 'T00:00:00Z') / 1000
  const days = Math.floor((seal.blockTime - entryDay) / 86400)
  if (days > LATE_DAYS) {
    row.status = 'late'
    row.note = `Unchanged, but posted ${days} days after its date. Possible backdating.`
  } else if (days < -1) {
    row.status = 'future'
    row.note = `Unchanged, but dated ${-days} days after the day it was posted.`
  }
}

export const RED = ['changed', 'rewritten', 'missing', 'not-posted']
export const AMBER = ['late', 'future', 'resealed']

function summarize(rows) {
  const count = (list) => rows.filter((r) => list.includes(r.status)).length
  return {
    total: rows.length,
    ok: rows.filter((r) => r.status === 'ok').length,
    problems: count(RED),
    warnings: count(AMBER),
  }
}

// ---------- Account balances (debit +, credit −) ----------
export function accountBalances(entries) {
  const balances = new Map()
  for (const e of entries) {
    const cents = Math.round(Number(e.amount) * 100)
    balances.set(e.debit, (balances.get(e.debit) || 0) + cents)
    balances.set(e.credit, (balances.get(e.credit) || 0) - cents)
  }
  return [...balances.entries()]
    .map(([account, cents]) => ({ account, balance: cents / 100 }))
    .sort((a, b) => a.account.localeCompare(b.account))
}

// ---------- Exports ----------
export function ledgerToJson(ledger) {
  return JSON.stringify(ledger, null, 2)
}

export function ledgerToCsv(ledger) {
  const quote = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const header = ['No', 'Date', 'Description', 'Debit', 'Credit', 'Amount EUR', 'Reverses', 'Posted (UTC)', 'Solana transaction']
  const lines = ledger.entries.map((e) =>
    [
      e.n,
      e.date,
      e.description,
      e.debit,
      e.credit,
      e.amount,
      e.reverses || '',
      e.postedAt ? new Date(e.postedAt * 1000).toISOString() : '',
      e.signature || '',
    ]
      .map(quote)
      .join(',')
  )
  return [header.map(quote).join(','), ...lines].join('\r\n')
}
