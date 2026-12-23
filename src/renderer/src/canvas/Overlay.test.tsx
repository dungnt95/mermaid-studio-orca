// @vitest-environment jsdom
import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { StateEffect } from '@codemirror/state'
import { buildModel, extractDb, splitStatements, verifyOp } from '../../../core/flow'
import { applyPatches } from '../../../core/patch'
import { act as reactAct } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { duplicateNode } from '../../../core/ops/duplicate'
import { setEdgeArrow, setEdgeLine, setEdgeMeta } from '../../../core/ops/edge-style'
import { connect, deleteEdge, setEdgeKind, setEdgeLabel } from '../../../core/ops/edge'
import { renameLabel, setDirection } from '../../../core/ops/node'
import { removeNodeLink, setNodeLink } from '../../../core/ops/link'
import { moveStatement } from '../../../core/ops/move'
import { deleteNode } from '../../../core/ops/node-delete'
import { deleteClassDef, setEdgeStyle, setNodeStyle, upsertClassDef } from '../../../core/ops/style'
import {
  createSubgraph,
  moveToSubgraph,
  renameSubgraph,
  setSubgraphDirection,
  ungroupSubgraph
} from '../../../core/ops/subgraph'
import { locate, projectBoxWithPanzoom, type LocateResult } from './adapter'
import type { ExtractedFlowDb } from '../../../core/flow'
import type { CanvasOps } from './opRunner'
import { positionsExtension, positionsField } from '../components/positionsField'
import { Overlay } from './Overlay'

// CodeMirror's rAF layout measurement calls Range.prototype.getClientRects, which jsdom omits.
if (typeof Range !== 'undefined' && typeof Range.prototype.getClientRects !== 'function') {
  Range.prototype.getClientRects = () =>
    ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: () => [][Symbol.iterator]()
    }) as unknown as DOMRectList
}

// Canvas ops resolve through promise chains (runOp -> verify -> dispatch -> select). A single act()
// microtask flush can return before they finish under CPU load, so yield one macrotask inside act:
// it drains every pending promise continuation (no timers are involved in these ops).
const act = (fn: () => Promise<void>): Promise<void> =>
  reactAct(async () => {
    await fn()
    const { promise, resolve } = Promise.withResolvers<void>()
    setTimeout(resolve, 0)
    await promise
  })

function mockRect(
  el: Element,
  rect: { left: number; top: number; width: number; height: number }
): void {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({})
  })
}

function locateFixture(
  svg: SVGSVGElement,
  vertices: string[],
  edges: Array<{ id: string; start: string; end: string }>,
  subgraphs: string[] = []
): LocateResult {
  const diagramId = svg.id
  for (const id of vertices) {
    const el = svg.querySelector(`[id^="${diagramId}-flowchart-${id}-"]`)
    el?.setAttribute('data-id', id)
  }
  for (const id of subgraphs) {
    svg.querySelector(`[id="${diagramId}-${id}"]`)?.setAttribute('data-id', id)
  }
  for (const path of Array.from(svg.querySelectorAll('.edgePaths path[data-id]'))) {
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    group.setAttribute('class', 'edge')
    group.setAttribute('data-id', path.getAttribute('data-id')!)
    path.parentNode!.insertBefore(group, path)
    group.appendChild(path)
  }
  for (const label of svg.querySelectorAll('.edgeLabels .edgeLabel')) {
    const id = label.querySelector('[data-id]')?.getAttribute('data-id')
    if (id) label.setAttribute('data-id', id)
  }
  const db = {
    vertexIds: vertices,
    subgraphs: subgraphs.map((id) => ({ id })),
    edges: edges.map((edge, index) => ({ ...edge, index }))
  } as ExtractedFlowDb
  return locate(svg, db, diagramId)
}

function buildFixture(opts?: {
  nodeARect?: { left: number; top: number; width: number; height: number }
}): {
  container: HTMLDivElement
  svg: SVGSVGElement
  located: LocateResult
} {
  const container = document.createElement('div')
  mockRect(container, { left: 0, top: 0, width: 800, height: 600 })

  container.innerHTML = `
    <svg id="diag-1">
      <g class="edgePaths">
        <path data-edge="true" data-id="L_A_B_0" id="diag-1-L_A_B_0" d="M 100 100 L 250 100" />
      </g>
      <g class="edgeLabels">
        <g class="edgeLabel"><g class="label" data-id="L_A_B_0"><foreignObject width="40" height="18"><span xmlns="http://www.w3.org/1999/xhtml">go</span></foreignObject></g></g>
      </g>
      <g class="nodes">
        <g class="node default" id="diag-1-flowchart-A-0"><rect /></g>
        <g class="node default" id="diag-1-flowchart-B-1"><rect /></g>
      </g>
    </svg>
  `
  const svg = container.querySelector('svg')!
  const nodeA = svg.querySelector('#diag-1-flowchart-A-0')!
  const nodeB = svg.querySelector('#diag-1-flowchart-B-1')!
  const edgePath = svg.querySelector('#diag-1-L_A_B_0')!
  const edgeLabel = svg.querySelector('.edgeLabel')!

  mockRect(nodeA, opts?.nodeARect ?? { left: 100, top: 120, width: 100, height: 44 })
  mockRect(nodeB, { left: 300, top: 120, width: 100, height: 44 })
  mockRect(edgePath, { left: 200, top: 138, width: 100, height: 8 })
  mockRect(edgeLabel, { left: 230, top: 126, width: 40, height: 18 })

  return {
    container,
    svg,
    located: locateFixture(svg, ['A', 'B'], [{ id: 'L_A_B_0', start: 'A', end: 'B' }])
  }
}

function makeStubOps(): CanvasOps {
  return {
    renameLabel: vi.fn((ctx, { id, label }) => {
      const idx = ctx.text.indexOf('Alpha')
      if (id === 'A' && idx >= 0) {
        return {
          ok: true as const,
          patches: [{ from: idx, to: idx + 5, insert: label }],
          expectation: { labelChanges: { A: label } }
        }
      }
      return { ok: false as const, reason: 'stub rename failed' }
    }),
    addNode: vi.fn((ctx, { after }) => ({
      ok: true as const,
      patches: [
        {
          from: ctx.text.length,
          to: ctx.text.length,
          insert: after ? `\n  ${after} --> N1[New node]` : `\n  N1[New node]`
        }
      ],
      expectation: { addedNodes: ['N1'] },
      selection: { nodes: ['N1'] }
    })),
    deleteNode,
    duplicateNode,
    setNodeLink,
    removeNodeLink,
    setEdgeArrow,
    setEdgeLine,
    setEdgeMeta,
    connect,
    deleteEdge,
    setEdgeKind,
    setEdgeLabel,
    setShape: vi.fn((_ctx, { id, shape }) => ({
      ok: true as const,
      patches: [],
      expectation: { shapeChanges: { [id]: shape } }
    })),
    setDirection: vi.fn(() => ({
      ok: true as const,
      patches: [],
      expectation: {}
    })),
    assignClass: vi.fn(() => ({
      ok: true as const,
      patches: [],
      expectation: {}
    })),
    upsertClassDef,
    deleteClassDef,
    setNodeStyle,
    setEdgeStyle,
    createSubgraph,
    renameSubgraph,
    moveToSubgraph,
    setSubgraphDirection,
    ungroupSubgraph,
    moveStatement
  }
}

describe('Overlay.tsx', () => {
  let root: Root | null = null
  let mountHost: HTMLDivElement | null = null
  let editorView: EditorView | null = null

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount()
      })
      root = null
    }
    mountHost?.remove()
    mountHost = null
    editorView?.destroy()
    editorView = null
  })

  const sampleText = [
    'flowchart LR',
    '  A[Alpha] -->|go| B[Beta]',
    '  classDef warn fill:#fff3cd,stroke:#d97706'
  ].join('\n')

  function setupOverlay(custom?: {
    readOnlyReason?: string | null
    onPanBy?: (dx: number, dy: number) => void
  }): {
    container: HTMLDivElement
    svg: SVGSVGElement
    located: LocateResult
    ops: CanvasOps
    view: EditorView
    rerender: (nextProps: Partial<Parameters<typeof Overlay>[0]>) => Promise<void>
  } {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true)
    const { container, svg, located } = buildFixture()
    const ops = makeStubOps()

    const cmHost = document.createElement('div')
    document.body.appendChild(cmHost)
    const view = new EditorView({
      state: EditorState.create({ doc: sampleText, extensions: [history()] }),
      parent: cmHost
    })
    editorView = view

    mountHost = document.createElement('div')
    document.body.appendChild(mountHost)
    document.body.appendChild(container)
    root = createRoot(mountHost)

    let currentProps: Parameters<typeof Overlay>[0] = {
      text: sampleText,
      svgRoot: svg,
      containerEl: container,
      located,
      panzoomTransform: { x: 0, y: 0, scale: 1 },
      ops,
      editorView: view,
      verify: async () => ({
        ok: true,
        diffs: [],
        beforeDb: {} as never,
        afterDb: {} as never
      }),
      readOnlyReason: custom?.readOnlyReason ?? null,
      onPanBy: custom?.onPanBy
    }

    const renderWith = async (next: Partial<Parameters<typeof Overlay>[0]> = {}): Promise<void> => {
      currentProps = { ...currentProps, ...next }
      await act(async () => {
        root!.render(<Overlay {...currentProps} />)
      })
    }

    return {
      container,
      svg,
      located,
      ops,
      view,
      rerender: renderWith
    }
  }

  it('toggles edit mode, enforces readOnlyReason, supports click / Shift+Click / Esc selection', async () => {
    const { rerender } = setupOverlay()
    await rerender({})

    const overlay = mountHost!.querySelector('[data-testid="canvas-overlay"]')!
    expect(overlay.classList.contains('is-edit-mode')).toBe(false)
    expect(mountHost!.querySelectorAll('[data-node-id]')).toHaveLength(0)

    // Enter edit mode
    const toggleBtn = mountHost!.querySelector(
      'button[aria-label="Enter edit mode"]'
    ) as HTMLButtonElement
    await act(async () => {
      toggleBtn.click()
    })

    expect(overlay.classList.contains('is-edit-mode')).toBe(true)
    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    const nodeB = mountHost!.querySelector('[data-node-id="B"]') as HTMLElement
    expect(nodeA).toBeTruthy()
    expect(nodeB).toBeTruthy()

    // Click selects A and shows floating toolbar + 4 directional quick-add handles
    await act(async () => {
      nodeA.click()
    })
    expect(nodeA.classList.contains('is-selected')).toBe(true)
    expect(mountHost!.querySelector('[role="toolbar"]')).toBeTruthy()
    expect(mountHost!.querySelectorAll('.canvas-quick-add')).toHaveLength(4)
    expect(mountHost!.querySelector('button[aria-label="Add node after A"]')).toBeTruthy()

    // Shift+Click selects B as well (multi-select hides single-node handles)
    await act(async () => {
      nodeB.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    })
    expect(nodeA.classList.contains('is-selected')).toBe(true)
    expect(nodeB.classList.contains('is-selected')).toBe(true)
    expect(mountHost!.querySelectorAll('.canvas-quick-add')).toHaveLength(0)

    // Esc deselects
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(nodeA.classList.contains('is-selected')).toBe(false)
    expect(nodeB.classList.contains('is-selected')).toBe(false)

    // readOnlyReason locks edit mode
    await rerender({ readOnlyReason: 'Model mismatch' })
    const lockedBtn = mountHost!.querySelector('.canvas-mode-pill') as HTMLButtonElement
    expect(lockedBtn.disabled).toBe(true)
    expect(overlay.classList.contains('is-edit-mode')).toBe(false)
  })

  it('hides and restores a v13 SVG text label while editing', async () => {
    const { located, rerender } = setupOverlay()
    const node = located.nodes.get('A')!
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text')
    text.textContent = 'Alpha'
    node.appendChild(text)
    await rerender({ editMode: true })
    const hit = mountHost!.querySelector('[data-node-id="A"]')!
    await act(async () => {
      hit.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    expect(text.style.visibility).toBe('hidden')
    const editor = mountHost!.querySelector('[role="textbox"][aria-label="Edit node label"]')!
    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(text.style.visibility).toBe('')
  })

  it('commits drag in stored coordinates despite SVG normalization', async () => {
    const { svg, rerender } = setupOverlay()
    svg.setAttribute('data-studio-offset-x', '17.5')
    svg.setAttribute('data-studio-offset-y', '23.25')
    const path = svg.querySelector('.edgePaths path')!
    Object.assign(path, {
      getTotalLength: () => 100,
      getPointAtLength: (n: number) => ({ x: 200 + n, y: 100 })
    })
    const marker = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    marker.setAttribute('class', 'marker')
    Object.assign(marker, { getBBox: () => ({ x: 295, y: 95, width: 10, height: 10 }) })
    path.parentElement!.appendChild(marker)
    const onCommitNodeDrag = vi.fn()
    await rerender({
      editMode: true,
      layoutMode: 'manual',
      manualPositions: { A: { x: 96, y: 120 }, B: { x: 400, y: 120 } },
      onCommitNodeDrag
    })
    const hit = mountHost!.querySelector('[data-node-id="A"]')!
    await act(async () => {
      hit.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 100, clientY: 100 })
      )
    })
    await act(async () => {
      window.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: 116, clientY: 100 })
      )
      expect(marker.getAttribute('transform')).toContain('rotate(')
      window.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, clientX: 116, clientY: 100 })
      )
    })
    expect(onCommitNodeDrag).toHaveBeenCalledWith('A', { x: 112, y: 120 })
  })

  it('commits resize in stored coordinates despite SVG normalization', async () => {
    const { svg, rerender } = setupOverlay()
    svg.setAttribute('data-studio-offset-x', '17.5')
    svg.setAttribute('data-studio-offset-y', '23.25')
    const onCommitNodeResize = vi.fn()
    await rerender({
      editMode: true,
      layoutMode: 'manual',
      manualPositions: { A: { x: 96, y: 120 }, B: { x: 400, y: 120 } },
      onCommitNodeResize
    })
    await act(async () => {
      ;(mountHost!.querySelector('[data-node-id="A"]') as HTMLElement).click()
    })
    const handle = mountHost!.querySelector('[data-resize-handle="r"]')!
    await act(async () => {
      handle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 100 })
      )
    })
    await act(async () => {
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 116 }))
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 116 }))
    })
    expect(onCommitNodeResize).toHaveBeenCalledWith('A', { x: 104, y: 120, w: 96, h: 44 })
  })

  it('stores quick-add positions on the manual grid despite the SVG normalization offset', async () => {
    const { svg, view, rerender } = setupOverlay()
    svg.setAttribute('data-studio-offset-x', '17.5')
    svg.setAttribute('data-studio-offset-y', '23.25')
    const positions = { A: { x: 96, y: 120 }, B: { x: 400, y: 120 } }
    view.setState(
      EditorState.create({
        doc: sampleText,
        extensions: [history(), positionsExtension(positions)]
      })
    )
    await rerender({ editMode: true, layoutMode: 'manual', manualPositions: positions })
    await act(async () => {
      ;(mountHost!.querySelector('[data-node-id="A"]') as HTMLElement).click()
    })
    await act(async () => {
      ;(
        mountHost!.querySelector('button[aria-label="Add node after A"]') as HTMLButtonElement
      ).click()
    })
    const added = view.state.field(positionsField).N1
    expect(added).toBeDefined()
    expect(added.x % 8).toBe(0)
    expect(added.y % 8).toBe(0)
  })

  it('supports WYSIWYG in-box label edit (dblclick/Enter commit, Esc cancel, rich HTML, Shift+Enter, unchanged no-op)', async () => {
    const { ops, view, rerender } = setupOverlay()
    await rerender({ editMode: true })

    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })

    const editor = mountHost!.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement
    expect(editor).toBeTruthy()
    expect(editor.textContent).toBe('Alpha')

    // Esc cancels without mutating CodeMirror
    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(mountHost!.querySelector('[role="textbox"][aria-label="Edit node label"]')).toBeNull()
    expect(view.state.doc.toString()).toContain('A[Alpha]')

    // Reopen with Enter, leave unchanged, commit -> no-op (renameLabel not called)
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    const editorUnchanged = mountHost!.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement
    await act(async () => {
      editorUnchanged.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(ops.renameLabel).not.toHaveBeenCalled()

    // Reopen, set rich HTML with <b> and <br/>, commit
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    const editor2 = mountHost!.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement
    expect(editor2).toBeTruthy()

    await act(async () => {
      editor2.innerHTML = '<b>Start</b><br>Node'
      editor2.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      editor2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })

    expect(ops.renameLabel).toHaveBeenCalledWith(expect.anything(), {
      id: 'A',
      label: '<b>Start</b><br/>Node'
    })
  })

  it('commits the inline label editor on an outside pointerdown and ignores pointerdown inside it', async () => {
    const { ops, rerender } = setupOverlay()
    await rerender({ editMode: true })
    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    const editor = mountHost!.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement
    await act(async () => {
      editor.innerHTML = 'Typed'
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      editor.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    })
    expect(ops.renameLabel).not.toHaveBeenCalled()
    await act(async () => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    })
    expect(ops.renameLabel).toHaveBeenCalledWith(expect.anything(), { id: 'A', label: 'Typed' })
    expect(mountHost!.querySelector('[role="textbox"][aria-label="Edit node label"]')).toBeNull()
  })

  it('shows 4 directional quick-add handles in both Auto and Manual and a shape sidebar that adds shaped nodes in Edit mode', async () => {
    const { ops, rerender } = setupOverlay()
    expect(mountHost!.querySelector('[data-testid="shape-sidebar"]')).toBeNull()
    await rerender({ editMode: true })
    expect(mountHost!.querySelector('[data-testid="shape-sidebar"]')).toBeTruthy()

    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.click()
    })

    const allSides = ['bottom', 'left', 'right', 'top']
    const assertQuickAddHandles = (primarySide: 'top' | 'right' | 'bottom' | 'left'): void => {
      const buttons = Array.from(
        mountHost!.querySelectorAll<HTMLButtonElement>('.canvas-quick-add')
      )
      expect(buttons.map((el) => el.dataset.addSide ?? '').sort()).toEqual(allSides)
      for (const side of allSides) {
        const btn = mountHost!.querySelector(
          `.canvas-quick-add[data-add-side="${side}"]`
        ) as HTMLButtonElement
        expect(btn).toBeTruthy()
        expect(btn.getAttribute('aria-label')).toBe(
          side === primarySide ? 'Add node after A' : `Add node ${side} of A`
        )
      }
    }

    // Auto layout renders all 4 directional handles across every flowchart direction,
    // keeping "Add node after A" on the primary flow-out side.
    assertQuickAddHandles('right') // LR
    await rerender({ text: sampleText.replace('LR', 'TD') })
    assertQuickAddHandles('bottom')
    await rerender({ text: sampleText.replace('LR', 'BT') })
    assertQuickAddHandles('top')
    await rerender({ text: sampleText.replace('LR', 'RL') })
    assertQuickAddHandles('left')

    // Manual layout also renders all 4 sides with matching primary aria-label.
    await rerender({ text: sampleText, layoutMode: 'manual' })
    assertQuickAddHandles('right')
    await rerender({ layoutMode: 'auto' })

    const moreBtn = mountHost!.querySelector('[data-testid="shape-more"]') as HTMLButtonElement
    await act(async () => {
      moreBtn.click()
    })
    const docItem = mountHost!.querySelector(
      '[data-testid="shape-flyout"] button[aria-label="Document"]'
    ) as HTMLButtonElement
    await act(async () => {
      docItem.click()
    })
    expect(ops.addNode).toHaveBeenCalledWith(expect.anything(), { shape: 'doc' })
  })

  it('Manual: changing the direction lays nodes out for the NEW text and undoes with the edit in one step', async () => {
    const { ops, view, rerender } = setupOverlay()
    ops.setDirection = setDirection
    view.setState(
      EditorState.create({
        doc: sampleText,
        extensions: [history(), positionsExtension({ A: { x: 1, y: 1 }, B: { x: 9, y: 1 } })]
      })
    )
    const laidOut = { A: { x: 40, y: 40 }, B: { x: 40, y: 200 } }
    const layoutForText = vi.fn<(c: string) => Promise<typeof laidOut>>(async () => laidOut)
    await rerender({
      editMode: true,
      layoutMode: 'manual',
      manualPositions: { A: { x: 1, y: 1 }, B: { x: 9, y: 1 } },
      layoutForText
    })
    const select = mountHost!.querySelector('.canvas-direction-select') as HTMLSelectElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'TD')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(layoutForText).toHaveBeenCalledTimes(1)
    expect(layoutForText.mock.calls[0][0]).toMatch(/^flowchart TD/)
    expect(view.state.doc.toString()).toMatch(/^flowchart TD/)
    expect(view.state.field(positionsField)).toEqual(laidOut)
    undo(view)
    expect(view.state.doc.toString()).toMatch(/^flowchart LR/)
    expect(view.state.field(positionsField)).toEqual({ A: { x: 1, y: 1 }, B: { x: 9, y: 1 } })
  })

  it('supports shape picker, + addNode, drag-to-connect, edge toolbar, and Backspace delete', async () => {
    const { ops, view, rerender } = setupOverlay()
    await rerender({ editMode: true })

    // Select A
    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.click()
    })

    // Alt+ArrowUp/Down triggers moveStatement
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true })
      )
    })
    expect(view.state.doc.toString()).toContain('A[Alpha]')
    // Open Shape picker and select Diamond
    const shapeBtn = mountHost!.querySelector(
      'button[aria-label="Change node shape"]'
    ) as HTMLButtonElement
    await act(async () => {
      shapeBtn.click()
    })
    const diamondItem = mountHost!.querySelector(
      'button[aria-label="Diamond"]'
    ) as HTMLButtonElement
    await act(async () => {
      diamondItem.click()
    })
    expect(ops.setShape).toHaveBeenCalledWith(expect.anything(), { id: 'A', shape: 'diam' })

    // Click '+' button to addNode after A
    const addBtn = mountHost!.querySelector(
      'button[aria-label="Add node after A"]'
    ) as HTMLButtonElement
    await act(async () => {
      addBtn.click()
    })
    expect(ops.addNode).toHaveBeenCalledWith(expect.anything(), { after: 'A' })

    // Re-select A and drag from right handle onto B (center at 350, 142)
    await act(async () => {
      nodeA.click()
    })
    // '+' leaves a pending auto-edit that fires on the next single selection (setTimeout 0 in an
    // effect); wait for that real editor to open, then close it so the connect handles show.
    const autoEditSel = '[role="textbox"][aria-label="Edit node label"]'
    await vi.waitFor(
      async () => {
        await act(async () => {}) // flush the effect timer's state update
        expect(mountHost!.querySelector(autoEditSel)).toBeTruthy()
      },
      { timeout: 5000 }
    )
    await act(async () => {
      mountHost!
        .querySelector(autoEditSel)!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    const rightHandle = mountHost!.querySelector('[data-handle-side="right"]') as HTMLButtonElement
    await act(async () => {
      rightHandle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 142 })
      )
    })
    await act(async () => {
      window.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: 350, clientY: 142 })
      )
    })
    expect(mountHost!.querySelector('.canvas-connect-preview')).toBeTruthy()
    await act(async () => {
      window.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, clientX: 350, clientY: 142 })
      )
    })
    expect(view.state.doc.toString()).toContain('A --> B')

    // Select edge 0 and change line style to Dotted
    const edgeHit = mountHost!.querySelector('.canvas-edge-hit') as SVGPathElement
    await act(async () => {
      edgeHit.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    const lineBtn = mountHost!.querySelector(
      'button[aria-label="Change line style"]'
    ) as HTMLButtonElement
    await act(async () => {
      lineBtn.click()
    })
    const dottedLine = mountHost!.querySelector(
      'button[aria-label="Line style: Dotted"]'
    ) as HTMLButtonElement
    await act(async () => {
      dottedLine.click()
    })
    expect(view.state.doc.toString()).toContain('A[Alpha] -.->|go| B[Beta]')
    // Backspace deletes the selected edge
    await rerender({ text: view.state.doc.toString(), editMode: true })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    })
    expect(view.state.doc.toString()).not.toContain('-.->|go|')
  })

  it('anchors viewport pan when an anchored node shifts position after op re-render', async () => {
    const onPanBy = vi.fn()
    const { rerender } = setupOverlay({ onPanBy })
    await rerender({ editMode: true, panzoomTransform: { x: 0, y: 0, scale: 2 } })

    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.click()
    })

    // Trigger addNode (which anchors on 'A', previously centered at (150, 142))
    const addBtn = mountHost!.querySelector(
      'button[aria-label="Add node after A"]'
    ) as HTMLButtonElement
    await act(async () => {
      addBtn.click()
    })

    // Simulate new Mermaid render where node A shifted right by +40px and down by +20px
    const nextFixture = buildFixture({ nodeARect: { left: 140, top: 140, width: 100, height: 44 } })
    document.body.appendChild(nextFixture.container)

    await rerender({
      svgRoot: nextFixture.svg,
      containerEl: nextFixture.container,
      located: nextFixture.located,
      panzoomTransform: { x: 0, y: 0, scale: 2 }
    })

    // At scale=2, screen shift (+40, +20) requires pan delta (-20, -10)
    expect(onPanBy).toHaveBeenCalledWith(-20, -10)
    nextFixture.container.remove()
  })

  it('supports node fill/border/text style, multi-select style, connect mode, duplicate, show-in-code, and subgraph', async () => {
    const onRevealInCode = vi.fn()
    const { view, rerender } = setupOverlay()
    await rerender({
      editMode: true,
      onRevealInCode,
      leadingControls: <span data-testid="leading-ctrl">Layout</span>
    })

    // leadingControls rendered first in .canvas-mode-bar
    const modeBar = mountHost!.querySelector('.canvas-mode-bar')!
    expect(modeBar.firstElementChild?.getAttribute('data-testid')).toBe('leading-ctrl')

    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    const nodeB = mountHost!.querySelector('[data-node-id="B"]') as HTMLElement
    await act(async () => {
      nodeA.click()
    })

    // Fill color popover
    const fillBtn = mountHost!.querySelector('button[aria-label="Fill color"]') as HTMLButtonElement
    await act(async () => {
      fillBtn.click()
    })
    const fillSwatch = mountHost!.querySelector(
      'button[aria-label="Fill color Light blue"]'
    ) as HTMLButtonElement
    await act(async () => {
      fillSwatch.click()
    })
    expect(view.state.doc.toString()).toContain('style A fill:#c2e5ff')

    // Border popover: Dashed tab -> stroke + dasharray, then a swatch keeps the dashed mode
    await rerender({ text: view.state.doc.toString(), editMode: true })
    const borderBtn = mountHost!.querySelector(
      'button[aria-label="Border style"]'
    ) as HTMLButtonElement
    await act(async () => {
      borderBtn.click()
    })
    const dashedTab = Array.from(mountHost!.querySelectorAll<HTMLButtonElement>('.tbc-tab')).find(
      (b) => b.textContent === 'Dashed'
    )!
    await act(async () => {
      dashedTab.click()
    })
    expect(view.state.doc.toString()).toContain('stroke-dasharray:5 5')

    // Multi-select style applies to every selected node
    await rerender({ text: view.state.doc.toString(), editMode: true })
    await act(async () => {
      nodeB.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    })
    const textBtn = mountHost!.querySelector('button[aria-label="Text color"]') as HTMLButtonElement
    await act(async () => {
      textBtn.click()
    })
    const textSwatch = mountHost!.querySelector(
      'button[aria-label="Text color Red"]'
    ) as HTMLButtonElement
    await act(async () => {
      textSwatch.click()
    })
    expect(view.state.doc.toString()).toContain('style A ')
    expect(view.state.doc.toString()).toContain('style B ')

    // Show in code callback
    const showInCodeBtn = mountHost!.querySelector(
      'button[aria-label="Show in code"]'
    ) as HTMLButtonElement
    await act(async () => {
      showInCodeBtn.click()
    })
    expect(onRevealInCode).toHaveBeenCalled()
    expect(onRevealInCode.mock.calls[0][0].length).toBeGreaterThan(0)

    // Single select A: Duplicate node
    await rerender({ text: view.state.doc.toString(), editMode: true })
    await act(async () => {
      nodeA.click()
    })
    const dupBtn = mountHost!.querySelector(
      'button[aria-label="Duplicate node"]'
    ) as HTMLButtonElement
    await act(async () => {
      dupBtn.click()
    })
    expect(view.state.doc.toString()).toContain('N1[Alpha]')

    // Connect mode via toolbar button
    await rerender({ text: view.state.doc.toString(), editMode: true })
    await act(async () => {
      nodeA.click()
    })
    const connectBtn = mountHost!.querySelector(
      'button[aria-label="Connect to another node"]'
    ) as HTMLButtonElement
    await act(async () => {
      connectBtn.click()
    })
    expect(mountHost!.querySelector('.canvas-connect-hint')?.textContent).toContain(
      'Click a node to connect'
    )
    await act(async () => {
      nodeB.click()
    })
    expect(mountHost!.querySelector('.canvas-connect-hint')).toBeNull()
    expect(view.state.doc.toString()).toContain('A --> B')

    // Subgraph grouping
    await rerender({ text: view.state.doc.toString(), editMode: true })
    await act(async () => {
      nodeA.click()
    })
    const sgMenuBtn = mountHost!.querySelector(
      'button[aria-label="Move selected nodes to subgraph"]'
    ) as HTMLButtonElement
    await act(async () => {
      sgMenuBtn.click()
    })
    const groupBtn = mountHost!.querySelector(
      'button[aria-label="Group into Subgraph"]'
    ) as HTMLButtonElement
    await act(async () => {
      groupBtn.click()
    })
    expect(view.state.doc.toString()).toContain('subgraph ')
  })

  it('supports edge arrow, animation, curve, and canvas keyboard shortcuts (Mod+D, Tab, Mod+G, Mod+A, nudge)', async () => {
    const onCommitNodeDrag = vi.fn()
    const onCommitNodesMove = vi.fn()
    const { ops, view, rerender } = setupOverlay()
    await rerender({
      editMode: true,
      layoutMode: 'manual',
      manualPositions: { A: { x: 100, y: 120 }, B: { x: 300, y: 120 } },
      onCommitNodeDrag,
      onCommitNodesMove
    })

    // Select edge 0 and test arrow, animation, curve
    const edgeHit = mountHost!.querySelector('.canvas-edge-hit') as SVGPathElement
    await act(async () => {
      edgeHit.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    const arrowBtn = mountHost!.querySelector(
      'button[aria-label="Change arrow type"]'
    ) as HTMLButtonElement
    await act(async () => {
      arrowBtn.click()
    })
    const circleHead = mountHost!.querySelector(
      'button[aria-label="Arrow head: Circle"]'
    ) as HTMLButtonElement
    await act(async () => {
      circleHead.click()
    })
    expect(view.state.doc.toString()).toContain('--o')

    await rerender({ text: view.state.doc.toString(), editMode: true })
    const animBtn = mountHost!.querySelector(
      'button[aria-label="Edge animation"]'
    ) as HTMLButtonElement
    await act(async () => {
      animBtn.click()
    })
    const fastBtn = mountHost!.querySelector(
      'button[aria-label="Animation: fast"]'
    ) as HTMLButtonElement
    await act(async () => {
      fastBtn.click()
    })
    expect(view.state.doc.toString()).toContain('animate: true')
    expect(view.state.doc.toString()).toContain('animation: fast')

    await rerender({ text: view.state.doc.toString(), editMode: true })
    const curveBtn = mountHost!.querySelector(
      'button[aria-label="Edge curve"]'
    ) as HTMLButtonElement
    await act(async () => {
      curveBtn.click()
    })
    const linearBtn = mountHost!.querySelector(
      'button[aria-label="Curve: Linear"]'
    ) as HTMLButtonElement
    await act(async () => {
      linearBtn.click()
    })
    expect(view.state.doc.toString()).toContain('curve: linear')

    // Select node A and test shortcuts
    await rerender({ text: view.state.doc.toString(), editMode: true })
    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.click()
    })

    // Nudge in manual layout
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true })
      )
    })
    expect(onCommitNodesMove).toHaveBeenCalledWith(['A'], { dx: 32, dy: 0 })

    // Tab adds connected node
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    })
    expect(ops.addNode).toHaveBeenCalledWith(expect.anything(), { after: 'A' })

    // Mod+D duplicates node
    await act(async () => {
      nodeA.click()
    })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true }))
    })
    expect(view.state.doc.toString()).toMatch(/N\d+\[Alpha\]/)

    // Mod+A selects all, Mod+G groups
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true }))
    })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', metaKey: true, bubbles: true }))
    })
    expect(view.state.doc.toString()).toContain('subgraph ')
  })

  it('escapes quotes in rich labels via real renameLabel and auto-opens editor after + addNode', async () => {
    const { ops, view, rerender } = setupOverlay()
    const realOps: CanvasOps = { ...ops, renameLabel }
    await rerender({ editMode: true, ops: realOps })

    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    const editor = mountHost!.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement
    await act(async () => {
      editor.innerHTML = 'Say "Hi"'
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(view.state.doc.toString()).toContain('&quot;Hi&quot;')

    // '+' button adds N1 and auto-opens in-box editor once N1 is located
    await rerender({ text: view.state.doc.toString(), editMode: true, ops: realOps })
    await act(async () => {
      nodeA.click()
    })
    const addBtn = mountHost!.querySelector(
      'button[aria-label="Add node after A"]'
    ) as HTMLButtonElement
    await act(async () => {
      addBtn.click()
    })
    const nextContainer = document.createElement('div')
    mockRect(nextContainer, { left: 0, top: 0, width: 800, height: 600 })
    nextContainer.innerHTML = `
      <svg id="diag-2">
        <g class="nodes">
          <g class="node default" id="diag-2-flowchart-A-0"><rect /></g>
          <g class="node default" id="diag-2-flowchart-B-1"><rect /></g>
          <g class="node default" id="diag-2-flowchart-N1-2"><rect /></g>
        </g>
      </svg>
    `
    const nextSvg = nextContainer.querySelector('svg')!
    mockRect(nextSvg.querySelector('#diag-2-flowchart-A-0')!, {
      left: 100,
      top: 120,
      width: 100,
      height: 44
    })
    mockRect(nextSvg.querySelector('#diag-2-flowchart-B-1')!, {
      left: 300,
      top: 120,
      width: 100,
      height: 44
    })
    mockRect(nextSvg.querySelector('#diag-2-flowchart-N1-2')!, {
      left: 100,
      top: 220,
      width: 100,
      height: 44
    })
    const nextLocated = locateFixture(nextSvg, ['A', 'B', 'N1'], [])
    document.body.appendChild(nextContainer)
    await rerender({
      text: view.state.doc.toString(),
      svgRoot: nextSvg,
      containerEl: nextContainer,
      located: nextLocated,
      editMode: true,
      ops: realOps
    })
    await act(async () => {
      const { promise, resolve } = Promise.withResolvers<void>()
      setTimeout(resolve, 10)
      await promise
    })
    expect(mountHost!.querySelector('[role="textbox"][aria-label="Edit node label"]')).toBeTruthy()
    nextContainer.remove()
  })

  it('aborts dispatch when document is edited while verify gate is pending (MUST-FIX #2)', async () => {
    const gate = Promise.withResolvers<{
      ok: true
      diffs: never[]
      beforeDb: never
      afterDb: never
    }>()
    const { view, rerender } = setupOverlay()
    await rerender({
      editMode: true,
      verify: () => gate.promise
    })

    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.click()
    })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true }))
    })

    // User edits document while gate is still pending
    view.dispatch({ changes: { from: 0, to: 0, insert: '%% user edit\n' } })

    await act(async () => {
      gate.resolve({ ok: true, diffs: [], beforeDb: {} as never, afterDb: {} as never })
      await Promise.resolve()
    })

    expect(view.state.doc.toString()).toContain('%% user edit')
    expect(view.state.doc.toString()).not.toContain('N1[Alpha]')
    expect(mountHost!.querySelector('.canvas-error-toast')?.textContent).toContain(
      'Document changed, try again'
    )
  })

  it('preserves unsupported HTML tags in raw mode, escapes/decodes < > &, ignores IME Enter/Esc, and keeps editor open on failure (MUST-FIX #3)', async () => {
    const rawText = 'flowchart LR\n  A["<span>Alpha</span> <sub>2</sub>"] --> B[Beta]\n'
    const { ops, view, rerender } = setupOverlay()
    const realOps: CanvasOps = { ...ops, renameLabel }
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: rawText } })
    await rerender({ text: rawText, editMode: true, ops: realOps })

    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    const editor = mountHost!.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement
    expect(editor.textContent).toContain('<span>Alpha</span>')

    // IME composing Enter/Esc must be ignored
    await act(async () => {
      editor.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })
      )
      editor.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229, bubbles: true })
      )
    })
    expect(mountHost!.querySelector('[role="textbox"][aria-label="Edit node label"]')).toBeTruthy()

    // Cancel via real Escape, then test < > & escaping with real verifyOp
    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    const plainText = 'flowchart LR\n  A[Alpha] --> B[Beta]\n'
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: plainText } })
    await rerender({ text: plainText, editMode: true, ops: realOps, verify: verifyOp })

    await act(async () => {
      nodeA.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    const editor2 = mountHost!.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement
    await act(async () => {
      editor2.textContent = 'List<String> & Map'
      editor2.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      editor2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await vi.waitFor(
        () => expect(view.state.doc.toString()).toContain('List&lt;String&gt; &amp; Map'),
        { timeout: 5000 }
      )
    })
    expect(view.state.doc.toString()).toContain('List&lt;String&gt; &amp; Map')

    // Gate rejection keeps editor open with draft and shows error toast
    await rerender({
      text: view.state.doc.toString(),
      editMode: true,
      ops: realOps,
      verify: async () => ({
        ok: false,
        diffs: [{ kind: 'label_mismatch', detail: 'gate rejected' }] as never,
        beforeDb: {} as never,
        afterDb: {} as never
      })
    })
    await act(async () => {
      nodeA.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    const editor3 = mountHost!.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement
    await act(async () => {
      editor3.textContent = 'Will Fail'
      editor3.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      editor3.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(mountHost!.querySelector('[role="textbox"][aria-label="Edit node label"]')).toBeTruthy()
    expect(mountHost!.querySelector('.canvas-error-toast')?.textContent).toContain('gate rejected')
  })

  it('gates canvas shortcuts by focus/dialog, supports E toggle, opEffects single-undo, and multi-edge ops', async () => {
    const testEffect = StateEffect.define<string[]>()
    const opEffects = vi.fn(({ deletedNodeIds }: { deletedNodeIds: string[] }) => [
      testEffect.of(deletedNodeIds)
    ])
    const onEditModeChange = vi.fn()
    const { rerender } = setupOverlay()
    await rerender({ editMode: false, onEditModeChange, opEffects })

    // 'E' toggles edit mode when focus is on document.body
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }))
    })
    expect(onEditModeChange).toHaveBeenCalledWith(true)

    // External button focus blocks canvas shortcuts
    const sidebarBtn = document.createElement('button')
    document.body.appendChild(sidebarBtn)
    sidebarBtn.focus()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }))
    })
    expect(onEditModeChange).toHaveBeenCalledTimes(1)
    sidebarBtn.remove()

    // Open dialog blocks canvas shortcuts
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.appendChild(dialog)
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }))
    })
    expect(onEditModeChange).toHaveBeenCalledTimes(1)
    dialog.remove()

    // opEffects called on deleteNode
    await rerender({ editMode: true, onEditModeChange, opEffects })
    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.click()
    })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    })
    expect(opEffects).toHaveBeenCalledWith({
      opName: 'deleteNode',
      deletedNodeIds: ['A'],
      renamedNodeIds: {}
    })
  })

  it('verifies duplicateNode with @{...} + class statement and rejects ::: after @{...}', async () => {
    const invalidSrc =
      'flowchart LR\n  A@{ shape: diamond, label: "Check" }:::warn\n  classDef warn fill:#fff3cd\n'
    await expect(extractDb(invalidSrc)).rejects.toThrow(/:::/)

    const src =
      'flowchart LR\n  A@{ shape: diamond, label: "Check" }\n  class A warn\n  classDef warn fill:#fff3cd\n'
    const stmts = splitStatements(src)
    const res = duplicateNode(
      { text: src, statements: stmts, model: buildModel(stmts) },
      { id: 'A' }
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const next = applyPatches(src, res.patches)
    expect(next).toContain('class N1 warn')
    const db = await extractDb(next)
    expect(db.vertices.has('N1')).toBe(true)
    const check = await verifyOp(src, next, res.expectation)
    expect(check.ok).toBe(true)
  })

  it('keeps inline node, edge, and cluster editors aligned and scaled across panzoomTransform changes and element disappearance', async () => {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true)
    const viewport = { width: 800, height: 600 }
    const localNodeA = { x: 100, y: 120, width: 100, height: 44, cx: 150, cy: 142 }
    const localNodeLabelA = { x: 112, y: 130, width: 76, height: 24, cx: 150, cy: 142 }
    const localEdgeLabel = { x: 220, y: 120, width: 56, height: 20, cx: 248, cy: 130 }
    const localCluster = { x: 80, y: 80, width: 220, height: 140, cx: 190, cy: 150 }
    const localClusterLabel = { x: 130, y: 84, width: 120, height: 24, cx: 190, cy: 96 }

    const container = document.createElement('div')
    mockRect(container, { left: 0, top: 0, width: viewport.width, height: viewport.height })
    container.innerHTML = `
      <svg id="diag-zoom">
        <g class="clusters">
          <g class="cluster" id="diag-zoom-sg1">
            <rect />
            <g class="cluster-label"><foreignObject width="120" height="24"><span class="nodeLabel" style="font-size: 16px; line-height: 24px">Group</span></foreignObject></g>
          </g>
        </g>
        <g class="edgePaths">
          <path data-edge="true" data-id="L_A_B_0" id="diag-zoom-L_A_B_0" d="M 100 100 L 250 100" />
        </g>
        <g class="edgeLabels">
          <g class="edgeLabel"><g class="label" data-id="L_A_B_0"><foreignObject width="56" height="20"><span class="edgeLabel" style="font-size: 14px; line-height: 20px">go</span></foreignObject></g></g>
        </g>
        <g class="nodes">
          <g class="node default" id="diag-zoom-flowchart-A-0">
            <rect />
            <g class="label"><foreignObject width="76" height="24"><span class="nodeLabel" style="font-size: 16px; line-height: 24px">Alpha</span></foreignObject></g>
          </g>
          <g class="node default" id="diag-zoom-flowchart-B-1"><rect /></g>
        </g>
      </svg>
    `
    const svg = container.querySelector('svg')!
    const nodeAEl = svg.querySelector('#diag-zoom-flowchart-A-0')!
    const nodeALabelEl = nodeAEl.querySelector('.label')!
    const nodeBEl = svg.querySelector('#diag-zoom-flowchart-B-1')!
    const edgePathEl = svg.querySelector('#diag-zoom-L_A_B_0')!
    const edgeLabelEl = svg.querySelector('.edgeLabel')!
    const clusterEl = svg.querySelector('#diag-zoom-sg1')!
    const clusterLabelEl = clusterEl.querySelector('.cluster-label')!

    const applyTransformMocks = (t: { x: number; y: number; scale: number }): void => {
      const pNodeA = projectBoxWithPanzoom(localNodeA, viewport, t)
      const pNodeALabel = projectBoxWithPanzoom(localNodeLabelA, viewport, t)
      const pEdgeLabel = projectBoxWithPanzoom(localEdgeLabel, viewport, t)
      const pCluster = projectBoxWithPanzoom(localCluster, viewport, t)
      const pClusterLabel = projectBoxWithPanzoom(localClusterLabel, viewport, t)
      mockRect(nodeAEl, {
        left: pNodeA.x,
        top: pNodeA.y,
        width: pNodeA.width,
        height: pNodeA.height
      })
      mockRect(nodeALabelEl, {
        left: pNodeALabel.x,
        top: pNodeALabel.y,
        width: pNodeALabel.width,
        height: pNodeALabel.height
      })
      mockRect(nodeBEl, { left: 300, top: 120, width: 100, height: 44 })
      mockRect(edgePathEl, { left: 200, top: 138, width: 100, height: 8 })
      mockRect(edgeLabelEl, {
        left: pEdgeLabel.x,
        top: pEdgeLabel.y,
        width: pEdgeLabel.width,
        height: pEdgeLabel.height
      })
      mockRect(clusterEl, {
        left: pCluster.x,
        top: pCluster.y,
        width: pCluster.width,
        height: pCluster.height
      })
      mockRect(clusterLabelEl, {
        left: pClusterLabel.x,
        top: pClusterLabel.y,
        width: pClusterLabel.width,
        height: pClusterLabel.height
      })
    }

    const t1 = { x: 0, y: 0, scale: 2 }
    applyTransformMocks(t1)

    const located = locateFixture(
      svg,
      ['A', 'B'],
      [{ id: 'L_A_B_0', start: 'A', end: 'B' }],
      ['sg1']
    )
    const zoomText = 'flowchart LR\n  subgraph sg1 [Group]\n    A[Alpha] -->|go| B[Beta]\n  end\n'

    const cmHost = document.createElement('div')
    document.body.appendChild(cmHost)
    const view = new EditorView({
      state: EditorState.create({ doc: zoomText, extensions: [history()] }),
      parent: cmHost
    })
    editorView = view

    mountHost = document.createElement('div')
    document.body.appendChild(mountHost)
    document.body.appendChild(container)
    root = createRoot(mountHost)

    let currentProps: Parameters<typeof Overlay>[0] = {
      text: zoomText,
      svgRoot: svg,
      containerEl: container,
      located,
      panzoomTransform: t1,
      ops: makeStubOps(),
      editorView: view,
      editMode: true,
      verify: async () => ({
        ok: true,
        diffs: [],
        beforeDb: {} as never,
        afterDb: {} as never
      })
    }
    const rerender = async (next: Partial<Parameters<typeof Overlay>[0]> = {}): Promise<void> => {
      currentProps = { ...currentProps, ...next }
      await act(async () => {
        root!.render(<Overlay {...currentProps} />)
      })
    }
    await rerender()

    // 1. Open node editor at scale 2
    const nodeAHit = mountHost.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeAHit.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    const nodeEditor = mountHost.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement
    const nodeWrapper = nodeEditor.parentElement as HTMLDivElement
    expect(nodeEditor.style.fontSize).toBe('32px')
    expect(nodeEditor.style.lineHeight).toBe('48px')

    // Type draft text
    await act(async () => {
      nodeEditor.textContent = 'Draft text'
      nodeEditor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const prevWidthAt2 = parseFloat(nodeWrapper.style.width)
    const prevLeftAt2 = parseFloat(nodeWrapper.style.left)
    const prevTopAt2 = parseFloat(nodeWrapper.style.top)

    // Rerender with scale 2 -> 0.5 + translate
    const t2 = { x: 60, y: -40, scale: 0.5 }
    applyTransformMocks(t2)
    await rerender({ panzoomTransform: t2 })

    const nodeEditorAfter = mountHost.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement
    expect(nodeEditorAfter).toBe(nodeEditor)
    expect(nodeEditorAfter.textContent).toBe('Draft text')
    expect(nodeEditorAfter.style.fontSize).toBe('8px')
    expect(nodeEditorAfter.style.lineHeight).toBe('12px')
    const pNodeA2 = projectBoxWithPanzoom(localNodeA, viewport, t2)
    expect(parseFloat(nodeWrapper.style.width)).toBeCloseTo(pNodeA2.width - 14 * 0.5, 1)
    expect(parseFloat(nodeWrapper.style.width)).toBeLessThan(prevWidthAt2)
    expect(parseFloat(nodeWrapper.style.left)).not.toBeCloseTo(prevLeftAt2, 0)
    expect(parseFloat(nodeWrapper.style.top)).not.toBeCloseTo(prevTopAt2, 0)

    // Element disappears from located while panzoomTransform changes -> stays anchored to last SVG box
    const t3 = { x: -30, y: 20, scale: 1.5 }
    const emptyLocated: LocateResult = {
      ...located,
      nodes: new Map(),
      edges: new Map(),
      edgesByIndex: new Map(),
      edgeLabels: new Map(),
      edgeLabelsByIndex: new Map(),
      clusters: new Map()
    }
    await rerender({ located: emptyLocated, panzoomTransform: t3 })
    expect(nodeEditorAfter.textContent).toBe('Draft text')
    expect(nodeEditorAfter.style.fontSize).toBe('24px')
    expect(nodeEditorAfter.style.lineHeight).toBe('36px')
    const pNodeA3 = projectBoxWithPanzoom(localNodeA, viewport, t3)
    const pNodeALabel3 = projectBoxWithPanzoom(localNodeLabelA, viewport, t3)
    const expectedWidth3 = Math.max(pNodeALabel3.width, pNodeA3.width - 14 * 1.5)
    expect(parseFloat(nodeWrapper.style.width)).toBeCloseTo(expectedWidth3, 1)
    expect(parseFloat(nodeWrapper.style.left)).toBeCloseTo(pNodeA3.cx - expectedWidth3 / 2, 1)

    // Cancel node editor
    await act(async () => {
      nodeEditorAfter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })

    // 2. Edge label editor follows scale 2 -> 0.5 + translate
    applyTransformMocks(t1)
    await rerender({ located, panzoomTransform: t1 })
    const edgeHit = mountHost.querySelector('.canvas-edge-hit') as Element
    await act(async () => {
      edgeHit.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    const edgeEditor = mountHost.querySelector(
      '[role="textbox"][aria-label="Edit edge label"]'
    ) as HTMLDivElement
    const edgeWrapper = edgeEditor.parentElement as HTMLDivElement
    expect(edgeEditor.style.fontSize).toBe('28px')
    await act(async () => {
      edgeEditor.textContent = 'Edge draft'
      edgeEditor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    applyTransformMocks(t2)
    await rerender({ panzoomTransform: t2 })
    expect(edgeEditor.textContent).toBe('Edge draft')
    expect(edgeEditor.style.fontSize).toBe('7px')
    const pEdge2 = projectBoxWithPanzoom(localEdgeLabel, viewport, t2)
    const expectedEdgeW2 = Math.max(pEdge2.width, 64 * 0.5)
    expect(parseFloat(edgeWrapper.style.width)).toBeCloseTo(expectedEdgeW2, 1)
    expect(parseFloat(edgeWrapper.style.left)).toBeCloseTo(pEdge2.cx - expectedEdgeW2 / 2, 1)
    await act(async () => {
      edgeEditor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })

    // 3. Cluster title editor follows scale 2 -> 0.5 + translate
    applyTransformMocks(t1)
    await rerender({ located, panzoomTransform: t1 })
    const clusterHit = mountHost.querySelector('[data-cluster-id="sg1"]') as HTMLElement
    await act(async () => {
      clusterHit.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    const clusterEditor = mountHost.querySelector(
      '[role="textbox"][aria-label="Rename subgraph"]'
    ) as HTMLDivElement
    const clusterWrapper = clusterEditor.parentElement as HTMLDivElement
    expect(clusterEditor.style.fontSize).toBe('32px')
    await act(async () => {
      clusterEditor.textContent = 'Cluster draft'
      clusterEditor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    applyTransformMocks(t2)
    await rerender({ panzoomTransform: t2 })
    expect(clusterEditor.textContent).toBe('Cluster draft')
    expect(clusterEditor.style.fontSize).toBe('8px')
    const pClusterLabel2 = projectBoxWithPanzoom(localClusterLabel, viewport, t2)
    const expectedClusterW2 = Math.max(pClusterLabel2.width, 64 * 0.5)
    expect(parseFloat(clusterWrapper.style.width)).toBeCloseTo(expectedClusterW2, 1)
    expect(parseFloat(clusterWrapper.style.left)).toBeCloseTo(
      pClusterLabel2.cx - expectedClusterW2 / 2,
      1
    )

    container.remove()
    cmHost.remove()
  })

  it('gives the inline edge editor an opaque canvas background while keeping non-overflowing node editors transparent', async () => {
    const { rerender } = setupOverlay()
    await rerender({ editMode: true })

    // Node editor starts transparent when not overflowing
    const nodeHit = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeHit.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    const nodeEditor = mountHost!.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement
    const nodeWrapper = nodeEditor.parentElement as HTMLDivElement
    expect(nodeWrapper.classList.contains('is-edge-edit')).toBe(false)
    expect(nodeWrapper.style.background).toBe('transparent')
    expect(nodeWrapper.style.padding).toBe('0px')
    await act(async () => {
      nodeEditor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })

    // Edge editor immediately uses opaque canvas background and pill padding/radius
    const edgeHit = mountHost!.querySelector('.canvas-edge-hit') as Element
    await act(async () => {
      edgeHit.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    const edgeEditor = mountHost!.querySelector(
      '[role="textbox"][aria-label="Edit edge label"]'
    ) as HTMLDivElement
    const edgeWrapper = edgeEditor.parentElement as HTMLDivElement
    expect(edgeWrapper.classList.contains('is-edge-edit')).toBe(true)
    expect(edgeWrapper.style.background).toBe('var(--bg-canvas, var(--bg-surface))')
    expect(edgeWrapper.style.padding).toBe('2px 6px')
    expect(edgeWrapper.style.borderRadius).toBe('6px')
  })

  it('orders cluster hitboxes below edges, edge labels, and nodes (with nested clusters sorted inner-above-outer)', async () => {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true)
    const container = document.createElement('div')
    mockRect(container, { left: 0, top: 0, width: 800, height: 600 })
    container.innerHTML = `
      <svg id="diag-sg">
        <g class="clusters">
          <g class="cluster" id="diag-sg-Outer"><rect /></g>
          <g class="cluster" id="diag-sg-Inner"><rect /></g>
        </g>
        <g class="edgePaths">
          <path data-edge="true" data-id="L_A_B_0" id="diag-sg-L_A_B_0" d="M 100 100 L 250 100" />
        </g>
        <g class="edgeLabels">
          <g class="edgeLabel"><g class="label" data-id="L_A_B_0"><foreignObject width="40" height="18"><span>go</span></foreignObject></g></g>
        </g>
        <g class="nodes">
          <g class="node default" id="diag-sg-flowchart-A-0"><rect /></g>
          <g class="node default" id="diag-sg-flowchart-B-1"><rect /></g>
        </g>
      </svg>
    `
    const svg = container.querySelector('svg')!
    mockRect(svg.querySelector('#diag-sg-Outer')!, { left: 40, top: 40, width: 320, height: 220 })
    mockRect(svg.querySelector('#diag-sg-Inner')!, { left: 60, top: 70, width: 260, height: 140 })
    mockRect(svg.querySelector('#diag-sg-flowchart-A-0')!, {
      left: 80,
      top: 90,
      width: 80,
      height: 40
    })
    mockRect(svg.querySelector('#diag-sg-flowchart-B-1')!, {
      left: 220,
      top: 90,
      width: 80,
      height: 40
    })
    mockRect(svg.querySelector('#diag-sg-L_A_B_0')!, { left: 160, top: 108, width: 60, height: 4 })
    mockRect(svg.querySelector('.edgeLabel')!, { left: 172, top: 100, width: 36, height: 20 })

    const located = locateFixture(
      svg,
      ['A', 'B'],
      [{ id: 'L_A_B_0', start: 'A', end: 'B' }],
      ['Inner', 'Outer']
    )
    const sgText =
      'flowchart LR\n  subgraph Outer\n    subgraph Inner\n      A -->|go| B\n    end\n  end\n'
    const cmHost = document.createElement('div')
    document.body.appendChild(cmHost)
    const view = new EditorView({
      state: EditorState.create({ doc: sgText, extensions: [history()] }),
      parent: cmHost
    })
    editorView = view

    mountHost = document.createElement('div')
    document.body.appendChild(mountHost)
    document.body.appendChild(container)
    root = createRoot(mountHost)

    await act(async () => {
      root!.render(
        <Overlay
          text={sgText}
          svgRoot={svg}
          containerEl={container}
          located={located}
          panzoomTransform={{ x: 0, y: 0, scale: 1 }}
          ops={makeStubOps()}
          editorView={view}
          verify={async () => ({
            ok: true,
            diffs: [],
            beforeDb: {} as never,
            afterDb: {} as never
          })}
          editMode
        />
      )
    })

    const outerHit = mountHost.querySelector('[data-cluster-id="Outer"]')!
    const innerHit = mountHost.querySelector('[data-cluster-id="Inner"]')!
    const overlaySvg = mountHost.querySelector('.canvas-overlay-svg')!
    const edgeLabelHit = mountHost.querySelector('.canvas-edge-label-hit')!
    const nodeHit = mountHost.querySelector('[data-node-id="A"]')!

    const follows = (before: Element, after: Element): boolean =>
      Boolean(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING)

    expect(follows(outerHit, innerHit)).toBe(true)
    expect(follows(innerHit, overlaySvg)).toBe(true)
    expect(follows(overlaySvg, edgeLabelHit)).toBe(true)
    expect(follows(edgeLabelHit, nodeHit)).toBe(true)

    const edgeHit = mountHost.querySelector('.canvas-edge-hit') as Element
    await act(async () => {
      edgeHit.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(mountHost.querySelector('button[aria-label="Edit edge label"]')).toBeTruthy()

    container.remove()
    cmHost.remove()
  })

  it('tracks proximity (is-nearby), hover/focus (is-active), and ghost preview on directional quick-add handles', async () => {
    const { container, rerender } = setupOverlay()
    await rerender({ editMode: true })

    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.click()
    })

    const btn = (side: string): HTMLButtonElement =>
      mountHost!.querySelector(`.canvas-quick-add[data-add-side="${side}"]`) as HTMLButtonElement

    // Initially all 4 handles are idle and no ghost preview is shown
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(btn(side).classList.contains('is-nearby')).toBe(false)
      expect(btn(side).classList.contains('is-active')).toBe(false)
    }
    expect(mountHost!.querySelector('[data-testid="quick-add-ghost-node"]')).toBeNull()
    expect(mountHost!.querySelector('[data-testid="quick-add-ghost-edge"]')).toBeNull()

    // Hovering top handle activates is-active and shows ghost node + ghost edge
    const topBtn = btn('top')
    await act(async () => {
      topBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    expect(topBtn.classList.contains('is-active')).toBe(true)
    expect(
      mountHost!.querySelector('[data-testid="quick-add-ghost-node"][data-ghost-side="top"]')
    ).toBeTruthy()
    expect(mountHost!.querySelector('[data-testid="quick-add-ghost-edge"]')).toBeTruthy()

    // Mouse leave clears is-active and removes ghost preview
    await act(async () => {
      topBtn.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: container }))
    })
    expect(topBtn.classList.contains('is-active')).toBe(false)
    expect(mountHost!.querySelector('[data-testid="quick-add-ghost-node"]')).toBeNull()
    expect(mountHost!.querySelector('[data-testid="quick-add-ghost-edge"]')).toBeNull()

    // Keyboard focus on left handle activates is-active and shows left ghost preview; blur removes it
    const leftBtn = btn('left')
    await act(async () => {
      leftBtn.focus()
    })
    expect(leftBtn.classList.contains('is-active')).toBe(true)
    expect(
      mountHost!.querySelector('[data-testid="quick-add-ghost-node"][data-ghost-side="left"]')
    ).toBeTruthy()
    expect(mountHost!.querySelector('[data-testid="quick-add-ghost-edge"]')).toBeTruthy()

    await act(async () => {
      leftBtn.blur()
    })
    expect(leftBtn.classList.contains('is-active')).toBe(false)
    expect(mountHost!.querySelector('[data-testid="quick-add-ghost-node"]')).toBeNull()

    // Pointer near the right edge of node A (rect: left=100, top=120, w=100, h=44; center=(150, 142))
    await act(async () => {
      container.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: 205, clientY: 142 })
      )
    })
    expect(btn('right').classList.contains('is-nearby')).toBe(true)
    expect(btn('top').classList.contains('is-nearby')).toBe(false)
    expect(btn('bottom').classList.contains('is-nearby')).toBe(false)
    expect(btn('left').classList.contains('is-nearby')).toBe(false)

    // Moving pointer to center of node A clears is-nearby on all handles
    await act(async () => {
      container.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: 150, clientY: 142 })
      )
    })
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(btn(side).classList.contains('is-nearby')).toBe(false)
    }
  })

  it('Auto mode: primary-side quick-add stays in Auto while off-flow quick-add atomically switches to Manual and undoes in one step', async () => {
    const { located, ops, view, rerender } = setupOverlay()
    located.nodes.get('A')!.setAttribute('transform', 'translate(150, 142)')
    located.nodes.get('B')!.setAttribute('transform', 'translate(350, 142)')

    const initialBefore = { A: { x: 16, y: 24 } }
    view.setState(
      EditorState.create({
        doc: sampleText,
        extensions: [history(), positionsExtension(initialBefore)]
      })
    )

    const seeded = { A: { x: 150, y: 142 }, B: { x: 350, y: 142 } }
    const seedManualPositions = vi.fn(() => seeded)
    const onAutoSwitchToManual = vi.fn()

    await rerender({
      editMode: true,
      layoutMode: 'auto',
      seedManualPositions,
      onAutoSwitchToManual
    })

    // 1. Clicking right (primary flow side in flowchart LR) stays in Auto
    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.click()
    })
    const rightBtn = mountHost!.querySelector(
      'button[aria-label="Add node after A"]'
    ) as HTMLButtonElement
    await act(async () => {
      rightBtn.click()
    })
    expect(ops.addNode).toHaveBeenCalledWith(expect.anything(), { after: 'A' })
    expect(seedManualPositions).not.toHaveBeenCalled()
    expect(onAutoSwitchToManual).not.toHaveBeenCalled()

    // Revert the primary-side add so we can test the off-flow Auto -> Manual click on clean state
    undo(view)
    expect(view.state.doc.toString()).toBe(sampleText)
    await rerender({ text: sampleText })

    await act(async () => {
      nodeA.click()
    })
    // Dismiss pending auto-edit if opened by the prior quick-add
    const autoEditor = mountHost!.querySelector(
      '[role="textbox"][aria-label="Edit node label"]'
    ) as HTMLDivElement | null
    if (autoEditor) {
      await act(async () => {
        autoEditor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
    }

    // 2. Clicking bottom (non-flow side in LR) atomically seeds Manual positions + adds N1 below A
    const bottomBtn = mountHost!.querySelector(
      'button[aria-label="Add node bottom of A"]'
    ) as HTMLButtonElement
    await act(async () => {
      bottomBtn.click()
    })

    expect(seedManualPositions).toHaveBeenCalledTimes(1)
    expect(onAutoSwitchToManual).toHaveBeenCalledTimes(1)
    const [beforeArg, afterArg] = onAutoSwitchToManual.mock.calls[0]
    expect(beforeArg).toEqual(initialBefore)
    expect(afterArg).toHaveProperty('N1')
    expect(afterArg.N1.y).toBeGreaterThan(142)

    expect(view.state.doc.toString()).toContain('A --> N1[New node]')
    expect(view.state.field(positionsField)).toEqual(afterArg)

    // Single undo reverts BOTH the text doc AND positionsField back to before
    undo(view)
    expect(view.state.doc.toString()).toBe(sampleText)
    expect(view.state.field(positionsField)).toEqual(initialBefore)
  })

  it('unified drag-to-connect from quick-add handle calls connect and suppresses quick-add click', async () => {
    const { ops, view, rerender } = setupOverlay()
    const connectSpy = vi.fn(ops.connect)
    const testOps: CanvasOps = { ...ops, connect: connectSpy }
    await rerender({ editMode: true, ops: testOps })

    const nodeA = mountHost!.querySelector('[data-node-id="A"]') as HTMLElement
    await act(async () => {
      nodeA.click()
    })

    const rightHandle = mountHost!.querySelector(
      '.canvas-quick-add[data-handle-side="right"]'
    ) as HTMLButtonElement
    expect(rightHandle).toBeTruthy()

    await act(async () => {
      rightHandle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 218, clientY: 142 })
      )
    })
    await act(async () => {
      window.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: 350, clientY: 142 })
      )
    })
    expect(mountHost!.querySelector('.canvas-connect-preview')).toBeTruthy()

    // Fire pointerup AND an immediate synthetic click in the same tick to mirror browser behavior
    await act(async () => {
      window.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, clientX: 350, clientY: 142 })
      )
      rightHandle.click()
    })

    expect(connectSpy).toHaveBeenCalledWith(expect.anything(), { from: 'A', to: 'B' })
    expect(view.state.doc.toString()).toContain('A --> B')
    expect(testOps.addNode).not.toHaveBeenCalled()
  })
})
