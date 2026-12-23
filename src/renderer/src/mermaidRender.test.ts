import type { RenderResult } from 'mermaid'
import { describe, expect, it } from 'vitest'
import { renderMermaid } from './mermaidRender'

const flow = 'flowchart LR\n A[Start] --> B[Finish]'
const manual = (id: string, width: number): Promise<RenderResult> =>
  renderMermaid(
    id,
    flow,
    { layout: 'studio-fixed' },
    {
      positions: { A: { x: 0, y: 0, w: width, h: 80 }, B: { x: 400, y: 0 } }
    }
  )

describe('renderMermaid', () => {
  it('isolates concurrent manual layouts from each other and auto layout', async () => {
    const [a, b, c] = await Promise.all([
      manual('a', 213),
      renderMermaid('b', flow, { layout: 'elk' }),
      manual('c', 321)
    ])
    expect(a.svg).toMatch(/data-id="A"[^>]*><rect [^>]*width="213"/)
    expect(c.svg).toMatch(/data-id="A"[^>]*><rect [^>]*width="321"/)
    expect(b.svg).toContain('data-ast="n:A"')
    expect(b.warnings.map((w) => w.code)).not.toContain('ELK_NOT_INSTALLED')
    expect(b.svg).not.toContain('data-studio-offset')
    expect(b.svg).not.toContain('var(--')
  })

  it('clears the scoped layout and keeps the queue alive after a failed render', async () => {
    await expect(
      renderMermaid('bad', 'flowchart LR\nA[', { layout: 'studio-fixed' }, { positions: {} })
    ).rejects.toMatchObject({ code: 'SYNTAX' })
    expect((await manual('ok', 257)).svg).toContain('width="257"')
  })
})
