import { readFileSync, readdirSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const uiRoot = path.resolve(pkgRoot, '..', 'ui')

const assets = new Map<string, { type: string; body: string }>()
let server: http.Server
let baseUrl: string
let browser: Browser

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    html { font-size: 62.5%; }
    body { margin: 0; font-family: system-ui, sans-serif; }
    .split { display: flex; gap: 16px; padding: 12px; }
    #left { width: 480px; height: 420px; }
    #right { width: 720px; height: 420px; }
  </style>
  <link rel="stylesheet" href="/ui/styles.css" />
  <link rel="stylesheet" href="/files/styles.css" />
  <script type="importmap">
    {
      "imports": {
        "@banou/ui": "/ui/index.js",
        "@banou/files": "/files/index.js",
        "@banou/files/core": "/files/core.js",
        "@banou/files/skin": "/files/skin.js"
      }
    }
  </script>
</head>
<body>
  <div class="split">
    <div id="left"></div>
    <div id="right"></div>
  </div>
  <script type="module">
    import * as files from '@banou/files'
    window.__files = files
  </script>
</body>
</html>`

beforeAll(async () => {
  assets.set('/ui/styles.css', {
    type: 'text/css; charset=utf-8',
    body: readFileSync(path.join(uiRoot, 'build', 'styles.css'), 'utf8'),
  })
  assets.set('/ui/index.js', {
    type: 'text/javascript; charset=utf-8',
    body: readFileSync(path.join(uiRoot, 'build', 'index.js'), 'utf8'),
  })
  assets.set('/files/styles.css', {
    type: 'text/css; charset=utf-8',
    body: readFileSync(path.join(pkgRoot, 'build', 'styles.css'), 'utf8'),
  })
  for (const name of readdirSync(path.join(pkgRoot, 'build'))) {
    if (!name.endsWith('.js')) continue
    assets.set(`/files/${name}`, {
      type: 'text/javascript; charset=utf-8',
      body: readFileSync(path.join(pkgRoot, 'build', name), 'utf8'),
    })
  }

  server = http.createServer((req, res) => {
    const reqPath = req.url?.split('?')[0] ?? '/'
    const asset = assets.get(reqPath)
    if (asset) {
      res.writeHead(200, { 'content-type': asset.type })
      res.end(asset.body)
      return
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(html)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
})

afterAll(async () => {
  await browser?.close()
  await new Promise<void>((resolve) => server?.close(() => resolve()))
})

describe('@banou/files in muted headless Chromium', () => {
  it('mounts two isolated browsers side by side with container-width narrow mode and zero ID collisions', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    try {
      await page.goto(baseUrl)
      await page.evaluate(() => {
        const { mountFileBrowser } = (window as unknown as { __files: typeof import('../src/index.js') }).__files
        const makeHost = (label: string) => ({
          subscribe: () => () => undefined,
          list: () => [
            { id: 'folder-1', name: 'Docs', folder: true, modified: 1700000000000 },
            { id: 'file-1', name: 'notes.md', folder: false, size: 2048, modified: 1700000000000 },
          ],
          trail: () => [{ id: null, name: label }],
          open: () => undefined,
        })
        mountFileBrowser(document.getElementById('left')!, makeHost('Left'))
        mountFileBrowser(document.getElementById('right')!, makeHost('Right'))
      })
      await page.waitForTimeout(80)

      const state = await page.evaluate(() => {
        const ids = Array.from(document.querySelectorAll('[id]')).map((el) => el.id)
        const dupes = ids.filter((id, idx) => ids.indexOf(id) !== idx)
        const left = document.querySelector('#left .or-files')!
        const right = document.querySelector('#right .or-files')!
        const srTexts = Array.from(left.querySelectorAll('.or-sr-only')).map((el) => el.textContent)
        return {
          dupes,
          leftNarrow: left.getAttribute('data-or-narrow'),
          rightNarrow: right.getAttribute('data-or-narrow'),
          srTexts,
          leftHeaderCols: left.querySelectorAll('.or-files-header-btn').length,
          rightHeaderCols: right.querySelectorAll('.or-files-header-btn').length,
        }
      })
      expect(state.dupes).toEqual([])
      expect(state.leftNarrow).toBe('true')
      expect(state.rightNarrow).toBe('false')
      expect(state.srTexts).toEqual(['Folder: ', 'File: '])
      expect(state.leftHeaderCols).toBe(2)
      expect(state.rightHeaderCols).toBe(3)
    } finally {
      await page.close()
    }
  })

  it('supports keyboard nav, folder open/up, F2 rename dialog, marquee drag, grid toggle, and context menu', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    try {
      await page.goto(baseUrl)
      await page.evaluate(() => {
        const { mountFileBrowser } = (window as unknown as { __files: typeof import('../src/index.js') }).__files
        const listeners = new Set<() => void>()
        const notify = () => {
          for (const fn of listeners) fn()
        }
        const items: Array<{ id: string; parent: string | null; name: string; folder: boolean; size?: number }> = [
          { id: 'd1', parent: null, name: 'Projects', folder: true },
          { id: 'f1', parent: null, name: 'alpha.md', folder: false, size: 120 },
          { id: 'f2', parent: null, name: 'beta.pdf', folder: false, size: 420 },
          { id: 'sub1', parent: 'd1', name: 'spec.md', folder: false, size: 80 },
        ]
        mountFileBrowser(document.getElementById('right')!, {
          subscribe: (fn) => {
            listeners.add(fn)
            return () => listeners.delete(fn)
          },
          list: ({ folder }) => items.filter((item) => item.parent === folder),
          trail: (folder) =>
            folder === 'd1'
              ? [{ id: null, name: 'Root' }, { id: 'd1', name: 'Projects' }]
              : [{ id: null, name: 'Root' }],
          open: () => undefined,
          rename: async (item, name) => {
            const target = items.find((entry) => entry.id === item.id)
            if (target) target.name = name
            notify()
            return { id: item.id }
          },
          actions: () => [{ id: 'info', label: 'Inspect', run: () => undefined }],
        })
      })

      await page.focus('#right .or-files-viewport')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Shift+ArrowDown')
      expect(await page.locator('#right .or-files-row[aria-selected="true"]').count()).toBe(2)

      await page.keyboard.press('Escape')
      expect(await page.locator('#right .or-files-row[aria-selected="true"]').count()).toBe(0)

      await page.keyboard.press('Home')
      await page.keyboard.press('Enter')
      expect(await page.locator('#right .or-files-name-text').allTextContents()).toEqual(['spec.md'])

      await page.keyboard.press('Backspace')
      expect(await page.locator('#right .or-files-name-text').allTextContents()).toEqual([
        'Projects',
        'alpha.md',
        'beta.pdf',
      ])

      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('F2')
      expect(await page.locator('.or-dialog').count()).toBe(1)
      await page.fill('.or-dialog .or-input', 'alpha-renamed.md')
      await page.click('.or-dialog [data-or-action="submit"]')
      expect(await page.locator('.or-dialog').count()).toBe(0)
      expect(await page.locator('#right .or-files-name-text').allTextContents()).toContain(
        'alpha-renamed.md',
      )

      // Right-click opens @banou/ui menu.
      await page.click('#right .or-files-row >> nth=1', { button: 'right' })
      expect(await page.locator('.or-menu').count()).toBe(1)
      await page.keyboard.press('Escape')
      expect(await page.locator('.or-menu').count()).toBe(0)

      // Toggle Grid mode.
      await page.click('#right .or-segmented-btn >> text=Grid')
      expect(await page.locator('#right .or-files-card').count()).toBe(3)

      // Marquee drag in empty area selects items.
      const box = await page.locator('#right .or-files-viewport').boundingBox()
      await page.mouse.move(box!.x + box!.width - 15, box!.y + box!.height - 15)
      await page.mouse.down()
      await page.mouse.move(box!.x + 40, box!.y + 40)
      await page.mouse.up()
      expect(await page.locator('#right .or-files-card[aria-selected="true"]').count()).toBeGreaterThan(0)
    } finally {
      await page.close()
    }
  })

  it('patches Ripple-style RTL progress rows in place at 2 Hz without losing checkbox focus', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    try {
      await page.goto(baseUrl)
      await page.evaluate(() => {
        const { mountFileBrowser } = (window as unknown as { __files: typeof import('../src/index.js') }).__files
        const listeners = new Set<() => void>()
        const rows = [
          { id: 'fi-0', name: 'video-a.mkv', folder: false, size: 1000, progress: 0.25 },
          { id: 'fi-1', name: 'video-b.mkv', folder: false, size: 2000, progress: 0.5 },
        ]
        const wanted = new Set(['fi-0', 'fi-1'])
        ;(window as unknown as { __tick: (p: number) => void }).__tick = (p: number) => {
          rows[0]!.progress = p
          for (const fn of listeners) fn()
        }
        mountFileBrowser(
          document.getElementById('right')!,
          {
            subscribe: (fn) => {
              listeners.add(fn)
              return () => listeners.delete(fn)
            },
            list: () => rows,
            trail: () => [{ id: null, name: 'Torrent' }],
            open: () => undefined,
            columns: [
              {
                id: 'progress',
                label: 'Progress',
                width: '140px',
                value: (item) => {
                  const pct = Math.floor((item as { progress: number }).progress * 100 + 1e-9)
                  return { text: `${pct}%`, progress: (item as { progress: number }).progress }
                },
              },
            ],
            selectionCheck: {
              label: (item) => `Include ${item.name}`,
              isChecked: (item) => wanted.has(item.id),
              canToggle: (item) => !(wanted.has(item.id) && wanted.size === 1),
              onToggle: (item, next) => {
                if (next) wanted.add(item.id)
                else if (wanted.size > 1) wanted.delete(item.id)
                for (const fn of listeners) fn()
              },
            },
          },
          { dir: 'rtl' },
        )
      })

      await page.evaluate(() => {
        const row = document.querySelector('#right .or-files-row')!
        ;(window as unknown as { __firstRow: Element }).__firstRow = row
        const cb = row.querySelector('input[type="checkbox"]') as HTMLInputElement
        cb.focus()
      })

      await page.evaluate(() => {
        ;(window as unknown as { __tick: (p: number) => void }).__tick(0.75)
      })

      const after = await page.evaluate(() => {
        const row = document.querySelector('#right .or-files-row')!
        const cb = row.querySelector('input[type="checkbox"]') as HTMLInputElement
        return {
          sameRowNode: row === (window as unknown as { __firstRow: Element }).__firstRow,
          checkboxStillFocused: document.activeElement === cb,
          progressLabel: row.querySelector('.or-files-cell-progress-label')?.textContent,
          dir: document.querySelector('#right .or-files')?.getAttribute('dir'),
        }
      })
      expect(after).toEqual({
        sameRowNode: true,
        checkboxStillFocused: true,
        progressLabel: '75%',
        dir: 'rtl',
      })

      // Uncheck fi-0 -> fi-1 becomes the last ticked item and its checkbox disables.
      await page.click('#right .or-files-row >> nth=0 >> input[type="checkbox"]')
      const lastDisabled = await page.evaluate(() => {
        const cbs = document.querySelectorAll<HTMLInputElement>('#right input[type="checkbox"]')
        return [cbs[0]?.checked, cbs[0]?.disabled, cbs[1]?.checked, cbs[1]?.disabled]
      })
      expect(lastDisabled).toEqual([false, false, true, true])
    } finally {
      await page.close()
    }
  })

  it('shows empty state above fold, clears stale progress bar, scrolls active row into view, and rolls back Escape marquee', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    try {
      await page.goto(baseUrl)

      // Empty folder message renders inside the visible viewport top area.
      await page.evaluate(() => {
        const { mountFileBrowser } = (window as unknown as { __files: typeof import('../src/index.js') }).__files
        mountFileBrowser(document.getElementById('left')!, {
          subscribe: () => () => undefined,
          list: () => [],
          trail: () => [{ id: null, name: 'Empty' }],
          open: () => undefined,
        })
      })
      const emptyMetrics = await page.evaluate(() => {
        const vp = document.querySelector('#left .or-files-viewport')!.getBoundingClientRect()
        const empty = document.querySelector('#left .or-files-empty')!.getBoundingClientRect()
        const canvasHidden = (document.querySelector('#left .or-files-canvas') as HTMLElement).hidden
        return { vpBottom: vp.bottom, emptyTop: empty.top, emptyBottom: empty.bottom, canvasHidden }
      })
      expect(emptyMetrics.canvasHidden).toBe(true)
      expect(emptyMetrics.emptyBottom).toBeLessThanOrEqual(emptyMetrics.vpBottom)

      // Progress -> empty string clears stale progress bar; End scrolls active row into view.
      await page.evaluate(() => {
        const { mountFileBrowser } = (window as unknown as { __files: typeof import('../src/index.js') }).__files
        const listeners = new Set<() => void>()
        let showBar = true
        const items = Array.from({ length: 40 }, (_, i) => ({
          id: `item-${i}`,
          name: `file-${i}.txt`,
          folder: false,
        }))
        ;(window as unknown as { __clearBar: () => void }).__clearBar = () => {
          showBar = false
          for (const fn of listeners) fn()
        }
        mountFileBrowser(document.getElementById('right')!, {
          subscribe: (fn) => {
            listeners.add(fn)
            return () => listeners.delete(fn)
          },
          list: () => items,
          trail: () => [{ id: null, name: 'Many' }],
          open: () => undefined,
          columns: [
            {
              id: 'status',
              label: 'Status',
              width: '140px',
              value: (item) => (showBar && item.id === 'item-0' ? { text: '50%', progress: 0.5 } : { text: '' }),
            },
          ],
        })
      })
      expect(await page.locator('#right .or-progress').count()).toBe(1)
      await page.evaluate(() => {
        ;(window as unknown as { __clearBar: () => void }).__clearBar()
      })
      expect(await page.locator('#right .or-progress').count()).toBe(0)

      await page.focus('#right .or-files-viewport')
      await page.keyboard.press('End')
      const activeMounted = await page.evaluate(() => {
        const vp = document.querySelector('#right .or-files-viewport')!
        const activeId = vp.getAttribute('aria-activedescendant')
        return { activeId, found: Boolean(activeId && document.getElementById(activeId)) }
      })
      expect(activeMounted.found).toBe(true)

      // Escape during marquee restores prior selection (switch to Grid for open background area).
      await page.click('#right .or-segmented-btn >> text=Grid')
      await page.focus('#right .or-files-viewport')
      await page.keyboard.press('Home')
      expect(await page.locator('#right .or-files-card[aria-selected="true"]').count()).toBe(1)
      const beforeId = await page.evaluate(
        () => document.querySelector('#right .or-files-card[aria-selected="true"]')?.id,
      )
      // Pick the empty top-left/margin gutter inside the grid (inset is 20px).
      const vpBox = await page.locator('#right .or-files-viewport').boundingBox()
      await page.mouse.move(vpBox!.x + 4, vpBox!.y + 20)
      await page.mouse.down()
      await page.mouse.move(vpBox!.x + vpBox!.width - 40, vpBox!.y + 200)
      expect(await page.locator('#right .or-files-marquee').isVisible()).toBe(true)
      await page.keyboard.press('Escape')
      expect(await page.locator('#right .or-files-marquee').isVisible()).toBe(false)
      await page.mouse.up()
      const afterIds = await page.evaluate(() =>
        Array.from(document.querySelectorAll('#right .or-files-card[aria-selected="true"]')).map(
          (el) => el.id,
        ),
      )
      expect(afterIds).toEqual([beforeId])
    } finally {
      await page.close()
    }
  })
})
