# Mermaid Studio for Orca

Draw on the diagram, not just in the code. Mermaid Studio is a WYSIWYG editor for Mermaid in Orca: every canvas action writes a minimal, readable change to the Mermaid source, and every code edit re-renders the canvas.

*Unofficial; not affiliated with the Mermaid project.*

![Mermaid Studio: code pane and canvas side by side](media/screenshot-1.png)

## Why Mermaid Studio

- **WYSIWYG canvas editing**: select, rename in place, add connected nodes with + (along the flow in Auto, on any side in Manual), add shapes from the floating toolbar, drag to connect, delete, duplicate, group into subgraphs, change direction. No round-trip through the code.
- **Visual styling**: shape picker (flowchart shapes from Mermaid 12), fill / transparent / no fill, solid / dashed / no border, text colour, custom colours.
- **Manual layout when you need it**: switch Auto ↔ Manual, drag nodes freely, re-apply Hierarchical or Adaptive (ELK) layout in one click; positions live in the file's frontmatter (`mermaid-studio-layout`), so the diagram still renders everywhere.
- **Edits that respect your source**: every canvas action becomes a minimal text patch that is checked against Mermaid's own parser before it lands; formatting, comments and the rest of the file stay untouched.
- **Safe with agents**: when an agent or git changes the file while you edit, the outside change is three-way merged with your pending edits and your undo history survives.
- **Full Mermaid 12**: diagram types including mindmap, timeline, architecture and KaTeX math; Hierarchical and Adaptive (ELK) layouts for flowchart, state, class and ER diagrams.
- **Themes for the whole chart**: built-in themes, custom themes, classic or hand-drawn style, diagram font; written to the diagram's frontmatter.
- **Markdown too**: open a `.md` file in the Mermaid Studio view to edit each mermaid fence on the canvas.
- **Export**: SVG and PNG (1×/2×/4×) through Orca's save dialog.
- **Private by design**: no network, no telemetry, no extra permissions.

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
```

The repository root is the plugin root (`orca-plugin.json`). Installs have no build step, so the build output in `editor/` is **committed**: run `npm run build` and commit `editor/` and `THIRD_PARTY_NOTICES.md` after source changes.

Local testing: `orca plugin dev load /abs/path/to/mermaid-studio-orca`.

## License

[MIT](LICENSE). The bundled build includes third-party packages (mermaid, d3, dagre, elkjs, cytoscape, katex, dompurify, CodeMirror, React, and more); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Two are dual-licensed (elkjs: EPL-2.0 OR GPL-3.0-or-later, dompurify: MPL-2.0 OR Apache-2.0); they are used under EPL-2.0 and Apache-2.0 respectively.
