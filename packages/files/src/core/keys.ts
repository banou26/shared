import type { ViewMode } from './types.js'

export type KeyInput = {
  readonly key: string
  readonly shiftKey?: boolean
  readonly ctrlKey?: boolean
  readonly metaKey?: boolean
}

export type KeyIntent =
  | { type: 'move'; by: number; extend: boolean }
  | { type: 'select-all' }
  | { type: 'toggle-active' }
  | { type: 'open-active' }
  | { type: 'parent-folder' }
  | { type: 'rename-active' }
  | { type: 'delete-selected' }
  | { type: 'clear-selection' }
  | { type: 'context-menu' }

export type KeyMapOptions = {
  readonly viewMode: ViewMode
  readonly columns?: number
  readonly pageStep?: number
  readonly isRtl?: boolean
  readonly hasActive: boolean
  readonly activeIsFolder: boolean
  readonly selectedCount: number
  readonly canOpen: boolean
  readonly canRename: boolean
  readonly canDelete: boolean
  readonly canGoUp: boolean
}

/** Maps a keyboard event to a framework-free file browser intent. */
export const mapFileBrowserKey = (input: KeyInput, options: KeyMapOptions): KeyIntent | null => {
  const { key } = input
  const command = Boolean(input.ctrlKey || input.metaKey)
  const extend = Boolean(input.shiftKey)
  const columns = Math.max(1, options.columns ?? 1)
  const pageStep = Math.max(1, options.pageStep ?? 10)

  if (key === 'Home') return { type: 'move', by: -Number.MAX_SAFE_INTEGER, extend }
  if (key === 'End') return { type: 'move', by: Number.MAX_SAFE_INTEGER, extend }
  if (key === 'PageUp') return { type: 'move', by: -pageStep, extend }
  if (key === 'PageDown') return { type: 'move', by: pageStep, extend }

  if (options.viewMode === 'list') {
    if (key === 'ArrowDown') return { type: 'move', by: 1, extend }
    if (key === 'ArrowUp') return { type: 'move', by: -1, extend }
  } else {
    const forward = options.isRtl ? 'ArrowLeft' : 'ArrowRight'
    const backward = options.isRtl ? 'ArrowRight' : 'ArrowLeft'
    if (key === forward) return { type: 'move', by: 1, extend }
    if (key === backward) return { type: 'move', by: -1, extend }
    if (key === 'ArrowDown') return { type: 'move', by: columns, extend }
    if (key === 'ArrowUp') return { type: 'move', by: -columns, extend }
  }

  if (command && key.toLowerCase() === 'a') return { type: 'select-all' }
  if (key === 'Backspace' && options.canGoUp) return { type: 'parent-folder' }
  if (key === ' ' && options.hasActive && (command || !options.canOpen || options.activeIsFolder)) {
    return { type: 'toggle-active' }
  }
  if ((key === 'Enter' || key === ' ') && options.hasActive && options.canOpen) {
    return { type: 'open-active' }
  }
  if (key === 'Delete' && options.canDelete && options.selectedCount > 0) {
    return { type: 'delete-selected' }
  }
  if (key === 'F2' && options.canRename && options.hasActive) {
    return { type: 'rename-active' }
  }
  if (key === 'Escape' && options.selectedCount > 0) {
    return { type: 'clear-selection' }
  }
  if ((key === 'ContextMenu' || (key === 'F10' && extend)) && options.hasActive) {
    return { type: 'context-menu' }
  }
  return null
}
