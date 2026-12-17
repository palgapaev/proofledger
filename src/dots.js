// ProofLedger – dotted background that gently moves away from the mouse
//
// One <canvas> behind the page. It only redraws while the dots are moving, so a still
// page costs nothing. Phones (no mouse) and "reduce motion" get the same dots, standing still.
// Around the mouse the dots light up in Solana colours and link up into short horizontal chains.

import { solanaColorAt } from './solana-colors.js'

const GAP = 26 // distance between dots (px)
const RADIUS = 1.8 // dot size (px)
const SIGMA = 70 // how wide the soft effect around the mouse is (px)
const PUSH = 10 // how far the nearest dots move away (px)
const REACH = SIGMA * 3
const TWO_SIGMA2 = 2 * SIGMA * SIGMA

const root = document.documentElement
const canvas = document.createElement('canvas')
canvas.className = 'bg-dots'
canvas.setAttribute('aria-hidden', 'true')
document.body.prepend(canvas)
const ctx = canvas.getContext('2d')

const still = window.matchMedia('(prefers-reduced-motion: reduce)')
let width = 0
let height = 0
let dots = []
let links = [] // each dot and its right-hand neighbour
let colors = { dot: '#9fc3e6' }
const mouse = { x: -9999, y: -9999 }
let frame = 0

function readColors() {
  const css = getComputedStyle(root)
  colors = { dot: css.getPropertyValue('--rule-strong').trim() || colors.dot }
}

function build() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  width = window.innerWidth
  height = window.innerHeight
  canvas.width = width * dpr
  canvas.height = height * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  dots = []
  links = []
  for (let y = GAP / 2; y < height; y += GAP) {
    let left = null
    for (let x = GAP / 2; x < width; x += GAP) {
      const dot = { x, y, ox: 0, oy: 0, glow: 0, color: solanaColorAt(x) }
      dots.push(dot)
      if (left) links.push({ a: left, b: dot, color: solanaColorAt(x - GAP / 2) })
      left = dot
    }
  }
  draw()
}

function draw() {
  frame = 0
  ctx.clearRect(0, 0, width, height)
  let moving = false
  for (const d of dots) {
    const dx = d.x - mouse.x
    const dy = d.y - mouse.y
    const d2 = dx * dx + dy * dy
    let tx = 0
    let ty = 0
    let tg = 0
    if (d2 < REACH * REACH) {
      const strength = Math.exp(-d2 / TWO_SIGMA2) // soft, no hard edge
      const dist = Math.sqrt(d2) || 1
      tx = (dx / dist) * PUSH * strength
      ty = (dy / dist) * PUSH * strength
      tg = strength
    }
    d.ox += (tx - d.ox) * 0.15
    d.oy += (ty - d.oy) * 0.15
    d.glow += (tg - d.glow) * 0.15
    if (Math.abs(tx - d.ox) > 0.03 || Math.abs(ty - d.oy) > 0.03 || Math.abs(tg - d.glow) > 0.005) moving = true
  }

  // chains: only near the mouse, where both ends glow
  ctx.lineWidth = 1
  for (const l of links) {
    const glow = Math.min(l.a.glow, l.b.glow)
    if (glow < 0.02) continue
    ctx.globalAlpha = glow * 0.8
    ctx.strokeStyle = l.color
    ctx.beginPath()
    ctx.moveTo(l.a.x + l.a.ox, l.a.y + l.a.oy)
    ctx.lineTo(l.b.x + l.b.ox, l.b.y + l.b.oy)
    ctx.stroke()
  }

  for (const d of dots) {
    const x = d.x + d.ox
    const y = d.y + d.oy
    const r = RADIUS + d.glow * 1.1
    ctx.globalAlpha = 0.45 * (1 - d.glow)
    ctx.fillStyle = colors.dot
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    if (d.glow > 0.003) {
      ctx.globalAlpha = d.glow
      ctx.fillStyle = d.color
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.globalAlpha = 1
  if (moving) frame = requestAnimationFrame(draw)
}

function redraw() {
  if (!frame) frame = requestAnimationFrame(draw)
}

window.addEventListener(
  'pointermove',
  (e) => {
    if (e.pointerType !== 'mouse' || still.matches) return
    mouse.x = e.clientX
    mouse.y = e.clientY
    redraw()
  },
  { passive: true }
)
document.addEventListener('pointerleave', () => {
  mouse.x = mouse.y = -9999
  redraw()
})

let resizeTimer = 0
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(build, 150)
})

// Follow the light / dark mode switch
new MutationObserver(() => {
  readColors()
  redraw()
}).observe(root, { attributes: true, attributeFilter: ['data-theme'] })

readColors()
build()
