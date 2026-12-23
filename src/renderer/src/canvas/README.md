# Interactive Canvas Overlay (`src/renderer/src/canvas/`)

Canvas overlays sit above the Mermaid 13.0.0 SVG in `PreviewPane`. Visual edits use verified patches and share CodeMirror's undo history with typing. `diagramEditors.tsx` registers the editors for sequence, state, mindmap and architecture diagrams, plus the read-only JSON/YAML visualizer.

## Modules

- **`adapter.ts`** — Production SVG DOM adapter:
  - `locate(svgRoot, db)`: maps `data-id` and `data-ast` groups to source nodes, edge paths, edge labels and clusters outside `<defs>`.
  - `bbox(el, container)`: Returns `{ x, y, width, height, cx, cy }` in `container` (`.preview-viewport`) coordinates. Because `@panzoom/panzoom` transforms `.preview-stage` inside `.preview-viewport`, `getBoundingClientRect()` already reflects the active panzoom transform.
  - `projectBoxWithPanzoom(localBox, viewportSize, transform)`: Pure helper for projecting stage-local boxes under `scale(s) translate(x, y)`.
  - `computeAnchorPanDelta(beforeCenter, afterCenter, scale)`: Computes `(dx, dy)` to pass to `panzoom.pan(pan.x + dx, pan.y + dy)` so an anchored node stays at the same screen center after an op re-render.
  - `edgeMidpoint(pathEl, container)` & `sampleEdgePathPoints(pathEl, container, steps)`: Geometry helpers using `SVGGeometryElement.getPointAtLength` + `getScreenCTM()`.

- **`opRunner.ts`** — Pure op execution + CodeMirror transaction dispatch:
  - `buildOpContext(text)`: Splits statements and builds `FlowModel`.
  - `runOp(text, opFn, args, options?)`: Builds `OpContext`, runs `opFn`, applies patches to an in-memory copy, and validates against `verifyOp(before, after, expectation)`. Returns `{ ok: true, patches, nextText, selection }` or `{ ok: false, error }`.
  - `dispatchPatches(view, patches)`: Dispatches non-overlapping `Patch[]` as ONE CodeMirror transaction annotated with `Transaction.userEvent.of('canvas.op')`, sharing undo/redo history with typing.

- **`selection.ts`** — Bidirectional CodeMirror ↔ Canvas selection sync:
  - `selectionToRanges(model, sel, options?)`: Maps selected node IDs and edge indices to `{ from, to, kind }` source ranges.
  - `rangeToSelection(model, posOrRange, statements?)`: Maps a CodeMirror cursor offset or selection range back to `{ nodes, edges }`.
  - `canvasHighlightExtension()` & `dispatchCanvasHighlight(view, ranges)`: CodeMirror 6 `StateField` + `Decoration.mark` helper for highlighting canvas-selected source ranges without adding undo entries.

- **`shapes.tsx`** — edge kind icons (`EdgeKindIcon` for all 10 `EdgeKind` values), `parseClassDefColors`, and model-to-op enum mappers.

- **`quickAdd.ts`** — Pure geometry and state helpers for the 4-directional quick-add handles (`quickAddHandleCoords`, `detectNearbyQuickAddSide`, `computeQuickAddSvgTarget`, `buildQuickAddGhostGeometry`, `fallbackGhostBox`).

- **`Overlay.tsx` + `canvas.css`** — React overlay component mounted inside `.preview-viewport`:
  - Edit-mode toggle (`off` = read-only; `on` = dot-grid + interactive layer), plus `readOnlyReason` gate lock.
  - Hover outlines, click select, `Shift+Click` multi-select, empty-click / `Esc` deselect, `Backspace`/`Delete` delete.
  - `Enter` / double-click inline label editor (`renameLabel` / `setEdgeLabel`, `Esc` cancels).
  - Unified 4-directional quick-add & connect handles (`quickAdd.ts`) on the single selected node: all 4 sides (`top`, `right`, `bottom`, `left`) appear in both Auto and Manual modes with 3 progressive states (idle dot → outlined directional arrow on proximity (`is-nearby`) → solid directional arrow on hover/focus (`is-active`) with a dashed ghost node + arrow preview). Clicking adds a connected node along that side: in Auto mode, clicking the primary flow-out side (TD/TB bottom, BT top, LR right, RL left; innermost subgraph `direction` wins) stays in Auto, while clicking any off-flow side atomically switches to Manual seeded from current rendered positions in ONE undoable transaction (`Cmd+Z` removes the node and returns to Auto). Dragging `>= 5px` from any handle transitions into live drag-to-connect (`connect`) without triggering quick-add. The floating toolbar offsets itself from the top handle when placed above the node.
  - Manual + layout engine picker: picking Layered/Balanced stays in Manual and re-positions every node from that engine's auto layout (`engineLayout.ts`: detached render, node centres, grid-snapped) in ONE transaction (positions effect + any `config.layout` frontmatter rewrite) = one Cmd+Z. Undo restores positions; the engine label keeps the last applied engine.
  - `ShapeSidebar.tsx` (Figma node 4:22: Rectangle, Rounded, Diamond, Circle, More shapes | Text Block | Add subgraph; single-colour `toolbar-icons/*.svg` painted as CSS masks so they follow the theme): left floating add toolbar (Edit mode only) from `shapeCatalog`; click adds a node (Manual: at viewport center), drag-and-drop onto the canvas adds it at the drop point in Manual layout.
  - Marquee + group move (`groupMove.ts`): pointer-down on EMPTY canvas draws a marquee (nodes: intersect; subgraphs: fully inside; Shift/Cmd/Ctrl adds; Space+drag and wheel still pan). A multi-selection shows an outline per item plus ONE bounding box with 4 corner handles. Dragging any selected node moves the whole selection live (snapped by the dragged node's offset; Alt = free) and commits through `onCommitNodesMove(ids, {dx, dy})` as ONE undo step. In Manual, dragging a subgraph's title/border (or a selected subgraph) moves all nested members; the cluster re-fits on drop. In Auto, dragging a multi-selection first switches to Manual seeded from the rendered positions (Cmd+Z undoes the move, a second Cmd+Z returns to Auto with the previously stored positions intact). Arrows nudge the selection by the grid (8; Shift = 32) in Manual; Cmd/Ctrl+A selects all nodes; Esc clears.
  - The rendered SVG and its ancestors are `overflow: visible` so Manual drags are never clipped.
  - Node resize (`resizeMath.ts`): drag a corner or edge, Shift to preserve aspect, Alt to resize from the centre. One undo step covers the resize and any switch to Manual. `studioFixed` applies stored `w`/`h` to layout boxes; `resizeLabels` shrinks outlines and wraps plain SVG text, requesting another layout if needed. Reset size removes only the dimensions from the `%% studio-layout` comment.
  - Floating macOS-style contextual toolbar (node: shape menu (`shapeCatalog.ts`, Figma icons), fill/border/text-color swatch menus, delete; edge: kind picker, label edit, delete).
  - Viewport anchoring across re-renders via `onPanBy`.
  - `Alt+↑` / `Alt+↓` hooks into optional `ops.moveStatement` (button remains disabled/hidden until `moveStatement` is added to `src/core/ops`).

## Integration API

### 1. In `EditorPane.tsx`

- Add `canvasHighlightExtension()` to `EditorState.create({ extensions: [...] })`.
- Expose `getView(): EditorView | null` and `highlightRanges(ranges: readonly { from: number; to: number }[]): void` (calling `dispatchCanvasHighlight`) on `EditorPaneHandle`.
- In `EditorPane`'s `updateListener`, report cursor offset (`pos`) so `PluginApp` can sync editor cursor → canvas selection via `rangeToSelection(model, pos, statements)` (suppressing feedback loops while dispatching `canvas.op` transactions via `update.transactions.some(tr => tr.isUserEvent('canvas.op'))`).

### 2. In `PreviewPane.tsx`

- `renderMermaid` serializes draws to isolate manual positions. After mounting the SVG, bind interactions. For flowcharts run `locate(svgEl, await extractDb(text))`; all gates use `prepareMermaid` as the parser boundary.
- For JSON and YAML, only the renderer and parser see the synthetic header. Resolve selections against the original source, never the interaction plugin's folded copy. For architecture, map ports and labels using `data-ast` and validate proposed edits with `runArchOp`.
- Track current panzoom `{ x, y, scale }` in state (`panzoomTransform`) from `panzoomchange` / `panzoompan` events.
- Pass `onPanBy={(dx, dy) => { const p = pzRef.current?.getPan(); if (p) pzRef.current?.pan(p.x + dx, p.y + dy, { animate: false }) }}`.
- Render `<Overlay ... />` as a child of `.preview-viewport` (sibling of `.preview-stage`), passing `viewportRef.current` as `containerEl` and `spacePressed` as `spacePanning`.

### 3. In `PluginApp.tsx`

- Standalone files keep their original line endings in the host. CodeMirror, diagram parsers and overlays share one LF-normalized source. Markdown offsets are relative to the selected Mermaid fence.
- For flowcharts, pass `editorView`, `selection`, `onSelectionChange`, and `readOnlyReason` (e.g. `compareModel(model, db).ok === false`). Other diagram editors own their selection and receive `cursorOffset` and `onRevealInCode`.
- On canvas `selection` change, compute `selectionToRanges(model, selection, { statements })` and call `editorRef.current?.highlightRanges(ranges)`.
- On editor cursor change, compute `rangeToSelection(model, pos, statements)` and update canvas selection.
