export type DialogActionTone = 'default' | 'primary' | 'danger'

export type DialogAction = {
  id?: string
  label: string
  tone?: DialogActionTone
  disabled?: boolean
  closeOnClick?: boolean
  onClick?: () => void
}

export type DialogOptions = {
  title: string
  body: string | Node
  actions?: readonly DialogAction[]
  dismissible?: boolean
  closeLabel?: string
  initialFocus?: HTMLElement | 'first' | 'close'
  portalContainer?: HTMLElement
  onClose?: () => void
}

export type DialogHandle = {
  readonly element: HTMLDivElement
  close: () => void
}

let dialogIdCounter = 0

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not(:disabled)',
  'input:not([type="hidden"]):not(:disabled)',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

const focusablesIn = (root: HTMLElement): HTMLElement[] =>
  Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.closest('[hidden], [aria-hidden="true"]')) return false
    return el.getClientRects().length > 0
  })

/**
 * Opens a non-top-layer dialog inside a `.or-portal` container so host overlays
 * above `--or-z-dialog` remain interactive. Never calls `HTMLDialogElement.showModal()`.
 */
export const openDialog = (options: DialogOptions): DialogHandle => {
  const dismissible = options.dismissible ?? true
  const parent = options.portalContainer ?? document.body
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const uid = ++dialogIdCounter
  const titleId = `or-dialog-title-${uid}`
  const bodyId = `or-dialog-body-${uid}`

  const portal = document.createElement('div')
  portal.className = 'or-portal'

  const backdrop = document.createElement('div')
  backdrop.className = 'or-dialog-backdrop'

  const dialog = document.createElement('div')
  dialog.className = 'or-dialog'
  dialog.setAttribute('role', 'dialog')
  // Explicitly false so screen readers and host prompt layers know it is not a native top-layer modal.
  dialog.setAttribute('aria-modal', 'false')
  dialog.setAttribute('aria-labelledby', titleId)
  dialog.setAttribute('aria-describedby', bodyId)
  dialog.tabIndex = -1

  const header = document.createElement('div')
  header.className = 'or-dialog-header'

  const title = document.createElement('h2')
  title.className = 'or-dialog-title'
  title.id = titleId
  title.textContent = options.title
  header.append(title)

  let closeButton: HTMLButtonElement | null = null
  if (dismissible) {
    closeButton = document.createElement('button')
    closeButton.type = 'button'
    closeButton.className = 'or-btn or-btn-ghost or-btn-icon'
    closeButton.setAttribute('aria-label', options.closeLabel ?? 'Close')
    closeButton.textContent = '\u00d7'
    closeButton.addEventListener('click', () => close())
    header.append(closeButton)
  }

  const body = document.createElement('div')
  body.className = 'or-dialog-body'
  body.id = bodyId
  if (typeof options.body === 'string') {
    body.textContent = options.body
  } else {
    body.append(options.body)
  }

  dialog.append(header, body)

  let footer: HTMLDivElement | null = null
  if (options.actions && options.actions.length > 0) {
    footer = document.createElement('div')
    footer.className = 'or-dialog-footer'
    for (const action of options.actions) {
      const button = document.createElement('button')
      button.type = 'button'
      const toneClass =
        action.tone === 'primary'
          ? ' or-btn-primary'
          : action.tone === 'danger'
            ? ' or-btn-danger'
            : ''
      button.className = `or-btn${toneClass}`
      if (action.id) button.dataset.orAction = action.id
      button.disabled = Boolean(action.disabled)
      button.textContent = action.label
      button.addEventListener('click', () => {
        if (action.closeOnClick !== false) close()
        action.onClick?.()
      })
      footer.append(button)
    }
    dialog.append(footer)
  }

  let closed = false

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && dismissible) {
      event.preventDefault()
      event.stopPropagation()
      close()
      return
    }
    if (event.key !== 'Tab') return
    const items = focusablesIn(dialog)
    if (items.length === 0) {
      event.preventDefault()
      dialog.focus({ preventScroll: true })
      return
    }
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (event.shiftKey) {
      if (active === first || active === dialog || !dialog.contains(active)) {
        event.preventDefault()
        last?.focus({ preventScroll: true })
      }
    } else if (active === last || !dialog.contains(active)) {
      event.preventDefault()
      first?.focus({ preventScroll: true })
    }
  }

  const onBackdropClick = () => {
    if (dismissible) close()
  }

  const close = () => {
    if (closed) return
    closed = true
    const active = document.activeElement
    const shouldRestoreFocus =
      active === null || active === document.body || portal.contains(active)
    dialog.removeEventListener('keydown', onKeyDown)
    backdrop.removeEventListener('click', onBackdropClick)
    portal.remove()
    if (shouldRestoreFocus && previousFocus && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true })
    }
    options.onClose?.()
  }

  dialog.addEventListener('keydown', onKeyDown)
  backdrop.addEventListener('click', onBackdropClick)

  portal.append(backdrop, dialog)
  parent.append(portal)

  if (options.initialFocus instanceof HTMLElement && dialog.contains(options.initialFocus)) {
    options.initialFocus.focus({ preventScroll: true })
  } else if (options.initialFocus === 'close' && closeButton) {
    closeButton.focus({ preventScroll: true })
  } else {
    const bodyTarget = focusablesIn(body)[0]
    const footerTarget = footer ? focusablesIn(footer)[0] : undefined
    const target = bodyTarget ?? footerTarget ?? closeButton ?? dialog
    target.focus({ preventScroll: true })
  }

  return { element: dialog, close }
}
