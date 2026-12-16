// ProofLedger – opening animation (once per browser session)
//
// The seal's dashed ring appears dash by dash in the middle of the screen, the blue disc
// pops in, the check mark is drawn, then the seal flies to the logo in the header and the
// page appears. A click or a key press skips it. index.html decides whether it plays
// (class "intro-pending"): not again in the same session, never with "reduce motion".

const root = document.documentElement
const STORAGE_KEY = 'proofledger-intro-seen'
const DASHES = 22
const DASH_DELAY = 40 // ms between dashes

if (root.classList.contains('intro-pending')) play()

function sealSvg() {
  const r = 15.5
  const c = 17
  const seg = 2.2 / r
  let arcs = ''
  for (let i = 0; i < DASHES; i++) {
    const a0 = -Math.PI / 2 + (i * 2 * Math.PI) / DASHES
    const a1 = a0 + seg
    const p = (a) => `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`
    arcs += `<path class="intro-dash" style="transition-delay:${i * DASH_DELAY}ms" d="M${p(a0)} A${r} ${r} 0 0 1 ${p(a1)}"/>`
  }
  return `<svg viewBox="0 0 34 34" aria-hidden="true">${arcs}<circle class="intro-fill" cx="17" cy="17" r="12"/><path class="intro-check" d="M11.5 17.3l3.6 3.6 7.4-7.6"/></svg>`
}

function play() {
  const overlay = document.createElement('div')
  overlay.className = 'intro-overlay'
  overlay.innerHTML = sealSvg()
  document.body.append(overlay)
  const seal = overlay.querySelector('svg')
  const timers = []
  let finished = false

  const ringDone = DASHES * DASH_DELAY + 150
  requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add('ring')))
  timers.push(setTimeout(() => overlay.classList.add('filled'), ringDone))
  timers.push(setTimeout(() => finish(true), ringDone + 700))

  function finish(fly) {
    if (finished) return
    finished = true
    timers.forEach(clearTimeout)
    try {
      sessionStorage.setItem(STORAGE_KEY, '1')
    } catch {
      // ignore
    }
    if (fly) {
      // fly the big seal onto the small logo in the header
      const target = document.querySelector('.logo svg').getBoundingClientRect()
      const from = seal.getBoundingClientRect()
      const dx = target.left + target.width / 2 - (from.left + from.width / 2)
      const dy = target.top + target.height / 2 - (from.top + from.height / 2)
      seal.style.transform = `translate(${dx}px, ${dy}px) scale(${target.width / from.width})`
    }
    root.classList.remove('intro-pending') // the page appears under the fading overlay
    overlay.classList.add('out')
    setTimeout(() => overlay.remove(), 800)
    window.removeEventListener('keydown', skip)
  }

  function skip() {
    finish(false)
  }
  overlay.addEventListener('click', skip)
  window.addEventListener('keydown', skip)
}
