// ProofLedger – seal marks (the stamp printed in the ledger margin)
//
// kind:
//   stamped – blue seal (Ledger page)
//   ok      – green seal, intact (Audit)
//   warn    – amber seal with "!" (Audit)
//   broken  – red seal with a crack (Audit: changed / replaced)
//   missing – empty dashed ring: the seal is on Solana but the entry is gone
//   none    – faint dotted ring: never sealed

const NS = 'http://www.w3.org/2000/svg'

function el(name, attrs) {
  const node = document.createElementNS(NS, name)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  return node
}

// A small rotation taken from the fingerprint, so every stamp sits a little differently
export function rotationFromHash(hash) {
  if (!hash) return -6
  return (parseInt(hash.slice(0, 2), 16) % 25) - 12
}

export function sealMark(kind, rotation = -6) {
  const wrap = document.createElement('span')
  wrap.className = `seal-mark ${kind}`
  const svg = el('svg', { viewBox: '0 0 34 34', width: '34', height: '34', 'aria-hidden': 'true' })
  svg.style.transform = `rotate(${rotation}deg)`

  if (kind === 'none') {
    svg.append(el('circle', { cx: 17, cy: 17, r: 14, class: 's-ring', 'stroke-width': 1.2, 'stroke-dasharray': '1 3' }))
  } else if (kind === 'missing') {
    svg.append(el('circle', { cx: 17, cy: 17, r: 15, class: 's-ring', 'stroke-width': 1.5, 'stroke-dasharray': '3 2.5' }))
    svg.append(el('path', { d: 'M12 17h10', class: 's-line', 'stroke-width': 2, 'stroke-linecap': 'round' }))
  } else {
    svg.append(el('circle', { cx: 17, cy: 17, r: 15.5, class: 's-ring', 'stroke-width': 1.5, 'stroke-dasharray': '2.2 2.2' }))
    svg.append(el('circle', { cx: 17, cy: 17, r: 12, class: 's-fill' }))
    if (kind === 'broken') {
      svg.append(
        el('path', {
          d: 'M13 4.5l3.5 7-3 4 5 5.5-2 4.5 3 4',
          class: 's-crack',
          'stroke-width': 2.2,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        })
      )
    } else if (kind === 'warn') {
      svg.append(el('path', { d: 'M17 10.5v8M17 23v.2', class: 's-mark', 'stroke-width': 2.6, 'stroke-linecap': 'round' }))
    } else {
      svg.append(
        el('path', {
          d: 'M11.5 17.3l3.6 3.6 7.4-7.6',
          class: 's-mark',
          'stroke-width': 2.4,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        })
      )
    }
  }
  wrap.append(svg)
  return wrap
}
