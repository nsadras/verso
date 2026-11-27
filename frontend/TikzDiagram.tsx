import { useEffect, useRef, useState } from 'react'

export function TikzDiagram({ source, complete }: { source: string; complete: boolean }) {
  const root = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ source: string; svg?: string; error?: string } | null>(null)
  const description = source.match(/^\s*%\s*Diagram:\s*(.+)$/im)?.[1]?.slice(0, 500) || 'Notebook diagram'
  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect() }
    }, { rootMargin: '200px' })
    if (root.current) observer.observe(root.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!complete || !visible) return
    let current = true
    setResult(null)
    void import('./tikz').then(({ renderTikz }) => renderTikz(source)).then(
      svg => { if (current) setResult({ source, svg }) },
      error => { if (current) setResult({ source, error: error instanceof Error ? error.message : 'The diagram could not be rendered.' }) },
    )
    return () => { current = false }
  }, [source, complete, visible, attempt])
  const current = result?.source === source ? result : null
  return <figure ref={root} className="tikz-diagram">
    {current?.svg ? <div className="tikz-drawing" role="img" aria-label={description} dangerouslySetInnerHTML={{ __html: current.svg }} />
      : current?.error ? <>
        <p className="tikz-status" role="status">{current.error} The source is preserved below.</p>
        <button type="button" className="tikz-retry" onClick={() => setAttempt(value => value + 1)}>Retry diagram</button>
        <details><summary>TikZ source</summary><pre><code>{source}</code></pre></details>
      </> : <span className="tikz-status" role="status">{complete ? 'Drawing diagram…' : 'Finishing diagram…'}</span>}
  </figure>
}
