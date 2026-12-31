import type { BreadcrumbSegment, FileId } from './types.js'

export type PathEntry = {
  readonly id: FileId
  readonly path: string
  readonly name?: string
}

export type ProjectedFolder = {
  readonly id: FileId
  readonly name: string
  readonly path: string
  readonly count: number
  readonly hidden: boolean
}

export type ProjectedDirectory<T extends PathEntry> = {
  readonly folders: readonly ProjectedFolder[]
  readonly files: readonly T[]
}

const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const dotSegment = /(^|\/)\./

const normalizePath = (raw: string): string =>
  raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')

/** Builds breadcrumb segments from a slash-separated virtual folder path. */
export const pathTrail = (folder: FileId | null, rootLabel: string): BreadcrumbSegment[] => {
  const segments: BreadcrumbSegment[] = [{ id: null, name: rootLabel }]
  if (!folder) return segments
  const parts = normalizePath(folder).split('/').filter(Boolean)
  let current = ''
  for (const part of parts) {
    current = current ? `${current}/${part}` : part
    segments.push({ id: current, name: part })
  }
  return segments
}

/**
 * Projects flat slash-separated entries (such as Hitch workspace files or Ripple torrent
 * files) into virtual folders and direct files for the active folder, or searches all entries.
 */
export const projectDirectory = <T extends PathEntry>(
  entries: readonly T[],
  folder: FileId | null,
  query = '',
): ProjectedDirectory<T> => {
  const normalizedFolder = folder ? normalizePath(folder) : ''
  const phrase = query.trim().toLowerCase()
  const terms = phrase.split(/\s+/).filter(Boolean)
  const prefix = normalizedFolder ? `${normalizedFolder}/` : ''
  const folders = new Map<string, { name: string; path: string; count: number; hidden: boolean }>()
  const files: T[] = []

  for (const entry of entries) {
    const cleanPath = normalizePath(entry.path)
    if (!cleanPath) continue
    if (terms.length > 0) {
      const label = [entry.name ?? '', cleanPath, entry.id].join(' ').toLowerCase()
      if (terms.every((word) => label.includes(word))) {
        files.push(entry)
      }
      continue
    }
    if (!cleanPath.startsWith(prefix)) continue
    const slash = cleanPath.indexOf('/', prefix.length)
    if (slash < 0) {
      files.push(entry)
    } else {
      const folderPath = cleanPath.slice(0, slash)
      const existing = folders.get(folderPath)
      if (existing) {
        existing.count += 1
      } else {
        folders.set(folderPath, {
          name: folderPath.slice(prefix.length),
          path: folderPath,
          count: 1,
          hidden: dotSegment.test(folderPath),
        })
      }
    }
  }

  return {
    folders: [...folders.values()]
      .sort((a, b) => naturalCollator.compare(a.name, b.name))
      .map((f) => ({ id: f.path, ...f })),
    files,
  }
}
