#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const outDir = path.join(root, 'ui', 'dist')
fs.mkdirSync(outDir, { recursive: true })

async function buildSingleHtml({ entry, template, placeholder, outName }) {
  const result = await build({
    entryPoints: [path.join(root, 'ui', 'src', entry)],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2022'],
    minify: true,
    write: false,
  })
  const bundledJs = result.outputFiles[0].text
  const tpl = fs.readFileSync(path.join(root, 'ui', 'src', template), 'utf8')
  const html = tpl.replace(placeholder, () => bundledJs)
  const outFile = path.join(outDir, outName)
  fs.writeFileSync(outFile, html, 'utf8')
  console.log(`Built single-file MCP App UI: ${outFile} (${Buffer.byteLength(html, 'utf8')} bytes)`)
}

await buildSingleHtml({
  entry: 'app.mjs',
  template: 'template.html',
  placeholder: '/*__APP_BUNDLE__*/',
  outName: 'index.html',
})

await buildSingleHtml({
  entry: 'toggle.mjs',
  template: 'toggle.html',
  placeholder: '/*__TOGGLE_BUNDLE__*/',
  outName: 'toggle.html',
})
