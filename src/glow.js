// ProofLedger – soft glow on cards that follows the mouse
// Sets the mouse position (--mx, --my) on each card near the pointer, and --glow to the Solana
// colour under the mouse (same pattern as the dots). The look is in style.css.

import { solanaColorAt } from './solana-colors.js'

const CARDS = '.sheet, .drop-zone'

window.addEventListener(
  'pointermove',
  (e) => {
    if (e.pointerType !== 'mouse') return
    document.documentElement.style.setProperty('--glow', solanaColorAt(e.clientX))
    for (const card of document.querySelectorAll(CARDS)) {
      const r = card.getBoundingClientRect()
      if (e.clientY < r.top - 400 || e.clientY > r.bottom + 400) continue // far away: skip
      card.style.setProperty('--mx', `${e.clientX - r.left}px`)
      card.style.setProperty('--my', `${e.clientY - r.top}px`)
    }
  },
  { passive: true }
)
