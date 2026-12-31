import type { FileItem, FileKind } from './types.js'

/** Display categories for browsing only. Opening a file should still inspect its bytes. */
export const FILE_KINDS: Record<FileKind, string> = {
  folder: 'Folders',
  document: 'Documents',
  sheet: 'Spreadsheets',
  slides: 'Presentations',
  pdf: 'PDFs',
  image: 'Images',
  video: 'Videos',
  audio: 'Audio',
  archive: 'Archives',
  code: 'Code',
  other: 'Other files',
}

const EXTENSIONS: Partial<Record<FileKind, string>> = {
  document: 'doc docx docm odt pages rtf md markdown txt log epub',
  sheet: 'xls xlsx xlsm ods numbers tsv csv',
  slides: 'ppt pptx pptm odp key',
  pdf: 'pdf',
  image: 'jpg jpeg png gif bmp webp avif heic heif jxl tif tiff svg dng raw arw cr2 cr3 nef orf raf rw2 ico',
  video: 'mp4 mov mkv m4v webm avi mpg mpeg m2ts wmv flv 3gp',
  audio: 'mp3 m4a ogg wav flac aac aiff wma opus m3u m3u8',
  archive: 'zip rar 7z tar tgz gz bz2 xz zst',
  code: 'js mjs cjs ts jsx tsx json yml yaml html htm css xml toml py rs go sh java rb c cpp h',
}

const BY_EXTENSION = new Map<string, FileKind>()
for (const kind of Object.keys(EXTENSIONS) as FileKind[]) {
  for (const ext of EXTENSIONS[kind]?.split(' ') ?? []) {
    BY_EXTENSION.set(ext, kind)
  }
}

export const kindForName = (name: string, folder = false): FileKind => {
  if (folder) return 'folder'
  const dot = name.lastIndexOf('.')
  return dot > 0 ? (BY_EXTENSION.get(name.slice(dot + 1).toLowerCase()) ?? 'other') : 'other'
}

export const kindForItem = (item: Pick<FileItem, 'name' | 'folder' | 'kind'>): FileKind => {
  if (item.folder) return 'folder'
  return item.kind ?? kindForName(item.name, false)
}

export type FileDateFilter = 'today' | 'week' | 'month' | 'year'

export type FileFilters = {
  readonly kind?: FileKind
  readonly modified?: FileDateFilter
  readonly includeHidden?: boolean
}

export const filterItems = <T extends FileItem>(
  items: readonly T[],
  filters: FileFilters,
  now = Date.now(),
): readonly T[] => {
  const { kind, modified, includeHidden = true } = filters
  if (!kind && !modified && includeHidden) return items

  let since = -Infinity
  if (modified) {
    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    if (modified === 'year') start.setMonth(0, 1)
    if (modified === 'month' || modified === 'week') {
      start.setDate(start.getDate() - (modified === 'month' ? 29 : 6))
    }
    since = start.getTime()
  }

  return items.filter((item) => {
    if (!includeHidden && item.hidden) return false
    if (kind && kindForItem(item) !== kind) return false
    if (modified) {
      if (item.modified === undefined) return false
      if (item.modified < since || item.modified > now) return false
    }
    return true
  })
}
