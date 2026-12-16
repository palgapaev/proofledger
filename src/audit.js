// ProofLedger – Audit page (the auditor's side)
import './verify.css'
import * as solana from './solana.js'
import * as L from './ledger.js'
import { sealMark, rotationFromHash } from './seals.js'

const $ = (selector) => document.querySelector(selector)
const fileZone = $('#a-file-zone')
const fileInput = $('#a-file-input')
const fileLabel = $('#a-file-label')
const addressInput = $('#a-address')
const auditBtn = $('#audit-btn')
const verdict = $('#a-verdict')
const results = $('#a-results')
const resetBtn = $('#a-reset-btn')

let ledger = null // the parsed ledger file
let fileName = ''

// What each result is called and which color it gets
const LABELS = {
  ok: ['UNCHANGED', 'good'],
  late: ['POSTED LATE', 'warn'],
  future: ['FUTURE DATE', 'warn'],
  resealed: ['SEALED TWICE', 'warn'],
  changed: ['CHANGED', 'bad'],
  rewritten: ['REPLACED', 'bad'],
  missing: ['DELETED', 'bad'],
  'not-posted': ['NOT ON BLOCKCHAIN', 'bad'],
}

// ---------- Small helpers ----------
// Which seal the verdict box shows
const VERDICT_SEALS = { real: 'ok', fake: 'broken', pending: 'warn' }
// Which seal each row gets in the margin
const ROW_SEALS = {
  ok: 'ok',
  late: 'warn',
  future: 'warn',
  resealed: 'warn',
  changed: 'broken',
  rewritten: 'broken',
  missing: 'missing',
  'not-posted': 'none',
}

function showVerdict(type, title, text) {
  verdict.className = `verdict ${type}`
  const seal = $('#a-verdict-seal')
  seal.replaceChildren()
  if (VERDICT_SEALS[type]) seal.append(sealMark(VERDICT_SEALS[type], -8))
  $('#a-verdict-title').textContent = title
  $('#a-verdict-text').textContent = text
  verdict.hidden = false
}

function cell(text, className) {
  const td = document.createElement('td')
  td.textContent = text
  if (className) td.className = className
  return td
}

function formatTime(unixSeconds) {
  if (!unixSeconds) return '–'
  return new Date(unixSeconds * 1000).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function updateButton() {
  auditBtn.disabled = !(ledger && addressInput.value.trim())
}

// ---------- 1. The ledger file ----------
async function chooseFile(file) {
  if (!file) return
  verdict.hidden = true
  results.hidden = true
  try {
    ledger = L.parseLedgerFile(await file.text())
    fileName = file.name
    fileLabel.textContent = `${file.name} – ${ledger.company} (${ledger.entries.length} entries)`
    fileZone.classList.add('filled')
    if (!addressInput.value.trim() && ledger.wallet) addressInput.value = ledger.wallet
  } catch (err) {
    ledger = null
    fileLabel.textContent = 'Drop the .json file here or click to choose'
    fileZone.classList.remove('filled')
    showVerdict('error', 'Cannot read this file', err.message)
  }
  resetBtn.hidden = false
  updateButton()
}

fileInput.addEventListener('change', () => {
  chooseFile(fileInput.files[0])
  fileInput.value = '' // allows choosing the same (edited) file again
})
;['dragenter', 'dragover'].forEach((eventName) => {
  fileZone.addEventListener(eventName, (e) => {
    e.preventDefault()
    fileZone.classList.add('dragging')
  })
})
;['dragleave', 'drop'].forEach((eventName) => {
  fileZone.addEventListener(eventName, (e) => {
    e.preventDefault()
    fileZone.classList.remove('dragging')
  })
})
fileZone.addEventListener('drop', (e) => chooseFile(e.dataTransfer.files[0]))

// If a file is dropped outside the box, don't let the browser open it
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => e.preventDefault())

addressInput.addEventListener('input', updateButton)

// ---------- 2. The check ----------
auditBtn.addEventListener('click', async () => {
  if (!ledger) return
  const walletAddress = addressInput.value.trim()
  if (!solana.isValidAddress(walletAddress)) {
    showVerdict('error', 'Not a Solana address', 'Please check the company wallet address and try again.')
    return
  }

  auditBtn.disabled = true
  auditBtn.textContent = 'Checking…'
  results.hidden = true
  showVerdict('info', 'Checking…', 'Reading the seals of this ledger from the Solana blockchain.')

  try {
    let signatures
    try {
      signatures = await solana.getAllSignatures(walletAddress)
      await solana.fillMissingMemos(signatures)
    } catch (err) {
      console.error(err)
      showVerdict('error', 'Could not reach Solana', 'Solana devnet could not be reached right now. Check your internet connection and try again in a minute.')
      return
    }

    const seals = L.sealsFromSignatures(signatures, ledger.ledgerId)
    if (seals.length === 0) {
      showVerdict(
        'fake',
        'NO SEALS FOUND',
        `This wallet has never sealed ledger ${ledger.ledgerId}. Either the address is not the company's, or none of these entries were ever posted on the blockchain.`
      )
      return
    }

    const { rows, summary } = await L.auditLedger(ledger, seals)
    renderRows(rows)

    const where = walletAddress === ledger.wallet ? '' : '\nNote: this address is different from the one written in the file.'
    if (summary.problems > 0) {
      showVerdict(
        'fake',
        `PROBLEMS FOUND`,
        `${summary.problems} of ${summary.total} entries do not match the blockchain. The red rows below show what was changed, deleted or added.` +
          (summary.warnings ? `\n${summary.warnings} more need a closer look (amber).` : '') +
          where
      )
    } else if (summary.warnings > 0) {
      showVerdict(
        'pending',
        'VERIFIED, WITH WARNINGS',
        `All ${summary.total} entries are unchanged, but ${summary.warnings} need a closer look (amber rows below).` + where
      )
    } else {
      const first = seals[0].blockTime
      const last = seals[seals.length - 1].blockTime
      showVerdict(
        'real',
        'ALL ENTRIES VERIFIED',
        `All ${summary.total} entries of ${ledger.company} are exactly as they were posted. ` +
          `Sealed on Solana between ${formatTime(first)} and ${formatTime(last)}.` +
          where
      )
    }
  } catch (err) {
    console.error(err)
    showVerdict('error', 'Something went wrong', String(err?.message || err))
  } finally {
    auditBtn.textContent = 'Check on Solana'
    updateButton()
  }
})

function renderRows(rows) {
  const body = $('#a-body')
  body.replaceChildren()
  for (const row of rows) {
    const [label, tone] = LABELS[row.status]
    const tr = document.createElement('tr')
    tr.className = `row-${tone}`

    const sealCell = document.createElement('td')
    sealCell.className = 'seal-cell'
    sealCell.append(sealMark(ROW_SEALS[row.status], rotationFromHash(row.seal?.hash)))

    const result = document.createElement('td')
    const chip = document.createElement('span')
    chip.className = `chip ${tone}`
    chip.textContent = label
    result.append(chip)
    if (row.note) {
      const note = document.createElement('div')
      note.className = 'note small'
      note.textContent = row.note
      result.append(note)
    }

    const what = document.createElement('td')
    if (row.entry) {
      const title = document.createElement('div')
      title.textContent = row.entry.description
      const detail = document.createElement('div')
      detail.className = 'muted small'
      detail.textContent = `${row.entry.date}, debit ${row.entry.debit}, credit ${row.entry.credit}`
      what.append(title, detail)
    } else {
      what.textContent = 'Not in the file'
      what.className = 'muted'
    }

    const sealed = document.createElement('td')
    sealed.className = 'sealed'
    if (row.seal) {
      const time = document.createElement('div')
      time.textContent = formatTime(row.seal.blockTime)
      const a = document.createElement('a')
      a.href = solana.explorerTxUrl(row.seal.signature)
      a.target = '_blank'
      a.rel = 'noopener'
      a.className = 'small'
      a.textContent = 'View on Solana'
      sealed.append(time, a)
    } else {
      sealed.textContent = 'Never sealed'
      sealed.classList.add('muted')
    }

    tr.append(
      sealCell,
      cell(String(row.n), 'no'),
      result,
      what,
      cell(row.entry ? L.formatAmount(row.entry.amount) : '–', 'num amount'),
      sealed
    )
    body.append(tr)
  }
  results.hidden = false
}

// ---------- Reset ----------
resetBtn.addEventListener('click', () => {
  ledger = null
  fileName = ''
  addressInput.value = ''
  fileLabel.textContent = 'Drop the .json file here or click to choose'
  fileZone.classList.remove('filled')
  verdict.hidden = true
  results.hidden = true
  resetBtn.hidden = true
  updateButton()
})
