// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as fenceModule from '../../core/fence'
import { createLayoutBlock, type LayoutMode, type LayoutSidecar } from '../../core/layout'
import type { DocValue, ReplaceInfo, StudioHost } from '../../host/types'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

interface MockEditorProps {
  text: string
  appearance: 'light' | 'dark'
  onChange: (nextText: string, external: boolean) => void
  onCursorChange: (line: number, column: number, offset: number, fromCanvasOp: boolean) => void
}

interface MockPreviewProps {
  text: string
  appearance: 'light' | 'dark'
  layoutMode: LayoutMode
}

const mocks = vi.hoisted(() => ({
  editorProps: null as MockEditorProps | null,
  previewProps: null as MockPreviewProps | null
}))

vi.mock('./components/EditorPane', () => ({
  EditorPane: (props: MockEditorProps) => {
    mocks.editorProps = props
    return (
      <div data-testid="mock-editor" data-text={props.text} data-appearance={props.appearance} />
    )
  }
}))

vi.mock('./components/PreviewPane', () => ({
  PreviewPane: (props: MockPreviewProps) => {
    mocks.previewProps = props
    return (
      <div
        data-testid="mock-preview"
        data-text={props.text}
        data-appearance={props.appearance}
        data-layout-mode={props.layoutMode}
      />
    )
  }
}))

import PluginApp from './PluginApp'
import { NEW_FILE_TEMPLATE } from './components/starterTemplates'

interface HostHarness {
  host: StudioHost
  changes: DocValue[]
  emitReplace: (value: DocValue, info?: ReplaceInfo) => void
  emitColorScheme: (scheme: 'light' | 'dark') => void
}

function createHost(
  fileKind: StudioHost['fileKind'],
  initialText: string,
  initialLayout: LayoutSidecar | null = null,
  readOnly = false
): HostHarness {
  const changes: DocValue[] = []
  let replaceHandler: ((value: DocValue, info: ReplaceInfo) => void) | null = null
  let schemeHandler: ((scheme: 'light' | 'dark') => void) | null = null
  let currentScheme: 'light' | 'dark' = 'light'

  const host: StudioHost = {
    kind: 'orca',
    fileKind,
    initial: { text: initialText, layout: initialLayout },
    readOnly,
    change(next) {
      changes.push(next)
    },
    flush() {
      return Promise.resolve()
    },
    onReplace(handler) {
      replaceHandler = handler
      return () => {
        if (replaceHandler === handler) replaceHandler = null
      }
    },
    async saveAs() {
      return 'cancelled'
    },
    colorScheme() {
      return currentScheme
    },
    onColorScheme(handler) {
      schemeHandler = handler
      return () => {
        if (schemeHandler === handler) schemeHandler = null
      }
    }
  }

  return {
    host,
    changes,
    emitReplace(value, info = { conflicted: false }) {
      replaceHandler?.(value, info)
    },
    emitColorScheme(scheme) {
      currentScheme = scheme
      schemeHandler?.(scheme)
    }
  }
}

function createMarkdownHost(
  initialText: string,
  initialLayout: LayoutSidecar | null = null
): HostHarness {
  return createHost('markdown', initialText, initialLayout)
}

const TWO_BLOCK_MARKDOWN = [
  '# Architecture Notes',
  '',
  '```mermaid',
  'flowchart TD',
  '  A[Start] --> B[End]',
  '```',
  '',
  'Between blocks.',
  '',
  '```mermaid',
  'sequenceDiagram',
  '  Alice->>Bob: Ping',
  '```',
  ''
].join('\n')

let mountedRoot: Root | null = null
let mountedContainer: HTMLDivElement | null = null

async function renderApp(host: StudioHost): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mountedRoot = root
  mountedContainer = container
  await act(async () => {
    root.render(<PluginApp host={host} />)
  })
  return container
}

afterEach(async () => {
  if (mountedRoot) {
    const root = mountedRoot
    mountedRoot = null
    await act(async () => {
      root.unmount()
    })
  }
  if (mountedContainer) {
    mountedContainer.remove()
    mountedContainer = null
  }
  mocks.editorProps = null
  mocks.previewProps = null
  vi.restoreAllMocks()
})

describe('PluginApp', () => {
  it('calls findBlocks exactly once on mount and zero additional times on non-fileText re-renders', async () => {
    const findBlocksSpy = vi.spyOn(fenceModule, 'findBlocks')
    const harness = createMarkdownHost(TWO_BLOCK_MARKDOWN)

    const container = await renderApp(harness.host)

    expect(findBlocksSpy).toHaveBeenCalledTimes(1)
    expect(mocks.editorProps?.text).toBe('flowchart TD\n  A[Start] --> B[End]')

    await act(async () => {
      mocks.editorProps?.onCursorChange(2, 5, 10, false)
    })
    expect(container.querySelector('.status-right')?.textContent).toBe('Ln 2, Col 5')

    await act(async () => {
      harness.emitColorScheme('dark')
    })
    expect(mocks.editorProps?.appearance).toBe('dark')
    expect(mocks.previewProps?.appearance).toBe('dark')

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true })
      )
    })
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()

    expect(findBlocksSpy).toHaveBeenCalledTimes(1)
  })

  it('switches blocks cleanly via TopBar and preserves untouched blocks when editing', async () => {
    const findBlocksSpy = vi.spyOn(fenceModule, 'findBlocks')
    const harness = createMarkdownHost(TWO_BLOCK_MARKDOWN)

    const container = await renderApp(harness.host)
    expect(findBlocksSpy).toHaveBeenCalledTimes(1)

    const select = container.querySelector(
      '[data-testid="block-select"]'
    ) as HTMLSelectElement | null
    expect(select).not.toBeNull()
    expect(select?.value).toBe('0')

    await act(async () => {
      if (!select) return
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
      setter?.call(select, '1')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(select?.value).toBe('1')
    expect(mocks.editorProps?.text).toBe('sequenceDiagram\n  Alice->>Bob: Ping')
    expect(findBlocksSpy).toHaveBeenCalledTimes(2)

    await act(async () => {
      mocks.editorProps?.onChange('sequenceDiagram\n  Alice->>Bob: Pong', false)
    })

    expect(harness.changes).toHaveLength(1)
    const updatedText = harness.changes[0]?.text ?? ''
    expect(updatedText).toContain('```mermaid\nflowchart TD\n  A[Start] --> B[End]\n```')
    expect(updatedText).toContain('```mermaid\nsequenceDiagram\n  Alice->>Bob: Pong\n```')
    expect(updatedText).not.toContain('Alice->>Bob: Ping')
  })

  it('parses incoming host.onReplace markdown once in callback and once in memoized block list', async () => {
    const findBlocksSpy = vi.spyOn(fenceModule, 'findBlocks')
    const harness = createMarkdownHost(TWO_BLOCK_MARKDOWN)

    await renderApp(harness.host)
    expect(findBlocksSpy).toHaveBeenCalledTimes(1)

    const replacedMarkdown = [
      '# Updated',
      '',
      '```mermaid',
      'flowchart LR',
      '  X --> Y',
      '```',
      '',
      '```mermaid',
      'sequenceDiagram',
      '  Bob->>Alice: Ack',
      '```',
      ''
    ].join('\n')

    findBlocksSpy.mockClear()
    await act(async () => {
      harness.emitReplace({ text: replacedMarkdown, layout: null })
    })

    expect(mocks.editorProps?.text).toBe('flowchart LR\n  X --> Y')
    // 1 call in host.onReplace (reused via knownBlocks in applyBlockView) + 1 call in blocks useMemo
    expect(findBlocksSpy).toHaveBeenCalledTimes(2)
  })

  it('does not let an unstyled block steal Manual layout from another block with >= 50% node overlap', async () => {
    const block0 = [
      'flowchart TD',
      '  Start --> Maker',
      '  Maker --> Checker',
      '  Checker --> Post',
      '  Post --> Done'
    ].join('\n')
    const block1 = [
      'flowchart TD',
      '  Start --> Maker',
      '  Maker --> Checker',
      '  Checker --> Post',
      '  Post --> Done',
      '  Checker --> Review'
    ].join('\n')
    const markdown = [
      '# Two Overlapping Flowcharts',
      '',
      '```mermaid',
      block0,
      '```',
      '',
      '```mermaid',
      block1,
      '```',
      ''
    ].join('\n')

    const manualBlock0 = createLayoutBlock(
      { index: 0, hash: fenceModule.hashContent(block0) },
      'manual'
    )
    manualBlock0.nodes = {
      Start: { x: 10, y: 20 },
      Maker: { x: 30, y: 40 },
      Checker: { x: 50, y: 60 },
      Post: { x: 70, y: 80 },
      Done: { x: 90, y: 100 }
    }
    const sidecar: LayoutSidecar = { version: 1, blocks: [manualBlock0] }

    const findBlocksSpy = vi.spyOn(fenceModule, 'findBlocks')
    const harness = createMarkdownHost(markdown, sidecar)
    const container = await renderApp(harness.host)

    expect(findBlocksSpy).toHaveBeenCalledTimes(1)
    expect(mocks.previewProps?.text).toBe(block0)
    expect(mocks.previewProps?.layoutMode).toBe('manual')
    expect(
      container.querySelector('[data-testid="mock-preview"]')?.getAttribute('data-layout-mode')
    ).toBe('manual')

    const select = container.querySelector(
      '[data-testid="block-select"]'
    ) as HTMLSelectElement | null
    expect(select).not.toBeNull()

    await act(async () => {
      if (!select) return
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
      setter?.call(select, '1')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(mocks.previewProps?.text).toBe(block1)
    expect(mocks.previewProps?.layoutMode).toBe('auto')
    expect(
      container.querySelector('[data-testid="mock-preview"]')?.getAttribute('data-layout-mode')
    ).toBe('auto')
    expect(findBlocksSpy).toHaveBeenCalledTimes(2)
  })

  it('shows DiagramStarter for the unmodified New Mermaid guide template and empty files', async () => {
    const guideHost = createHost('mermaid', NEW_FILE_TEMPLATE)
    const container = await renderApp(guideHost.host)

    expect(container.querySelector('[aria-label="New diagram"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="mock-preview"]')).toBeNull()
    expect(container.querySelector('.kind-badge')?.textContent).toBe('new')
    expect(
      (container.querySelector('[data-testid="export-menu"]') as HTMLButtonElement | null)?.disabled
    ).toBe(true)

    // Editing a single line leaves starter mode immediately without overwriting user text.
    const edited = NEW_FILE_TEMPLATE.replace('Open Mermaid Studio', 'Custom Step')
    await act(async () => {
      mocks.editorProps?.onChange(edited, false)
    })
    expect(container.querySelector('[aria-label="New diagram"]')).toBeNull()
    expect(container.querySelector('[data-testid="mock-preview"]')?.getAttribute('data-text')).toBe(
      edited
    )
  })

  it('renders the guide flowchart directly when read-only or embedded in Markdown', async () => {
    const readOnlyHost = createHost('mermaid', NEW_FILE_TEMPLATE, null, true)
    const roContainer = await renderApp(readOnlyHost.host)
    expect(roContainer.querySelector('[aria-label="New diagram"]')).toBeNull()
    expect(roContainer.querySelector('[data-testid="mock-preview"]')).not.toBeNull()

    await act(async () => {
      mountedRoot?.unmount()
      mountedRoot = null
    })
    mountedContainer?.remove()
    mountedContainer = null

    const mdHost = createMarkdownHost(`\`\`\`mermaid\n${NEW_FILE_TEMPLATE}\`\`\`\n`)
    const mdContainer = await renderApp(mdHost.host)
    expect(mdContainer.querySelector('[aria-label="New diagram"]')).toBeNull()
    expect(mdContainer.querySelector('[data-testid="mock-preview"]')).not.toBeNull()
  })
})
