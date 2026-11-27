import { cp, mkdir, readFile } from 'node:fs/promises'

// Keep the browser runtime local and versioned; npm supplies the upstream files.
const source = 'node_modules/@rod2ik/tikzjax'
const { version } = JSON.parse(await readFile(`${source}/package.json`, 'utf8'))
const target = `public/vendor/tikzjax/${version}`
await mkdir(target, { recursive: true })
for (const file of ['run-tex.js', 'run-tex.js.LICENSE.txt', 'tex.wasm.gz', 'core.dump.gz', 'tex_files', 'fonts.css', 'fonts']) {
  await cp(`${source}/dist/${file}`, `${target}/${file}`, { recursive: true })
}
await cp(`${source}/LICENSE`, `${target}/LICENSE`)
await cp('scripts/tikz-worker.js', `${target}/worker.js`)
