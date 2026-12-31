import { readFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let stylesCss = ''
let indexJs = ''

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>html { font-size: 62.5%; }</style>
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <button id="trigger" class="or-btn or-btn-primary" type="button">Open</button>
  <input id="sample-input" class="or-input" value="hello" />
  <button id="fkn-prompt" type="button" style="position:fixed;top:12px;right:12px;z-index:2000">Host prompt</button>
  <div id="status"></div>
  <script type="module">
    import * as ui from '/index.js'
    window.__ui = ui
    window.__clicks = { prompt: 0, action: '', toastAction: 0 }
    document.getElementById('fkn-prompt').addEventListener('click', () => {
      window.__clicks.prompt += 1
    })
  </script>
</body>
</html>`

let server: http.Server
let baseUrl: string
let browser: Browser

beforeAll(async () => {
  stylesCss = readFileSync(path.join(pkgRoot, 'build', 'styles.css'), 'utf8')
  indexJs = readFileSync(path.join(pkgRoot, 'build', 'index.js'), 'utf8')
  server = http.createServer((req, res) => {
    const reqPath = req.url?.split('?')[0] ?? '/'
    if (reqPath === '/styles.css') {
      res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' })
      res.end(stylesCss)
      return
    }
    if (reqPath === '/index.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
      res.end(indexJs)
      return
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(html)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  baseUrl = `http://127.0.0.1:${port}`
  browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
})

afterAll(async () => {
  await browser?.close()
  await new Promise<void>((resolve) => server?.close(() => resolve()))
})

describe('@banou/ui in muted headless Chromium', () => {
  it('stays immune to html { font-size: 62.5% } and keeps px metrics', async () => {
    const page = await browser.newPage({ viewport: { width: 1024, height: 720 } })
    try {
      await page.goto(baseUrl)
      const metrics = await page.evaluate(() => {
        const htmlSize = getComputedStyle(document.documentElement).fontSize
        const btn = getComputedStyle(document.getElementById('trigger')!)
        const input = getComputedStyle(document.getElementById('sample-input')!)
        return {
          htmlSize,
          btnFont: btn.fontSize,
          btnPadLeft: btn.paddingLeft,
          inputFont: input.fontSize,
        }
      })
      expect(metrics.htmlSize).toBe('10px')
      expect(metrics.btnFont).toBe('13px')
      expect(metrics.btnPadLeft).toBe('12px')
      expect(metrics.inputFont).toBe('13px')
    } finally {
      await page.close()
    }
  })

  it('opens portal dialog without top-layer modal, lets host prompt click, traps Tab, and restores focus', async () => {
    const page = await browser.newPage({ viewport: { width: 1024, height: 720 } })
    try {
      await page.goto(baseUrl)
      await page.focus('#trigger')

      const info = await page.evaluate(() => {
        const ui = (window as unknown as { __ui: typeof import('../src/index') }).__ui
        ui.openDialog({
          title: 'Rename file',
          body: 'Enter a new name.',
          actions: [
            { id: 'cancel', label: 'Cancel' },
            { id: 'save', label: 'Save', tone: 'primary' },
          ],
        })
        return {
          modalCount: document.querySelectorAll('dialog:modal').length,
          portalExists: Boolean(document.querySelector('.or-portal .or-dialog')),
          ariaModal: document.querySelector('.or-dialog')?.getAttribute('aria-modal'),
          dialogFont: getComputedStyle(document.querySelector('.or-dialog-title')!).fontSize,
        }
      })
      expect(info.modalCount).toBe(0)
      expect(info.portalExists).toBe(true)
      expect(info.ariaModal).toBe('false')
      expect(info.dialogFont).toBe('16px')

      await page.click('#fkn-prompt')
      const promptClicks = await page.evaluate(
        () => (window as unknown as { __clicks: { prompt: number } }).__clicks.prompt,
      )
      expect(promptClicks).toBe(1)

      await page.evaluate(() => {
        ;(document.querySelector('.or-dialog button') as HTMLButtonElement | null)?.focus()
      })
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Tab')
        const inside = await page.evaluate(() =>
          Boolean(document.querySelector('.or-dialog')?.contains(document.activeElement)),
        )
        expect(inside).toBe(true)
      }

      await page.keyboard.press('Escape')
      expect(await page.locator('.or-portal').count()).toBe(0)
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('trigger')

      await page.evaluate(() => {
        const ui = (window as unknown as { __ui: typeof import('../src/index') }).__ui
        ui.openDialog({ title: 'Backdrop test', body: 'Click outside.' })
      })
      await page.mouse.click(20, 300)
      expect(await page.locator('.or-portal').count()).toBe(0)

      // Action callback opening a follow-up dialog keeps focus in the new dialog.
      await page.evaluate(() => {
        const ui = (window as unknown as { __ui: typeof import('../src/index') }).__ui
        ui.openDialog({
          title: 'Step 1',
          body: 'Continue?',
          actions: [
            {
              id: 'next',
              label: 'Next',
              tone: 'primary',
              onClick: () => {
                ui.openDialog({ title: 'Step 2', body: 'Done.' })
              },
            },
          ],
        })
      })
      await page.click('[data-or-action="next"]')
      const step2Info = await page.evaluate(() => ({
        title: document.querySelector('.or-dialog-title')?.textContent,
        insideDialog: Boolean(document.querySelector('.or-dialog')?.contains(document.activeElement)),
      }))
      expect(step2Info).toEqual({ title: 'Step 2', insideDialog: true })
    } finally {
      await page.close()
    }
  })

  it('keeps nested light theme and app accents isolated inside dark mode', async () => {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
    try {
      await page.goto(baseUrl)
      const colors = await page.evaluate(() => {
        document.documentElement.setAttribute('data-or-theme', 'dark')
        const wrap = document.createElement('div')
        wrap.setAttribute('data-or-theme', 'light')
        const btn = document.createElement('button')
        btn.setAttribute('data-or-app', 'drive')
        btn.className = 'or-btn or-btn-primary'
        btn.textContent = 'Drive'
        wrap.append(btn)
        document.body.append(wrap)
        const nestedWrap = document.createElement('div')
        nestedWrap.setAttribute('data-or-app', 'hitch')
        const innerTheme = document.createElement('div')
        innerTheme.setAttribute('data-or-theme', 'dark')
        const hitchBtn = document.createElement('button')
        hitchBtn.className = 'or-btn or-btn-primary'
        hitchBtn.textContent = 'Hitch'
        innerTheme.append(hitchBtn)
        nestedWrap.append(innerTheme)
        document.body.append(nestedWrap)
        const driveStyle = getComputedStyle(btn)
        const hitchStyle = getComputedStyle(hitchBtn)
        return {
          driveBg: driveStyle.backgroundColor,
          driveColor: driveStyle.color,
          hitchBg: hitchStyle.backgroundColor,
          hitchColor: hitchStyle.color,
        }
      })
      expect(colors.driveBg).toBe('rgb(21, 89, 191)')
      expect(colors.driveColor).toBe('rgb(255, 255, 255)')
      expect(colors.hitchBg).toBe('rgb(242, 160, 102)')
      expect(colors.hitchColor).toBe('rgb(26, 18, 11)')
    } finally {
      await page.close()
    }
  })

  it('clamps menu, filters with separator pruning, navigates keyboard and submenu, and restores focus', async () => {
    const page = await browser.newPage({ viewport: { width: 640, height: 480 } })
    try {
      await page.goto(baseUrl)
      await page.focus('#trigger')

      await page.evaluate(() => {
        const ui = (window as unknown as { __ui: typeof import('../src/index') }).__ui
        const clicks = (window as unknown as { __clicks: { action: string } }).__clicks
        ui.openMenu({
          anchor: { x: 630, y: 470 },
          searchable: true,
          items: [
            { type: 'separator' },
            { id: 'open', label: 'Open', shortcut: 'Enter', onSelect: () => { clicks.action = 'open' } },
            { type: 'separator' },
            {
              id: 'share',
              label: 'Share',
              children: [
                { id: 'copy', label: 'Copy link', onSelect: () => { clicks.action = 'copy' } },
              ],
            },
            { type: 'separator' },
            { id: 'delete', label: 'Delete', tone: 'danger', onSelect: () => { clicks.action = 'delete' } },
            { type: 'separator' },
          ],
        })
      })

      const clamped = await page.evaluate(() => {
        const rect = document.querySelector('.or-menu')!.getBoundingClientRect()
        return {
          right: rect.right,
          bottom: rect.bottom,
          seps: document.querySelectorAll('.or-menu-sep').length,
        }
      })
      expect(clamped.right).toBeLessThanOrEqual(640)
      expect(clamped.bottom).toBeLessThanOrEqual(480)
      expect(clamped.seps).toBe(2)

      await page.fill('.or-menu-search', 'del')
      const filtered = await page.evaluate(() => ({
        items: Array.from(document.querySelectorAll('.or-menu-item')).map((el) => el.textContent),
        seps: document.querySelectorAll('.or-menu-sep').length,
      }))
      expect(filtered.items).toEqual(['Delete'])
      expect(filtered.seps).toBe(0)

      await page.keyboard.press('Enter')
      expect(await page.evaluate(() => (window as unknown as { __clicks: { action: string } }).__clicks.action)).toBe('delete')
      expect(await page.locator('.or-menu').count()).toBe(0)
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('trigger')

      await page.evaluate(() => {
        const ui = (window as unknown as { __ui: typeof import('../src/index') }).__ui
        const clicks = (window as unknown as { __clicks: { action: string } }).__clicks
        ui.openMenu({
          anchor: { x: 20, y: 20 },
          items: [
            { id: 'first', label: 'First', onSelect: () => { clicks.action = 'first' } },
            {
              id: 'more',
              label: 'More',
              children: [
                {
                  id: 'nested',
                  label: 'Nested',
                  children: [
                    { id: 'deep', label: 'Deep action', onSelect: () => { clicks.action = 'deep' } },
                  ],
                },
              ],
            },
          ],
        })
      })
      // ArrowUp from initial state lands on the last enabled item ('More').
      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('ArrowRight')
      expect(await page.locator('.or-menu').count()).toBe(2)
      await page.keyboard.press('ArrowRight')
      expect(await page.locator('.or-menu').count()).toBe(3)
      const flippedRect = await page.evaluate(() => {
        const menus = document.querySelectorAll('.or-menu')
        const r2 = menus[1]!.getBoundingClientRect()
        const r3 = menus[2]!.getBoundingClientRect()
        return { r2Left: r2.left, r3Left: r3.left, r3Right: r3.right }
      })
      // In a 640px viewport, level 3 flips left of level 2 instead of clipping past the right edge.
      expect(flippedRect.r3Left).toBeGreaterThanOrEqual(8)
      expect(flippedRect.r3Right).toBeLessThanOrEqual(632)
      expect(flippedRect.r3Left).toBeLessThan(flippedRect.r2Left)
      await page.keyboard.press('ArrowLeft')
      expect(await page.locator('.or-menu').count()).toBe(2)
      await page.setViewportSize({ width: 900, height: 480 })
      await page.keyboard.press('ArrowRight')
      const expandedRect = await page.evaluate(() => {
        const menus = document.querySelectorAll('.or-menu')
        const r2 = menus[1]!.getBoundingClientRect()
        const r3 = menus[2]!.getBoundingClientRect()
        return { r2Left: r2.left, r3Left: r3.left }
      })
      expect(expandedRect.r3Left).toBeGreaterThan(expandedRect.r2Left)
      await page.keyboard.press('Enter')
      expect(await page.evaluate(() => (window as unknown as { __clicks: { action: string } }).__clicks.action)).toBe('deep')
      expect(await page.locator('.or-menu').count()).toBe(0)

      // Tab closes the menu cleanly instead of leaving keyboard hijacked globally.
      await page.evaluate(() => {
        const ui = (window as unknown as { __ui: typeof import('../src/index') }).__ui
        ui.openMenu({
          anchor: { x: 20, y: 20 },
          items: [{ id: 'a', label: 'Alpha' }],
        })
      })
      await page.keyboard.press('Tab')
      expect(await page.locator('.or-menu').count()).toBe(0)
    } finally {
      await page.close()
    }
  })

  it('shows neutral, good, and danger toasts with roles, actions, and auto-dismiss', async () => {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
    try {
      await page.goto(baseUrl)
      await page.evaluate(() => {
        const ui = (window as unknown as { __ui: typeof import('../src/index') }).__ui
        const clicks = (window as unknown as { __clicks: { toastAction: number } }).__clicks
        const toaster = ui.createToaster()
        toaster.show({ message: 'Info note', tone: 'neutral', durationMs: 0 })
        toaster.show({
          message: 'Saved file',
          tone: 'good',
          durationMs: 0,
          action: { label: 'Undo', onClick: () => { clicks.toastAction += 1 } },
        })
        toaster.show({ message: 'Could not save', tone: 'danger', durationMs: 150 })
      })

      const roles = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.or-toast')).map((el) => el.getAttribute('role')),
      )
      expect(roles).toEqual(['status', 'status', 'alert'])

      await page.waitForTimeout(300)
      expect(await page.locator('.or-toast').count()).toBe(2)

      await page.click('.or-toast-action')
      expect(await page.evaluate(() => (window as unknown as { __clicks: { toastAction: number } }).__clicks.toastAction)).toBe(1)
      expect(await page.locator('.or-toast').count()).toBe(1)
    } finally {
      await page.close()
    }
  })
})
