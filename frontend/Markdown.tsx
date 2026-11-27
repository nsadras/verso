import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { visit } from 'unist-util-visit'
import { Children, isValidElement, type ReactNode } from 'react'
import { TikzDiagram } from './TikzDiagram'
import type { Root } from 'mdast'
import type { VFile } from 'vfile'
import 'katex/dist/katex.min.css'

// remark-math normally treats $$…$$ on one line as inline math. Keep the
// model's display-math intent without rewriting code blocks or escaped dollars.
function displayMath() {
  return (tree: Root, file: VFile) => {
    const source = String(file)
    visit(tree, 'inlineMath', node => {
      const start = node.position?.start.offset
      if (start !== undefined && source.startsWith('$$', start)) {
        node.data = { ...node.data, hProperties: { className: ['language-math', 'math-display'] } }
      }
    })
  }
}

// Keep conversion boundaries in editable Markdown without printing internal
// identifiers in Preview. Do not enable raw HTML or touch examples in code blocks.
function conversionMarkers() {
  return (tree: Root) => visit(tree, 'html', node => {
    if (/^<!-- verso:handwriting:[0-9a-f-]{36}:(begin|end) -->$/.test(node.value.trim())) node.value = ''
  })
}

function tikzFences() {
  return (tree: Root, file: VFile) => visit(tree, 'code', node => {
    if (node.lang !== 'tikz') return
    const raw = String(file).slice(node.position?.start.offset, node.position?.end.offset)
    const fence = raw.match(/^\s*(`{3,}|~{3,})tikz[^\n]*\n/)
    const complete = !!fence && new RegExp(`\\n\\s*${fence[1][0]}{${fence[1].length},}\\s*$`).test(raw)
    node.data = { ...node.data, hProperties: { ...node.data?.hProperties, 'data-tikz-complete': String(complete) } }
  })
}

// Keep this component's identity stable while chat streams or a draft changes,
// so a completed diagram retains its render and does not flash back to loading.
function CodeBlock({ children }: { children?: ReactNode }) {
  const code = Children.toArray(children)[0]
  if (isValidElement<{ className?: string; children?: ReactNode; 'data-tikz-complete'?: string }>(code)
    && code.props.className === 'language-tikz') {
    return <TikzDiagram source={String(code.props.children ?? '').replace(/\n$/, '')}
      complete={code.props['data-tikz-complete'] === 'true'} />
  }
  return <pre>{children}</pre>
}

// Updating the notebook's selection indicator must not replace the selected
// elements: a remount can discard the selection and interrupt a double-click.
const components: Components = {
  pre: CodeBlock,
  img: ({ alt }) => <span>[Image: {alt}]</span>,
  table: ({ children }) => <div className="markdown-table" role="region" aria-label="Table" tabIndex={0}>
    <table>{children}</table>
  </div>,
  th: ({ node, ...props }) => <th scope="col" {...props} />,
}

export function Markdown({ children }: { children: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath, displayMath, conversionMarkers, tikzFences]}
    rehypePlugins={[[rehypeKatex, { trust: false, errorColor: '#b0b0b0' }]]}
    components={components}>
    {children}
  </ReactMarkdown>
}
