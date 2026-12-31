# @banou/shared

Shared UI tokens, framework-free primitives, and cross-app components for The Orange Room apps.

## Packages

- `@banou/ui` (`packages/ui`): Pure Neutral (`--or-*`) light and dark CSS tokens in `px`, per-app accent presets, and framework-free DOM primitives (`openDialog`, `openMenu`, `createToaster`, and `.or-*` CSS controls).
- `@banou/files` (`packages/files`): Headless file-browser core (`@banou/files/core`) separated from its default `.or-files-*` DOM skin (`@banou/files/skin` and `@banou/files/styles.css`).

## Development

```sh
pnpm install
pnpm run check
```

`pnpm run check` runs `build`, `typecheck`, `lint`, and `test` across every workspace package.

For cross-repo iteration before publishing, link a package locally in the consuming app, then switch back to the published npm version before committing so CI never depends on local paths.

## Publishing

Packages publish to npm under `@banou/*` via GitHub Actions OIDC Trusted Publishing (`publish-ui.yml`, `publish-files.yml`). Each package skips publishing while its version is `0.0.0`.
