export const LIGHT_TOKENS = {
  '--or-bg': '#f5f5f5',
  '--or-surface': '#ffffff',
  '--or-raised': '#ececec',
  '--or-line': '#e0e0e0',
  '--or-line-strong': '#cccccc',
  '--or-text': '#171717',
  '--or-soft': '#404040',
  '--or-muted': '#5c5c5c',
  '--or-accent': '#171717',
  '--or-on-accent': '#ffffff',
  '--or-danger': '#b3261e',
  '--or-on-danger': '#ffffff',
  '--or-good': '#166534',
  '--or-shadow': '0 10px 28px rgba(0, 0, 0, 0.13)',
  '--or-overlay': 'rgba(17, 17, 17, 0.34)',
  '--or-switch-off': '#c8c8c8',
  '--or-knob': '#ffffff',
} as const

export const DARK_TOKENS = {
  '--or-bg': '#101010',
  '--or-surface': '#171717',
  '--or-raised': '#222222',
  '--or-line': '#2c2c2c',
  '--or-line-strong': '#3d3d3d',
  '--or-text': '#f0f0f0',
  '--or-soft': '#c7c7c7',
  '--or-muted': '#9a9a9a',
  '--or-accent': '#f0f0f0',
  '--or-on-accent': '#121212',
  '--or-danger': '#ff8f86',
  '--or-on-danger': '#1a0b0a',
  '--or-good': '#6ee79c',
  '--or-shadow': '0 10px 28px rgba(0, 0, 0, 0.50)',
  '--or-overlay': 'rgba(0, 0, 0, 0.52)',
  '--or-switch-off': '#3d3d3d',
  '--or-knob': '#121212',
} as const

export const GEOMETRY_TOKENS = {
  '--or-font': "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  '--or-font-mono': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  '--or-text-xs': '11px',
  '--or-text-sm': '12px',
  '--or-text-md': '13px',
  '--or-text-base': '14px',
  '--or-text-lg': '16px',
  '--or-space-1': '4px',
  '--or-space-2': '8px',
  '--or-space-3': '12px',
  '--or-space-4': '16px',
  '--or-space-5': '20px',
  '--or-radius-sm': '6px',
  '--or-radius': '8px',
  '--or-radius-lg': '10px',
  '--or-focus-width': '2px',
  '--or-focus-offset': '2px',
  '--or-z-dialog': '1000',
  '--or-z-menu': '1100',
  '--or-z-toast': '1200',
} as const

export type AccentPair = {
  readonly accent: string
  readonly onAccent: string
}

export const APP_ACCENTS = {
  drive: {
    light: { accent: '#1559bf', onAccent: '#ffffff' },
    dark: { accent: '#8ab8ff', onAccent: '#111419' },
  },
  hitch: {
    light: { accent: '#a8480f', onAccent: '#ffffff' },
    dark: { accent: '#f2a066', onAccent: '#1a120b' },
  },
  ripple: {
    light: { accent: '#1f2328', onAccent: '#ffffff' },
    dark: { accent: '#e4e7eb', onAccent: '#121212' },
  },
  'media-player': {
    light: { accent: '#d1244a', onAccent: '#ffffff' },
    dark: { accent: '#ff5a76', onAccent: '#180c0f' },
  },
  ftube: {
    light: { accent: '#b88200', onAccent: '#141414' },
    dark: { accent: '#ffc21a', onAccent: '#171408' },
  },
  tally: {
    light: { accent: '#6740ca', onAccent: '#ffffff' },
    dark: { accent: '#b49afa', onAccent: '#130e1e' },
  },
  magni: {
    light: { accent: '#087046', onAccent: '#ffffff' },
    dark: { accent: '#8be854', onAccent: '#0f180b' },
  },
  social: {
    light: { accent: '#1f5fa8', onAccent: '#ffffff' },
    dark: { accent: '#8cb4d8', onAccent: '#10151b' },
  },
  aika: {
    light: { accent: '#b6411d', onAccent: '#ffffff' },
    dark: { accent: '#ff9269', onAccent: '#1b100b' },
  },
} as const satisfies Record<string, { readonly light: AccentPair; readonly dark: AccentPair }>

export type AppId = keyof typeof APP_ACCENTS
export type ThemeMode = 'light' | 'dark' | 'system'

export type ApplyThemeOptions = {
  theme?: ThemeMode
  app?: AppId
}

/** Applies Orange Room theme and app accent attributes to a root or container element. */
export const applyTheme = (target: HTMLElement, options: ApplyThemeOptions): void => {
  if (options.theme === 'system') {
    target.removeAttribute('data-or-theme')
  } else if (options.theme === 'light' || options.theme === 'dark') {
    target.setAttribute('data-or-theme', options.theme)
  }

  if (options.app) {
    target.setAttribute('data-or-app', options.app)
  }
}

const parseHex = (hex: string): readonly [number, number, number] => {
  const clean = hex.trim().replace(/^#/, '')
  const expanded =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean
  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) {
    throw new Error(`Expected 3- or 6-digit hex color, received "${hex}"`)
  }
  return [
    Number.parseInt(expanded.slice(0, 2), 16),
    Number.parseInt(expanded.slice(2, 4), 16),
    Number.parseInt(expanded.slice(4, 6), 16),
  ]
}

const channelLuminance = (value: number): number => {
  const s = value / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

const relativeLuminance = (hex: string): number => {
  const [r, g, b] = parseHex(hex)
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b)
}

/** Computes the WCAG 2.1 contrast ratio between two hex colors. */
export const contrastRatio = (hexA: string, hexB: string): number => {
  const lumA = relativeLuminance(hexA)
  const lumB = relativeLuminance(hexB)
  const lighter = Math.max(lumA, lumB)
  const darker = Math.min(lumA, lumB)
  return (lighter + 0.05) / (darker + 0.05)
}
