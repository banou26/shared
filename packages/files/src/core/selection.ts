import type { FileId } from './types.js'

export type Selection = {
  readonly selected: ReadonlySet<FileId>
  readonly anchor: FileId | null
  readonly active: FileId | null
}

export type SelectionAction =
  | { type: 'click'; id: FileId }
  | { type: 'toggle'; id: FileId }
  | { type: 'range'; id: FileId; ids: readonly FileId[] }
  | { type: 'move'; by: number; extend: boolean; ids: readonly FileId[] }
  | { type: 'all'; ids: readonly FileId[] }
  | { type: 'extend'; id: FileId; ids: readonly FileId[] }
  | { type: 'replace'; ids: readonly FileId[]; anchor?: FileId | null; active?: FileId | null }
  | { type: 'mark'; ids: readonly FileId[]; on: boolean }
  | { type: 'rename'; from: FileId; to: FileId }
  | { type: 'prune'; validIds: ReadonlySet<FileId> }
  | { type: 'clear' }
  | { type: 'reset' }

export const emptySelection: Selection = {
  selected: new Set(),
  anchor: null,
  active: null,
}

const between = (ids: readonly FileId[], from: FileId, to: FileId): Set<FileId> => {
  const a = ids.indexOf(from)
  const b = ids.indexOf(to)
  if (a < 0 || b < 0) return new Set([to])
  return new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1))
}

/**
 * Pure selection reducer grounded in Drive's file browser.
 * `clear` preserves `active` so keyboard navigation continues from it; `reset` clears all state.
 */
export const select = (state: Selection, action: SelectionAction): Selection => {
  switch (action.type) {
    case 'click':
      return { selected: new Set([action.id]), anchor: action.id, active: action.id }
    case 'toggle': {
      const selected = new Set(state.selected)
      if (selected.has(action.id)) selected.delete(action.id)
      else selected.add(action.id)
      return { selected, anchor: action.id, active: action.id }
    }
    case 'range': {
      const anchor =
        state.anchor !== null && action.ids.includes(state.anchor) ? state.anchor : action.id
      return { selected: between(action.ids, anchor, action.id), anchor, active: action.id }
    }
    case 'move': {
      const { ids } = action
      if (ids.length === 0) return state
      const at = state.active === null ? -1 : ids.indexOf(state.active)
      const from = at >= 0 ? at : action.by > 0 ? -1 : ids.length
      const target = ids[Math.min(ids.length - 1, Math.max(0, from + action.by))] as FileId
      if (!action.extend) {
        return { selected: new Set([target]), anchor: target, active: target }
      }
      const anchor =
        state.anchor !== null && ids.includes(state.anchor)
          ? state.anchor
          : (ids[at] ?? target)
      return { selected: between(ids, anchor, target), anchor, active: target }
    }
    case 'all':
      return { selected: new Set(action.ids), anchor: state.anchor, active: state.active }
    case 'extend':
      return {
        selected: new Set([
          ...state.selected,
          ...between(action.ids, state.anchor ?? action.id, action.id),
        ]),
        anchor: action.id,
        active: action.id,
      }
    case 'replace':
      return {
        selected: new Set(action.ids),
        anchor: action.anchor !== undefined ? action.anchor : (action.ids[0] ?? null),
        active: action.active !== undefined ? action.active : (action.ids.at(-1) ?? state.active),
      }
    case 'mark': {
      const selected = new Set(state.selected)
      for (const id of action.ids) {
        if (action.on) selected.add(id)
        else selected.delete(id)
      }
      return { ...state, selected }
    }
    case 'rename': {
      const mapId = (id: FileId | null): FileId | null => (id === action.from ? action.to : id)
      return {
        selected: new Set([...state.selected].map((id) => (id === action.from ? action.to : id))),
        anchor: mapId(state.anchor),
        active: mapId(state.active),
      }
    }
    case 'prune': {
      const selected = new Set<FileId>()
      for (const id of state.selected) {
        if (action.validIds.has(id)) selected.add(id)
      }
      const anchor = state.anchor !== null && action.validIds.has(state.anchor) ? state.anchor : null
      const active = state.active !== null && action.validIds.has(state.active) ? state.active : null
      if (
        selected.size === state.selected.size &&
        anchor === state.anchor &&
        active === state.active
      ) {
        return state
      }
      return { selected, anchor, active }
    }
    case 'clear':
      return { selected: new Set(), anchor: null, active: state.active }
    case 'reset':
      return emptySelection
  }
}
