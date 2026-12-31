export type MenuAnchor = { x: number; y: number } | HTMLElement

export type MenuSeparator = {
  type: 'separator'
}

export type MenuActionItem = {
  type?: 'item'
  id: string
  label: string
  shortcut?: string
  tone?: 'default' | 'danger'
  disabled?: boolean
  onSelect?: () => void
  children?: readonly MenuEntry[]
}

export type MenuEntry = MenuActionItem | MenuSeparator

export type MenuOptions = {
  anchor: MenuAnchor
  items: readonly MenuEntry[]
  searchable?: boolean
  searchPlaceholder?: string
  emptyLabel?: string
  ariaLabel?: string
  portalContainer?: HTMLElement
  onClose?: () => void
}

export type MenuHandle = {
  readonly element: HTMLDivElement
  close: () => void
}

type SubmenuLevel = {
  el: HTMLDivElement
  buttons: HTMLButtonElement[]
  items: MenuActionItem[]
  activeIndex: number
  parentButton: HTMLButtonElement
}

const VIEWPORT_MARGIN = 8
let menuIdCounter = 0

const isSeparator = (entry: MenuEntry): entry is MenuSeparator => entry.type === 'separator'

const hasMenuChildren = (entry: MenuActionItem): boolean =>
  Boolean(entry.children?.some((child) => !isSeparator(child)))

const stripRedundantSeparators = (entries: readonly MenuEntry[]): MenuEntry[] => {
  const result: MenuEntry[] = []
  for (const entry of entries) {
    if (isSeparator(entry)) {
      if (result.length === 0) continue
      const prev = result[result.length - 1]
      if (prev && isSeparator(prev)) continue
    }
    result.push(entry)
  }
  while (result.length > 0 && isSeparator(result[result.length - 1]!)) {
    result.pop()
  }
  return result
}

const flattenForSearch = (entries: readonly MenuEntry[], query: string, prefix = ''): MenuActionItem[] => {
  const matches: MenuActionItem[] = []
  for (const entry of entries) {
    if (isSeparator(entry) || entry.disabled) continue
    const displayPath = prefix ? `${prefix} / ${entry.label}` : entry.label
    if (hasMenuChildren(entry) && entry.children) {
      matches.push(...flattenForSearch(entry.children, query, displayPath))
    } else if (displayPath.toLowerCase().includes(query) || entry.label.toLowerCase().includes(query)) {
      matches.push({ ...entry, label: displayPath })
    }
  }
  return matches
}

const clampPosition = (
  x: number,
  y: number,
  width: number,
  height: number,
): { left: number; top: number } => {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN)
  const maxTop = Math.max(VIEWPORT_MARGIN, vh - height - VIEWPORT_MARGIN)
  return {
    left: Math.max(VIEWPORT_MARGIN, Math.min(x, maxLeft)),
    top: Math.max(VIEWPORT_MARGIN, Math.min(y, maxTop)),
  }
}

const initialPoint = (anchor: MenuAnchor, isRtl: boolean): { x: number; y: number } => {
  if (anchor instanceof HTMLElement) {
    const rect = anchor.getBoundingClientRect()
    return { x: isRtl ? rect.right : rect.left, y: rect.bottom + 4 }
  }
  return { x: anchor.x, y: anchor.y }
}

/**
 * Opens a viewport-clamped context or dropdown menu with optional live search,
 * redundant-separator pruning, arbitrary-depth submenus, RTL support, and
 * scoped keyboard navigation.
 */
export const openMenu = (options: MenuOptions): MenuHandle => {
  const parent = options.portalContainer ?? document.body
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const uid = ++menuIdCounter
  const searchable = Boolean(options.searchable)

  const root = document.createElement('div')
  root.className = 'or-menu'
  if (searchable) {
    root.setAttribute('role', 'group')
  } else {
    root.setAttribute('role', 'menu')
  }
  if (options.ariaLabel) root.setAttribute('aria-label', options.ariaLabel)
  root.tabIndex = -1

  let searchInput: HTMLInputElement | null = null
  if (searchable) {
    searchInput = document.createElement('input')
    searchInput.type = 'search'
    searchInput.className = 'or-input or-menu-search'
    searchInput.placeholder = options.searchPlaceholder ?? 'Filter...'
    searchInput.setAttribute('aria-label', options.searchPlaceholder ?? 'Filter menu items')
    root.append(searchInput)
  }

  const list = document.createElement('div')
  list.className = 'or-menu-list'
  if (searchable) {
    list.setAttribute('role', 'menu')
    if (options.ariaLabel) list.setAttribute('aria-label', options.ariaLabel)
  }
  root.append(list)

  let closed = false
  let isRtl = false
  let itemIdSeq = 0
  const stack: SubmenuLevel[] = []
  let rootButtons: HTMLButtonElement[] = []
  let rootItems: MenuActionItem[] = []
  let rootActiveIndex = -1

  const containsNode = (node: Node | null): boolean => {
    if (!node) return false
    if (root.contains(node)) return true
    return stack.some((lvl) => lvl.el.contains(node))
  }

  const closeSubmenusFrom = (startDepth: number, focusParent = false) => {
    while (stack.length > startDepth) {
      const removed = stack.pop()!
      removed.el.remove()
      removed.parentButton.setAttribute('aria-expanded', 'false')
      if (focusParent && stack.length === startDepth) {
        removed.parentButton.focus({ preventScroll: true })
      }
    }
  }

  const setActive = (
    targetButtons: HTMLButtonElement[],
    index: number,
    focus = true,
    updateDescendant = false,
  ): number => {
    for (const btn of targetButtons) btn.dataset.orActive = 'false'
    if (targetButtons.length === 0 || index < 0 || index >= targetButtons.length) {
      if (updateDescendant && searchInput) searchInput.removeAttribute('aria-activedescendant')
      return -1
    }
    const next = targetButtons[index]!
    next.dataset.orActive = 'true'
    if (updateDescendant && searchInput) {
      searchInput.setAttribute('aria-activedescendant', next.id)
    }
    if (focus) next.focus({ preventScroll: true })
    return index
  }

  const edgeIndex = (targetButtons: HTMLButtonElement[], fromEnd: boolean): number => {
    if (fromEnd) {
      for (let i = targetButtons.length - 1; i >= 0; i--) {
        if (!targetButtons[i]?.disabled) return i
      }
      return -1
    }
    for (let i = 0; i < targetButtons.length; i++) {
      if (!targetButtons[i]?.disabled) return i
    }
    return -1
  }

  const stepIndex = (targetButtons: HTMLButtonElement[], current: number, delta: number): number => {
    if (targetButtons.length === 0) return -1
    if (current < 0 || current >= targetButtons.length) {
      return edgeIndex(targetButtons, delta < 0)
    }
    const len = targetButtons.length
    for (let offset = 1; offset <= len; offset++) {
      const idx = (current + delta * offset + len) % len
      if (!targetButtons[idx]?.disabled) return idx
    }
    return -1
  }

  const createMenuItemButton = (
    item: MenuActionItem,
    levelDepth: number,
    index: number,
  ): HTMLButtonElement => {
    const button = document.createElement('button')
    button.type = 'button'
    button.id = `or-menu-${uid}-item-${++itemIdSeq}`
    button.className = item.tone === 'danger' ? 'or-menu-item or-menu-item-danger' : 'or-menu-item'
    button.setAttribute('role', 'menuitem')
    button.dataset.orItemId = item.id
    button.disabled = Boolean(item.disabled)

    const label = document.createElement('span')
    label.className = 'or-menu-item-label'
    label.textContent = item.label
    button.append(label)

    const expandable = hasMenuChildren(item)
    if (item.shortcut || expandable) {
      const meta = document.createElement('span')
      meta.className = 'or-menu-item-meta'
      if (item.shortcut) {
        const shortcut = document.createElement('span')
        shortcut.className = 'or-menu-shortcut'
        shortcut.textContent = item.shortcut
        meta.append(shortcut)
      }
      if (expandable) {
        const arrow = document.createElement('span')
        arrow.className = 'or-menu-submenu-arrow'
        arrow.setAttribute('aria-hidden', 'true')
        arrow.textContent = isRtl ? '\u25c2' : '\u25b8'
        meta.append(arrow)
        button.setAttribute('aria-haspopup', 'menu')
        button.setAttribute('aria-expanded', 'false')
      }
      button.append(meta)
    }

    button.addEventListener('pointerenter', () => {
      if (button.disabled) return
      if (levelDepth === 0) {
        rootActiveIndex = setActive(rootButtons, index, false, Boolean(searchInput))
      } else {
        const lvl = stack[levelDepth - 1]
        if (lvl) lvl.activeIndex = setActive(lvl.buttons, index, false)
      }
    })

    button.addEventListener('click', () => {
      if (button.disabled) return
      if (expandable && item.children) {
        openSubmenu(button, item.label, item.children, levelDepth)
        return
      }
      close(true)
      item.onSelect?.()
    })

    return button
  }

  const openSubmenu = (
    anchorButton: HTMLButtonElement,
    label: string,
    entries: readonly MenuEntry[],
    parentDepth: number,
  ) => {
    closeSubmenusFrom(parentDepth, false)
    const pruned = stripRedundantSeparators(entries)
    if (pruned.length === 0) return

    const el = document.createElement('div')
    el.className = 'or-menu'
    el.setAttribute('role', 'menu')
    el.setAttribute('aria-label', label)
    el.style.direction = isRtl ? 'rtl' : 'ltr'

    const inner = document.createElement('div')
    inner.className = 'or-menu-list'
    el.append(inner)

    const nextDepth = parentDepth + 1
    const lvlButtons: HTMLButtonElement[] = []
    const lvlItems: MenuActionItem[] = []
    for (const entry of pruned) {
      if (isSeparator(entry)) {
        const sep = document.createElement('div')
        sep.className = 'or-menu-sep'
        sep.setAttribute('role', 'separator')
        inner.append(sep)
      } else {
        const btn = createMenuItemButton(entry, nextDepth, lvlButtons.length)
        lvlButtons.push(btn)
        lvlItems.push(entry)
        inner.append(btn)
      }
    }

    parent.append(el)
    const anchorRect = anchorButton.getBoundingClientRect()
    const subRect = el.getBoundingClientRect()
    const fitsRight = anchorRect.right + 4 + subRect.width <= window.innerWidth - VIEWPORT_MARGIN
    const fitsLeft = anchorRect.left - subRect.width - 4 >= VIEWPORT_MARGIN
    const preferredX = isRtl
      ? fitsLeft
        ? anchorRect.left - subRect.width - 4
        : anchorRect.right + 4
      : fitsRight
        ? anchorRect.right + 4
        : anchorRect.left - subRect.width - 4
    const pos = clampPosition(preferredX, anchorRect.top - 4, subRect.width, subRect.height)
    el.style.left = `${pos.left}px`
    el.style.top = `${pos.top}px`

    const level: SubmenuLevel = {
      el,
      buttons: lvlButtons,
      items: lvlItems,
      activeIndex: -1,
      parentButton: anchorButton,
    }
    stack.push(level)
    anchorButton.setAttribute('aria-expanded', 'true')
    level.activeIndex = setActive(level.buttons, edgeIndex(level.buttons, false), true)
  }

  const positionRoot = () => {
    const point = initialPoint(options.anchor, isRtl)
    const rect = root.getBoundingClientRect()
    const startX = isRtl && options.anchor instanceof HTMLElement ? point.x - rect.width : point.x
    const pos = clampPosition(startX, point.y, rect.width, rect.height)
    root.style.left = `${pos.left}px`
    root.style.top = `${pos.top}px`
  }

  const renderList = (queryText: string) => {
    closeSubmenusFrom(0, false)
    list.replaceChildren()
    rootButtons = []
    rootItems = []
    rootActiveIndex = -1
    if (searchInput) searchInput.removeAttribute('aria-activedescendant')

    const query = queryText.trim().toLowerCase()
    const entries: MenuEntry[] = query
      ? flattenForSearch(options.items, query)
      : stripRedundantSeparators(options.items)

    if (entries.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'or-menu-empty'
      empty.textContent = options.emptyLabel ?? 'No matches'
      list.append(empty)
      positionRoot()
      return
    }

    for (const entry of entries) {
      if (isSeparator(entry)) {
        const sep = document.createElement('div')
        sep.className = 'or-menu-sep'
        sep.setAttribute('role', 'separator')
        list.append(sep)
      } else {
        const btn = createMenuItemButton(entry, 0, rootButtons.length)
        rootButtons.push(btn)
        rootItems.push(entry)
        list.append(btn)
      }
    }

    if (query) {
      rootActiveIndex = setActive(rootButtons, edgeIndex(rootButtons, false), false, true)
    }
    positionRoot()
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.target instanceof Node && containsNode(event.target)) return
    close(true)
  }

  const onWindowBlur = () => {
    close(false)
  }

  const onViewportChange = () => {
    if (options.anchor instanceof HTMLElement) {
      closeSubmenusFrom(0, false)
      positionRoot()
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const activeEl = document.activeElement
    if (!containsNode(activeEl)) return

    if (event.key === 'Tab') {
      close(false)
      return
    }

    const openKey = isRtl ? 'ArrowLeft' : 'ArrowRight'
    const closeKey = isRtl ? 'ArrowRight' : 'ArrowLeft'
    const submenuDepth = stack.findIndex((lvl) => lvl.el.contains(activeEl))
    const inSubmenu = submenuDepth >= 0
    const inSearch = searchInput !== null && activeEl === searchInput

    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (inSubmenu) {
        closeSubmenusFrom(submenuDepth, true)
      } else {
        close(true)
      }
      return
    }

    if (inSubmenu) {
      const lvl = stack[submenuDepth]!
      if (event.key === closeKey) {
        event.preventDefault()
        closeSubmenusFrom(submenuDepth, true)
      } else if (event.key === openKey) {
        const item = lvl.items[lvl.activeIndex]
        const btn = lvl.buttons[lvl.activeIndex]
        if (item && btn && hasMenuChildren(item) && item.children) {
          event.preventDefault()
          openSubmenu(btn, item.label, item.children, submenuDepth + 1)
        }
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        lvl.activeIndex = setActive(lvl.buttons, stepIndex(lvl.buttons, lvl.activeIndex, 1))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        lvl.activeIndex = setActive(lvl.buttons, stepIndex(lvl.buttons, lvl.activeIndex, -1))
      } else if (event.key === 'Home') {
        event.preventDefault()
        lvl.activeIndex = setActive(lvl.buttons, edgeIndex(lvl.buttons, false))
      } else if (event.key === 'End') {
        event.preventDefault()
        lvl.activeIndex = setActive(lvl.buttons, edgeIndex(lvl.buttons, true))
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        lvl.buttons[lvl.activeIndex]?.click()
      }
      return
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      rootActiveIndex = setActive(
        rootButtons,
        stepIndex(rootButtons, rootActiveIndex, 1),
        !inSearch,
        inSearch,
      )
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      rootActiveIndex = setActive(
        rootButtons,
        stepIndex(rootButtons, rootActiveIndex, -1),
        !inSearch,
        inSearch,
      )
    } else if (event.key === 'Home' && !inSearch) {
      event.preventDefault()
      rootActiveIndex = setActive(rootButtons, edgeIndex(rootButtons, false))
    } else if (event.key === 'End' && !inSearch) {
      event.preventDefault()
      rootActiveIndex = setActive(rootButtons, edgeIndex(rootButtons, true))
    } else if (event.key === openKey && !inSearch) {
      const activeItem = rootItems[rootActiveIndex]
      const activeBtn = rootButtons[rootActiveIndex]
      if (activeItem && activeBtn && hasMenuChildren(activeItem) && activeItem.children) {
        event.preventDefault()
        openSubmenu(activeBtn, activeItem.label, activeItem.children, 0)
      }
    } else if (event.key === 'Enter') {
      const targetBtn = rootButtons[rootActiveIndex]
      if (targetBtn && !targetBtn.disabled) {
        event.preventDefault()
        targetBtn.click()
      }
    } else if (event.key === ' ' && !inSearch) {
      const targetBtn = rootButtons[rootActiveIndex]
      if (targetBtn && !targetBtn.disabled) {
        event.preventDefault()
        targetBtn.click()
      }
    }
  }

  const close = (restoreFocus = true) => {
    if (closed) return
    closed = true
    closeSubmenusFrom(0, false)
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('blur', onWindowBlur)
    window.removeEventListener('resize', onViewportChange)
    window.removeEventListener('scroll', onViewportChange, true)
    root.remove()
    if (restoreFocus && previousFocus && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true })
    }
    options.onClose?.()
  }

  searchInput?.addEventListener('input', () => {
    renderList(searchInput?.value ?? '')
  })

  parent.append(root)
  isRtl =
    getComputedStyle(options.anchor instanceof HTMLElement ? options.anchor : parent).direction ===
    'rtl'
  root.style.direction = isRtl ? 'rtl' : 'ltr'
  renderList('')

  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)

  if (searchInput) {
    searchInput.focus({ preventScroll: true })
  } else {
    root.focus({ preventScroll: true })
  }

  return { element: root, close: () => close(true) }
}
