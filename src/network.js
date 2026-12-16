// ProofLedger – live Solana connection badge in the header
// Asks devnet for the current slot every 1.5 s (only while the tab is visible).
// Green = live, amber = connecting, red = offline after a few failed tries.

import { rpc } from './solana.js'

const badge = document.querySelector('#net-status')
const label = badge.querySelector('.net-label')
const slotText = badge.querySelector('.net-slot')
let fails = 0

async function tick() {
  if (document.hidden) return
  try {
    const slot = await rpc.getSlot({ commitment: 'confirmed' }).send()
    fails = 0
    badge.dataset.state = 'live'
    label.textContent = 'Solana devnet · live'
    slotText.textContent = `slot ${Number(slot).toLocaleString('en-GB')}`
  } catch {
    fails++
    badge.dataset.state = fails > 2 ? 'offline' : 'connecting'
    if (fails > 2) label.textContent = 'Solana devnet · offline'
  }
}

tick()
setInterval(tick, 1500)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tick()
})
