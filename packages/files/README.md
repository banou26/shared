# @banou/files

Headless file-browser core (`@banou/files/core`) separated from its default Orange Room DOM skin (`@banou/files/skin` and `@banou/files/styles.css`).

Separating the core from the visual skin lets Drive, Hitch, and Ripple share selection, marquee box-select, keyboard navigation, sorting, virtualization, path projection, and host contracts today, while allowing a future desktop file-explorer skin redesign without re-integrating the apps.

## Usage

```ts
import '@banou/ui/styles.css'
import '@banou/files/styles.css'
import { mountFileBrowser } from '@banou/files'

const handle = mountFileBrowser(container, host)
```

For custom renderers or Node tests, import only the DOM-free core:

```ts
import { createFileBrowserController, projectDirectory } from '@banou/files/core'
```
