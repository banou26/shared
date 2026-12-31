import {
  openDialog,
  openMenu,
  type DialogHandle,
  type MenuEntry,
  type MenuHandle,
} from '@banou/ui'
import {
  createFileBrowserController,
  type FileBrowserController,
  type FileBrowserControllerOptions,
  type FileBrowserSnapshot,
} from '../core/controller.js'
import { mapFileBrowserKey } from '../core/keys.js'
import { kindForItem } from '../core/kinds.js'
import { cardHits, cardLayout, rowsIn, visibleRange, type CardLine } from '../core/layout.js'
import {
  DRAG_THRESHOLD,
  edgeVelocity,
  listHits,
  mergeMarquee,
  rectOf,
  type MarqueeMode,
  type Point,
} from '../core/marquee.js'
import {
  resolveLabels,
  type Column,
  type ColumnCellValue,
  type FileBrowserLabels,
  type FileId,
  type FileItem,
  type FileKind,
  type Host,
} from '../core/types.js'
import { createFileIcon } from './icons.js'

const ROW_HEIGHT = 40
const nextInstanceId = (): number => {
  const scope = globalThis as { __orFilesSeq?: number }
  scope.__orFilesSeq = (scope.__orFilesSeq ?? 0) + 1
  return scope.__orFilesSeq
}

export type MountFileBrowserOptions = FileBrowserControllerOptions & {
  readonly dir?: 'ltr' | 'rtl'
  readonly searchable?: boolean
  readonly portalContainer?: HTMLElement
}

export type FileBrowserHandle<T extends FileItem> = {
  readonly element: HTMLDivElement
  readonly controller: FileBrowserController<T>
  readonly instanceId: number
  refresh: () => void
  destroy: () => void
}

type CellRecord = {
  readonly el: HTMLDivElement
  progressWrap: HTMLDivElement | null
  progressFill: HTMLDivElement | null
  progressLabel: HTMLSpanElement | null
  lastText: string
  lastProgress: number | undefined
  lastTone: string
}

type ListRowRecord = {
  readonly el: HTMLDivElement
  readonly srType: HTMLSpanElement
  readonly check: HTMLInputElement | null
  readonly iconWrap: HTMLSpanElement
  readonly nameText: HTMLSpanElement
  readonly cells: Map<string, CellRecord>
  kind: FileKind
}

type CardRecord = {
  readonly el: HTMLDivElement
  readonly srType: HTMLSpanElement
  readonly check: HTMLInputElement | null
  readonly thumbWrap: HTMLDivElement | null
  iconWrap: HTMLSpanElement
  readonly nameText: HTMLSpanElement
  readonly sub: HTMLSpanElement | null
  readonly folder: boolean
  kind: FileKind
  thumbAbort: AbortController | null
  thumbLoaded: boolean
}

const formatBytes = (size: number | undefined): string => {
  if (size === undefined || !Number.isFinite(size) || size < 0) return ''
  if (size < 1024) return `${size} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = size / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unitIndex]}`
}

const formatDate = (modified: number | undefined): string => {
  if (modified === undefined || !Number.isFinite(modified)) return ''
  try {
    return new Date(modified).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  } catch {
    return ''
  }
}

const normalizeCell = (raw: string | ColumnCellValue): ColumnCellValue =>
  typeof raw === 'string' ? { text: raw } : raw

const defaultColumns = <T extends FileItem>(labels: FileBrowserLabels): readonly Column<T>[] => [
  {
    id: 'size',
    label: labels.sizeColumn,
    width: '92px',
    align: 'end',
    hideWhenNarrow: false,
    value: (item) => (item.folder ? '' : formatBytes(item.size)),
  },
  {
    id: 'modified',
    label: labels.modifiedColumn,
    width: '132px',
    align: 'end',
    hideWhenNarrow: true,
    value: (item) => formatDate(item.modified),
  },
]

const isSortableColumn = (id: string, col?: { sortValue?: unknown }): boolean =>
  id === 'name' || id === 'size' || id === 'modified' || Boolean(col?.sortValue)

const carriesExternalFiles = (transfer: DataTransfer | null): boolean =>
  Boolean(transfer?.types.includes('Files'))

/**
 * Mounts the default Orange Room DOM skin on top of `createFileBrowserController`.
 * Uses container width (ResizeObserver), per-instance DOM IDs, keyed DOM patching
 * for live updates, and `@banou/ui` portal dialogs and context menus.
 */
export const mountFileBrowser = <T extends FileItem>(
  container: HTMLElement,
  host: Host<T>,
  options?: MountFileBrowserOptions,
): FileBrowserHandle<T> => {
  const instanceId = nextInstanceId()
  const idPrefix = `or-files-${instanceId}`
  const labels = resolveLabels(host.labels)
  const controller = createFileBrowserController(host, options)
  const activeColumns = host.columns ?? defaultColumns<T>(labels)
  const portalContainer = options?.portalContainer
  const searchable = options?.searchable !== false

  const root = document.createElement('div')
  root.className = 'or-files'
  root.dataset.orFilesInstance = String(instanceId)
  if (options?.dir) root.dir = options.dir

  const toolbar = document.createElement('div')
  toolbar.className = 'or-files-toolbar'

  const breadcrumbNav = document.createElement('nav')
  breadcrumbNav.className = 'or-breadcrumb or-files-toolbar-nav'
  breadcrumbNav.setAttribute('aria-label', labels.breadcrumbLabel)

  const controls = document.createElement('div')
  controls.className = 'or-files-toolbar-controls'

  let searchInput: HTMLInputElement | null = null
  if (searchable) {
    searchInput = document.createElement('input')
    searchInput.type = 'search'
    searchInput.className = 'or-input or-files-search'
    searchInput.placeholder = labels.searchPlaceholder
    searchInput.setAttribute('aria-label', labels.searchLabel)
    searchInput.value = controller.getSnapshot().query
    controls.append(searchInput)
  }

  let newFolderBtn: HTMLButtonElement | null = null
  if (host.createFolder) {
    newFolderBtn = document.createElement('button')
    newFolderBtn.type = 'button'
    newFolderBtn.className = 'or-btn or-btn-sm'
    newFolderBtn.textContent = labels.newFolder
    controls.append(newFolderBtn)
  }

  const viewToggle = document.createElement('div')
  viewToggle.className = 'or-segmented'
  const listModeBtn = document.createElement('button')
  listModeBtn.type = 'button'
  listModeBtn.className = 'or-segmented-btn'
  listModeBtn.textContent = labels.listView
  const gridModeBtn = document.createElement('button')
  gridModeBtn.type = 'button'
  gridModeBtn.className = 'or-segmented-btn'
  gridModeBtn.textContent = labels.gridView
  viewToggle.append(listModeBtn, gridModeBtn)
  controls.append(viewToggle)

  toolbar.append(breadcrumbNav, controls)

  const selectionBar = document.createElement('div')
  selectionBar.className = 'or-files-selection-bar'
  selectionBar.hidden = true
  const selectionLabel = document.createElement('span')
  const selectionActions = document.createElement('div')
  selectionActions.className = 'or-files-selection-actions'
  const clearSelBtn = document.createElement('button')
  clearSelBtn.type = 'button'
  clearSelBtn.className = 'or-btn or-btn-sm or-btn-ghost'
  clearSelBtn.textContent = labels.clearSelection
  let selectionDeleteBtn: HTMLButtonElement | null = null
  if (host.remove) {
    selectionDeleteBtn = document.createElement('button')
    selectionDeleteBtn.type = 'button'
    selectionDeleteBtn.className = 'or-btn or-btn-sm or-btn-danger'
    selectionDeleteBtn.textContent = labels.deleteLabel
    selectionActions.append(selectionDeleteBtn)
  }
  selectionActions.append(clearSelBtn)
  selectionBar.append(selectionLabel, selectionActions)

  const header = document.createElement('div')
  header.className = 'or-files-header'

  const viewport = document.createElement('div')
  viewport.className = 'or-files-viewport'
  viewport.setAttribute('role', 'grid')
  viewport.setAttribute('aria-multiselectable', 'true')
  viewport.setAttribute('aria-label', labels.itemListLabel)
  viewport.tabIndex = 0

  const canvas = document.createElement('div')
  canvas.className = 'or-files-canvas'
  viewport.append(canvas)

  const emptyState = document.createElement('div')
  emptyState.className = 'or-files-empty'
  emptyState.hidden = true
  viewport.append(emptyState)

  const marqueeEl = document.createElement('div')
  marqueeEl.className = 'or-files-marquee'
  marqueeEl.hidden = true
  viewport.append(marqueeEl)

  root.append(toolbar, selectionBar, header, viewport)
  container.replaceChildren(root)

  const itemDomId = (id: FileId): string => `${idPrefix}-item-${encodeURIComponent(id)}`
  const listRecords = new Map<FileId, ListRowRecord>()
  const cardRecords = new Map<FileId, CardRecord>()
  const itemById = new Map<FileId, T>()
  let lastGridLines: CardLine[] = []
  let lastGridColumns = 1
  let lastColumnSig = ''
  let lastTrailKey = ''
  let lastFolderKey: FileId | null = controller.getSnapshot().folder
  let dropOverViewport = false
  let openMenuHandle: MenuHandle | null = null
  let openDialogHandle: DialogHandle | null = null
  let destroyed = false
  let draggedIds: readonly FileId[] = []

  let marqueeActive = false
  let marqueeDragging = false
  let marqueePointerId: number | null = null
  let marqueeStart: Point = { x: 0, y: 0 }
  let marqueeCurrent: Point = { x: 0, y: 0 }
  let marqueeMode: MarqueeMode = 'replace'
  let marqueeBase: ReadonlySet<FileId> = new Set()
  let marqueeScrollRaf: number | null = null
  let lastClientY = 0

  const visibleColumns = (snap: FileBrowserSnapshot<T>): readonly Column<T>[] =>
    activeColumns.filter((col) => !(snap.narrow && col.hideWhenNarrow))

  const applyGridColumns = (cols: readonly Column<T>[]) => {
    const template = ['minmax(0, 1fr)', ...cols.map((col) => col.width ?? '108px')].join(' ')
    root.style.setProperty('--or-files-grid-cols', template)
  }

  const updateCell = (cell: CellRecord, raw: string | ColumnCellValue) => {
    const value = normalizeCell(raw)
    const tone = value.tone ?? 'neutral'
    if (value.progress !== undefined) {
      const clamped = Math.max(0, Math.min(1, value.progress))
      const pct = Math.floor(clamped * 100 + 1e-9)
      if (!cell.progressWrap) {
        cell.el.textContent = ''
        cell.el.className = 'or-files-cell or-files-cell-progress'
        const wrap = document.createElement('div')
        wrap.className = 'or-progress'
        wrap.setAttribute('role', 'progressbar')
        wrap.setAttribute('aria-valuemin', '0')
        wrap.setAttribute('aria-valuemax', '100')
        const fill = document.createElement('div')
        fill.className = 'or-progress-fill'
        wrap.append(fill)
        const label = document.createElement('span')
        label.className = 'or-files-cell-progress-label'
        cell.el.append(wrap, label)
        cell.progressWrap = wrap
        cell.progressFill = fill
        cell.progressLabel = label
      }
      if (cell.lastProgress !== clamped) {
        cell.progressFill!.style.width = `${clamped * 100}%`
        cell.progressWrap!.setAttribute('aria-valuenow', String(pct))
        cell.lastProgress = clamped
      }
      const labelText = value.text || `${pct}%`
      if (cell.lastText !== labelText) {
        cell.progressLabel!.textContent = labelText
        cell.lastText = labelText
      }
    } else {
      if (cell.progressWrap) {
        cell.el.className = 'or-files-cell'
        cell.el.textContent = value.text
        cell.progressWrap = null
        cell.progressFill = null
        cell.progressLabel = null
        cell.lastProgress = undefined
        cell.lastText = value.text
      } else if (cell.lastText !== value.text) {
        cell.el.textContent = value.text
        cell.lastText = value.text
      }
    }
    if (cell.lastTone !== tone) {
      cell.el.dataset.orTone = tone
      cell.lastTone = tone
    }
  }

  const closeActiveMenu = () => {
    if (openMenuHandle) {
      const handle = openMenuHandle
      openMenuHandle = null
      handle.close()
    }
  }

  const closeActiveDialog = () => {
    if (openDialogHandle) {
      const handle = openDialogHandle
      openDialogHandle = null
      handle.close()
    }
  }

  const promptForName = (titleText: string, initialValue: string, submitLabel: string, onSubmit: (name: string) => void | Promise<void>) => {
    closeActiveDialog()
    const field = document.createElement('div')
    field.className = 'or-field'
    const inputId = `${idPrefix}-name-input`
    const label = document.createElement('label')
    label.className = 'or-label'
    label.htmlFor = inputId
    label.textContent = labels.nameLabel
    const input = document.createElement('input')
    input.id = inputId
    input.type = 'text'
    input.className = 'or-input'
    input.value = initialValue
    field.append(label, input)

    const submit = () => {
      const trimmed = input.value.trim()
      if (!trimmed) {
        input.focus({ preventScroll: true })
        return
      }
      closeActiveDialog()
      void onSubmit(trimmed)
    }

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        submit()
      }
    })

    openDialogHandle = openDialog({
      title: titleText,
      body: field,
      initialFocus: input,
      portalContainer,
      actions: [
        { id: 'cancel', label: labels.cancel },
        {
          id: 'submit',
          label: submitLabel,
          tone: 'primary',
          closeOnClick: false,
          onClick: submit,
        },
      ],
      onClose: () => {
        openDialogHandle = null
      },
    })
    input.select()
  }

  const reportError = (err: unknown) => {
    console.error('[or-files]', err)
  }

  const openRenameDialog = (item: T) => {
    if (!host.rename) return
    promptForName(labels.renameTitle, item.name, labels.save, async (name) => {
      if (name === item.name || !host.rename) return
      try {
        const result = await host.rename(item, name)
        controller.dispatchSelection({ type: 'rename', from: item.id, to: result.id })
        if (!controller.getSnapshot().selection.selected.has(result.id)) {
          controller.dispatchSelection({ type: 'click', id: result.id })
        }
      } catch (err) {
        reportError(err)
      }
    })
  }

  const openNewFolderDialog = () => {
    if (!host.createFolder) return
    const snap = controller.getSnapshot()
    promptForName(labels.newFolderTitle, '', labels.create, async (name) => {
      if (!host.createFolder) return
      try {
        const createdId = await host.createFolder(snap.folder, name)
        if (controller.getSnapshot().ids.includes(createdId)) {
          controller.dispatchSelection({ type: 'click', id: createdId })
        }
      } catch (err) {
        reportError(err)
      }
    })
  }

  const openDeleteDialog = (targets: readonly T[]) => {
    if (!host.remove || targets.length === 0) return
    closeActiveDialog()
    const bodyText = labels.confirmDeleteBody(targets.length, targets[0]?.name)
    openDialogHandle = openDialog({
      title: labels.confirmDeleteTitle,
      body: bodyText,
      portalContainer,
      actions: [
        { id: 'cancel', label: labels.cancel },
        {
          id: 'delete',
          label: labels.deleteLabel,
          tone: 'danger',
          onClick: () => {
            void Promise.resolve(host.remove?.(targets)).catch(reportError)
          },
        },
      ],
      onClose: () => {
        openDialogHandle = null
      },
    })
  }

  const openContextMenu = (anchor: { x: number; y: number } | HTMLElement, targetItem: T | null) => {
    closeActiveMenu()
    const snap = controller.getSnapshot()
    const selected = controller.selectedItems()
    const targetItems: readonly T[] =
      targetItem === null
        ? []
        : snap.selection.selected.has(targetItem.id)
          ? selected
          : [targetItem]

    const entries: MenuEntry[] = []
    if (targetItems.length === 1 && targetItems[0]) {
      const single = targetItems[0]
      entries.push({
        id: 'open',
        label: labels.open,
        shortcut: 'Enter',
        onSelect: () => controller.openItem(single),
      })
    }

    if (host.actions) {
      for (const action of host.actions(targetItems)) {
        if (action.separatorBefore) entries.push({ type: 'separator' })
        entries.push({
          id: action.id,
          label: action.label,
          shortcut: action.shortcut,
          tone: action.tone,
          disabled: action.disabled,
          onSelect: () => {
            void Promise.resolve(action.run(targetItems)).catch(reportError)
          },
        })
      }
    }

    if (targetItems.length === 1 && host.rename && targetItems[0]) {
      const single = targetItems[0]
      entries.push({ type: 'separator' })
      entries.push({
        id: 'rename',
        label: labels.rename,
        shortcut: 'F2',
        onSelect: () => openRenameDialog(single),
      })
    }

    if (targetItems.length === 0 && host.createFolder) {
      entries.push({
        id: 'new-folder',
        label: labels.newFolder,
        onSelect: openNewFolderDialog,
      })
    }

    if (targetItems.length > 0 && host.remove) {
      entries.push({ type: 'separator' })
      entries.push({
        id: 'delete',
        label: labels.deleteLabel,
        shortcut: 'Del',
        tone: 'danger',
        onSelect: () => openDeleteDialog(targetItems),
      })
    }

    if (entries.length === 0) return

    openMenuHandle = openMenu({
      anchor,
      items: entries,
      searchable: entries.length > 6,
      emptyLabel: labels.noMatches,
      portalContainer: portalContainer ?? (root.dir === 'rtl' ? root : undefined),
      onClose: () => {
        openMenuHandle = null
      },
    })
  }

  const clearListRecords = () => {
    for (const rec of listRecords.values()) rec.el.remove()
    listRecords.clear()
  }

  const clearCardRecords = () => {
    for (const rec of cardRecords.values()) {
      rec.thumbAbort?.abort()
      rec.el.remove()
    }
    cardRecords.clear()
  }

  const createSelectionCheckbox = (itemId: FileId): HTMLInputElement => {
    const check = document.createElement('input')
    check.type = 'checkbox'
    check.className = 'or-checkbox-input'
    check.addEventListener('pointerdown', (event) => {
      event.stopPropagation()
    })
    check.addEventListener('click', (event) => {
      event.stopPropagation()
    })
    check.addEventListener('change', () => {
      const current = itemById.get(itemId)
      if (!current || !host.selectionCheck) return
      host.selectionCheck.onToggle(current, check.checked)
    })
    return check
  }

  const patchSelectionCheckbox = (check: HTMLInputElement | null, item: T) => {
    if (!check || !host.selectionCheck) return
    const checked = host.selectionCheck.isChecked(item)
    const canToggle = host.selectionCheck.canToggle ? host.selectionCheck.canToggle(item) : true
    if (check.checked !== checked) check.checked = checked
    if (check.disabled !== !canToggle) check.disabled = !canToggle
    check.setAttribute('aria-label', host.selectionCheck.label(item))
  }

  const wireItemEvents = (el: HTMLDivElement, itemId: FileId) => {
    el.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      if (event.target instanceof HTMLElement && event.target.closest('input, button')) return
      viewport.focus({ preventScroll: true })
      const snap = controller.getSnapshot()
      if (event.shiftKey) {
        controller.dispatchSelection({ type: 'range', id: itemId, ids: snap.ids })
      } else if (event.ctrlKey || event.metaKey) {
        controller.dispatchSelection({ type: 'toggle', id: itemId })
      } else if (!snap.selection.selected.has(itemId)) {
        controller.dispatchSelection({ type: 'click', id: itemId })
      }
    })

    el.addEventListener('click', (event) => {
      if (event.target instanceof HTMLElement && event.target.closest('input, button')) return
      if (!event.shiftKey && !event.ctrlKey && !event.metaKey) {
        controller.dispatchSelection({ type: 'click', id: itemId })
      }
    })

    el.addEventListener('dblclick', (event) => {
      if (event.target instanceof HTMLElement && event.target.closest('input, button')) return
      const item = itemById.get(itemId)
      if (item) controller.openItem(item)
    })

    el.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const item = itemById.get(itemId)
      if (!item) return
      const snap = controller.getSnapshot()
      if (!snap.selection.selected.has(itemId)) {
        controller.dispatchSelection({ type: 'click', id: itemId })
      }
      openContextMenu({ x: event.clientX, y: event.clientY }, item)
    })

    if (host.move) {
      el.draggable = true
      el.addEventListener('dragstart', (event) => {
        const snap = controller.getSnapshot()
        draggedIds = snap.selection.selected.has(itemId)
          ? [...snap.selection.selected]
          : [itemId]
        event.dataTransfer?.setData('application/x-or-files', JSON.stringify(draggedIds))
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
      })
      el.addEventListener('dragend', () => {
        draggedIds = []
        controller.setDropTarget(undefined)
      })
    }
  }

  const renderBreadcrumb = (snap: FileBrowserSnapshot<T>) => {
    const key = snap.trail.map((s) => `${s.id ?? ''}:${s.name}`).join('|')
    if (key === lastTrailKey) {
      for (const btn of breadcrumbNav.querySelectorAll<HTMLButtonElement>('[data-or-folder-key]')) {
        const folderId = btn.dataset.orFolderKey === '' ? null : btn.dataset.orFolderKey
        btn.classList.toggle('or-files-crumb-drop', snap.dropTarget === folderId && folderId !== undefined)
      }
      return
    }
    lastTrailKey = key
    breadcrumbNav.replaceChildren()
    snap.trail.forEach((segment, idx) => {
      if (idx > 0) {
        const sep = document.createElement('span')
        sep.className = 'or-breadcrumb-sep'
        sep.setAttribute('aria-hidden', 'true')
        sep.textContent = '/'
        breadcrumbNav.append(sep)
      }
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'or-breadcrumb-btn'
      btn.textContent = segment.name
      btn.dataset.orFolder = segment.id ?? ''
      btn.dataset.orFolderKey = segment.id ?? ''
      if (idx === snap.trail.length - 1) btn.setAttribute('aria-current', 'page')
      btn.addEventListener('click', () => controller.setFolder(segment.id))
      breadcrumbNav.append(btn)
    })
  }

  const renderHeader = (cols: readonly Column<T>[], snap: FileBrowserSnapshot<T>) => {
    const colSig = `${cols.map((c) => `${c.id}:${c.width ?? ''}:${c.align ?? ''}`).join('|')}|${snap.sort.key}:${snap.sort.direction}`
    if (colSig === lastColumnSig) return
    lastColumnSig = colSig
    applyGridColumns(cols)
    header.replaceChildren()

    const makeHeaderBtn = (id: string, label: string, align: 'start' | 'end' = 'start', col?: Column<T>) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'or-files-header-btn'
      btn.dataset.orAlign = align
      const sorted = snap.sort.key === id
      const arrow = sorted ? (snap.sort.direction === 'asc' ? ' \u25b4' : ' \u25be') : ''
      btn.textContent = `${label}${arrow}`
      btn.setAttribute('aria-sort', sorted ? (snap.sort.direction === 'asc' ? 'ascending' : 'descending') : 'none')
      if (isSortableColumn(id, col)) {
        btn.setAttribute('aria-label', labels.sortBy(label))
        btn.addEventListener('click', () => controller.setSort(id))
      } else {
        btn.disabled = true
        btn.style.cursor = 'default'
      }
      return btn
    }

    header.append(makeHeaderBtn('name', labels.nameColumn, 'start'))
    for (const col of cols) {
      header.append(makeHeaderBtn(col.id, col.label, col.align ?? 'start', col))
    }
  }

  const renderListView = (snap: FileBrowserSnapshot<T>, cols: readonly Column<T>[]) => {
    clearCardRecords()
    header.hidden = false
    renderHeader(cols, snap)

    const totalHeight = snap.items.length * ROW_HEIGHT
    canvas.style.height = `${totalHeight}px`

    const { start, end } = visibleRange(
      snap.items.length,
      ROW_HEIGHT,
      viewport.scrollTop,
      viewport.clientHeight || 480,
      4,
    )
    const liveIds = new Set<FileId>()
    const colIds = cols.map((c) => c.id)

    for (let i = start; i < end; i++) {
      const item = snap.items[i]!
      liveIds.add(item.id)
      const kind = kindForItem(item)
      let rec = listRecords.get(item.id)
      if (!rec) {
        const el = document.createElement('div')
        el.id = itemDomId(item.id)
        el.className = 'or-files-row'
        el.setAttribute('role', 'row')

        const nameCell = document.createElement('div')
        nameCell.className = 'or-files-name-cell'
        nameCell.setAttribute('role', 'gridcell')

        let check: HTMLInputElement | null = null
        if (host.selectionCheck) {
          const checkWrap = document.createElement('span')
          checkWrap.className = 'or-files-check-wrap'
          check = createSelectionCheckbox(item.id)
          checkWrap.append(check)
          nameCell.append(checkWrap)
        }

        const srType = document.createElement('span')
        srType.className = 'or-sr-only'
        const iconWrap = createFileIcon(kind, 18)
        const nameText = document.createElement('span')
        nameText.className = 'or-files-name-text'
        nameText.dir = 'auto'
        nameCell.append(srType, iconWrap, nameText)
        el.append(nameCell)

        const cells = new Map<string, CellRecord>()
        for (const col of cols) {
          const cellEl = document.createElement('div')
          cellEl.className = 'or-files-cell'
          cellEl.setAttribute('role', 'gridcell')
          cellEl.dataset.orAlign = col.align ?? 'start'
          cellEl.dataset.orColId = col.id
          el.append(cellEl)
          cells.set(col.id, {
            el: cellEl,
            progressWrap: null,
            progressFill: null,
            progressLabel: null,
            lastText: '',
            lastProgress: undefined,
            lastTone: 'neutral',
          })
        }

        wireItemEvents(el, item.id)
        rec = { el, srType, check, iconWrap, nameText, cells, kind }
        listRecords.set(item.id, rec)
        canvas.append(el)
      } else if (rec.cells.size !== colIds.length || colIds.some((id) => !rec!.cells.has(id))) {
        for (const c of rec.cells.values()) c.el.remove()
        rec.cells.clear()
        for (const col of cols) {
          const cellEl = document.createElement('div')
          cellEl.className = 'or-files-cell'
          cellEl.setAttribute('role', 'gridcell')
          cellEl.dataset.orAlign = col.align ?? 'start'
          cellEl.dataset.orColId = col.id
          rec.el.append(cellEl)
          rec.cells.set(col.id, {
            el: cellEl,
            progressWrap: null,
            progressFill: null,
            progressLabel: null,
            lastText: '',
            lastProgress: undefined,
            lastTone: 'neutral',
          })
        }
      }

      rec.el.style.transform = `translateY(${i * ROW_HEIGHT}px)`
      rec.el.setAttribute('aria-selected', snap.selection.selected.has(item.id) ? 'true' : 'false')
      rec.el.dataset.orActive = snap.selection.active === item.id ? 'true' : 'false'
      rec.el.dataset.orHidden = item.hidden ? 'true' : 'false'
      rec.el.dataset.orDropActive = snap.dropTarget === item.id ? 'true' : 'false'
      if (item.folder) rec.el.dataset.orFolder = item.id
      else delete rec.el.dataset.orFolder

      const typeLabel = item.folder ? labels.folderType : labels.fileType
      if (rec.srType.textContent !== `${typeLabel}: `) {
        rec.srType.textContent = `${typeLabel}: `
      }
      if (rec.nameText.textContent !== item.name) {
        rec.nameText.textContent = item.name
      }
      if (rec.kind !== kind) {
        const nextIcon = createFileIcon(kind, 18)
        rec.iconWrap.replaceWith(nextIcon)
        ;(rec as { iconWrap: HTMLSpanElement }).iconWrap = nextIcon
        rec.kind = kind
      }
      patchSelectionCheckbox(rec.check, item)
      for (const col of cols) {
        const cell = rec.cells.get(col.id)
        if (cell) updateCell(cell, col.value(item))
      }
    }

    for (const [id, rec] of listRecords) {
      if (!liveIds.has(id)) {
        rec.el.remove()
        listRecords.delete(id)
      }
    }
  }

  const renderGridView = (snap: FileBrowserSnapshot<T>) => {
    clearListRecords()
    header.hidden = true

    const width = viewport.clientWidth || snap.containerWidth || 640
    const { lines, height, columns } = cardLayout(width, snap.items.length, snap.folderCount, false)
    lastGridLines = lines
    lastGridColumns = Math.max(1, columns)
    canvas.style.height = `${height}px`

    // Recompute once if setting height spawned or removed a vertical scrollbar.
    const nextWidth = viewport.clientWidth || width
    const layout =
      nextWidth !== width
        ? cardLayout(nextWidth, snap.items.length, snap.folderCount, false)
        : { lines, height, columns }
    lastGridLines = layout.lines
    lastGridColumns = Math.max(1, layout.columns)
    canvas.style.height = `${layout.height}px`

    const { start, end } = rowsIn(layout.lines, viewport.scrollTop, viewport.clientHeight || 480, 2)
    const liveIds = new Set<FileId>()

    for (const line of layout.lines.slice(start, end)) {
      line.tiles.forEach((tile, colIdx) => {
        const item = snap.items[line.start + colIdx]
        if (!item) return
        liveIds.add(item.id)
        const kind = kindForItem(item)
        let rec = cardRecords.get(item.id)
        if (!rec || rec.folder !== item.folder) {
          if (rec) {
            rec.thumbAbort?.abort()
            rec.el.remove()
          }
          const el = document.createElement('div')
          el.id = itemDomId(item.id)
          el.className = item.folder ? 'or-files-card or-files-card-folder' : 'or-files-card'
          el.setAttribute('role', 'row')

          let check: HTMLInputElement | null = null
          if (host.selectionCheck) {
            check = createSelectionCheckbox(item.id)
          }
          const srType = document.createElement('span')
          srType.className = 'or-sr-only'
          const nameText = document.createElement('span')
          nameText.className = 'or-files-name-text'
          nameText.dir = 'auto'

          let thumbWrap: HTMLDivElement | null = null
          let sub: HTMLSpanElement | null = null
          let iconWrap: HTMLSpanElement

          if (item.folder) {
            iconWrap = createFileIcon(kind, 18)
            const inner = document.createElement('div')
            inner.className = 'or-files-name-cell'
            inner.setAttribute('role', 'gridcell')
            if (check) inner.append(check)
            inner.append(srType, iconWrap, nameText)
            el.append(inner)
          } else {
            thumbWrap = document.createElement('div')
            thumbWrap.className = 'or-files-card-thumb'
            iconWrap = createFileIcon(kind, 28)
            thumbWrap.append(iconWrap)
            const meta = document.createElement('div')
            meta.className = 'or-files-card-meta'
            meta.setAttribute('role', 'gridcell')
            const titleRow = document.createElement('div')
            titleRow.className = 'or-files-card-title-row'
            if (check) titleRow.append(check)
            titleRow.append(srType, nameText)
            sub = document.createElement('span')
            sub.className = 'or-files-card-sub'
            meta.append(titleRow, sub)
            el.append(thumbWrap, meta)
          }

          wireItemEvents(el, item.id)
          rec = {
            el,
            srType,
            check,
            thumbWrap,
            iconWrap,
            nameText,
            sub,
            folder: item.folder,
            kind,
            thumbAbort: null,
            thumbLoaded: false,
          }
          cardRecords.set(item.id, rec)
          canvas.append(el)
        } else if (rec.kind !== kind) {
          const nextIcon = createFileIcon(kind, item.folder ? 18 : 28)
          if (!rec.thumbLoaded) {
            rec.iconWrap.replaceWith(nextIcon)
            rec.iconWrap = nextIcon
          }
          rec.kind = kind
        }

        rec.el.style.top = `${line.top}px`
        rec.el.style.height = `${line.height}px`
        rec.el.style.width = `${tile.width}px`
        rec.el.style.insetInlineStart = `${tile.left}px`
        rec.el.setAttribute('aria-selected', snap.selection.selected.has(item.id) ? 'true' : 'false')
        rec.el.dataset.orActive = snap.selection.active === item.id ? 'true' : 'false'
        rec.el.dataset.orHidden = item.hidden ? 'true' : 'false'
        rec.el.dataset.orDropActive = snap.dropTarget === item.id ? 'true' : 'false'
        if (item.folder) rec.el.dataset.orFolder = item.id
        else delete rec.el.dataset.orFolder

        const typeLabel = item.folder ? labels.folderType : labels.fileType
        if (rec.srType.textContent !== `${typeLabel}: `) {
          rec.srType.textContent = `${typeLabel}: `
        }
        if (rec.nameText.textContent !== item.name) {
          rec.nameText.textContent = item.name
        }
        if (rec.sub) {
          const text = formatBytes(item.size)
          if (rec.sub.textContent !== text) rec.sub.textContent = text
        }
        patchSelectionCheckbox(rec.check, item)

        if (!item.folder && rec.thumbWrap && host.thumb && !rec.thumbLoaded && !rec.thumbAbort) {
          const abort = new AbortController()
          rec.thumbAbort = abort
          const thumbWrapEl = rec.thumbWrap
          const targetRec = rec
          void host.thumb(item, abort.signal).then(
            (url) => {
              if (abort.signal.aborted || destroyed || !url) return
              const img = document.createElement('img')
              img.className = 'or-files-card-thumb-img'
              img.alt = ''
              img.src = url
              thumbWrapEl.replaceChildren(img)
              targetRec.thumbLoaded = true
            },
            () => undefined,
          )
        }
      })
    }

    for (const [id, rec] of cardRecords) {
      if (!liveIds.has(id)) {
        rec.thumbAbort?.abort()
        rec.el.remove()
        cardRecords.delete(id)
      }
    }
  }

  const render = () => {
    if (destroyed) return
    const snap = controller.getSnapshot()
    itemById.clear()
    for (const item of snap.items) itemById.set(item.id, item)

    root.dataset.orNarrow = snap.narrow ? 'true' : 'false'
    listModeBtn.setAttribute('aria-pressed', snap.viewMode === 'list' ? 'true' : 'false')
    gridModeBtn.setAttribute('aria-pressed', snap.viewMode === 'grid' ? 'true' : 'false')
    if (searchInput && searchInput.value !== snap.query) {
      searchInput.value = snap.query
    }

    renderBreadcrumb(snap)

    const selCount = snap.selection.selected.size
    selectionBar.hidden = selCount === 0
    if (selCount > 0) {
      selectionLabel.textContent = labels.selectedCount(selCount)
    }

    if (snap.selection.active && itemById.has(snap.selection.active)) {
      viewport.setAttribute('aria-activedescendant', itemDomId(snap.selection.active))
    } else {
      viewport.removeAttribute('aria-activedescendant')
    }

    if (snap.folder !== lastFolderKey) {
      lastFolderKey = snap.folder
      viewport.scrollTop = 0
    }

    viewport.dataset.orDropActive = dropOverViewport && snap.dropTarget === snap.folder ? 'true' : 'false'

    if (snap.items.length === 0) {
      clearListRecords()
      clearCardRecords()
      canvas.hidden = true
      canvas.style.height = '0px'
      header.hidden = snap.viewMode === 'grid'
      if (snap.viewMode === 'list') renderHeader(visibleColumns(snap), snap)
      emptyState.textContent = snap.query.trim() ? labels.emptySearch : labels.emptyFolder
      emptyState.hidden = false
      return
    }
    canvas.hidden = false
    emptyState.hidden = true

    if (snap.viewMode === 'list') {
      renderListView(snap, visibleColumns(snap))
    } else {
      renderGridView(snap)
    }
  }

  const scrollActiveIntoView = () => {
    const snap = controller.getSnapshot()
    if (!snap.selection.active) return
    const idx = snap.ids.indexOf(snap.selection.active)
    if (idx < 0) return
    const viewTop = viewport.scrollTop
    const viewBottom = viewTop + (viewport.clientHeight || 480)
    if (snap.viewMode === 'list') {
      const top = idx * ROW_HEIGHT
      const bottom = top + ROW_HEIGHT
      if (top < viewTop) viewport.scrollTop = top
      else if (bottom > viewBottom) viewport.scrollTop = bottom - (viewport.clientHeight || 480)
    } else {
      const line = lastGridLines.find((l) => idx >= l.start && idx < l.start + l.tiles.length)
      if (!line) return
      const bottom = line.top + line.height
      if (line.top < viewTop) viewport.scrollTop = line.top
      else if (bottom > viewBottom) viewport.scrollTop = bottom - (viewport.clientHeight || 480)
    }
  }

  const stopMarquee = () => {
    marqueeActive = false
    marqueeDragging = false
    marqueeEl.hidden = true
    if (marqueePointerId !== null) {
      try {
        viewport.releasePointerCapture?.(marqueePointerId)
      } catch {
        // Ignore if capture was already released.
      }
      marqueePointerId = null
    }
    if (marqueeScrollRaf !== null) {
      cancelAnimationFrame(marqueeScrollRaf)
      marqueeScrollRaf = null
    }
  }

  const selectionsEqual = (a: ReadonlySet<FileId>, b: readonly FileId[]): boolean => {
    if (a.size !== b.length) return false
    for (const id of b) {
      if (!a.has(id)) return false
    }
    return true
  }

  const applyMarquee = () => {
    const snap = controller.getSnapshot()
    const isRtl = snap.viewMode === 'grid' && getComputedStyle(root).direction === 'rtl'
    const rect = rectOf(marqueeStart, marqueeCurrent, {
      width: viewport.scrollWidth,
      height: Math.max(viewport.scrollHeight, canvas.offsetHeight),
    })
    marqueeEl.style.insetInlineStart = `${rect.left}px`
    marqueeEl.style.left = isRtl ? '' : `${rect.left}px`
    marqueeEl.style.right = isRtl ? `${rect.left}px` : ''
    marqueeEl.style.top = `${rect.top}px`
    marqueeEl.style.width = `${Math.max(1, rect.right - rect.left)}px`
    marqueeEl.style.height = `${Math.max(1, rect.bottom - rect.top)}px`
    marqueeEl.hidden = false

    const hits =
      snap.viewMode === 'list'
        ? listHits(snap.ids, rect, ROW_HEIGHT, 0)
        : cardHits(snap.ids, lastGridLines, rect)
    const merged = mergeMarquee(marqueeBase, hits, marqueeMode, snap.ids)
    if (!selectionsEqual(snap.selection.selected, merged)) {
      controller.dispatchSelection({ type: 'replace', ids: merged })
    }
  }

  const marqueePointFromEvent = (event: PointerEvent): Point => {
    const bounds = viewport.getBoundingClientRect()
    const snap = controller.getSnapshot()
    const isRtl = snap.viewMode === 'grid' && getComputedStyle(root).direction === 'rtl'
    const rawX = isRtl
      ? bounds.right - event.clientX + Math.abs(viewport.scrollLeft)
      : event.clientX - bounds.left + viewport.scrollLeft
    return {
      x: rawX,
      y: event.clientY - bounds.top + viewport.scrollTop,
    }
  }

  const onViewportPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    if (event.target instanceof HTMLElement && event.target.closest('input, button')) return
    const onItem = event.target instanceof HTMLElement && event.target.closest('.or-files-row, .or-files-card')
    if (onItem) return

    viewport.focus({ preventScroll: true })
    const snap = controller.getSnapshot()
    marqueeActive = true
    marqueeDragging = false
    marqueePointerId = event.pointerId
    marqueeStart = marqueePointFromEvent(event)
    marqueeCurrent = marqueeStart
    lastClientY = event.clientY
    marqueeMode = event.ctrlKey || event.metaKey ? 'toggle' : event.shiftKey ? 'add' : 'replace'
    marqueeBase = new Set(snap.selection.selected)
    viewport.setPointerCapture?.(event.pointerId)
  }

  const onViewportPointerMove = (event: PointerEvent) => {
    if (!marqueeActive) return
    lastClientY = event.clientY
    marqueeCurrent = marqueePointFromEvent(event)
    if (!marqueeDragging) {
      const dx = Math.abs(marqueeCurrent.x - marqueeStart.x)
      const dy = Math.abs(marqueeCurrent.y - marqueeStart.y)
      if (Math.max(dx, dy) < DRAG_THRESHOLD) return
      marqueeDragging = true
    }
    applyMarquee()

    const bounds = viewport.getBoundingClientRect()
    const vel = edgeVelocity(lastClientY, bounds.top, bounds.bottom)
    if (vel !== 0 && marqueeScrollRaf === null) {
      const step = () => {
        if (!marqueeDragging) {
          marqueeScrollRaf = null
          return
        }
        const curBounds = viewport.getBoundingClientRect()
        const curVel = edgeVelocity(lastClientY, curBounds.top, curBounds.bottom)
        if (curVel === 0) {
          marqueeScrollRaf = null
          return
        }
        viewport.scrollTop += curVel
        marqueeCurrent = {
          x: marqueeCurrent.x,
          y: lastClientY - curBounds.top + viewport.scrollTop,
        }
        applyMarquee()
        marqueeScrollRaf = requestAnimationFrame(step)
      }
      marqueeScrollRaf = requestAnimationFrame(step)
    }
  }

  const onViewportPointerUp = () => {
    if (!marqueeActive) return
    const wasDragging = marqueeDragging
    stopMarquee()
    if (!wasDragging && marqueeMode === 'replace') {
      controller.dispatchSelection({ type: 'clear' })
    }
  }

  const onViewportLostCapture = () => {
    if (!marqueeActive) return
    stopMarquee()
  }

  const onViewportContextMenu = (event: MouseEvent) => {
    if (event.target instanceof HTMLElement && event.target.closest('.or-files-row, .or-files-card')) {
      return
    }
    event.preventDefault()
    openContextMenu({ x: event.clientX, y: event.clientY }, null)
  }

  const onViewportKeyDown = (event: KeyboardEvent) => {
    if (event.target !== viewport) return
    if (marqueeActive && event.key === 'Escape') {
      event.preventDefault()
      const restore = [...marqueeBase]
      stopMarquee()
      controller.dispatchSelection({ type: 'replace', ids: restore })
      return
    }
    const snap = controller.getSnapshot()
    const activeItem = snap.selection.active ? itemById.get(snap.selection.active) : undefined
    const intent = mapFileBrowserKey(
      {
        key: event.key,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
      },
      {
        viewMode: snap.viewMode,
        columns: lastGridColumns,
        pageStep:
          snap.viewMode === 'grid'
            ? Math.max(
                lastGridColumns,
                Math.floor((viewport.clientHeight || 400) / Math.max(52, lastGridLines[0]?.height ?? 160)) *
                  lastGridColumns,
              )
            : Math.max(1, Math.floor((viewport.clientHeight || 400) / ROW_HEIGHT)),
        isRtl: getComputedStyle(root).direction === 'rtl',
        hasActive: Boolean(activeItem),
        activeIsFolder: Boolean(activeItem?.folder),
        selectedCount: snap.selection.selected.size,
        canOpen: true,
        canRename: Boolean(host.rename),
        canDelete: Boolean(host.remove),
        canGoUp: snap.trail.length > 1,
      },
    )
    if (!intent) return
    event.preventDefault()

    switch (intent.type) {
      case 'move':
        controller.dispatchSelection({
          type: 'move',
          by: intent.by,
          extend: intent.extend,
          ids: snap.ids,
        })
        scrollActiveIntoView()
        render()
        break
      case 'select-all':
        controller.dispatchSelection({ type: 'all', ids: snap.ids })
        break
      case 'toggle-active':
        if (activeItem) controller.dispatchSelection({ type: 'toggle', id: activeItem.id })
        break
      case 'open-active':
        if (activeItem) controller.openItem(activeItem)
        break
      case 'parent-folder':
        controller.goUp()
        break
      case 'rename-active':
        if (activeItem) openRenameDialog(activeItem)
        break
      case 'delete-selected':
        openDeleteDialog(controller.selectedItems())
        break
      case 'clear-selection':
        controller.dispatchSelection({ type: 'clear' })
        break
      case 'context-menu':
        if (activeItem) {
          const el = document.getElementById(itemDomId(activeItem.id))
          if (el) openContextMenu(el, activeItem)
        }
        break
    }
  }

  const onDragOver = (event: DragEvent) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-or-folder]') : null
    const rawFolder = target?.dataset.orFolder
    const snap = controller.getSnapshot()
    const folderId =
      rawFolder === undefined
        ? snap.folder
        : rawFolder === ''
          ? null
          : rawFolder
    const isInternal = draggedIds.length > 0 && Boolean(host.move)
    const isExternal = carriesExternalFiles(event.dataTransfer) && Boolean(host.addFiles)

    if (!isInternal && !isExternal) {
      dropOverViewport = false
      controller.setDropTarget(undefined)
      return
    }
    if (isInternal && rawFolder === undefined) {
      dropOverViewport = false
      controller.setDropTarget(undefined)
      return
    }
    if (isInternal && host.canMove) {
      const moving = snap.items.filter((item) => draggedIds.includes(item.id))
      if (!host.canMove(moving, folderId)) {
        dropOverViewport = false
        controller.setDropTarget(undefined)
        return
      }
    }
    event.preventDefault()
    dropOverViewport = rawFolder === undefined
    controller.setDropTarget(folderId)
  }

  const onDragLeave = (event: DragEvent) => {
    if (!root.contains(event.relatedTarget as Node | null)) {
      dropOverViewport = false
      controller.setDropTarget(undefined)
    }
  }

  const onDrop = (event: DragEvent) => {
    const snap = controller.getSnapshot()
    const targetId = snap.dropTarget
    dropOverViewport = false
    controller.setDropTarget(undefined)
    if (targetId === undefined) return
    if (draggedIds.length > 0 && host.move) {
      event.preventDefault()
      const moving = snap.items.filter((item) => draggedIds.includes(item.id))
      draggedIds = []
      if (moving.length > 0) void Promise.resolve(host.move(moving, targetId)).catch(reportError)
      return
    }
    if (event.dataTransfer && carriesExternalFiles(event.dataTransfer) && host.addFiles) {
      event.preventDefault()
      host.addFiles(targetId, event.dataTransfer)
    }
  }

  const onScroll = () => render()
  const onSearchInput = () => controller.setQuery(searchInput?.value ?? '')
  const onListMode = () => controller.setViewMode('list')
  const onGridMode = () => controller.setViewMode('grid')
  const onClearSel = () => controller.dispatchSelection({ type: 'clear' })
  const onDeleteSel = () => openDeleteDialog(controller.selectedItems())

  searchInput?.addEventListener('input', onSearchInput)
  newFolderBtn?.addEventListener('click', openNewFolderDialog)
  listModeBtn.addEventListener('click', onListMode)
  gridModeBtn.addEventListener('click', onGridMode)
  clearSelBtn.addEventListener('click', onClearSel)
  selectionDeleteBtn?.addEventListener('click', onDeleteSel)
  viewport.addEventListener('scroll', onScroll, { passive: true })
  viewport.addEventListener('pointerdown', onViewportPointerDown)
  viewport.addEventListener('pointermove', onViewportPointerMove)
  viewport.addEventListener('lostpointercapture', onViewportLostCapture)
  window.addEventListener('pointerup', onViewportPointerUp)
  window.addEventListener('pointercancel', onViewportPointerUp)
  viewport.addEventListener('contextmenu', onViewportContextMenu)
  viewport.addEventListener('keydown', onViewportKeyDown)
  root.addEventListener('dragover', onDragOver)
  root.addEventListener('dragleave', onDragLeave)
  root.addEventListener('drop', onDrop)

  const unsubscribeController = controller.subscribe(render)

  let resizeObserver: ResizeObserver | null = null
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? root.getBoundingClientRect().width
      controller.setContainerWidth(width)
    })
    resizeObserver.observe(root)
  }
  controller.setContainerWidth(root.getBoundingClientRect().width)
  render()

  const destroy = () => {
    if (destroyed) return
    destroyed = true
    stopMarquee()
    closeActiveMenu()
    closeActiveDialog()
    resizeObserver?.disconnect()
    unsubscribeController()
    clearListRecords()
    clearCardRecords()
    searchInput?.removeEventListener('input', onSearchInput)
    newFolderBtn?.removeEventListener('click', openNewFolderDialog)
    listModeBtn.removeEventListener('click', onListMode)
    gridModeBtn.removeEventListener('click', onGridMode)
    clearSelBtn.removeEventListener('click', onClearSel)
    selectionDeleteBtn?.removeEventListener('click', onDeleteSel)
    viewport.removeEventListener('scroll', onScroll)
    viewport.removeEventListener('pointerdown', onViewportPointerDown)
    viewport.removeEventListener('pointermove', onViewportPointerMove)
    viewport.removeEventListener('lostpointercapture', onViewportLostCapture)
    window.removeEventListener('pointerup', onViewportPointerUp)
    window.removeEventListener('pointercancel', onViewportPointerUp)
    viewport.removeEventListener('contextmenu', onViewportContextMenu)
    viewport.removeEventListener('keydown', onViewportKeyDown)
    root.removeEventListener('dragover', onDragOver)
    root.removeEventListener('dragleave', onDragLeave)
    root.removeEventListener('drop', onDrop)
    controller.destroy()
    root.remove()
  }

  return {
    element: root,
    controller,
    instanceId,
    refresh: render,
    destroy,
  }
}
