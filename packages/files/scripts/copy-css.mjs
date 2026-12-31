import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = path.join(root, 'src')
const buildDir = path.join(root, 'build')

await mkdir(buildDir, { recursive: true })
await copyFile(path.join(srcDir, 'styles.css'), path.join(buildDir, 'styles.css'))
