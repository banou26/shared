import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vite-plus/test'

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const workspaceRoot = path.resolve(pkgRoot, '..', '..')
const uiPkgRoot = path.resolve(pkgRoot, '..', 'ui')
const stylesCss = readFileSync(path.join(pkgRoot, 'src', 'styles.css'), 'utf8')

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')

const extractSelectors = (css: string): string[] => {
  const clean = stripComments(css)
  const selectors: string[] = []
  let buffer = ''
  let depth = 0
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!
    if (ch === '{') {
      const header = buffer.trim()
      buffer = ''
      if (!header.startsWith('@') && header) {
        for (const part of header.split(',')) {
          const trimmed = part.trim()
          if (trimmed) selectors.push(trimmed)
        }
      }
      depth++
    } else if (ch === '}') {
      buffer = ''
      depth = Math.max(0, depth - 1)
    } else if (depth === 0) {
      buffer += ch
    }
  }
  return selectors
}

describe('@banou/files CSS guards and headless boundary', () => {
  it('uses only --or-* variables, .or-* classes, zero rem, and zero bare element selectors', () => {
    const clean = stripComments(stylesCss)
    for (const match of clean.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) {
      expect(match[1]!.startsWith('--or-'), `unprefixed var: ${match[1]}`).toBe(true)
    }
    for (const match of clean.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) {
      expect(match[1]!.startsWith('--or-'), `unprefixed var() usage: ${match[1]}`).toBe(true)
    }
    expect(/\d*\.?\d+rem\b/i.test(clean)).toBe(false)
    for (const selector of extractSelectors(stylesCss)) {
      expect(selector.includes('.or-'), `unscoped selector: ${selector}`).toBe(true)
      const barePrefix = /(?:^|[\s>+~])(html|body|div|span|button|input|select|textarea|a|h[1-6]|p|ul|ol|li|dialog|table)\b/i
      expect(barePrefix.test(selector), `bare element selector: ${selector}`).toBe(false)
    }
  })

  it('keeps src/core free of DOM and @banou/ui imports', () => {
    const coreDir = path.join(pkgRoot, 'src', 'core')
    for (const file of readdirSync(coreDir)) {
      const raw = readFileSync(path.join(coreDir, file), 'utf8')
      const noComments = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      expect(noComments.includes('@banou/ui'), `${file} must not import @banou/ui`).toBe(false)
      const domRefs = /\b(?:document\s*\.|window\s*\.|globalThis\.document|globalThis\.window|HTMLElement|ResizeObserver|DataTransfer|PointerEvent|KeyboardEvent|MouseEvent)\b/
      expect(domRefs.test(noComments), `${file} must stay DOM-free`).toBe(false)
    }
  })
})

describe('@banou/files tarball pack and consumer typecheck', () => {
  it('packs clean tarballs with no workspace:* literals and passes bundler + nodenext tsc', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'or-files-pack-'))
    try {
      const packDir = path.join(tmp, 'pack')
      const consumerDir = path.join(tmp, 'consumer')
      execFileSync('mkdir', ['-p', packDir, consumerDir])

      execFileSync('pnpm', ['pack', '--pack-destination', packDir], {
        cwd: uiPkgRoot,
        stdio: 'pipe',
      })
      execFileSync('pnpm', ['pack', '--pack-destination', packDir], {
        cwd: pkgRoot,
        stdio: 'pipe',
      })

      const tgzFiles = readdirSync(packDir).filter((file) => file.endsWith('.tgz'))
      const uiTgz = tgzFiles.find((file) => file.includes('banou-ui'))
      const filesTgz = tgzFiles.find((file) => file.includes('banou-files'))
      expect(uiTgz).toBeDefined()
      expect(filesTgz).toBeDefined()
      const filesTgzPath = path.join(packDir, filesTgz!)
      const uiTgzPath = path.join(packDir, uiTgz!)

      const listing = execFileSync('tar', ['tzf', filesTgzPath], { encoding: 'utf8' })
        .split('\n')
        .filter(Boolean)
      for (const required of [
        'package/package.json',
        'package/README.md',
        'package/LICENSE',
        'package/build/index.js',
        'package/build/index.d.ts',
        'package/build/core.js',
        'package/build/core.d.ts',
        'package/build/skin.js',
        'package/build/skin.d.ts',
        'package/build/styles.css',
      ]) {
        expect(listing, `missing ${required}`).toContain(required)
      }
      expect(listing.some((entry) => entry.startsWith('package/src/'))).toBe(false)

      const manifestRaw = execFileSync('tar', ['xzOf', filesTgzPath, 'package/package.json'], {
        encoding: 'utf8',
      })
      expect(manifestRaw.includes('workspace:')).toBe(false)

      writeFileSync(
        path.join(consumerDir, 'package.json'),
        JSON.stringify({ name: 'files-consumer', private: true, type: 'module' }, null, 2),
      )
      execFileSync('npm', ['install', '--no-audit', '--no-fund', uiTgzPath, filesTgzPath], {
        cwd: consumerDir,
        stdio: 'pipe',
      })

      const out = execFileSync(
        'node',
        [
          '--input-type=module',
          '-e',
          `
          import { createRequire } from 'node:module';
          import { existsSync } from 'node:fs';
          const require = createRequire(import.meta.url);
          if (!existsSync(require.resolve('@banou/files/styles.css'))) {
            throw new Error('styles.css missing');
          }
          const core = await import('@banou/files/core');
          const res = core.projectDirectory([{ id: '1', path: 'a/b.md', name: 'b.md' }], null);
          console.log(JSON.stringify({ folders: res.folders.map((f) => f.name) }));
          `,
        ],
        { cwd: consumerDir, encoding: 'utf8' },
      )
      expect(JSON.parse(out.trim())).toEqual({ folders: ['a'] })

      writeFileSync(
        path.join(consumerDir, 'check.ts'),
        `
import { mountFileBrowser, type Host, type FileItem } from '@banou/files'
import { createFileBrowserController, type ViewMode } from '@banou/files/core'

type MyItem = FileItem & { score: number }
const host: Host<MyItem> = {
  subscribe: () => () => undefined,
  list: () => [],
  trail: () => [{ id: null, name: 'Root' }],
  open: (item) => { void item.score },
}
const mode: ViewMode = 'grid'
void createFileBrowserController(host, { initialViewMode: mode })
void mountFileBrowser(document.createElement('div'), host)

// @ts-expect-error invalid ViewMode
const badMode: ViewMode = 'carousel'
// @ts-expect-error missing required host methods
const badHost: Host<MyItem> = { open: () => undefined }
void badMode
void badHost
`,
      )

      const tscBin = path.join(workspaceRoot, 'node_modules', '.bin', 'tsc')
      writeFileSync(
        path.join(consumerDir, 'core-only.ts'),
        `
import { createFileBrowserController, projectDirectory, type Host, type FileItem } from '@banou/files/core'
const host: Host<FileItem> = {
  subscribe: () => () => undefined,
  list: () => [],
  trail: () => [{ id: null, name: 'Root' }],
  open: () => undefined,
}
void projectDirectory([{ id: '1', path: 'a/b.md' }], null)
void createFileBrowserController(host)
`,
      )
      const nodeOnlyCfg = path.join(consumerDir, 'tsconfig.node-only.json')
      writeFileSync(
        nodeOnlyCfg,
        JSON.stringify(
          {
            compilerOptions: {
              target: 'esnext',
              module: 'nodenext',
              moduleResolution: 'nodenext',
              lib: ['esnext'],
              strict: true,
              noUncheckedIndexedAccess: true,
              skipLibCheck: true,
              noEmit: true,
            },
            include: ['core-only.ts'],
          },
          null,
          2,
        ),
      )
      execFileSync(tscBin, ['--noEmit', '-p', nodeOnlyCfg], { cwd: consumerDir, stdio: 'pipe' })

      for (const mode of ['bundler', 'nodenext'] as const) {
        const cfg = path.join(consumerDir, `tsconfig.${mode}.json`)
        writeFileSync(
          cfg,
          JSON.stringify(
            {
              compilerOptions: {
                target: 'esnext',
                module: mode === 'nodenext' ? 'nodenext' : 'esnext',
                moduleResolution: mode,
                lib: ['esnext', 'dom'],
                strict: true,
                noUncheckedIndexedAccess: true,
                skipLibCheck: true,
                noEmit: true,
              },
              include: ['check.ts'],
            },
            null,
            2,
          ),
        )
        execFileSync(tscBin, ['--noEmit', '-p', cfg], { cwd: consumerDir, stdio: 'pipe' })
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
