#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')

const result = await build({
  entryPoints: [path.join(root, 'ui', 'src', 'app.mjs')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  write: false,
})

const bundledJs = result.outputFiles[0].text
const template = fs.readFileSync(path.join(root, 'ui', 'src', 'template.html'), 'utf8')
const html = template.replace('/*__APP_BUNDLE__*/', () => bundledJs)

const outDir = path.join(root, 'ui', 'dist')
fs.mkdirSync(outDir, { recursive: true })
const outFile = path.join(outDir, 'index.html')
fs.writeFileSync(outFile, html, 'utf8')

console.log(`Built single-file MCP App UI: ${outFile} (${Buffer.byteLength(html, 'utf8')} bytes)`)
