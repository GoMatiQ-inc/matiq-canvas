import { Color, Gradient } from 'fabric'

/** Fold retained stop opacity into the color serialized by the pinned Fabric SVG writer. */
export function normalizeSvgGradientOpacity(value: unknown): void {
  if (!(value instanceof Gradient)) return
  const stops = value.colorStops as (typeof value.colorStops[number] & { opacity?: number })[]
  if (!stops.some(stop => stop.opacity !== undefined && stop.opacity !== 1)) return
  value.colorStops = stops.map(stop => {
    const opacity = stop.opacity ?? 1
    if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new Error('Restore gradient stop opacity between zero and one before SVG export.')
    if (opacity === 1) return { ...stop }
    const color = new Color(stop.color)
    if (color.isUnrecognised) throw new Error('Restore a recognized gradient stop color before SVG export.')
    color.setAlpha(color.getAlpha() * opacity)
    return { ...stop, color: color.toRgba(), opacity: 1 }
  })
}
