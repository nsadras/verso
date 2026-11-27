import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

const fixture = readFileSync('tests/fixtures/tikz.md', 'utf8')
const diagram = fixture.match(/```tikz\n([\s\S]*?)```/)![1]
const fenced = (source: string) => '```tikz\n' + source + '\n```'

async function openPreview(page: Page, mobile: boolean, markdown: string) {
  const { id } = await (await page.request.post('/api/topics', { data: { title: 'Diagram notebook' } })).json()
  await page.request.put(`/api/topics/${id}/notebook`, { data: { markdown, revision: 0 } })
  await page.addInitScript(id => localStorage.setItem('verso.active-topic', id), id)
  await page.goto('/')
  if (mobile) await page.getByRole('navigation', { name: 'Workspace panel' }).getByRole('button', { name: 'Notebook', exact: true }).click()
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
}

test('ordinary notes and unfinished TikZ fences do not load the TeX runtime', async ({ page, isMobile }) => {
  test.setTimeout(60_000)
  const assets: string[] = []
  page.on('request', request => { if (request.url().includes('/vendor/tikzjax/')) assets.push(request.url()) })
  await openPreview(page, isMobile, '# Working notes\n\n$x^2$\n\n```tikz\n' + diagram)
  await expect(page.locator('.katex')).toBeVisible()
  await expect(page.getByText('Finishing diagram…')).toBeVisible()
  await expect(page.locator('.tikz-drawing')).toHaveCount(0)
  expect(assets).toEqual([])
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('textbox', { name: 'Notebook', exact: true }).fill(fixture)
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(page.locator('.tikz-drawing svg')).toBeVisible({ timeout: 40_000 })
})

test('the installed app caches TeX assets only after a diagram needs them', async ({ page, context, isMobile }) => {
  test.setTimeout(60_000)
  await openPreview(page, isMobile, 'Ordinary notes.')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  const cachedRuntime = () => page.evaluate(async () => {
    const requests = (await Promise.all((await caches.keys()).map(async name => (await caches.open(name)).keys()))).flat()
    return requests.map(request => request.url).filter(url => url.includes('/vendor/tikzjax/'))
  })
  expect(await cachedRuntime()).toEqual([])
  if (isMobile) await page.getByRole('navigation', { name: 'Workspace panel' }).getByRole('button', { name: 'Notebook', exact: true }).click()
  await page.getByRole('textbox', { name: 'Notebook', exact: true }).fill(fixture)
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(page.locator('.tikz-drawing svg')).toBeVisible({ timeout: 40_000 })
  await expect.poll(async () => (await cachedRuntime()).some(url => url.endsWith('/tex.wasm.gz'))).toBe(true)
  const wasm = (await cachedRuntime()).find(url => url.endsWith('/tex.wasm.gz'))!
  await context.setOffline(true)
  expect(await page.evaluate(url => fetch(url, { cache: 'reload' }).then(response => response.ok), wasm)).toBe(true)
  await context.setOffline(false)
})

test('unrenderable diagrams retain their source and do not prevent later diagrams', async ({ page, isMobile }) => {
  test.setTimeout(70_000)
  const broken = '\\begin{tikzpicture}\n\\def\\forever{\\forever}\\forever\n\\end{tikzpicture}'
  await openPreview(page, isMobile, fenced(broken) + '\n\n' + fixture)
  await expect(page.getByRole('button', { name: 'Retry diagram' })).toBeVisible({ timeout: 50_000 })
  await expect(page.getByText(/took too long/)).toBeVisible()
  await page.getByText('TikZ source', { exact: true }).click()
  await expect(page.locator('.tikz-diagram pre')).toContainText('\\def\\forever')
  await page.locator('.tikz-diagram').last().scrollIntoViewIfNeeded()
  await expect(page.locator('.tikz-drawing svg')).toBeVisible({ timeout: 40_000 })
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('textbox', { name: 'Notebook', exact: true }).fill(fixture)
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(page.locator('.tikz-drawing svg')).toBeVisible({ timeout: 40_000 })
  await expect(page.getByRole('button', { name: 'Retry diagram' })).toHaveCount(0)
})

test('TeX file reads cannot request notebook APIs or external resources', async ({ page, isMobile }) => {
  test.setTimeout(60_000)
  const forbidden: string[] = []
  page.on('request', request => {
    if (request.url().includes('diagram-probe')) forbidden.push(request.url())
  })
  const source = diagram.replace('\\begin{tikzpicture}', '\\begin{tikzpicture}\n\\input{/api/diagram-probe}\n\\input{https://example.com/diagram-probe}')
  await openPreview(page, isMobile, fenced(source))
  await expect(page.locator('.tikz-drawing, .tikz-retry').first()).toBeVisible({ timeout: 45_000 })
  expect(forbidden).toEqual([])
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled()
})

test('generated SVG cannot insert active content, CSS, or external images', async ({ page, isMobile }) => {
  test.setTimeout(60_000)
  const requests: string[] = []
  page.on('request', request => { if (request.url().includes('diagram-probe')) requests.push(request.url()) })
  const unsafe = String.raw`\special{dvisvgm:raw <image href="https://example.com/diagram-probe" onload="window.diagramProbe=1"/>}
\special{dvisvgm:raw <foreignObject><div xmlns="http://www.w3.org/1999/xhtml">Untrusted content</div></foreignObject>}
\special{dvisvgm:raw <rect width="1" height="1" onload="window.diagramProbe=1" style="fill:url(https://example.com/diagram-probe)"/>}`
  await openPreview(page, isMobile, fenced(diagram.replace('\\end{tikzpicture}', unsafe + '\n\\end{tikzpicture}')))
  const svg = page.locator('.tikz-drawing svg')
  await expect(svg).toBeVisible({ timeout: 40_000 })
  await expect(svg.locator('image, foreignObject, script, style, [onload], [style]')).toHaveCount(0)
  expect(await page.evaluate(() => 'diagramProbe' in window)).toBe(false)
  expect(requests).toEqual([])
})

test('completed TikZ blocks in streamed chat render without changing the notebook', async ({ page, isMobile }) => {
  test.setTimeout(60_000)
  await openPreview(page, isMobile, 'My notes stay here.')
  if (isMobile) await page.getByRole('navigation', { name: 'Workspace panel' }).getByRole('button', { name: 'Chat', exact: true }).click()
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('tikz-response')
  await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter')
  await expect(page.locator('.diary-response .tikz-drawing svg')).toBeVisible({ timeout: 40_000 })
  await page.locator('.diary-response .tikz-drawing svg').evaluate(svg => svg.setAttribute('data-render-marker', 'retained'))
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('A follow-up question')
  await expect(page.locator('.diary-response .tikz-drawing svg')).toHaveAttribute('data-render-marker', 'retained')
  if (isMobile) await page.getByRole('navigation', { name: 'Workspace panel' }).getByRole('button', { name: 'Notebook', exact: true }).click()
  await expect(page.locator('.notebook-preview')).toHaveText('My notes stay here.')
})
