# `studioFixed` Browser Contract Suite

Verifies `src/renderer/src/layout/studioFixed.ts` end-to-end against `mermaid@12.3.0` inside headless system Chrome (`channel: 'chrome'`) via Playwright and `rolldown`:

- Bundles `entry.ts` (`registerStudioFixed`, `setLayoutPositions`, `seedPositionsFromSvg`) into an IIFE in a temporary directory.
- Exercises chain overrides, dagre seeding (`getCTM()`), relative placement for unpositioned nodes, nested subgraphs (`Core > Async`), touching/coincident node `NaN` path guards, frontmatter `layout: studio-fixed` activation, parallel/bidirectional edge offsets, stacked self-loops, and `ost-retention` Vietnamese HTML `foreignObject` labels + `classDef` styles.
- Asserts zero `NaN`/`Infinity` in SVG paths/transforms, node coordinates within `±1px`, cluster member/title containment, and zero console/page errors.

## Run (npm-free)

```bash
source ~/.nvm/nvm.sh >/dev/null
nvm use 24.12.0 >/dev/null
node src/renderer/src/layout/__contract__/run-contract.mjs
```
