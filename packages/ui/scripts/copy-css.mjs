import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = path.join(root, 'src')
const buildDir = path.join(root, 'build')

await mkdir(buildDir, { recursive: true })
await copyFile(path.join(srcDir, 'tokens.css'), path.join(buildDir, 'tokens.css'))

const tokens = await readFile(path.join(srcDir, 'tokens.css'), 'utf8')
const primitives = await readFile(path.join(srcDir, 'primitives.css'), 'utf8')
await writeFile(path.join(buildDir, 'styles.css'), `${tokens.trimEnd()}\n\n${primitives}`)
