# @banou/ui

Pure Neutral (`--or-*`) light and dark CSS design tokens in `px`, per-app accent presets, and framework-free DOM primitives (`openDialog`, `openMenu`, `createToaster`) for The Orange Room apps.

All lengths and font sizes use `px` so apps setting `html { font-size: 62.5%; }` render at exact scale. All classes and CSS variables use the `or-` / `--or-` prefix with zero bare element selectors.

## Usage

```ts
import '@banou/ui/styles.css'
import { applyTheme, createToaster, openDialog, openMenu } from '@banou/ui'

applyTheme(document.documentElement, { theme: 'system', app: 'drive' })
```

To import only tokens without component styles:

```ts
import '@banou/ui/tokens.css'
```

## Dialog stacking

`openDialog` mounts inside a `.or-portal` overlay container with `role="dialog"` and `aria-modal="false"` instead of `<dialog>.showModal()`. Host overlays above `--or-z-dialog` (1000) remain clickable while a dialog is open.
