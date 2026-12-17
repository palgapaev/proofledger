// ProofLedger – tabs + Ledger page (the bookkeeper's side)
import './style.css'
import './ledger.css'
import './dots.js'
import './intro.js'
import './glow.js'
import './network.js'
import * as solana from './solana.js'
import * as L from './ledger.js'
import { connectTestWallet } from './test-wallet.js'
import { giveTestSol, alreadyGiven } from './sponsor.js'
import { sealMark, rotationFromHash } from './seals.js'

const $ = (selector) => document.querySelector(selector)

// ---------- Tabs (Ledger / Audit) ----------
const tabs = document.querySelectorAll('.tab')
tabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    tabs.forEach((t) => t.classList.toggle('active', t === tab))
    $('#ledger-view').hidden = tab.dataset.tab !== 'ledger'
    $('#audit-view').hidden = tab.dataset.tab !== 'audit'
  })
})

// ---------- Small helpers ----------
// type: 'info' | 'success' | 'error'; link: optional { href, text }
function showStatus(el, type, message, link) {
  el.className = `status ${type}`
  el.textContent = message
  if (link) {
    el.append(' ')
    const a = document.createElement('a')
    a.href = link.href
    a.textContent = link.text
    a.target = '_blank'
    a.rel = 'noopener'
    el.append(a)
  }
  el.hidden = false
}

function cell(text, className) {
  const td = document.createElement('td')
  td.textContent = text
  if (className) td.className = className
  return td
}

function download(text, filename, type) {
  const blob = new Blob([text], { type })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function formatTime(unixSeconds) {
  if (!unixSeconds) return 'waiting for confirmation'
  return new Date(unixSeconds * 1000).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// 940 → "0.9 s"
function sealSeconds(ms) {
  return `${(ms / 1000).toFixed(1)} s`
}

function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function fileSafe(text) {
  return text.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'ledger'
}

function friendlyError(err) {
  const text = String(err?.message || err)
  if (text.startsWith('Solana rejected')) return text + ' Nothing was posted. Please send me a screenshot of the console (Cmd + Option + J).'
  if (/reject|denied|cancel|4001/i.test(text)) return 'You cancelled the transaction in the wallet. Nothing was posted.'
  if (text === 'NO_WALLET') return 'No Solana wallet found. Install Phantom or MetaMask (with a Solana account) and refresh the page.'
  if (text === 'WALLET_NO_DEVNET')
    return 'Your wallet does not offer Solana Devnet, so it would check the entry on Solana Mainnet. In MetaMask, turn on test networks in the settings and try again, or use Phantom.'
  if (text === 'BLOCKHASH') return 'Solana devnet was busy and did not accept the transaction in time. Nothing was posted. Please press Post again.'
  if (text === 'NO_SOL') return 'The wallet has no test SOL to pay the network fee. Use "Get test SOL" or the faucet, then try again.'
  if (text === 'NO_MEMO_PROGRAM') return 'Could not find the Solana memo program on devnet. Please send me a screenshot of the console (Cmd + Option + J).'
  if (text === 'TX_FAILED') return 'Solana rejected the transaction. Nothing was posted. Please try again.'
  if (/fetch|network|Failed to/i.test(text)) return 'Could not reach Solana devnet. Check your internet connection and try again.'
  return 'Something went wrong: ' + text
}

// ---------- What the page remembers ----------
let connection = null // { wallet, account } from the wallet
let ledger = null // the open ledger (see ledger.js createLedger)
let reversing = null // the entry being reversed, if any
let posting = false
let justPosted = null // number of the entry that was just stamped (for the animation)

const storageKey = (wallet) => `proofledger-ledger-${wallet}`

function saveLedger() {
  try {
    localStorage.setItem(storageKey(ledger.wallet), L.ledgerToJson(ledger))
  } catch {
    // Storage blocked: the downloaded ledger file is the backup
  }
}

function loadLedger(wallet) {
  try {
    const text = localStorage.getItem(storageKey(wallet))
    return text ? L.parseLedgerFile(text) : null
  } catch {
    return null
  }
}

// ---------- Progress rail: wallet → ledger → entries ----------
function updateSteps() {
  const states = !connection
    ? { wallet: 'current', ledger: 'todo', entries: 'todo' }
    : !ledger
      ? { wallet: 'done', ledger: 'current', entries: 'todo' }
      : { wallet: 'done', ledger: 'done', entries: ledger.entries.length ? 'done' : 'current' }
  for (const li of document.querySelectorAll('#progress li')) li.dataset.state = states[li.dataset.step]
}

// ---------- Account suggestions ----------
$('#account-list').append(
  ...L.COMMON_ACCOUNTS.map((name) => {
    const option = document.createElement('option')
    option.value = name
    return option
  })
)

// ---------- 1. Wallet ----------
$('#connect-btn').addEventListener('click', async () => {
  const button = $('#connect-btn')
  button.disabled = true
  button.textContent = 'Connecting…'
  $('#wallet-status').hidden = true
  $('#open-in').hidden = true
  try {
    connection = await solana.connectWallet()
    console.log('[ProofLedger] wallet:', connection.wallet.name, 'chains:', connection.wallet.chains, 'features:', Object.keys(connection.wallet.features))
    await showWallet()
  } catch (err) {
    console.error(err)
    if (String(err?.message) === 'NO_WALLET' && isPhone()) showOpenInApp()
    else showStatus($('#wallet-status'), 'error', friendlyError(err))
  } finally {
    button.disabled = false
    button.textContent = 'Connect wallet'
  }
})

// Phone browsers have no wallet extensions. Offer to open this page inside the wallet app's own browser.
function isPhone() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform))
}

function showOpenInApp() {
  const url = location.origin + location.pathname
  $('#open-phantom').href = 'https://phantom.app/ul/browse/' + encodeURIComponent(url) + '?ref=' + encodeURIComponent(location.origin)
  $('#open-metamask').href = 'https://metamask.app.link/dapp/' + location.host + location.pathname
  $('#open-in').hidden = false
}

$('#test-wallet-btn').addEventListener('click', async () => {
  $('#wallet-status').hidden = true
  $('#open-in').hidden = true
  try {
    connection = await connectTestWallet()
    await showWallet()
    await topUpNewTestWallet()
  } catch (err) {
    console.error(err)
    showStatus($('#wallet-status'), 'error', friendlyError(err))
  }
})

// A brand-new built-in test wallet gets 0.02 SOL from the demo faucet (src/sponsor.js),
// so it can post right away – no public faucet, no GitHub login.
async function topUpNewTestWallet() {
  if (!connection?.wallet.isTestWallet) return
  const addr = connection.account.address
  if (alreadyGiven(addr)) return
  const sol = await solana.getBalanceSol(addr).catch(() => null)
  if (sol === null || sol >= 0.005) return
  const status = $('#airdrop-status')
  showStatus(status, 'info', 'New test wallet: getting free test SOL for it…')
  try {
    await giveTestSol(addr)
    status.hidden = true
  } catch (err) {
    console.warn('[ProofLedger] demo faucet could not give SOL', err)
    status.hidden = true // the "Get test SOL" button and the faucet link are still there
  }
  await refreshBalance()
}

$('#airdrop-btn').addEventListener('click', async () => {
  const button = $('#airdrop-btn')
  const status = $('#airdrop-status')
  button.disabled = true
  button.textContent = 'Getting test SOL…'
  try {
    // First the demo faucet (once per wallet), then devnet's own airdrop
    let done = false
    if (!alreadyGiven(connection.account.address)) {
      try {
        await giveTestSol(connection.account.address)
        done = true
      } catch (err) {
        console.warn('[ProofLedger] demo faucet could not give SOL', err)
      }
    }
    if (!done) await solana.requestTestSol(connection.account.address)
    status.hidden = true
    await refreshBalance()
  } catch (err) {
    console.error(err)
    showStatus(
      status,
      'error',
      'Devnet did not give test SOL right now (it limits free requests). Copy the address and use the faucet instead.',
      { href: solana.FAUCET_URL, text: 'Open the faucet' }
    )
  } finally {
    button.disabled = false
    button.textContent = 'Get test SOL'
  }
})

$('#copy-address-btn').addEventListener('click', async () => {
  const button = $('#copy-address-btn')
  try {
    await navigator.clipboard.writeText(connection.account.address)
    button.textContent = 'Copied!'
  } catch {
    button.textContent = 'Copy failed'
  }
  setTimeout(() => (button.textContent = 'Copy address'), 1500)
})

$('#disconnect-btn').addEventListener('click', async () => {
  await solana.disconnectWallet(connection)
  connection = null
  ledger = null
  $('#wallet-off').hidden = false
  $('#wallet-on').hidden = true
  $('#setup-card').hidden = true
  $('#ledger-area').hidden = true
  updateSteps()
})

async function showWallet() {
  const addr = connection.account.address
  $('#wallet-off').hidden = true
  $('#wallet-on').hidden = false
  $('#wallet-name').textContent = connection.wallet.name
  $('#airdrop-status').hidden = true
  const link = $('#wallet-address')
  link.textContent = addr
  link.href = solana.explorerAddressUrl(addr)
  await refreshBalance()

  ledger = loadLedger(addr)
  if (ledger) showLedger()
  else showSetup()
}

async function refreshBalance() {
  if (!connection) return
  const balanceEl = $('#wallet-balance')
  try {
    const sol = await solana.getBalanceSol(connection.account.address)
    balanceEl.textContent = `${sol.toLocaleString('en-GB', { maximumFractionDigits: 4 })} SOL (devnet)`
    $('#faucet-link').href = solana.FAUCET_URL
    $('#sol-help').hidden = sol >= 0.01
  } catch (err) {
    console.error(err)
    balanceEl.textContent = 'balance unavailable'
  }
}

// ---------- 2. Start or continue a ledger ----------
function showSetup() {
  $('#setup-card').hidden = false
  $('#ledger-area').hidden = true
  $('#setup-status').hidden = true
  updateSteps()
  $('#company-input').focus()
}

$('#create-btn').addEventListener('click', () => {
  const company = $('#company-input').value.trim()
  if (company.length < 2) {
    showStatus($('#setup-status'), 'error', 'Please enter the company name.')
    return
  }
  ledger = L.createLedger(company, connection.account.address)
  saveLedger()
  showLedger()
})

$('#import-input').addEventListener('change', async () => {
  const file = $('#import-input').files[0]
  $('#import-input').value = ''
  if (!file) return
  try {
    const data = L.parseLedgerFile(await file.text())
    if (data.wallet !== connection.account.address) {
      showStatus(
        $('#setup-status'),
        'error',
        `This ledger belongs to the wallet ${data.wallet}. Connect that wallet to continue posting to it.`
      )
      return
    }
    ledger = data
    setDownloadedCount(ledger.entries.length) // this file already holds every entry
    saveLedger()
    showLedger()
  } catch (err) {
    showStatus($('#setup-status'), 'error', err.message)
  }
})

$('#new-ledger-btn').addEventListener('click', () => {
  const ok = window.confirm(
    'Start a new, empty ledger for this wallet?\n\nDownload the current ledger file first – without it, the current ledger cannot be audited.'
  )
  if (!ok) return
  try {
    localStorage.removeItem(storageKey(ledger.wallet))
  } catch {
    // ignore
  }
  ledger = null
  $('#company-input').value = ''
  showSetup()
})

// ---------- 3. The ledger ----------
function showLedger() {
  $('#setup-card').hidden = true
  $('#ledger-area').hidden = false
  $('#company-name').textContent = ledger.company
  $('#ledger-id').textContent = ledger.ledgerId
  if (!$('#entry-date').value) $('#entry-date').value = today()
  renderJournal()
}

function renderJournal() {
  const body = $('#journal-body')
  body.replaceChildren()
  const reversedBy = new Map()
  for (const e of ledger.entries) if (e.reverses) reversedBy.set(e.reverses, e.n)

  for (const e of ledger.entries) {
    const tr = document.createElement('tr')
    if (reversedBy.has(e.n)) tr.className = 'reversed'

    // The seal in the margin – links to the transaction on Solana
    const sealCell = document.createElement('td')
    sealCell.className = 'seal-cell'
    const mark = sealMark(e.postedAt ? 'stamped' : 'none', rotationFromHash(e.hash))
    if (e.n === justPosted) mark.classList.add('stamping')
    if (e.signature) {
      const link = document.createElement('a')
      link.className = 'seal-link'
      link.href = solana.explorerTxUrl(e.signature)
      link.target = '_blank'
      link.rel = 'noopener'
      link.title = `Sealed ${formatTime(e.postedAt)} – view on Solana`
      link.append(mark)
      sealCell.append(link)
    } else {
      sealCell.append(mark)
    }

    const desc = cell(e.description)
    if (e.reverses) {
      const tag = document.createElement('span')
      tag.className = 'tag'
      tag.textContent = `Reverses #${e.reverses}`
      desc.append(document.createElement('br'), tag)
    }
    if (reversedBy.has(e.n)) {
      const tag = document.createElement('span')
      tag.className = 'tag'
      tag.textContent = `Reversed by #${reversedBy.get(e.n)}`
      desc.append(document.createElement('br'), tag)
    }

    const sealed = document.createElement('td')
    sealed.className = 'sealed'
    const time = document.createElement('div')
    time.textContent = formatTime(e.postedAt)
    if (e.sealMs) time.textContent += ` · sealed in ${sealSeconds(e.sealMs)}`
    sealed.append(time)
    if (e.signature) {
      const a = document.createElement('a')
      a.href = solana.explorerTxUrl(e.signature)
      a.target = '_blank'
      a.rel = 'noopener'
      a.textContent = 'View on Solana'
      sealed.append(a)
    }

    const action = document.createElement('td')
    if (!e.reverses && !reversedBy.has(e.n)) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'link-btn small'
      btn.textContent = 'Reverse'
      btn.addEventListener('click', () => startReversal(e))
      action.append(btn)
    }

    tr.append(
      sealCell,
      cell(String(e.n), 'no'),
      cell(e.date, 'nowrap'),
      desc,
      cell(e.debit),
      cell(e.credit),
      cell(L.formatAmount(e.amount), 'num amount'),
      sealed,
      action
    )
    body.append(tr)
  }
  justPosted = null

  const count = ledger.entries.length
  $('#journal-table').hidden = count === 0
  $('#empty-journal').hidden = count > 0
  $('#entry-count').textContent = count ? `${count} ${count === 1 ? 'entry' : 'entries'}` : ''
  renderBalances()
  updateDownloadReminder()
  updateSteps()
}

// Trial balance: each account's balance in the Debit or the Credit column
function renderBalances() {
  const balances = L.accountBalances(ledger.entries)
  $('#balances-card').hidden = balances.length === 0
  const body = $('#balances-body')
  body.replaceChildren()
  let debitTotal = 0
  let creditTotal = 0
  for (const b of balances) {
    const cents = Math.round(b.balance * 100)
    if (cents > 0) debitTotal += cents
    else creditTotal -= cents
    const tr = document.createElement('tr')
    tr.append(
      cell(b.account),
      cell(cents > 0 ? L.formatAmount(cents / 100) : cents === 0 ? '–' : '', 'num'),
      cell(cents < 0 ? L.formatAmount(-cents / 100) : cents === 0 ? '–' : '', 'num')
    )
    body.append(tr)
  }
  $('#balances-total').textContent = L.formatAmount(debitTotal / 100)
  $('#balances-total-credit').textContent = L.formatAmount(creditTotal / 100)
}

// ---------- T-account: the amount appears on both sides while typing ----------
function updateTAccount() {
  const amount = L.normalizeAmount($('#entry-amount').value)
  const text = amount ? L.formatAmount(amount) : '0.00 €'
  for (const id of ['#t-debit-amount', '#t-credit-amount']) {
    $(id).textContent = text
    $(id).classList.toggle('filled', !!amount)
  }
}
$('#entry-amount').addEventListener('input', updateTAccount)

// ---------- Reversals (storno) ----------
const lockable = ['#entry-amount', '#entry-debit', '#entry-credit']

function startReversal(entry) {
  reversing = entry
  $('#entry-date').value = today()
  $('#entry-description').value = `Reversal of #${entry.n}: ${entry.description}`.slice(0, 120)
  $('#entry-debit').value = entry.credit // debit and credit swap places
  $('#entry-credit').value = entry.debit
  $('#entry-amount').value = entry.amount
  updateTAccount()
  lockable.forEach((s) => ($(s).readOnly = true))
  $('#reverse-text').textContent = `Reversing entry #${entry.n}. Debit and credit are swapped, the amount stays the same.`
  $('#reverse-banner').hidden = false
  $('#post-status').hidden = true
  $('#entry-description').scrollIntoView({ behavior: 'smooth', block: 'center' })
}

function clearForm() {
  reversing = null
  lockable.forEach((s) => ($(s).readOnly = false))
  $('#reverse-banner').hidden = true
  $('#entry-description').value = ''
  $('#entry-debit').value = ''
  $('#entry-credit').value = ''
  $('#entry-amount').value = ''
  updateTAccount()
}

$('#reverse-cancel').addEventListener('click', () => {
  clearForm()
  $('#post-status').hidden = true
})

// ---------- Posting steps: Fingerprint → Signed → Sent → Confirmed ----------
const STEPS = ['fingerprint', 'signed', 'sent', 'confirmed']
let stepStartedAt = 0
let barTimer = null

// The green bar: jumps to each finished step, then slowly creeps towards the next one
function moveBar(fraction, ms, easing = 'cubic-bezier(0.2, 0.8, 0.3, 1)') {
  const fill = $('#post-bar-fill')
  fill.style.transition = `width ${ms}ms ${easing}`
  fill.style.width = `${(fraction * 100).toFixed(1)}%`
}

function barReached(stepsDone) {
  clearTimeout(barTimer)
  moveBar(stepsDone / STEPS.length, 280)
  if (stepsDone < STEPS.length) {
    // while the next step runs, keep moving – most of the way to it, never past it
    barTimer = setTimeout(() => moveBar((stepsDone + 0.85) / STEPS.length, 2500), 300)
  }
}

function stepsStart() {
  const items = $('#post-steps').children
  for (const li of items) {
    li.dataset.state = 'todo'
    li.querySelector('.step-time').textContent = ''
  }
  items[0].dataset.state = 'current'
  $('#post-progress').hidden = false
  $('#post-progress').dataset.state = 'running'
  moveBar(0, 0)
  void $('#post-bar-fill').offsetWidth // start the bar from 0
  barReached(0)
  stepStartedAt = performance.now()
}

// Marks a step as done and shows how long it took. `at` = when it really finished (optional)
function stepDone(name, at = performance.now()) {
  const items = $('#post-steps').children
  const i = STEPS.indexOf(name)
  items[i].dataset.state = 'done'
  items[i].querySelector('.step-time').textContent = `${(Math.max(0, at - stepStartedAt) / 1000).toFixed(2)} s`
  stepStartedAt = at
  if (items[i + 1]) items[i + 1].dataset.state = 'current'
  barReached(i + 1)
  if (i + 1 === STEPS.length) $('#post-progress').dataset.state = 'done'
}

function stepsFailed() {
  clearTimeout(barTimer)
  const current = $('#post-steps li[data-state="current"]')
  if (current) current.dataset.state = 'failed'
  $('#post-progress').dataset.state = 'failed'
  const fill = $('#post-bar-fill')
  fill.style.transition = 'none'
  fill.style.width = getComputedStyle(fill).width // stop where it is
}

// ---------- Reminder: download the ledger file ----------
// Remembers how many entries the last downloaded file had (per ledger, in this browser)
const downloadedKey = () => `proofledger-downloaded-${ledger.ledgerId}`

function getDownloadedCount() {
  try {
    return Number(localStorage.getItem(downloadedKey())) || 0
  } catch {
    return 0
  }
}

function setDownloadedCount(n) {
  try {
    localStorage.setItem(downloadedKey(), String(n))
  } catch {
    // ignore
  }
}

function updateDownloadReminder() {
  const missing = ledger.entries.length - getDownloadedCount()
  $('#download-reminder').hidden = missing <= 0
  if (missing > 0) {
    $('#download-reminder-text').textContent =
      `${missing} ${missing === 1 ? 'entry is' : 'entries are'} not in a downloaded ledger file yet. ` +
      'Download it now: it is the only full copy.'
  }
}

function downloadLedgerFile() {
  download(L.ledgerToJson(ledger), `${fileSafe(ledger.company)}-ledger.json`, 'application/json')
  setDownloadedCount(ledger.entries.length)
  updateDownloadReminder()
}

// ---------- 4. Post an entry ----------
function readForm() {
  const date = $('#entry-date').value
  const description = $('#entry-description').value.trim().replace(/\s+/g, ' ')
  const debit = $('#entry-debit').value.trim().replace(/\s+/g, ' ')
  const credit = $('#entry-credit').value.trim().replace(/\s+/g, ' ')
  const amount = L.normalizeAmount($('#entry-amount').value)

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'Please choose the date.' }
  if (!amount) return { error: 'Please enter a positive amount, for example 1200 or 85.20.' }
  if (!description) return { error: 'Please describe the entry.' }
  if (!debit || !credit) return { error: 'Please fill in both the debit and the credit account.' }
  if (debit.toLowerCase() === credit.toLowerCase()) return { error: 'Debit and credit must be different accounts.' }

  return {
    entry: {
      n: ledger.entries.length + 1,
      date,
      description,
      debit,
      credit,
      amount,
      reverses: reversing ? reversing.n : null,
    },
  }
}

$('#post-btn').addEventListener('click', async () => {
  if (posting || !ledger || !connection) return
  const status = $('#post-status')
  const button = $('#post-btn')
  const { entry, error } = readForm()
  if (error) {
    showStatus(status, 'error', error)
    return
  }
  if (connection.account.address !== ledger.wallet) {
    showStatus(status, 'error', 'The connected wallet is not the wallet of this ledger.')
    return
  }

  posting = true
  button.disabled = true
  button.textContent = 'Posting…'
  stepsStart()
  try {
    entry.hash = await L.nextEntryHash(ledger, entry)
    const memo = L.memoText(ledger.ledgerId, entry.n, entry.hash)
    stepDone('fingerprint')

    showStatus(status, 'info', 'Checking the transaction with Solana…')
    const problem = await solana.simulateMemo(connection.account.address, memo)
    if (problem === 'NO_SOL') {
      showStatus(status, 'error', 'The wallet has no test SOL to pay the network fee. Get free devnet SOL, then try again.', {
        href: solana.FAUCET_URL,
        text: 'Open the faucet',
      })
      stepsFailed()
      return
    }
    if (problem) throw new Error(problem)

    showStatus(status, 'info', 'Approve the transaction in your wallet…')
    let sig
    try {
      sig = await solana.sendMemo(connection, memo, () => stepDone('signed'))
    } catch (err) {
      if (err.message !== 'BLOCKHASH') throw err
      showStatus(status, 'info', 'Devnet was busy – trying once more…')
      await new Promise((r) => setTimeout(r, 1500))
      sig = await solana.sendMemo(connection, memo, () => stepDone('signed')) // the wallet may ask to approve again
    }
    entry.signature = sig
    stepDone('sent')

    showStatus(status, 'info', 'Sent. Waiting for Solana to confirm…')
    let confirmed = true
    try {
      entry.postedAt = await solana.waitForConfirmation(sig)
      entry.sealMs = Math.round(solana.lastConfirmedAt - solana.lastSendStartedAt)
      stepDone('confirmed', solana.lastConfirmedAt)
    } catch (err) {
      if (err.message === 'TX_FAILED') throw err
      confirmed = false
      entry.postedAt = null
    }

    ledger.entries.push(entry)
    justPosted = entry.n
    saveLedger()
    clearForm()
    renderJournal()
    refreshBalance()
    if (confirmed) {
      showStatus(status, 'success', `Entry #${entry.n} is posted and sealed on Solana in ${sealSeconds(entry.sealMs)} (${formatTime(entry.postedAt)}).`, {
        href: solana.explorerTxUrl(sig),
        text: 'View on Solana Explorer',
      })
    } else {
      showStatus(status, 'info', `Entry #${entry.n} was sent but Solana has not confirmed it yet. Check it on the Explorer in a minute.`, {
        href: solana.explorerTxUrl(sig),
        text: 'View on Solana Explorer',
      })
    }
  } catch (err) {
    console.error(err)
    stepsFailed()
    showStatus(status, 'error', friendlyError(err))
  } finally {
    posting = false
    button.disabled = false
    button.textContent = 'Post and seal on Solana'
  }
})

// ---------- Downloads ----------
$('#download-json-btn').addEventListener('click', downloadLedgerFile)
$('#download-reminder-btn').addEventListener('click', downloadLedgerFile)
$('#download-csv-btn').addEventListener('click', () => {
  // BOM so Excel reads € and Estonian letters correctly
  download('﻿' + L.ledgerToCsv(ledger), `${fileSafe(ledger.company)}-journal.csv`, 'text/csv')
})
