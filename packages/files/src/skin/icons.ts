import type { FileKind } from '../core/types.js'

const SVG_NS = 'http://www.w3.org/2000/svg'

type IconShape =
  | { tag: 'path'; d: string }
  | { tag: 'rect'; x: string; y: string; width: string; height: string; rx?: string }
  | { tag: 'circle'; cx: string; cy: string; r: string }
  | { tag: 'polyline'; points: string }

const ICON_SHAPES: Record<FileKind, readonly IconShape[]> = {
  folder: [
    {
      tag: 'path',
      d: 'M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2h9A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z',
    },
  ],
  document: [
    { tag: 'path', d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z' },
    { tag: 'polyline', points: '14 3 14 8 19 8' },
    { tag: 'path', d: 'M9 13h6M9 17h4' },
  ],
  sheet: [
    { tag: 'rect', x: '4', y: '4', width: '16', height: '16', rx: '2' },
    { tag: 'path', d: 'M4 10h16M4 15h16M10 4v16' },
  ],
  slides: [
    { tag: 'rect', x: '3', y: '4', width: '18', height: '12', rx: '2' },
    { tag: 'path', d: 'M12 16v4M8 20h8' },
  ],
  pdf: [
    { tag: 'path', d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z' },
    { tag: 'polyline', points: '14 3 14 8 19 8' },
    { tag: 'path', d: 'M9 15h6' },
  ],
  image: [
    { tag: 'rect', x: '3', y: '4', width: '18', height: '16', rx: '2' },
    { tag: 'circle', cx: '8.5', cy: '9', r: '1.5' },
    { tag: 'polyline', points: '21 15 16 10 6 20' },
  ],
  video: [
    { tag: 'rect', x: '3', y: '5', width: '14', height: '14', rx: '2' },
    { tag: 'path', d: 'M17 10l4-2.5v9L17 14z' },
  ],
  audio: [
    { tag: 'path', d: 'M9 18V6l10-2v12' },
    { tag: 'circle', cx: '6.5', cy: '18', r: '2.5' },
    { tag: 'circle', cx: '16.5', cy: '16', r: '2.5' },
  ],
  archive: [
    { tag: 'rect', x: '4', y: '4', width: '16', height: '16', rx: '2' },
    { tag: 'path', d: 'M12 4v12M10 7h2M12 9h2M10 11h2' },
  ],
  code: [
    { tag: 'polyline', points: '8 8 4 12 8 16' },
    { tag: 'polyline', points: '16 8 20 12 16 16' },
    { tag: 'path', d: 'M13.5 6l-3 12' },
  ],
  other: [
    { tag: 'path', d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z' },
    { tag: 'polyline', points: '14 3 14 8 19 8' },
  ],
}

/** Creates an inline SVG icon element without using innerHTML. */
export const createFileIcon = (kind: FileKind, size = 18): HTMLSpanElement => {
  const wrap = document.createElement('span')
  wrap.className = 'or-files-icon'
  wrap.dataset.orKind = kind
  wrap.setAttribute('aria-hidden', 'true')

  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '1.75')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')

  for (const shape of ICON_SHAPES[kind]) {
    const el = document.createElementNS(SVG_NS, shape.tag)
    if (shape.tag === 'path') {
      el.setAttribute('d', shape.d)
    } else if (shape.tag === 'polyline') {
      el.setAttribute('points', shape.points)
    } else if (shape.tag === 'circle') {
      el.setAttribute('cx', shape.cx)
      el.setAttribute('cy', shape.cy)
      el.setAttribute('r', shape.r)
    } else {
      el.setAttribute('x', shape.x)
      el.setAttribute('y', shape.y)
      el.setAttribute('width', shape.width)
      el.setAttribute('height', shape.height)
      if (shape.rx) el.setAttribute('rx', shape.rx)
    }
    svg.append(el)
  }

  wrap.append(svg)
  return wrap
}
