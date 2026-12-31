import type { FileId } from './types.js'

export type Point = { readonly x: number; readonly y: number }
export type Rect = {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}
export type MarqueeMode = 'replace' | 'add' | 'toggle'

/** Minimum pointer travel in CSS pixels before a primary button press becomes a drag box. */
export const DRAG_THRESHOLD = 5

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export const rectOf = (
  start: Point,
  current: Point,
  bounds: { width: number; height: number; minTop?: number },
): Rect => {
  const minTop = bounds.minTop ?? 0
  const maxX = Math.max(0, bounds.width)
  const maxY = Math.max(minTop, bounds.height)
  const sx = clamp(start.x, 0, maxX)
  const sy = clamp(start.y, minTop, maxY)
  const cx = clamp(current.x, 0, maxX)
  const cy = clamp(current.y, minTop, maxY)
  return {
    left: Math.min(sx, cx),
    top: Math.min(sy, cy),
    right: Math.max(sx, cx),
    bottom: Math.max(sy, cy),
  }
}

export const intersects = (box: Rect, item: Rect): boolean => {
  const right = Math.max(box.right, box.left + 1)
  const bottom = Math.max(box.bottom, box.top + 1)
  return box.left < item.right && right > item.left && box.top < item.bottom && bottom > item.top
}

export const listHits = (
  ids: readonly FileId[],
  rect: Rect,
  rowHeight: number,
  headerHeight: number,
): FileId[] => {
  if (ids.length === 0 || rowHeight <= 0) return []
  const bottom = Math.max(rect.bottom, rect.top + 1)
  if (bottom <= headerHeight) return []
  const first = Math.max(0, Math.floor((rect.top - headerHeight) / rowHeight))
  const last = Math.min(ids.length - 1, Math.ceil((bottom - headerHeight) / rowHeight) - 1)
  if (last < first) return []
  return ids.slice(first, last + 1)
}

export const mergeMarquee = (
  base: ReadonlySet<FileId>,
  hits: readonly FileId[],
  mode: MarqueeMode,
  order: readonly FileId[],
): FileId[] => {
  if (mode === 'replace') return [...hits]
  const next = new Set(base)
  if (mode === 'add') {
    for (const id of hits) next.add(id)
  } else {
    for (const id of hits) {
      if (next.has(id)) next.delete(id)
      else next.add(id)
    }
  }
  return order.filter((id) => next.has(id))
}

export const edgeVelocity = (
  clientY: number,
  topEdge: number,
  bottomEdge: number,
  zone = 36,
  maxStep = 18,
): number => {
  if (zone <= 0 || maxStep <= 0 || bottomEdge <= topEdge) return 0
  if (clientY < topEdge + zone) {
    const ratio = clamp((topEdge + zone - clientY) / zone, 0, 1)
    return -Math.ceil(ratio * maxStep)
  }
  if (clientY > bottomEdge - zone) {
    const ratio = clamp((clientY - (bottomEdge - zone)) / zone, 0, 1)
    return Math.ceil(ratio * maxStep)
  }
  return 0
}
