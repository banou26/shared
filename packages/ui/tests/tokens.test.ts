import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vite-plus/test'
import {
  APP_ACCENTS,
  DARK_TOKENS,
  GEOMETRY_TOKENS,
  LIGHT_TOKENS,
  applyTheme,
  contrastRatio,
} from '../src/tokens'

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tokensCss = readFileSync(path.join(pkgRoot, 'src', 'tokens.css'), 'utf8')
const primitivesCss = readFileSync(path.join(pkgRoot, 'src', 'primitives.css'), 'utf8')

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')

const extractSelectors = (css: string): string[] => {
  const clean = stripComments(css)
  const selectors: string[] = []
  let buffer = ''
  let depth = 0
  const mediaStack: boolean[] = []

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!
    if (ch === '{') {
      const header = buffer.trim()
      buffer = ''
      if (header.startsWith('@')) {
        mediaStack.push(true)
        depth++
      } else {
        if (header) {
          for (const part of header.split(',')) {
            const trimmed = part.trim()
            if (trimmed) selectors.push(trimmed)
          }
        }
        mediaStack.push(false)
        depth++
      }
    } else if (ch === '}') {
      buffer = ''
      depth = Math.max(0, depth - 1)
      mediaStack.pop()
    } else if (depth === 0 || mediaStack[mediaStack.length - 1] === true) {
      buffer += ch
    }
  }
  return selectors
}

describe('@banou/ui CSS guards', () => {
  it('prefixes every custom property with --or-', () => {
    const allCss = stripComments(`${tokensCss}\n${primitivesCss}`)
    const decls = Array.from(allCss.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g), (m) => m[1]!)
    expect(decls.length).toBeGreaterThan(20)
    for (const name of decls) {
      expect(name.startsWith('--or-'), `unprefixed CSS var: ${name}`).toBe(true)
    }
  })

  it('uses zero rem units so 62.5% root font-size hosts stay immune', () => {
    const allCss = stripComments(`${tokensCss}\n${primitivesCss}`)
    expect(/\d*\.?\d+rem\b/i.test(allCss)).toBe(false)
  })

  it('contains zero bare element selectors', () => {
    for (const [label, css] of [
      ['tokens.css', tokensCss],
      ['primitives.css', primitivesCss],
    ] as const) {
      const selectors = extractSelectors(css)
      expect(selectors.length, `${label} should define selectors`).toBeGreaterThan(0)
      for (const selector of selectors) {
        const scoped =
          selector.includes('.or-') ||
          selector.includes(':root') ||
          selector.includes('[data-or-')
        expect(scoped, `${label} has unscoped selector: ${selector}`).toBe(true)
        const barePrefix = /(?:^|[\s>+~])(html|body|div|span|button|input|select|textarea|a|h[1-6]|p|ul|ol|li|dialog|table)\b/i
        expect(barePrefix.test(selector), `${label} has bare element selector: ${selector}`).toBe(
          false,
        )
      }
    }
  })

  it('keeps tokens.css in sync with TypeScript token maps per block', () => {
    const extractBlock = (pattern: RegExp, label: string): string => {
      const match = tokensCss.match(pattern)
      expect(match?.[1], `missing block ${label}`).toBeDefined()
      return match![1]!
    }
    const rootBlock = extractBlock(/:root\s*\{([^}]*)\}/, ':root')
    const lightBlock = extractBlock(/\[data-or-theme="light"\]\s*\{([^}]*)\}/, 'light')
    const darkBlock = extractBlock(/\[data-or-theme="dark"\]\s*\{([^}]*)\}/, 'dark')

    for (const [key, val] of Object.entries(GEOMETRY_TOKENS)) {
      expect(rootBlock.includes(`${key}: ${val};`), `missing ${key}: ${val}`).toBe(true)
    }
    for (const [key, val] of Object.entries(LIGHT_TOKENS)) {
      const darkVal = DARK_TOKENS[key as keyof typeof DARK_TOKENS]
      expect(
        rootBlock.includes(`${key}: light-dark(${val}, ${darkVal});`),
        `missing root ${key} light-dark(${val}, ${darkVal})`,
      ).toBe(true)
      if (key !== '--or-accent' && key !== '--or-on-accent') {
        expect(lightBlock.includes(`${key}: ${val};`), `missing light ${key}: ${val}`).toBe(true)
        expect(darkBlock.includes(`${key}: ${darkVal};`), `missing dark ${key}: ${darkVal}`).toBe(true)
      }
    }
    for (const [app, pair] of Object.entries(APP_ACCENTS)) {
      const appBlock = extractBlock(
        new RegExp(`\\[data-or-app="${app}"\\]\\s*\\{([^}]*)\\}`),
        `app ${app}`,
      )
      expect(
        appBlock.includes(`--or-accent: light-dark(${pair.light.accent}, ${pair.dark.accent});`),
        `missing ${app} --or-accent`,
      ).toBe(true)
      expect(
        appBlock.includes(`--or-on-accent: light-dark(${pair.light.onAccent}, ${pair.dark.onAccent});`),
        `missing ${app} --or-on-accent`,
      ).toBe(true)
    }
  })

  it('uses neutral --or-text for toast actions so every light app accent passes AA', () => {
    const toastActionMatch = primitivesCss.match(/\.or-toast-action\s*\{([^}]*)\}/)
    expect(toastActionMatch?.[1]).toBeDefined()
    expect(toastActionMatch![1]!).toContain('color: var(--or-text);')
  })
})

describe('@banou/ui contrast and theme helpers', () => {
  it('computes WCAG 2.1 contrast ratios accurately', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 2)
    expect(contrastRatio('#fff', '#ffffff')).toBeCloseTo(1, 2)
    expect(() => contrastRatio('not-a-color', '#ffffff')).toThrow()
  })

  it('passes WCAG AA (>= 4.5:1) for light and dark neutrals and semantics', () => {
    for (const [mode, t] of [
      ['light', LIGHT_TOKENS],
      ['dark', DARK_TOKENS],
    ] as const) {
      for (const fg of ['--or-text', '--or-soft', '--or-muted'] as const) {
        for (const bg of ['--or-bg', '--or-surface', '--or-raised'] as const) {
          const ratio = contrastRatio(t[fg], t[bg])
          expect(ratio, `${mode} ${fg} on ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
        }
      }
      expect(
        contrastRatio(t['--or-on-accent'], t['--or-accent']),
        `${mode} on-accent`,
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(t['--or-on-danger'], t['--or-danger']),
        `${mode} on-danger`,
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(t['--or-good'], t['--or-surface']),
        `${mode} good on surface`,
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('passes WCAG AA (>= 4.5:1) for all 9 app accents in light and dark modes', () => {
    for (const [app, pair] of Object.entries(APP_ACCENTS)) {
      const lightRatio = contrastRatio(pair.light.onAccent, pair.light.accent)
      const darkRatio = contrastRatio(pair.dark.onAccent, pair.dark.accent)
      expect(lightRatio, `${app} light = ${lightRatio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
      expect(darkRatio, `${app} dark = ${darkRatio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('sets and clears theme/app attributes cleanly via applyTheme', () => {
    const attrs = new Map<string, string>()
    const fakeEl = {
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
    } as unknown as HTMLElement

    applyTheme(fakeEl, { theme: 'dark', app: 'hitch' })
    expect(attrs.get('data-or-theme')).toBe('dark')
    expect(attrs.get('data-or-app')).toBe('hitch')

    applyTheme(fakeEl, { theme: 'system' })
    expect(attrs.has('data-or-theme')).toBe(false)
    expect(attrs.get('data-or-app')).toBe('hitch')

    applyTheme(fakeEl, { theme: 'light', app: 'drive' })
    expect(attrs.get('data-or-theme')).toBe('light')
    expect(attrs.get('data-or-app')).toBe('drive')
  })
})
