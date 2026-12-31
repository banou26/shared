import { NARROW_WIDTH_PX } from './layout.js'
import type { Selection, SelectionAction } from './selection.js'
import { emptySelection, select } from './selection.js'
import type {
  BreadcrumbSegment,
  Column,
  FileId,
  FileItem,
  Host,
  SortDirection,
  SortKey,
  SortState,
  ViewMode,
} from './types.js'

export { NARROW_WIDTH_PX }

const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export type FileBrowserSnapshot<T extends FileItem> = {
  readonly folder: FileId | null
  readonly query: string
  readonly sort: SortState
  readonly viewMode: ViewMode
  readonly containerWidth: number
  readonly narrow: boolean
  readonly trail: readonly BreadcrumbSegment[]
  readonly items: readonly T[]
  readonly ids: readonly FileId[]
  readonly folderCount: number
  readonly selection: Selection
  readonly dropTarget: FileId | null | undefined
}

export type FileBrowserControllerOptions = {
  readonly initialFolder?: FileId | null
  readonly initialQuery?: string
  readonly initialViewMode?: ViewMode
  readonly initialSort?: SortState
}

export type FileBrowserController<T extends FileItem> = {
  getSnapshot: () => FileBrowserSnapshot<T>
  subscribe: (listener: () => void) => () => void
  setFolder: (folder: FileId | null) => void
  goUp: () => void
  setQuery: (query: string) => void
  setViewMode: (mode: ViewMode) => void
  setSort: (key: SortKey, direction?: SortDirection) => void
  setContainerWidth: (width: number) => void
  setDropTarget: (target: FileId | null | undefined) => void
  dispatchSelection: (action: SelectionAction) => void
  selectedItems: () => readonly T[]
  openItem: (item: T) => void
  destroy: () => void
}

const compareItems = <T extends FileItem>(
  a: T,
  b: T,
  sort: SortState,
  columns?: readonly Column<T>[],
): number => {
  // Always keep folders grouped before files for predictable explorer browsing.
  if (a.folder !== b.folder) return a.folder ? -1 : 1
  const dir = sort.direction === 'asc' ? 1 : -1
  const customCol = columns?.find((col) => col.id === sort.key && col.sortValue)
  if (customCol?.sortValue) {
    const va = customCol.sortValue(a)
    const vb = customCol.sortValue(b)
    if (typeof va === 'number' && typeof vb === 'number') {
      if (va !== vb) return (va - vb) * dir
    } else {
      const cmp = naturalCollator.compare(String(va), String(vb))
      if (cmp !== 0) return cmp * dir
    }
  } else if (sort.key === 'size') {
    const diff = (a.size ?? -1) - (b.size ?? -1)
    if (diff !== 0) return diff * dir
  } else if (sort.key === 'modified') {
    const diff = (a.modified ?? -1) - (b.modified ?? -1)
    if (diff !== 0) return diff * dir
  }
  return naturalCollator.compare(a.name, b.name) * (sort.key === 'name' ? dir : 1)
}

/**
 * Headless state controller for Drive, Hitch, and Ripple file browsers.
 * Zero DOM dependencies: works identically in Node tests and any UI skin.
 */
export const createFileBrowserController = <T extends FileItem>(
  host: Host<T>,
  options?: FileBrowserControllerOptions,
): FileBrowserController<T> => {
  let folder: FileId | null = options?.initialFolder ?? null
  let query = options?.initialQuery ?? ''
  let viewMode: ViewMode = options?.initialViewMode ?? 'list'
  let sort: SortState = options?.initialSort ?? { key: 'name', direction: 'asc' }
  let containerWidth = 0
  let dropTarget: FileId | null | undefined = undefined
  let selection: Selection = emptySelection
  const listeners = new Set<() => void>()

  const buildSnapshot = (): FileBrowserSnapshot<T> => {
    const raw = host.list({ folder, query })
    const items = [...raw].sort((a, b) => compareItems(a, b, sort, host.columns))
    const ids = items.map((item) => item.id)
    const validIds = new Set(ids)
    selection = select(selection, { type: 'prune', validIds })
    let folderCount = 0
    for (const item of items) {
      if (item.folder) folderCount += 1
      else break
    }
    return {
      folder,
      query,
      sort,
      viewMode,
      containerWidth,
      narrow: containerWidth > 0 && containerWidth < NARROW_WIDTH_PX,
      trail: host.trail(folder),
      items,
      ids,
      folderCount,
      selection,
      dropTarget,
    }
  }

  let snapshot = buildSnapshot()

  const emit = () => {
    snapshot = buildSnapshot()
    for (const listener of Array.from(listeners)) {
      listener()
    }
  }

  const unsubscribeHost = host.subscribe(emit)

  const setFolder = (next: FileId | null) => {
    if (next === folder) return
    folder = next
    selection = emptySelection
    dropTarget = undefined
    emit()
  }

  const goUp = () => {
    if (snapshot.trail.length <= 1) return
    const parent = snapshot.trail[snapshot.trail.length - 2]
    setFolder(parent ? parent.id : null)
  }

  const setQuery = (next: string) => {
    if (next === query) return
    query = next
    selection = select(selection, { type: 'clear' })
    emit()
  }

  const setViewMode = (mode: ViewMode) => {
    if (mode === viewMode) return
    viewMode = mode
    emit()
  }

  const setSort = (key: SortKey, direction?: SortDirection) => {
    const nextDir: SortDirection =
      direction ?? (sort.key === key && sort.direction === 'asc' ? 'desc' : 'asc')
    if (sort.key === key && sort.direction === nextDir) return
    sort = { key, direction: nextDir }
    emit()
  }

  const setContainerWidth = (width: number) => {
    const rounded = Math.max(0, Math.round(width))
    if (rounded === containerWidth) return
    containerWidth = rounded
    emit()
  }

  const setDropTarget = (target: FileId | null | undefined) => {
    if (target === dropTarget) return
    dropTarget = target
    emit()
  }

  const dispatchSelection = (action: SelectionAction) => {
    const next = select(selection, action)
    if (next === selection) return
    selection = next
    emit()
  }

  const selectedItems = (): readonly T[] =>
    snapshot.items.filter((item) => selection.selected.has(item.id))

  const openItem = (item: T) => {
    if (item.folder) {
      setFolder(item.id)
      return
    }
    host.open(item)
  }

  const destroy = () => {
    unsubscribeHost()
    listeners.clear()
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setFolder,
    goUp,
    setQuery,
    setViewMode,
    setSort,
    setContainerWidth,
    setDropTarget,
    dispatchSelection,
    selectedItems,
    openItem,
    destroy,
  }
}
