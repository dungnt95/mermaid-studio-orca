// @vitest-environment jsdom
import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseArchitecture } from '../../../../core/architecture'
import { ArchitectureOverlay } from './ArchitectureOverlay'
import { ArchitectureToolbar } from './ArchitectureToolbar'
import { locateArchitecture } from './locate'

const text =
  'architecture-beta\ngroup G(cloud)[Group]\nservice A(server)[Alpha] in G\nservice S2(database)[Beta]\nA:R --> L:S2\n'
let root: Root | undefined
let host: HTMLDivElement | undefined
function rect(el: Element, left: number, top: number, width: number, height: number): void {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({})
  })
}
afterEach(() => {
  if (root) act(() => root?.unmount())
  host?.remove()
  root = undefined
  host = undefined
  vi.restoreAllMocks()
})

describe('architecture canvas', () => {
  it('only offers valid parent groups and permits clearing invalid edge markers', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    const model = parseArchitecture(
      'architecture-beta\ngroup G1(cloud)[First]\ngroup G2(cloud)[Second]\nservice A(server)[A] in G1\nservice S2(server)[B] in G1\nA:R --> L:S2\n'
    )
    const groups = [...model.items.values()].filter((item) => item.kind === 'group')
    const callbacks = {
      onIcon: vi.fn(),
      onMove: vi.fn(),
      onRename: vi.fn(),
      onSwitchKind: vi.fn(),
      onDuplicate: vi.fn(),
      onAddInside: vi.fn(),
      onUngroup: vi.fn(),
      onDelete: vi.fn(),
      onArrow: vi.fn(),
      onSides: vi.fn(),
      onGroups: vi.fn()
    }
    await act(async () =>
      root!.render(
        <ArchitectureToolbar {...callbacks} groups={groups} item={model.items.get('G1')} />
      )
    )
    expect([...host!.querySelectorAll('option')].map((option) => option.value)).toEqual([''])
    await act(async () =>
      root!.render(
        <ArchitectureToolbar {...callbacks} groups={groups} item={model.items.get('G2')} />
      )
    )
    expect([...host!.querySelectorAll('option')].map((option) => option.value)).toEqual(['', 'G1'])
    await act(async () =>
      root!.render(
        <ArchitectureToolbar
          {...callbacks}
          groups={groups}
          edge={{ ...model.edges[0], fromGroup: true }}
          fromParent="G1"
          toParent="G1"
        />
      )
    )
    expect(host!.querySelector<HTMLInputElement>('[aria-label="From group"]')!.disabled).toBe(false)
    expect(host!.querySelector<HTMLInputElement>('[aria-label="To group"]')!.disabled).toBe(true)
  })
  it('locates repeated edges by their distinct AST ids', () => {
    const source = `${text}A:T -- B:S2\n`
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.innerHTML = '<path data-ast="edge:A-&gt;S2"></path><path data-ast="edge:A-&gt;S2@2"></path>'
    const result = locateArchitecture(svg, parseArchitecture(source))
    expect(result.edges.get(0)?.getAttribute('data-ast')).toBe('edge:A->S2')
    expect(result.edges.get(1)?.getAttribute('data-ast')).toBe('edge:A->S2@2')
  })
  it('locates v13 groups, services and edge AST ids', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.innerHTML =
      '<g data-ast="group:G"></g><g data-ast="service:A"></g><g data-ast="service:S2"></g><path data-ast="edge:A-&gt;S2"></path>'
    const result = locateArchitecture(svg, parseArchitecture(text))
    expect([...result.items.keys()]).toEqual(['G', 'A', 'S2'])
    expect(result.edges.get(0)?.getAttribute('data-ast')).toBe('edge:A->S2')
  })
  it('quick-adds a connected service in one undo transaction', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const source = 'architecture-beta\nservice A(server)[Alpha]\n'
    host = document.createElement('div')
    document.body.append(host)
    const container = document.createElement('div')
    container.innerHTML = '<svg><g data-ast="service:A"></g></svg>'
    document.body.append(container)
    rect(container, 0, 0, 800, 600)
    const svg = container.querySelector('svg')!
    rect(svg.querySelector('[data-ast="service:A"]')!, 100, 100, 80, 60)
    const view = new EditorView({
      state: EditorState.create({ doc: source, extensions: [history()] })
    })
    root = createRoot(host)
    await act(async () =>
      root!.render(
        <ArchitectureOverlay
          text={source}
          svgRoot={svg}
          containerEl={container}
          panzoomTransform={{ x: 0, y: 0, scale: 1 }}
          editorView={view}
          editMode
          onEditModeChange={() => {}}
          readOnlyReason={null}
          spacePanning={false}
        />
      )
    )
    await act(async () =>
      host!
        .querySelector('[data-architecture-id="A"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    )
    const handle = host.querySelector('[aria-label="Connect A R"]')!
    await act(async () =>
      handle.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 198, clientY: 130 })
      )
    )
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, clientX: 198, clientY: 130 })
      )
      await vi.waitFor(() => expect(view.state.doc.toString()).toContain('A:R --> L:S1'), {
        timeout: 5000
      })
    })
    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe(source)
    view.destroy()
    container.remove()
  })
  it('keeps item focus after revealing code and supports keyboard quick-add', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const source = 'architecture-beta\nservice A(server)[Alpha]\n'
    host = document.createElement('div')
    document.body.append(host)
    const container = document.createElement('div')
    container.innerHTML = '<svg><g data-ast="service:A"></g></svg>'
    document.body.append(container)
    rect(container, 0, 0, 800, 600)
    const svg = container.querySelector('svg')!
    rect(svg.querySelector('[data-ast="service:A"]')!, 100, 100, 80, 60)
    const view = new EditorView({ state: EditorState.create({ doc: source }) })
    document.body.append(view.dom)
    root = createRoot(host)
    await act(async () =>
      root!.render(
        <ArchitectureOverlay
          text={source}
          svgRoot={svg}
          containerEl={container}
          panzoomTransform={{ x: 0, y: 0, scale: 1 }}
          editorView={view}
          editMode
          onEditModeChange={() => {}}
          readOnlyReason={null}
          spacePanning={false}
          onRevealInCode={() => view.focus()}
        />
      )
    )
    const item = host.querySelector<HTMLElement>('[data-architecture-id="A"]')!
    await act(async () => item.click())
    expect(document.activeElement).toBe(item)
    const handle = host.querySelector<HTMLButtonElement>('[aria-label="Connect A T"]')!
    await act(async () => {
      handle.click()
      await vi.waitFor(() => expect(view.state.doc.toString()).toContain('A:T --> B:S1'), {
        timeout: 5000
      })
    })
    view.destroy()
    container.remove()
  })
  it('selects a service from the code cursor and shows four ports with a ghost preview', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.append(host)
    const container = document.createElement('div')
    container.innerHTML =
      '<svg><g data-ast="group:G"></g><g data-ast="service:A"></g><g data-ast="service:S2"></g></svg>'
    document.body.append(container)
    rect(container, 0, 0, 800, 600)
    const svg = container.querySelector('svg')!
    rect(svg.querySelector('[data-ast="group:G"]')!, 50, 40, 300, 200)
    rect(svg.querySelector('[data-ast="service:A"]')!, 100, 100, 80, 60)
    rect(svg.querySelector('[data-ast="service:S2"]')!, 400, 100, 80, 60)
    root = createRoot(host)
    await act(async () =>
      root!.render(
        <ArchitectureOverlay
          text={text}
          svgRoot={svg}
          containerEl={container}
          panzoomTransform={{ x: 0, y: 0, scale: 1 }}
          editorView={null}
          editMode
          onEditModeChange={() => {}}
          readOnlyReason={null}
          spacePanning={false}
          cursorOffset={text.indexOf('service A')}
        />
      )
    )
    expect(host.querySelector('[data-architecture-id="A"]')?.getAttribute('aria-pressed')).toBe(
      'true'
    )
    expect(host.querySelectorAll('[aria-label^="Connect A "]')).toHaveLength(4)
    const handle = host.querySelector('[aria-label="Connect A R"]')!
    await act(async () => handle.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })))
    expect(host.querySelector('[data-testid="architecture-ghost"]')).not.toBeNull()
    container.remove()
  })
  it('adds a service from the palette on an empty architecture-beta diagram', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const source = 'architecture-beta\n'
    host = document.createElement('div')
    document.body.append(host)
    const container = document.createElement('div')
    container.innerHTML = '<svg></svg>'
    document.body.append(container)
    rect(container, 0, 0, 800, 600)
    const svg = container.querySelector('svg')!
    const view = new EditorView({ state: EditorState.create({ doc: source }) })
    root = createRoot(host)
    await act(async () =>
      root!.render(
        <ArchitectureOverlay
          text={source}
          svgRoot={svg}
          containerEl={container}
          panzoomTransform={{ x: 0, y: 0, scale: 1 }}
          editorView={view}
          editMode
          onEditModeChange={() => {}}
          readOnlyReason={null}
          spacePanning={false}
        />
      )
    )
    const palette = host.querySelector('.architecture-palette')
    expect(palette).not.toBeNull()
    const addServiceBtn = palette!.querySelector<HTMLButtonElement>('[aria-label="Add service"]')!
    expect(addServiceBtn.querySelector('svg')).not.toBeNull()
    await act(async () => {
      addServiceBtn.click()
      await vi.waitFor(() => expect(view.state.doc.toString()).toContain('service S1'), {
        timeout: 5000
      })
    })
    view.destroy()
    container.remove()
  })
  it('clears selection and commits/blurs inline edit when clicking empty canvas', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const source = 'architecture-beta\nservice A(server)[Alpha]\n'
    host = document.createElement('div')
    document.body.append(host)
    const container = document.createElement('div')
    container.innerHTML = '<svg><g data-ast="service:A"></g></svg>'
    document.body.append(container)
    rect(container, 0, 0, 800, 600)
    const svg = container.querySelector('svg')!
    rect(svg.querySelector('[data-ast="service:A"]')!, 100, 100, 80, 60)
    const view = new EditorView({ state: EditorState.create({ doc: source }) })
    root = createRoot(host)
    await act(async () =>
      root!.render(
        <ArchitectureOverlay
          text={source}
          svgRoot={svg}
          containerEl={container}
          panzoomTransform={{ x: 0, y: 0, scale: 1 }}
          editorView={view}
          editMode
          onEditModeChange={() => {}}
          readOnlyReason={null}
          spacePanning={false}
        />
      )
    )
    const item = host.querySelector<HTMLElement>('[data-architecture-id="A"]')!
    await act(async () => item.click())
    expect(host.querySelector('[role="toolbar"]')).not.toBeNull()

    // Click empty canvas clears selection and hides toolbar.
    await act(async () => {
      container.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 })
      )
      container.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 }))
    })
    expect(host.querySelector('[role="toolbar"]')).toBeNull()

    // Double-click opens inline edit; outside pointerdown (even with preventDefault) commits, blurs, and deselects.
    await act(async () => item.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    const input = host.querySelector<HTMLInputElement>('.architecture-inline')!
    expect(input).not.toBeNull()
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, 'Renamed')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      container.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })
      )
      await vi.waitFor(() => expect(view.state.doc.toString()).toContain('[Renamed]'), {
        timeout: 5000
      })
    })
    expect(host.querySelector('.architecture-inline')).toBeNull()
    expect(host.querySelector('[role="toolbar"]')).toBeNull()
    view.destroy()
    container.remove()
  })
  it('switches a service to a junction and back from the toolbar without losing edges', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const source =
      'architecture-beta\nservice A(server)[Alpha]\nservice S2(database)[Beta]\nA:R --> L:S2\n'
    host = document.createElement('div')
    document.body.append(host)
    const container = document.createElement('div')
    container.innerHTML =
      '<svg><g data-ast="service:A"></g><g data-ast="service:S2"></g><path data-ast="edge:A-&gt;S2"></path></svg>'
    document.body.append(container)
    rect(container, 0, 0, 800, 600)
    const svg = container.querySelector('svg')!
    rect(svg.querySelector('[data-ast="service:A"]')!, 100, 100, 80, 60)
    rect(svg.querySelector('[data-ast="service:S2"]')!, 300, 100, 80, 60)
    const view = new EditorView({ state: EditorState.create({ doc: source }) })
    root = createRoot(host)
    await act(async () =>
      root!.render(
        <ArchitectureOverlay
          text={source}
          svgRoot={svg}
          containerEl={container}
          panzoomTransform={{ x: 0, y: 0, scale: 1 }}
          editorView={view}
          editMode
          onEditModeChange={() => {}}
          readOnlyReason={null}
          spacePanning={false}
        />
      )
    )
    await act(async () => host!.querySelector<HTMLElement>('[data-architecture-id="A"]')!.click())
    const toJunctionBtn = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'To junction'
    )!
    expect(toJunctionBtn).toBeDefined()
    await act(async () => {
      toJunctionBtn.click()
      await vi.waitFor(() => expect(view.state.doc.toString()).toContain('junction A\n'), {
        timeout: 5000
      })
    })
    expect(view.state.doc.toString()).toContain('A:R --> L:S2')
    view.destroy()
    container.remove()
  })
})
