/** `@font-face` rules for the fonts an SVG uses, so the file shows them anywhere: the SVG download and the server's SVG export. */
import type { FontFamily } from '@/types/api'
import type { DocObject } from '@/types/document'
import { fontsInObjects } from '../docOps'
import { blobToDataUrl } from './svgEmbed'

/** The catalogue entry of a family (`FontManager.lookup`). */
export type FontLookup = (family: string) => Promise<FontFamily | null>

/** Adds `@font-face` rules with data-URI fonts for catalog fonts used on the page (best effort). */
export async function embedFontFaces(svg: string, objects: DocObject[], lookup: FontLookup, options: { strict?: boolean; maxBytes?: number } = {}): Promise<string> {
  let bytes = options.maxBytes === undefined ? 0 : new TextEncoder().encode(svg).byteLength
  const admit = (count: number) => { if (options.maxBytes !== undefined && bytes + count > options.maxBytes) throw new Error('Keep vector SVG markup and embedded fonts below sixty-four MiB.'); bytes += count }
  admit(0)
  const uses = fontsInObjects(objects)
  if (uses.length === 0) return svg
  const rules: string[] = []
  const seen = new Set<string>()
  for (const use of uses) {
    const entry = await lookup(use.family)
    if (!entry) { if (options.strict) throw new Error('Restore the exact local font before vector blend export: ' + use.family); continue }
    for (const v of entry.variants) {
      const key = `${v.url}`
      if (seen.has(key)) continue
      seen.add(key)
      try {
        const res = await fetch(v.url, { credentials: 'same-origin' })
        if (!res.ok) { if (options.strict) throw new Error('Restore the exact local font resource before vector blend export: ' + use.family); continue }
        let blob: Blob
        if (options.strict && res.body) {
          const reader = res.body.getReader(), chunks: Uint8Array[] = []; let size = 0
          try { for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > 8 * 1024 * 1024) throw new Error('Keep each vector SVG font below eight MiB.'); chunks.push(part.value) } } finally { await reader.cancel(); reader.releaseLock() }
          blob = new Blob(chunks as BlobPart[])
        } else blob = await res.blob()
        if (options.strict && blob.size > 8 * 1024 * 1024) throw new Error('Keep each vector SVG font below eight MiB.')
        const data = await blobToDataUrl(blob)
        const rule = `@font-face{font-family:"${entry.family}";font-weight:${v.weight_range?.join(' ') ?? v.weight};font-style:${v.style};src:url(${data});}`
        if (options.maxBytes !== undefined) admit(new TextEncoder().encode(rule).byteLength)
        rules.push(rule)
      } catch (error) {
        if (options.strict) throw error
        /* an unreachable font file only costs fidelity, not the export */
      }
    }
  }
  if (rules.length === 0) return svg
  admit(64)
  const style = `<style type="text/css"><![CDATA[${rules.join('')}]]></style>`
  return svg.includes('<defs>') ? svg.replace('<defs>', `<defs>${style}`) : svg.replace(/(<svg[^>]*>)/, `$1<defs>${style}</defs>`)
}


/** Outlined text no longer needs a font embedded in SVG or PDF. */
export function svgFontObjects(objects: DocObject[], nativeText?: ReadonlyMap<string, unknown>): DocObject[] {
  if (!nativeText?.size) return objects
  return objects.filter((o) => typeof o.id !== 'string' || !nativeText.has(o.id)).map((o) => Array.isArray(o.objects) ? { ...o, objects: svgFontObjects(o.objects, nativeText) } : o)
}
