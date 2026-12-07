import { type FabricObject, Group } from 'fabric'
import { asDory } from '../objects/dory'
import { safeLinkUrl } from '../api/style'

export type SvgLinkHit = string | { body?: string; background?: string; clipped: true }
type Clip = { before: string; after: string; nativeOnly?: boolean; hit?: { before: string; after: string; nativeOnly?: boolean } }

type HitClip = { inverted?: boolean; source?: number; children?: HitClip[]; clip?: HitClip }

export function svgLinkNeedsMask(clips: readonly HitClip[], geometrySources: ReadonlySet<number> = new Set()): boolean {
  return clips.some(clip => clip.inverted || clip.source !== undefined && !geometrySources.has(clip.source) || clip.children && svgLinkNeedsMask(clip.children, geometrySources) || clip.clip && svgLinkNeedsMask([clip.clip], geometrySources))
}

function sourceClipNeedsOwnership(clip: FabricObject | undefined, depth = 0): boolean {
  if (!clip) return false
  if (depth > 16) throw new Error('Keep SVG link clip ownership within sixteen levels.')
  return !!(clip.inverted || ['image', 'text', 'i-text', 'textbox'].includes(clip.type) || clip instanceof Group && clip.getObjects().some(child => sourceClipNeedsOwnership(child, depth + 1)) || sourceClipNeedsOwnership(clip.clipPath, depth + 1))
}

/** Original geometry stays interactive outside appearance filters; image resources are not duplicated. */
export function svgHitGeometry(svg: string): string {
  if (svg.length > 16 * 1024 * 1024) throw new Error('Keep one SVG link geometry below sixteen MiB.')
  const doc = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' + svg + '</svg>', 'image/svg+xml')
  if (doc.querySelector('parsererror')) throw new Error('Restore complete original SVG geometry before exporting links.')
  for (const image of doc.querySelectorAll('image')) {
    const rect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect')
    for (const name of ['x', 'y', 'width', 'height', 'transform', 'clip-path', 'mask']) if (image.hasAttribute(name)) rect.setAttribute(name, image.getAttribute(name)!)
    rect.setAttribute('fill', '#000000')
    image.replaceWith(rect)
  }
  for (const element of doc.querySelectorAll('*')) element.removeAttribute('filter')
  return Array.from(doc.documentElement.childNodes, node => new XMLSerializer().serializeToString(node)).join('')
}

export function svgLinkOverlay(objects: readonly FabricObject[], urls: string[], nativeGeometry?: ReadonlyMap<string, SvgLinkHit>, clips?: ReadonlyMap<string, Clip>): string {
  let bytes = 0, count = 0, linked = false
  const scan = (items: readonly FabricObject[], depth: number): void => {
    if (depth > 64) throw new Error('Keep SVG link ownership within sixty-four group levels.')
    for (const object of items) {
      if (++count > 10000) throw new Error('Keep SVG link ownership within ten thousand objects.')
      if (object.excludeFromExport || !object.visible) continue
      if (asDory(object).link?.url) linked = true
      if (object instanceof Group) scan(object.getObjects(), depth + 1)
    }
  }
  scan(objects, 0)
  if (!linked) return ''
  count = 0
  const reserve = (value: string): string => {
    if (value.length > 64 * 1024 * 1024 - bytes) throw new Error('Keep SVG interaction geometry below sixty-four MiB.')
    bytes += new TextEncoder().encode(value).byteLength
    if (bytes > 64 * 1024 * 1024) throw new Error('Keep SVG interaction geometry below sixty-four MiB.')
    return value
  }
  const visit = (items: readonly FabricObject[], inherited: string | null, wrappers: readonly Clip[], depth: number): string => {
    if (depth > 64) throw new Error('Keep SVG link ownership within sixty-four group levels.')
    return items.map(object => {
      if (++count > 10000) throw new Error('Keep SVG link ownership within ten thousand objects.')
      if (object.excludeFromExport || !object.visible) return ''
      const raw = asDory(object).link?.url, own = raw ? safeLinkUrl(raw) : null
      if (raw && own === null) throw new Error('Choose an absolute HTTP or HTTPS link before exporting this SVG.')
      const url = own ?? inherited, clip = clips?.get(asDory(object).id), owned = clip?.hit ?? clip
      const ancestors = owned ? [...wrappers, owned] : wrappers
      const wrap = (body: string): string => ancestors.map(c => c.before).join('') + body + [...ancestors].reverse().map(c => c.after).join('')
      const entry = nativeGeometry?.get(asDory(object).id), native = typeof entry === 'string' ? entry : entry?.body, complete = typeof entry === 'object' && entry.clipped, nativeOnly = ancestors.some(c => c.nativeOnly)
      if (sourceClipNeedsOwnership(object.clipPath) && !owned && entry === undefined) throw new Error('Restore owned native mask geometry for every visible SVG link or blocker before export.')
      const link = (body: string, preclipped = false): string => {
        const hit = '<g opacity="0" pointer-events="visiblePainted">' + body + '</g>'
        const geometry = preclipped ? hit : wrap(hit)
        return reserve(url ? '<a data-link="' + (urls.push(url) - 1) + '">' + geometry + '</a>' : geometry)
      }
      if (object instanceof Group) {
        if (nativeOnly && object.backgroundColor && !(typeof entry === 'object' && entry.background !== undefined)) throw new Error('Restore the original masked group background hit geometry before SVG export.')
        const matrix = object.calcTransformMatrix(), background = object.backgroundColor ? link(typeof entry === 'object' && entry.background !== undefined ? entry.background : '<rect x="' + (-object.width / 2) + '" y="' + (-object.height / 2) + '" width="' + object.width + '" height="' + object.height + '" transform="matrix(' + matrix.join(' ') + ')" fill="#000000"/>', complete) : ''
        return background + visit(object.getObjects(), url, ancestors, depth + 1)
      }
      if (nativeOnly && (!complete || native === undefined)) throw new Error('Restore every original object in this masked SVG interaction group before export.')
      const parent = object.group?.calcTransformMatrix() ?? [1, 0, 0, 1, 0, 0]
      let body = native
      if (body === undefined) {
        const originalClip = object.clipPath
        try {
          // The owned world-space wrapper replaces this clone's original source clip.
          if (owned) object.clipPath = undefined
          body = '<g transform="matrix(' + parent.join(' ') + ')">' + object.toSVG() + '</g>'
        } finally {
          object.clipPath = originalClip
        }
      }
      return link(svgHitGeometry(body), complete)
    }).join('')
  }
  return '<g data-canvas-link-geometry="true">' + visit(objects, null, [], 0) + '</g>'
}
