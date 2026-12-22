# Mermaid Studio for Orca

Draw on the diagram, not just in the code. Mermaid Studio is a WYSIWYG editor for Mermaid in Orca: every canvas action writes a minimal, readable change to the Mermaid source, and every code edit re-renders the canvas.

*Unofficial; not affiliated with the Mermaid project.*

![Mermaid Studio for Orca: draw your Mermaid, don't just write it](media/cover.png)

## Why Mermaid Studio

- **WYSIWYG canvas editing**: select, rename in place, add connected nodes in any direction with directional handles & ghost preview (stays in Auto along the flow, or switches seamlessly to Manual when adding off-flow), add shapes from the floating toolbar, drag from any handle to connect, delete, duplicate, group into subgraphs, change direction, add hyperlinks. No round-trip through the code.
- **Select and move many**: marquee-select, move a whole selection or a subgraph with everything inside it, nudge with the arrow keys; one undo step.
- **Beyond flowcharts**: edit sequence diagrams (participants, messages by dragging between lifelines, arrow types, notes, reorder), state diagrams (states, transitions, start/end, choice/fork/join, composites) and mindmaps (add child/sibling, drag to reparent, shapes) on the canvas.
- **Visual styling**: shape picker with every Mermaid 12 flowchart shape, fill / transparent / no fill (the border follows the fill until you set it), solid / dashed / no border, text colour, custom colours.
- **Manual layout when you need it**: switch Auto ↔ Manual, place nodes by hand, then re-run the Layered or Balanced (ELK) engine in one click; positions live in a single `%% studio-layout: …` comment on the last line of the diagram (compact, integers only; Auto-mode files stay untouched), so the diagram still renders everywhere and the file's frontmatter is never modified. Older `mermaid-studio-layout` frontmatter is read and migrated into the comment on the next edit.
- **Edits that respect your source**: every canvas action becomes a minimal text patch that is checked against Mermaid's own parser before it lands; formatting, comments and the rest of the file stay untouched.
- **Safe with agents**: when an agent or git changes the file while you edit, the outside change is three-way merged with your pending edits and your undo history survives.
- **Full Mermaid 12**: diagram types including mindmap, timeline, architecture and KaTeX math; Layered and Balanced (ELK) layout engines for flowchart, state, class and ER diagrams.
- **Themes for the whole chart**: built-in themes, custom themes, classic or hand-drawn style, diagram font; written to the diagram's frontmatter. Per-node colours are kept when you switch themes, and one click resets them.
- **Markdown too**: open a `.md` file in the Mermaid Studio view to edit each mermaid fence on the canvas.
- **Export**: SVG and PNG (1×/2×/4×) through Orca's save dialog.
- **Private by design**: no network, no telemetry, no extra permissions.

## Screenshots

![Edit the diagram directly; the Mermaid code follows](media/screenshot-1.png)

![Shapes, fill, border and text colour on the node](media/screenshot-2.png)

![Auto or Manual layout; positions are saved in the file](media/screenshot-3.png)

![Sequence, state and mindmap editing on the canvas; mindmaps too](media/screenshot-4.png)

![Themes, hand-drawn style and dark mode](media/screenshot-5.png)

Images are composed from real captures of the editor; sources live in `media/src`. With `npm run dev` running: `node media/src/capture.mjs` (raw captures, not committed), then `python3 media/src/gen.py`, `node media/src/render.mjs` and `python3 media/src/optimise.py`.

## Using it

Open a `.mmd`, `.mermaid` or `.md` file, then choose **Mermaid Studio** in the view toggle beside Source. The `+` menu entry "New Mermaid" starts from a template.

## Install

```
orca plugin install dungnt95/mermaid-studio-orca
```

Requires Orca `>=1.4.248`. The plugin requests no capabilities.

## Privacy

No network access, no telemetry, no capabilities. Everything runs inside Orca's sandboxed editor frame; your diagrams stay in your files.

## Development

```
npm install     # node_modules may be a symlink to node_modules.nosync (keeps it out of iCloud sync)
npm run dev     # dev host at http://localhost:5173/mmd.html (in-memory document, no Orca)
npm test        # vitest
npm run build   # typecheck + vite build -> editor/, then size check
npm run smoke   # Playwright smoke against the built editor/
npm run stage   # assemble a clean local-install folder at .orca/stage.nosync
```

The repository root is the plugin root (`orca-plugin.json`). Installs have no build step, so the build output in `editor/` is **committed**: run `npm run build` and commit `editor/` and `THIRD_PARTY_NOTICES.md` after source changes.

Local testing:

- Live dev reload: `orca plugin dev load /abs/path/to/mermaid-studio-orca`.
- Local folder install (UI or CLI): run `npm run stage`, then point **Install plugin → Local folder** (or `orca plugin install`) at `.orca/stage.nosync` so Orca does not hit the `node_modules` symlink or dev-only files.

## License

[MIT](LICENSE). The bundled build includes third-party packages (mermaid, d3, dagre, elkjs, cytoscape, katex, dompurify, CodeMirror, React, and more); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Two are dual-licensed (elkjs: EPL-2.0 OR GPL-3.0-or-later, dompurify: MPL-2.0 OR Apache-2.0); they are used under EPL-2.0 and Apache-2.0 respectively.
