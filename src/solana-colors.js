// Solana's brand colours, repeating across the screen: purple → green → purple … every WAVE px.
// The dot background (dots.js) and the card glow (glow.js + style.css) use the same pattern,
// so a card edge and the dots under it light up in the same colour.

export const WAVE = 220
const PURPLE = [153, 69, 255] // #9945FF
const GREEN = [20, 241, 149] // #14F195

export function solanaColorAt(x) {
  const t = 0.5 - 0.5 * Math.cos((2 * Math.PI * x) / WAVE)
  const [r, g, b] = PURPLE.map((p, i) => Math.round(p + (GREEN[i] - p) * t))
  return `rgb(${r}, ${g}, ${b})`
}
