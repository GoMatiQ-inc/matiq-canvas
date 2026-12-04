import { ImagePlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Pattern, util } from 'fabric'
import type { Asset } from '@/types/api'
import { useEditor } from '../context'
import type { FillSpec } from '../engine/objects/fills'
import { useAsyncList } from '../hooks/useAsyncList'
import { PopoverTool } from './parts'
import ed from '../chrome/ed.module.css'

const supported = ['image/png', 'image/jpeg', 'image/webp']
const sourceOf = (paint: any): string => paint?.canvasSource || (typeof paint?.source === 'string' ? paint.source : paint?.source?.src) || ''

export function PatternTool({ target, value, disabled }: { target: 'fill' | 'stroke'; value: unknown; disabled?: boolean }) {
  const editor = useEditor()
  const [prepared, setPrepared] = useState<((paint: Pattern | FillSpec) => void) | Error | null>(null)
  const paint = value as any
  const current = paint?.type === 'pattern'
  return <PopoverTool onOpen={() => { try { const captured = editor.style.textPatternTarget(target); setPrepared(() => captured) } catch (e) { setPrepared(e as Error) } }} label={target === 'fill' ? 'Fill pattern' : 'Stroke pattern'} trigger={<ImagePlus size={18} aria-hidden="true" />} pressed={current} disabled={disabled} width={280} testId={'ed-text-' + target + '-pattern'}>
    {(close) => <PatternPanel target={target} value={current ? paint : null} close={close} prepared={prepared} />}
  </PopoverTool>
}

function PatternPanel({ target, value, close, prepared }: { target: 'fill' | 'stroke'; value: any; close: () => void; prepared: ((paint: Pattern | FillSpec) => void) | Error | null }) {
  const editor = useEditor()
  const input = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  const [source, setSource] = useState(sourceOf(value))
  const [preview, setPreview] = useState('')
  const [query, setQuery] = useState('')
  const [repeat, setRepeat] = useState(value?.repeat || 'repeat')
  const [scale, setScale] = useState('100')
  const [angle, setAngle] = useState('0')
  const [offsetX, setOffsetX] = useState(String(value?.offsetX || 0))
  const [offsetY, setOffsetY] = useState(String(value?.offsetY || 0))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(prepared instanceof Error ? prepared.message : '')
  const library = useAsyncList<Asset>((page) => editor.adapter.services.assets.list({ q: query, page, page_size: 20 }), query)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [editor, target])
  useEffect(() => {
    let gone = false
    setPreview('')
    if (source) editor.assets.resolve(source).then((url) => { if (!gone) setPreview(url) }, (e) => { if (!gone) setError((e as Error).message) })
    return () => { gone = true }
  }, [editor, source])
  const upload = async (file?: File) => {
    if (!file) return
    setBusy(true); setError('')
    try {
      if (!supported.includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP image for this pattern.')
      const asset = await editor.assets.upload(file, file.name)
      if (alive.current) { setSource(asset.url); library.reload() }
    } catch (e) { if (alive.current) setError((e as Error).message) }
    finally { if (alive.current) setBusy(false) }
  }
  const apply = async () => {
    setBusy(true); setError('')
    try {
      const s = Number(scale), a = Number(angle), x = Number(offsetX), y = Number(offsetY)
      if (!source || ![s, a, x, y].every(Number.isFinite) || s < 1 || s > 1000 || Math.abs(a) > 360 || Math.abs(x) > 100000 || Math.abs(y) > 100000) throw new Error('Choose an image, scale from 1–1000%, rotation from −360–360° and finite offsets.')
      const r = a * Math.PI / 180, n = s / 100, base = value?.patternTransform || [1, 0, 0, 1, 0, 0]
      const matrix = util.multiplyTransformMatrices(base, [Math.cos(r) * n, Math.sin(r) * n, -Math.sin(r) * n, Math.cos(r) * n, 0, 0])
      if (matrix.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e6) || Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) < 1e-12) throw new Error('Increase the pattern scale before applying it.')
      const pattern = await Pattern.fromObject({ type: 'pattern', source: await editor.adapter.resolveSrc(source), repeat, offsetX: x, offsetY: y, patternTransform: matrix })
      ;(pattern as any).canvasSource = source
      if (!alive.current) return
      if (prepared instanceof Error) throw prepared; if (typeof prepared !== 'function') throw new Error('Select editable text and reopen the pattern panel.')
      prepared(pattern); close()
    } catch (e) { if (alive.current) setError((e as Error).message) }
    finally { if (alive.current) setBusy(false) }
  }
  return <>
    {preview && <img src={preview} alt="Pattern preview" style={{ width: '100%', height: 72, objectFit: 'contain' }} />}
    <button type="button" className={ed.toolBtn} disabled={busy} onClick={() => input.current?.click()}>Choose local image…</button>
    <input ref={input} type="file" accept={supported.join(',')} aria-label={target + ' pattern image file'} hidden onChange={(e) => { void upload(e.currentTarget.files?.[0]); e.currentTarget.value = '' }} />
    <label className={ed.propLabel}>Find local image<input className={ed.propInput} aria-label="Find pattern image" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
    <select className={ed.select} aria-label="Pattern image" value={source} onChange={(e) => { setSource(e.target.value); setError('') }}>
      <option value="">Choose an image</option>
      {source && !library.items.some((a) => a.url === source) && <option value={source}>Current image</option>}
      {library.items.filter((a) => supported.includes(a.mime || '')).map((a) => <option key={a.id} value={a.url}>{a.name}</option>)}
    </select>
    {library.loading && <span role="status">Loading local images…</span>}
    {library.error && <p role="alert">{library.error}</p>}
    {library.hasMore && <button type="button" disabled={library.loading} onClick={library.loadMore}>Load more images</button>}
    <label className={ed.propLabel}>Repeat<select className={ed.select} aria-label="Pattern repeat" value={repeat} onChange={(e) => setRepeat(e.target.value)}>
      <option value="repeat">Tile</option><option value="repeat-x">Horizontal</option><option value="repeat-y">Vertical</option><option value="no-repeat">Once</option>
    </select></label>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>{([['Relative scale (%)', scale, setScale], ['Rotate by (°)', angle, setAngle], ['Horizontal offset', offsetX, setOffsetX], ['Vertical offset', offsetY, setOffsetY]] as const).map(([label, val, set]) => <label className={ed.propLabel} key={label}>{label}<input className={ed.propInput} type="number" aria-label={label} value={val} onChange={(e) => set(e.target.value)} /></label>)}</div>
    {error && <p role="alert">{error}</p>}
    <button type="button" className={ed.toolBtn} disabled={busy || !source} onClick={() => void apply()}>{busy ? 'Loading image…' : 'Apply pattern'}</button>
    {value && <button type="button" className={ed.toolBtn} disabled={busy} onClick={() => { try { if (prepared instanceof Error) throw prepared; if (typeof prepared !== 'function') throw new Error('Select editable text and reopen the pattern panel.'); prepared({ type: 'solid', color: '#000000' }); close() } catch (e) { setError((e as Error).message) } }}>Use solid color</button>}
  </>
}
