import { Color, Gradient } from 'fabric'

/** Fold retained stop opacity into the color serialized by the pinned Fabric SVG writer. */
export function normalizeSvgGradientOpacity(value: unknown, target: 'svg' | 'pdf' | 'pdf-analytic' = 'svg'): void {
  if (!(value instanceof Gradient)) return
  const stops = value.colorStops as (typeof value.colorStops[number] & { opacity?: number })[]
  const colorFor = (stop: typeof stops[number]): Color => {
    const opacity = stop.opacity ?? 1
    if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new Error('Restore gradient stop opacity between zero and one before SVG export.')
    const color = new Color(stop.color)
    if (color.isUnrecognised) throw new Error('Restore a recognized gradient stop color before SVG export.')
    return color.setAlpha(color.getAlpha() * opacity)
  }
  const colors = target === 'pdf' ? stops.map(colorFor) : undefined
  if (colors && !colors.every(color => color.getAlpha() === 1) && !colors.every(color => color.getAlpha() === 0)) {
    throw new Error('PDF cannot yet preserve this gradient\'s transparency and working colors. Choose SVG or PNG; your editable design stays unchanged.')
  }
  if (!stops.some(stop => stop.opacity !== undefined && stop.opacity !== 1)) return
  value.colorStops = stops.map((stop, index) => {
    const color = colors?.[index] ?? colorFor(stop)
    return { ...stop, color: color.toRgba(), opacity: 1 }
  })
}
