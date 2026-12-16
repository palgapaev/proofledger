// TEMPORARY Solana test page (step 2): connect Phantom, send one devnet transaction
import './style.css'
import * as solana from './solana.js'

const log = document.querySelector('#log')
const who = document.querySelector('#who')
const connectBtn = document.querySelector('#connect-btn')
const sendBtn = document.querySelector('#send-btn')
let connection = null

function write(line) {
  log.textContent += line + '\n'
}

// For testing from the browser console
window.__proofstamp = solana

connectBtn.addEventListener('click', async () => {
  try {
    connection = await solana.connectWallet()
    who.textContent = `Connected: ${connection.wallet.name} – ${connection.account.address}`
    write('Connected to ' + connection.wallet.name)
    sendBtn.disabled = false
  } catch (err) {
    console.error(err)
    write(err.message === 'NO_WALLET' ? 'No Solana wallet found. Is Phantom installed?' : 'Connect failed: ' + err.message)
  }
})

sendBtn.addEventListener('click', async () => {
  sendBtn.disabled = true
  try {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('test ' + Date.now())))
    const reference = solana.hashToReference(hash)
    write('Reference: ' + reference)
    const instructions = solana.buildInstructions(connection.account.address, reference, `${solana.MEMO_PREFIX} TEST ${reference}`)
    const sim = await solana.simulate(connection.account.address, instructions)
    write('Simulation: ' + (sim.err ? 'FAILED ' + JSON.stringify(sim.err) : 'OK'))
    if (sim.err) return
    write('Asking Phantom to sign…')
    const t0 = performance.now()
    const sig = await solana.signAndSend(connection, instructions)
    write('Sent! Signature: ' + sig)
    write('Explorer: ' + solana.explorerTxUrl(sig))
    // Wait until the network can find it by reference
    for (let i = 0; i < 30; i++) {
      const found = await solana.findByReference(reference)
      if (found.length) {
        write(`Found by reference after ${((performance.now() - t0) / 1000).toFixed(1)} s, memo: ${found[0].memo}`)
        const info = await solana.getSignerAndTime(sig)
        write('Signer: ' + info?.signer + ', time: ' + (info?.blockTime ? new Date(info.blockTime * 1000).toLocaleString() : '?'))
        return
      }
      await new Promise((r) => setTimeout(r, 1000))
    }
    write('Not found by reference yet (try again in a moment).')
  } catch (err) {
    console.error(err)
    write('Error: ' + (err.message || err))
  } finally {
    sendBtn.disabled = false
  }
})
