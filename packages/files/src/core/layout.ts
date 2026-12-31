import type { Rect } from './marquee.js'
import { intersects } from './marquee.js'
import type { FileId } from './types.js'

export const NARROW_WIDTH_PX = 620

export type Tile = { readonly left: number; readonly width: number }

export type CardLine = {
  readonly top: number
  readonly start: number
  readonly height: number
  readonly tiles: readonly Tile[]
}

export const visibleRange = (
  total: number,
  rowHeight: number,
  scrollTop: number,
  viewportHeight: number,
  overscan = 4,
): { start: number; end: number } => {
  if (total <= 0 || rowHeight <= 0 || viewportHeight <= 0) return { start: 0, end: 0 }
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight)
  const last = Math.ceil((Math.max(0, scrollTop) + viewportHeight) / rowHeight)
  return {
    start: Math.max(0, first - overscan),
    end: Math.min(total, last + overscan),
  }
}

export const rowsIn = (
  lines: readonly CardLine[],
  top: number,
  height: number,
  overscan = 2,
): { start: number; end: number } => {
  if (lines.length === 0) return { start: 0, end: 0 }
  const bottom = top + Math.max(1, height)
  let lo = 0
  let hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const line = lines[mid]!
    if (line.top + line.height < top) lo = mid + 1
    else hi = mid
  }
  let end = lo
  while (end < lines.length && lines[end]!.top < bottom) {
    end++
  }
  return {
    start: Math.max(0, lo - overscan),
    end: Math.min(lines.length, end + overscan),
  }
}

/** Computes folder rows followed by equal-width file cards using container width. */
export const cardLayout = (
  width: number,
  count: number,
  folders: number,
  details = false,
): { lines: CardLine[]; height: number; columns: number } => {
  const lines: CardLine[] = []
  if (width <= 0 || count <= 0) return { lines, height: 0, columns: 0 }
  const narrow = width < NARROW_WIDTH_PX
  const inset = narrow ? 12 : 20
  const gap = narrow ? 10 : 14
  const room = width - 2 * inset + gap
  const columns = Math.max(
    width >= 300 ? 2 : 1,
    Math.floor(room / ((narrow ? 154 : 192) + gap)),
  )
  const stride = room / columns
  const tiles: Tile[] = Array.from({ length: columns }, (_, i) => ({
    left: inset + i * stride,
    width: Math.max(0, stride - gap),
  }))
  const fileHeight = Math.round(Math.min(172, Math.max(40, (stride - gap) * 0.57))) + 72
  const clampedFolders = Math.max(0, Math.min(count, folders))
  let top = gap
  const add = (start: number, end: number, height: number) => {
    for (let index = start; index < end; index += columns) {
      lines.push({
        top,
        start: index,
        height,
        tiles: end - index >= columns ? tiles : tiles.slice(0, end - index),
      })
      top += height + gap
    }
  }
  add(0, clampedFolders, details ? 74 : 52)
  add(clampedFolders, count, fileHeight)
  return { lines, height: top + 8, columns }
}

export const cardHits = (
  ids: readonly FileId[],
  lines: readonly CardLine[],
  rect: Rect,
): FileId[] => {
  const { start, end } = rowsIn(lines, rect.top, Math.max(1, rect.bottom - rect.top), 0)
  const hit: FileId[] = []
  for (const line of lines.slice(start, end)) {
    line.tiles.forEach(({ left, width }, column) => {
      const id = ids[line.start + column]
      if (
        id &&
        intersects(rect, {
          left,
          top: line.top,
          right: left + width,
          bottom: line.top + line.height,
        })
      ) {
        hit.push(id)
      }
    })
  }
  return hit
}
