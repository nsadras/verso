import DOMPurify from 'dompurify'
import { spawn, type ModuleThread } from 'threads'
import tikzPackage from '@rod2ik/tikzjax/package.json'

const assets = `/vendor/tikzjax/${tikzPackage.version}/`
type Engine = { load: (root: string) => Promise<void>; texify: (source: string, options: Record<string, string>) => Promise<string> }
let worker: Worker | null = null
let engine: Promise<ModuleThread<Engine>> | null = null
let idleTimer: ReturnType<typeof setTimeout> | undefined
let queue = Promise.resolve()
const pending = new Map<string, Promise<string>>()
const cache = new Map<string, string>()
const MAX_SOURCE = 20_000, MAX_SVG = 1_000_000, CACHE_BYTES = 2_000_000
class DiagramError extends Error {}

function stopWorker() {
  worker?.terminate()
  worker = null
  engine = null
}
function deadline<T>(work: PromiseLike<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([work, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DiagramError('This diagram took too long to render.')), ms)
  })]).finally(() => clearTimeout(timer))
}
function getEngine() {
  if (!engine) {
    worker = new Worker(assets + 'worker.js')
    engine = spawn<Engine>(worker, { timeout: 20_000 }).then(async proxy => {
      await proxy.load(new URL(assets, location.href).href)
      return proxy
    })
  }
  return engine!
}
function loadFonts() {
  if (document.querySelector('link[data-tikz-fonts]')) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'; link.href = assets + 'fonts.css'; link.dataset.tikzFonts = ''
  document.head.appendChild(link)
}

// Only static SVG is admitted into the notebook. In particular, DVI specials
// must not introduce HTML, links, external resources, event handlers, or CSS URLs.
export function cleanDiagram(markup: string): string {
  if (markup.length > MAX_SVG) throw new DiagramError('This diagram is too large to display.')
  const clean = DOMPurify.sanitize(markup, {
    USE_PROFILES: { svg: true }, RETURN_DOM: true,
    FORBID_TAGS: ['style', 'a', 'image', 'foreignObject', 'animate', 'animateMotion', 'animateTransform', 'set'],
    FORBID_ATTR: ['style'],
  })
  const svg = clean.querySelector('svg')
  if (!svg || !svg.querySelector('path, line, circle, ellipse, rect, polygon, polyline, text, use')) {
    throw new DiagramError('No diagram was produced. Check the TikZ source in Edit.')
  }
  for (const element of [svg, ...svg.querySelectorAll('*')]) {
    for (const attribute of [...element.attributes]) {
      if ((attribute.name.endsWith('href') && !/^#[\w:.-]+$/.test(attribute.value))
        || attribute.value.includes('\\')
        || (/url\s*\(/i.test(attribute.value) && !/^url\(\s*#[\w:.-]+\s*\)$/.test(attribute.value))) element.removeAttribute(attribute.name)
    }
  }
  const width = Number.parseFloat(svg.getAttribute('width') ?? '')
  const height = Number.parseFloat(svg.getAttribute('height') ?? '')
  if (!svg.hasAttribute('viewBox') && width > 0 && height > 0) svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  if (!svg.hasAttribute('viewBox')) throw new DiagramError('The diagram has no usable dimensions.')
  // Each diagram owns its IDs, including when cached source appears twice.
  const prefix = `tikz-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}-`
  const ids = new Map([...svg.querySelectorAll('[id]')].map(node => [node.id, prefix + node.id]))
  for (const element of [svg, ...svg.querySelectorAll('*')]) {
    for (const attribute of [...element.attributes]) {
      let value = attribute.value
      if (attribute.name === 'id' && ids.has(value)) value = ids.get(value)!
      else value = value.replace(/#([\w:.-]+)/g, (match, id: string) => ids.has(id) ? '#' + ids.get(id) : match)
      element.setAttribute(attribute.name, value)
    }
  }
  svg.setAttribute('aria-hidden', 'true')
  return svg.outerHTML
}

export async function renderTikz(source: string): Promise<string> {
  if (source.length > MAX_SOURCE) throw new Error('This diagram is too large to render. Split it into smaller diagrams in Edit.')
  if (!/\\begin\{tikzpicture\}/.test(source) || !/\\end\{tikzpicture\}/.test(source)) throw new Error('The TikZ diagram is incomplete.')
  loadFonts()
  const saved = cache.get(source)
  if (saved) { cache.delete(source); cache.set(source, saved); return cleanDiagram(saved) }
  let work = pending.get(source)
  if (!work) {
    work = queue.then(async () => {
      clearTimeout(idleTimer)
      try {
        const proxy = await deadline(getEngine(), 30_000)
        const svg = await deadline(proxy.texify(source, { tikzLibraries: 'arrows.meta,calc,angles,quotes,positioning' }), 15_000)
        const clean = cleanDiagram(svg)
        cache.set(source, clean)
        let bytes = [...cache.values()].reduce((sum, value) => sum + value.length, 0)
        while (cache.size > 20 || bytes > CACHE_BYTES) {
          const key = cache.keys().next().value!
          bytes -= cache.get(key)!.length; cache.delete(key)
        }
        return clean
      } catch (error) {
        stopWorker()
        // TeX failures can contain an entire compilation log. Keep the notebook
        // readable and leave the original source available for corrections.
        throw error instanceof DiagramError ? error : new DiagramError('This diagram could not be rendered. Check the TikZ source in Edit.')
      } finally {
        idleTimer = setTimeout(stopWorker, 30_000)
      }
    })
    pending.set(source, work)
    queue = work.then(() => {}, () => {})
    void work.finally(() => pending.delete(source)).catch(() => {})
  }
  return cleanDiagram(await work)
}
