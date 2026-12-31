export type FileId = string

export type FileKind =
  | 'folder'
  | 'document'
  | 'sheet'
  | 'slides'
  | 'pdf'
  | 'image'
  | 'video'
  | 'audio'
  | 'archive'
  | 'code'
  | 'other'

export type FileItem = {
  readonly id: FileId
  readonly name: string
  readonly folder: boolean
  readonly size?: number
  readonly modified?: number
  readonly kind?: FileKind
  readonly hidden?: boolean
}

export type BreadcrumbSegment = {
  readonly id: FileId | null
  readonly name: string
}

export type SortKey = 'name' | 'size' | 'modified' | (string & {})
export type SortDirection = 'asc' | 'desc'
export type SortState = {
  readonly key: SortKey
  readonly direction: SortDirection
}

export type ViewMode = 'list' | 'grid'

export type ByteSource = {
  readonly size?: number
  readonly read: (from: number, to: number) => Promise<ArrayBuffer>
}

export type ColumnAlign = 'start' | 'end'

export type ColumnCellValue = {
  readonly text: string
  readonly progress?: number
  readonly tone?: 'neutral' | 'good' | 'danger'
}

export type Column<T extends FileItem> = {
  readonly id: string
  readonly label: string
  readonly width?: string
  readonly align?: ColumnAlign
  readonly hideWhenNarrow?: boolean
  readonly value: (item: T) => string | ColumnCellValue
  readonly sortValue?: (item: T) => string | number
}

export type RowAction<T extends FileItem> = {
  readonly id: string
  readonly label: string
  readonly shortcut?: string
  readonly tone?: 'default' | 'danger'
  readonly disabled?: boolean
  readonly separatorBefore?: boolean
  readonly run: (items: readonly T[]) => void | Promise<void>
}

/** Optional per-row inclusion checkbox (for example torrent file download selection). */
export type SelectionCheck<T extends FileItem> = {
  readonly label: (item: T) => string
  readonly isChecked: (item: T) => boolean
  readonly canToggle?: (item: T) => boolean
  readonly onToggle: (item: T, nextChecked: boolean) => void
}

export type FileBrowserLabels = {
  readonly root: string
  readonly searchPlaceholder: string
  readonly searchLabel: string
  readonly emptyFolder: string
  readonly emptySearch: string
  readonly listView: string
  readonly gridView: string
  readonly nameColumn: string
  readonly sizeColumn: string
  readonly modifiedColumn: string
  readonly folderType: string
  readonly fileType: string
  readonly open: string
  readonly rename: string
  readonly newFolder: string
  readonly deleteLabel: string
  readonly cancel: string
  readonly save: string
  readonly create: string
  readonly confirmDeleteTitle: string
  readonly confirmDeleteBody: (count: number, singleName?: string) => string
  readonly renameTitle: string
  readonly nameLabel: string
  readonly newFolderTitle: string
  readonly selectedCount: (count: number) => string
  readonly clearSelection: string
  readonly noMatches: string
  readonly itemListLabel: string
  readonly breadcrumbLabel: string
  readonly sortBy: (label: string) => string
}

export const DEFAULT_LABELS: FileBrowserLabels = {
  root: 'Files',
  searchPlaceholder: 'Filter files...',
  searchLabel: 'Filter files',
  emptyFolder: 'This folder is empty.',
  emptySearch: 'No matching files.',
  listView: 'List',
  gridView: 'Grid',
  nameColumn: 'Name',
  sizeColumn: 'Size',
  modifiedColumn: 'Modified',
  folderType: 'Folder',
  fileType: 'File',
  open: 'Open',
  rename: 'Rename',
  newFolder: 'New folder',
  deleteLabel: 'Delete',
  cancel: 'Cancel',
  save: 'Save',
  create: 'Create',
  confirmDeleteTitle: 'Delete items',
  confirmDeleteBody: (count, singleName) =>
    count === 1 && singleName ? `Delete "${singleName}"?` : `Delete ${count} selected items?`,
  renameTitle: 'Rename',
  nameLabel: 'Name',
  newFolderTitle: 'New folder',
  selectedCount: (count) => `${count} selected`,
  clearSelection: 'Clear',
  noMatches: 'No matches',
  itemListLabel: 'File browser items',
  breadcrumbLabel: 'Folder path',
  sortBy: (label) => `Sort by ${label}`,
}

/** Minimal structural transfer contract so `@banou/files/core` stays DOM-free in Node-only builds. */
export type FileDropTransfer = {
  readonly types: readonly string[]
  readonly files?: ArrayLike<Blob>
}

export type Host<T extends FileItem> = {
  subscribe: (listener: () => void) => () => void
  list: (at: { folder: FileId | null; query: string }) => readonly T[]
  trail: (folder: FileId | null) => readonly BreadcrumbSegment[]
  open: (item: T) => void
  read?: (item: T) => Promise<ByteSource>
  thumb?: (item: T, signal: AbortSignal) => Promise<string | null>
  actions?: (items: readonly T[]) => readonly RowAction<T>[]
  rename?: (item: T, name: string) => Promise<{ id: FileId }>
  createFolder?: (parent: FileId | null, name: string) => Promise<FileId>
  move?: (items: readonly T[], to: FileId | null) => Promise<void>
  canMove?: (items: readonly T[], to: FileId | null) => boolean
  remove?: (items: readonly T[]) => Promise<void>
  addFiles?: (to: FileId | null, transfer: FileDropTransfer) => void
  columns?: readonly Column<T>[]
  selectionCheck?: SelectionCheck<T>
  labels?: Partial<FileBrowserLabels>
}

export const resolveLabels = (partial?: Partial<FileBrowserLabels>): FileBrowserLabels => ({
  ...DEFAULT_LABELS,
  ...partial,
})
