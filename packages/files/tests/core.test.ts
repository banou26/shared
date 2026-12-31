import { describe, expect, it } from 'vite-plus/test'
import {
  DRAG_THRESHOLD,
  cardHits,
  cardLayout,
  createFileBrowserController,
  edgeVelocity,
  emptySelection,
  filterItems,
  intersects,
  kindForItem,
  kindForName,
  listHits,
  mapFileBrowserKey,
  mergeMarquee,
  pathTrail,
  projectDirectory,
  rectOf,
  select,
  visibleRange,
  type FileItem,
  type Host,
} from '../src/core.js'

describe('@banou/files/core pure utilities', () => {
  it('classifies file kinds and filters by kind, date, and hidden flag', () => {
    expect(kindForName('notes', true)).toBe('folder')
    expect(kindForName('report.PDF')).toBe('pdf')
    expect(kindForName('clip.mkv')).toBe('video')
    expect(kindForName('sheet.xlsx')).toBe('sheet')
    expect(kindForName('slides.pptx')).toBe('slides')
    expect(kindForName('archive.tar.zst')).toBe('archive')
    expect(kindForName('README')).toBe('other')
    expect(kindForItem({ name: 'mystery', folder: false, kind: 'image' })).toBe('image')

    const now = new Date('2027-01-01T12:00:00Z').getTime()
    const items: FileItem[] = [
      { id: '1', name: 'today.md', folder: false, modified: now - 3600_000 },
      { id: '2', name: '.hitch/config.json', folder: false, hidden: true, modified: now - 86400_000 * 3 },
      { id: '3', name: 'old.pdf', folder: false, modified: now - 86400_000 * 400 },
    ]
    expect(filterItems(items, { includeHidden: false }, now).map((i) => i.id)).toEqual(['1', '3'])
    expect(filterItems(items, { kind: 'pdf' }, now).map((i) => i.id)).toEqual(['3'])
    expect(filterItems(items, { modified: 'today' }, now).map((i) => i.id)).toEqual(['1'])
    expect(filterItems(items, { modified: 'week' }, now).map((i) => i.id)).toEqual(['1', '2'])
  })

  it('reduces selection across click, toggle, range, move, all, rename, prune, clear, and reset', () => {
    const ids = ['a', 'b', 'c', 'd']
    let s = select(emptySelection, { type: 'click', id: 'b' })
    expect([...s.selected]).toEqual(['b'])
    s = select(s, { type: 'range', id: 'd', ids })
    expect([...s.selected]).toEqual(['b', 'c', 'd'])
    s = select(s, { type: 'toggle', id: 'c' })
    expect([...s.selected]).toEqual(['b', 'd'])
    s = select(s, { type: 'move', by: 1, extend: false, ids })
    expect([...s.selected]).toEqual(['d'])
    s = select(s, { type: 'move', by: -2, extend: true, ids })
    expect([...s.selected]).toEqual(['b', 'c', 'd'])
    s = select(s, { type: 'rename', from: 'c', to: 'c2' })
    expect(s.selected.has('c2')).toBe(true)
    s = select(s, { type: 'prune', validIds: new Set(['a', 'b', 'd']) })
    expect([...s.selected]).toEqual(['b', 'd'])
    s = select(s, { type: 'clear' })
    expect(s.selected.size).toBe(0)
    expect(s.active).toBe('b')
    s = select(s, { type: 'reset' })
    expect(s.active).toBeNull()
  })

  it('computes marquee geometry, hits, merge modes, and edge scroll velocity', () => {
    expect(DRAG_THRESHOLD).toBe(5)
    const rect = rectOf({ x: 50, y: 100 }, { x: 10, y: 20 }, { width: 80, height: 80 })
    expect(rect).toEqual({ left: 10, top: 20, right: 50, bottom: 80 })
    expect(intersects(rect, { left: 49, top: 50, right: 60, bottom: 60 })).toBe(true)
    expect(listHits(['a', 'b', 'c', 'd'], { left: 0, top: 45, right: 10, bottom: 115 }, 40, 0)).toEqual(['b', 'c'])
    expect(mergeMarquee(new Set(['a', 'b']), ['b', 'c'], 'toggle', ['a', 'b', 'c'])).toEqual(['a', 'c'])
    expect(mergeMarquee(new Set(['a']), ['b'], 'add', ['a', 'b', 'c'])).toEqual(['a', 'b'])
    expect(edgeVelocity(5, 0, 400)).toBeLessThan(0)
    expect(edgeVelocity(395, 0, 400)).toBeGreaterThan(0)
    expect(edgeVelocity(200, 0, 400)).toBe(0)
  })

  it('computes virtual list ranges and container-width grid layouts', () => {
    expect(visibleRange(100, 40, 200, 160, 2)).toEqual({ start: 3, end: 11 })
    const narrow = cardLayout(480, 10, 3, false)
    const wide = cardLayout(1000, 10, 3, false)
    expect(narrow.columns).toBeLessThan(wide.columns)
    expect(narrow.lines.length).toBeGreaterThan(0)
    const ids = Array.from({ length: 10 }, (_, i) => `id-${i}`)
    expect(cardHits(ids, wide.lines, { left: 0, top: 0, right: 1000, bottom: 60 })).toEqual([
      'id-0',
      'id-1',
      'id-2',
    ])
  })

  it('maps keyboard intents for list, grid, RTL, and parent navigation', () => {
    const base = {
      hasActive: true,
      activeIsFolder: false,
      selectedCount: 1,
      canOpen: true,
      canRename: true,
      canDelete: true,
      canGoUp: true,
    }
    expect(mapFileBrowserKey({ key: 'ArrowDown' }, { ...base, viewMode: 'list' })).toEqual({
      type: 'move',
      by: 1,
      extend: false,
    })
    expect(mapFileBrowserKey({ key: 'ArrowLeft' }, { ...base, viewMode: 'grid', isRtl: true })).toEqual({
      type: 'move',
      by: 1,
      extend: false,
    })
    expect(mapFileBrowserKey({ key: 'Backspace' }, { ...base, viewMode: 'list' })).toEqual({
      type: 'parent-folder',
    })
    expect(mapFileBrowserKey({ key: 'F2' }, { ...base, viewMode: 'list' })).toEqual({
      type: 'rename-active',
    })
    expect(mapFileBrowserKey({ key: 'a', ctrlKey: true }, { ...base, viewMode: 'list' })).toEqual({
      type: 'select-all',
    })
  })
})

describe('@banou/files/core host adapters (Hitch, Ripple, Drive)', () => {
  it('projects Hitch-style flat paths including hidden .hitch folders and multi-term search', () => {
    const entries = [
      { id: 'p1', path: 'Notes/Plan.md', name: 'Plan.md' },
      { id: 'p2', path: 'Notes/Deep/Spec.md', name: 'Spec.md' },
      { id: 'h1', path: '.hitch/trash/old.md', name: 'old.md' },
      { id: 'r1', path: 'README.md', name: 'README.md' },
    ]
    const root = projectDirectory(entries, null)
    expect(root.folders.map((f) => ({ name: f.name, hidden: f.hidden, count: f.count }))).toEqual([
      { name: '.hitch', hidden: true, count: 1 },
      { name: 'Notes', hidden: false, count: 2 },
    ])
    expect(root.files.map((f) => f.id)).toEqual(['r1'])

    const hit = projectDirectory(entries, null, 'notes spec')
    expect(hit.folders).toEqual([])
    expect(hit.files.map((f) => f.id)).toEqual(['p2'])
    expect(pathTrail('Notes/Deep', 'Workspace')).toEqual([
      { id: null, name: 'Workspace' },
      { id: 'Notes', name: 'Notes' },
      { id: 'Notes/Deep', name: 'Deep' },
    ])
  })

  it('supports Ripple-style fileIndex identity, last-ticked guard, and live 2 Hz updates', () => {
    type TorrentRow = FileItem & { fileIndex: number; progress: number; pad?: boolean }
    let rows: TorrentRow[] = [
      { id: 'fi-0', fileIndex: 0, name: 'episode-2.mkv', folder: false, size: 500, progress: 0.25 },
      { id: 'fi-1', fileIndex: 1, name: '.pad/128', folder: false, size: 128, progress: 1, pad: true },
      { id: 'fi-2', fileIndex: 2, name: 'episode-10.mkv', folder: false, size: 800, progress: 0.5 },
    ]
    const wanted = new Set<number>([0, 2])
    const listeners = new Set<() => void>()
    const opened: number[] = []
    const host: Host<TorrentRow> = {
      subscribe: (fn) => {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
      list: () => rows.filter((r) => !r.pad),
      trail: () => [{ id: null, name: 'Season 1' }],
      open: (item) => opened.push(item.fileIndex),
      selectionCheck: {
        label: (item) => `Download ${item.name}`,
        isChecked: (item) => wanted.has(item.fileIndex),
        canToggle: (item) => !(wanted.has(item.fileIndex) && wanted.size === 1),
        onToggle: (item, next) => {
          if (next) wanted.add(item.fileIndex)
          else if (wanted.size > 1) wanted.delete(item.fileIndex)
          for (const fn of listeners) fn()
        },
      },
    }

    const ctrl = createFileBrowserController(host)
    // Natural numeric sort puts episode-2 before episode-10 and hides pad file.
    expect(ctrl.getSnapshot().items.map((i) => i.fileIndex)).toEqual([0, 2])
    ctrl.dispatchSelection({ type: 'click', id: 'fi-2' })

    // Live 2 Hz update preserves selection while updating progress.
    rows = rows.map((r) => (r.fileIndex === 2 ? { ...r, progress: 0.99 } : r))
    for (const fn of listeners) fn()
    expect(ctrl.getSnapshot().selection.selected.has('fi-2')).toBe(true)
    expect(ctrl.getSnapshot().items.find((i) => i.fileIndex === 2)?.progress).toBe(0.99)

    // Unchecking one file leaves the last ticked file guarded against unchecking.
    host.selectionCheck!.onToggle(rows[0]!, false)
    expect(host.selectionCheck!.canToggle!(rows[2]!)).toBe(false)

    // Container width drives narrow flag, independent of window.
    ctrl.setContainerWidth(480)
    expect(ctrl.getSnapshot().narrow).toBe(true)
    ctrl.setContainerWidth(900)
    expect(ctrl.getSnapshot().narrow).toBe(false)

    // Opening a file delegates to host.open with real fileIndex.
    ctrl.openItem(ctrl.getSnapshot().items[1]!)
    expect(opened).toEqual([2])
    ctrl.destroy()
  })

  it('sorts by custom column sortValue when provided', () => {
    type Scored = FileItem & { score: number }
    const host: Host<Scored> = {
      subscribe: () => () => undefined,
      list: () => [
        { id: 'a', name: 'a.txt', folder: false, score: 10 },
        { id: 'b', name: 'b.txt', folder: false, score: 2 },
        { id: 'c', name: 'c.txt', folder: false, score: 30 },
      ],
      trail: () => [{ id: null, name: 'Root' }],
      open: () => undefined,
      columns: [
        {
          id: 'score',
          label: 'Score',
          value: (item) => String(item.score),
          sortValue: (item) => item.score,
        },
      ],
    }
    const ctrl = createFileBrowserController(host)
    ctrl.setSort('score', 'desc')
    expect(ctrl.getSnapshot().ids).toEqual(['c', 'a', 'b'])
    ctrl.setSort('score')
    expect(ctrl.getSnapshot().ids).toEqual(['b', 'a', 'c'])
    ctrl.destroy()
  })
})
