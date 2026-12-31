import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vite-plus/test'

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const workspaceRoot = path.resolve(pkgRoot, '..', '..')

describe('@banou/ui tarball pack and consumer typecheck', () => {
  it('packs only built artifacts, imports cleanly in ESM, and passes strict tsc', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'or-ui-pack-'))
    try {
      const packDir = path.join(tmp, 'pack')
      const consumerDir = path.join(tmp, 'consumer')
      execFileSync('mkdir', ['-p', packDir, consumerDir])

      execFileSync('pnpm', ['pack', '--pack-destination', packDir], {
        cwd: pkgRoot,
        stdio: 'pipe',
      })

      const tgzName = readdirSync(packDir).find((file) => file.endsWith('.tgz'))
      expect(tgzName).toBeDefined()
      const tgzPath = path.join(packDir, tgzName!)

      const listing = execFileSync('tar', ['tzf', tgzPath], { encoding: 'utf8' })
        .split('\n')
        .filter(Boolean)

      for (const required of [
        'package/package.json',
        'package/README.md',
        'package/LICENSE',
        'package/build/index.js',
        'package/build/index.d.ts',
        'package/build/tokens.css',
        'package/build/styles.css',
      ]) {
        expect(listing, `missing ${required}`).toContain(required)
      }
      expect(listing.some((entry) => entry.startsWith('package/src/'))).toBe(false)

      writeFileSync(
        path.join(consumerDir, 'package.json'),
        JSON.stringify({ name: 'ui-consumer', private: true, type: 'module' }, null, 2),
      )

      execFileSync('npm', ['install', '--no-audit', '--no-fund', tgzPath], {
        cwd: consumerDir,
        stdio: 'pipe',
      })

      const runtimeOut = execFileSync(
        'node',
        [
          '--input-type=module',
          '-e',
          `
          import { createRequire } from 'node:module';
          import { existsSync } from 'node:fs';
          const require = createRequire(import.meta.url);
          const stylesPath = require.resolve('@banou/ui/styles.css');
          const tokensPath = require.resolve('@banou/ui/tokens.css');
          if (!existsSync(stylesPath) || !existsSync(tokensPath)) {
            throw new Error('CSS exports did not resolve');
          }
          const ui = await import('@banou/ui');
          const keys = Object.keys(ui).sort();
          for (const key of keys) {
            if (ui[key] === undefined || ui[key] === null) throw new Error('missing ' + key);
          }
          console.log(JSON.stringify({ keys, ratio: ui.contrastRatio('#000000', '#ffffff') }));
          `,
        ],
        { cwd: consumerDir, encoding: 'utf8' },
      )
      const parsed = JSON.parse(runtimeOut.trim()) as { keys: string[]; ratio: number }
      expect(parsed.keys).toEqual([
        'APP_ACCENTS',
        'DARK_TOKENS',
        'GEOMETRY_TOKENS',
        'LIGHT_TOKENS',
        'applyTheme',
        'contrastRatio',
        'createToaster',
        'openDialog',
        'openMenu',
      ])
      expect(parsed.ratio).toBeCloseTo(21, 2)

      writeFileSync(
        path.join(consumerDir, 'tsconfig.json'),
        JSON.stringify(
          {
            compilerOptions: {
              target: 'esnext',
              module: 'esnext',
              moduleResolution: 'bundler',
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

      writeFileSync(
        path.join(consumerDir, 'check.ts'),
        `
import {
  applyTheme,
  createToaster,
  openDialog,
  openMenu,
  type AppId,
  type DialogAction,
  type ThemeMode,
} from '@banou/ui'

const mode: ThemeMode = 'dark'
const app: AppId = 'drive'
const action: DialogAction = { label: 'OK', tone: 'primary' }
applyTheme(document.documentElement, { theme: mode, app })
void openDialog({ title: 'Title', body: 'Body', actions: [action] })
void openMenu({ anchor: { x: 10, y: 10 }, items: [{ id: 'a', label: 'Open' }] })
void createToaster().show({ message: 'Saved', tone: 'good' })

// @ts-expect-error invalid ThemeMode
const badMode: ThemeMode = 'sepia'
// @ts-expect-error invalid AppId
const badApp: AppId = 'unknown-app'
// @ts-expect-error invalid DialogAction tone
const badAction: DialogAction = { label: 'No', tone: 'neon' }
void badMode
void badApp
void badAction
`,
      )

      const tscBin = path.join(workspaceRoot, 'node_modules', '.bin', 'tsc')
      execFileSync(tscBin, ['--noEmit', '-p', path.join(consumerDir, 'tsconfig.json')], {
        cwd: consumerDir,
        stdio: 'pipe',
      })

      writeFileSync(
        path.join(consumerDir, 'tsconfig.nodenext.json'),
        JSON.stringify(
          {
            compilerOptions: {
              target: 'esnext',
              module: 'nodenext',
              moduleResolution: 'nodenext',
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
      execFileSync(tscBin, ['--noEmit', '-p', path.join(consumerDir, 'tsconfig.nodenext.json')], {
        cwd: consumerDir,
        stdio: 'pipe',
      })
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
