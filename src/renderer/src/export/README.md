# Renderer Export Module (`src/renderer/src/export`)

Pure renderer-side export helpers for Mermaid Studio. Functions return serialized strings, `Blob`s, or structured request objects so saving goes through the Orca host (`StudioHost.saveAs`).

## API

Import from `@renderer/export`:

- `normalizeSvg(svgEl: SVGSVGElement): string`
  - Clones `svgEl`, sets explicit `width`/`height` from `viewBox` (with attribute/`getBoundingClientRect` fallbacks), removes `max-width` and percentage `width`/`height` styles, preserves inline `<style>` and node/edge `style` attributes, and serializes via `XMLSerializer` (converting HTML5 `<br>` inside `<foreignObject>` into XML-valid `<br />`).
- `exportSvg(svgEl: SVGSVGElement): string`
  - Returns the normalized XML-valid SVG string.
- `exportPng(svgEl: SVGSVGElement, options?: { scale?: 1 | 2 | 4; background?: 'transparent' | string }): Promise<Blob>`
  - Encodes normalized SVG as `data:image/svg+xml;charset=utf-8,...` (never a `blob:` URL, which taints `<canvas>` when `<foreignObject>` is present) and rasterizes on `<canvas>` to a `image/png` `Blob`.
  - Throws if scaled pixel dimensions exceed Chromium's `16384×16384` canvas limit.

`PluginApp` hands the results to `host.saveAs({ suggestedName, mimeType, data })` directly from the click or key handler (SVG as a string, PNG as the `ArrayBuffer` of the blob). `'unavailable'` becomes an inline notice.
