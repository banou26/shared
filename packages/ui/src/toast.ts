export type ToastTone = 'neutral' | 'good' | 'danger'

export type ToastAction = {
  label: string
  onClick: () => void
}

export type ToastOptions = {
  message: string
  tone?: ToastTone
  durationMs?: number
  action?: ToastAction
  dismissLabel?: string
}

export type ToastHandle = {
  readonly id: number
  dismiss: () => void
}

export type ToasterOptions = {
  portalContainer?: HTMLElement
}

export type Toaster = {
  show: (options: ToastOptions) => ToastHandle
  clear: () => void
  destroy: () => void
}

const DEFAULT_DURATION_MS = 4000

/**
 * Manages a stack of transient notifications inside a `.or-toast-region`.
 * Danger toasts announce with `role="alert"`; other tones use `role="status"`.
 * Auto-dismiss pauses while hovered or focused.
 */
export const createToaster = (toasterOptions?: ToasterOptions): Toaster => {
  const parent = toasterOptions?.portalContainer ?? document.body
  const region = document.createElement('div')
  region.className = 'or-toast-region'
  parent.append(region)

  let nextId = 0
  let destroyed = false
  const active = new Map<number, () => void>()

  const show = (options: ToastOptions): ToastHandle => {
    const id = ++nextId
    if (destroyed) {
      return { id, dismiss: () => undefined }
    }

    const tone = options.tone ?? 'neutral'
    const durationMs = options.durationMs ?? DEFAULT_DURATION_MS

    const toast = document.createElement('div')
    const toneClass =
      tone === 'good' ? ' or-toast-good' : tone === 'danger' ? ' or-toast-danger' : ''
    toast.className = `or-toast${toneClass}`
    toast.setAttribute('role', tone === 'danger' ? 'alert' : 'status')
    toast.setAttribute('aria-live', tone === 'danger' ? 'assertive' : 'polite')

    const message = document.createElement('span')
    message.className = 'or-toast-message'
    message.textContent = options.message

    const controls = document.createElement('div')
    controls.className = 'or-toast-controls'

    let timer: ReturnType<typeof setTimeout> | null = null
    let remainingMs = durationMs
    let timerStartedAt = 0
    let hovered = false
    let focused = false
    let dismissed = false

    const stopTimer = () => {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
        remainingMs = Math.max(0, remainingMs - (Date.now() - timerStartedAt))
      }
    }

    const startTimer = () => {
      if (dismissed || destroyed || durationMs <= 0 || hovered || focused || timer !== null) return
      timerStartedAt = Date.now()
      timer = setTimeout(dismiss, remainingMs)
    }

    const onPointerEnter = () => {
      hovered = true
      stopTimer()
    }
    const onPointerLeave = () => {
      hovered = false
      startTimer()
    }
    const onFocusIn = () => {
      focused = true
      stopTimer()
    }
    const onFocusOut = () => {
      if (!toast.contains(document.activeElement)) {
        focused = false
        startTimer()
      }
    }

    const dismiss = () => {
      if (dismissed) return
      dismissed = true
      stopTimer()
      toast.removeEventListener('pointerenter', onPointerEnter)
      toast.removeEventListener('pointerleave', onPointerLeave)
      toast.removeEventListener('focusin', onFocusIn)
      toast.removeEventListener('focusout', onFocusOut)
      active.delete(id)
      toast.remove()
    }

    if (options.action) {
      const actionBtn = document.createElement('button')
      actionBtn.type = 'button'
      actionBtn.className = 'or-toast-action'
      actionBtn.textContent = options.action.label
      actionBtn.addEventListener('click', () => {
        try {
          options.action?.onClick()
        } finally {
          dismiss()
        }
      })
      controls.append(actionBtn)
    }

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'or-toast-close'
    closeBtn.setAttribute('aria-label', options.dismissLabel ?? 'Dismiss')
    closeBtn.textContent = '\u00d7'
    closeBtn.addEventListener('click', dismiss)
    controls.append(closeBtn)

    toast.addEventListener('pointerenter', onPointerEnter)
    toast.addEventListener('pointerleave', onPointerLeave)
    toast.addEventListener('focusin', onFocusIn)
    toast.addEventListener('focusout', onFocusOut)

    toast.append(message, controls)
    region.append(toast)
    active.set(id, dismiss)

    startTimer()

    return { id, dismiss }
  }

  const clear = () => {
    for (const dismiss of Array.from(active.values())) {
      dismiss()
    }
  }

  const destroy = () => {
    destroyed = true
    clear()
    region.remove()
  }

  return { show, clear, destroy }
}
