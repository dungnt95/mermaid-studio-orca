# Mermaid Studio for Orca

Draw on the diagram, not just in the code. Mermaid Studio is a WYSIWYG editor for Mermaid in Orca: every canvas action writes a minimal, readable change to the Mermaid source, and every code edit re-renders the canvas.

*Unofficial; not affiliated with the Mermaid project.*

![Mermaid Studio for Orca: draw your Mermaid, don't just write it](media/cover.png)

## Why Mermaid Studio

- **WYSIWYG canvas editing**: select, rename in place, add connected nodes in any direction with directional handles & ghost preview (stays in Auto along the flow, or switches seamlessly to Manual when adding off-flow), add shapes from the floating toolbar, drag from any handle to connect, delete, duplicate, group into subgraphs, change direction, add hyperlinks. No round-trip through the code.
- **Select and move many**: marquee-select, move a whole selection or a subgraph with everything inside it, nudge with the arrow keys; one undo step.
- **Beyond flowcharts**: edit sequence diagrams (participants, messages by dragging between lifelines, arrow types, notes, reorder), state diagrams (states, transitions, start/end, choice/fork/join, composites) and mindmaps (add child/sibling, drag to reparent, shapes) on the canvas.
- **Architecture**: create services, groups and junctions. Click a port to add a connected service or drag to another service to choose its incoming port. Double-click a name to edit it. Pick icons offline, move services between groups, change edge directions and switch between Compass and Balanced (ELK).
- **JSON and YAML**: explore a tree beside the original text. Click a key or value to select it in the editor, or put the cursor in the code to find the corresponding row. Click a branch to fold or expand it. Larger documents start at depth 2; select **All** to expand the tree.
- **Visual styling**: flowchart shape picker, fill / transparent / no fill (the border follows the fill until you set it), solid / dashed / no border, text colour, custom colours.
- **Manual layout when you need it**: switch Auto ↔ Manual, place nodes by hand, then re-run the Layered or Balanced (ELK) engine in one click; positions live in a single `%% studio-layout: …` comment on the last line of the diagram (compact, integers only; Auto-mode files stay untouched), so the diagram still renders everywhere and the file's frontmatter is never modified. Older `mermaid-studio-layout` frontmatter is read and migrated into the comment on the next edit.
- **Edits that respect your source**: every canvas action becomes a minimal text patch that is checked against Mermaid's own parser before it lands; formatting, comments and the rest of the file stay untouched.
- **Safe with agents**: when an agent or git changes the file while you edit, the outside change is three-way merged with your pending edits and your undo history survives.
- **Mermaid 13.0.0** with math, hand-drawn diagrams, icons, interactions and ELK bundled locally.
- **Themes for the whole chart**: built-in themes, custom themes, classic or hand-drawn style, diagram font; written to the diagram's frontmatter. Per-node colours are kept when you switch themes, and one click resets them.
- **Markdown**: open a `.md` file in Mermaid Studio and choose a `mermaid` fence to edit its diagram or explore its data tree. Other fences and surrounding prose stay untouched.
- **Export**: SVG and PNG (1×/2×/4×) through Orca's save dialog.
- **Private by design**: no network, no telemetry, no extra permissions.

## Screenshots

![Edit the diagram directly; the Mermaid code follows](media/screenshot-1.png)

![Shapes, fill, border and text colour on the node](media/screenshot-2.png)

![Auto or Manual layout; positions are saved in the file](media/screenshot-3.png)

![Sequence, state and mindmap editing on the canvas](media/screenshot-4.png)

![Connect services, group them and choose icons offline](media/architecture.png)

![Explore JSON and YAML trees and jump to the selected value in the source](media/data.png)

![Themes, hand-drawn style and dark mode](media/screenshot-5.png)

Images are composed from real captures of the editor; sources live in `media/src`. With `npm run dev` running: `node media/src/capture.mjs` (raw captures, not committed), then `python3 media/src/gen.py`, `node media/src/render.mjs` and `python3 media/src/optimise.py`.

## Using it

Open a `.mmd`, `.mermaid`, `.md`, `.json`, `.yaml` or `.yml` file, then choose **Mermaid Studio** in the view toggle beside Source.

**+ → New Mermaid** creates a `.mmd` file with a small guide flowchart so Orca's default Preview points straight to **Mermaid Studio**. Inside Mermaid Studio, choose Flowchart, Sequence Diagram, State Diagram, Mindmap or Architecture to replace it with an editable example, click **Start from scratch** to clear and focus the editor, or edit or paste Mermaid code directly. Empty `.mmd` files also show the starter picker.

For standalone JSON and YAML, edit the original data in the text pane. Theme, tree depth and folding are preview-only: the editor adds no diagram header, frontmatter or layout comment. Mermaid supports one YAML document at a time, without explicit tags or complex keys. For embedded data, start a Mermaid diagram with `json` or `yaml` (`json-beta` and `yaml-beta` also work). Architecture accepts `architecture` and `architecture-beta`. The five built-in icons work in other viewers; `studio:` icons require the bundled pack.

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
npm run dev     # http://localhost:5173/{mmd,md,json,yaml}.html (in-memory documents)
npm test        # vitest
npm run build   # typecheck + vite build -> editor/, then size check
npm run smoke   # Playwright smoke against the built editor/
npm run stage   # assemble a clean local-install folder at .orca/stage.nosync
```

The repository root is the plugin root (`orca-plugin.json`). Installs have no build step, so the build output in `editor/` is **committed**: run `npm run build` and commit `editor/` and `THIRD_PARTY_NOTICES.md` after source changes.

Local testing:

- With `npm run dev` running on port 5173, run `node test/e2e/architecture-editor.e2e.mjs` and `node test/e2e/json-yaml.e2e.mjs` for light and dark mode checks. Add `--shots=.smoke/out` to save screenshots.

- Live dev reload: `orca plugin dev load /abs/path/to/mermaid-studio-orca`.
- Local folder install (UI or CLI): run `npm run stage`, then point **Install plugin → Local folder** (or `orca plugin install`) at `.orca/stage.nosync` so Orca does not hit the `node_modules` symlink or dev-only files.

## License

[MIT](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for bundled packages and offline icon licenses. We use [elkjs](https://github.com/kieler/elkjs/tree/v0.12.0) under EPL-2.0. Brand names and logos remain subject to their owners' trademark rights.
