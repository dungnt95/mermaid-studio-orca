import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Orca serves the plugin from a custom scheme; `crossorigin` on tags only adds CORS failures. */
function stripCrossorigin(): Plugin {
  return {
    name: 'strip-crossorigin',
    enforce: 'post',
    transformIndexHtml: (html) => html.replace(/\s+crossorigin(=("[^"]*"|'[^']*'))?/g, '')
  }
}

const PERMISSIVE = /^(\(?(MIT|ISC|BSD-[23]-Clause|Apache-2\.0|0BSD|BlueOak-1\.0\.0|Unlicense|CC0-1\.0|Zlib|Python-2\.0|CC-BY-4\.0|MIT-0)\)?(\s+(OR|AND)\s+)?)+$/

type PkgInfo = { name: string; version: string; license: string; text: string }

function licenseOf(pkg: Record<string, unknown>): string {
  const l = pkg.license ?? pkg.licenses
  if (typeof l === 'string') return l
  if (l && typeof l === 'object' && !Array.isArray(l)) return String((l as { type?: string }).type ?? 'UNKNOWN')
  if (Array.isArray(l)) return l.map((x) => (typeof x === 'string' ? x : x?.type)).join(' OR ')
  return 'UNKNOWN'
}

/** Emits THIRD_PARTY_NOTICES.md for every node_modules package that ends up in the bundle. */
function thirdPartyNotices(rootCopy: string): Plugin {
  return {
    name: 'third-party-notices',
    generateBundle(_o, bundle) {
      const pkgs = new Map<string, PkgInfo>()
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue
        for (const raw of chunk.moduleIds) {
          const id = raw.split('?')[0].replace(/^\0/, '')
          const m = /^(.*[\\/]node_modules(?:\.nosync)?[\\/](?:@[^\\/]+[\\/])?[^\\/]+)/.exec(id)
          if (!m || pkgs.has(m[1])) continue
          const pj = join(m[1], 'package.json')
          if (!existsSync(pj)) continue
          const pkg = JSON.parse(readFileSync(pj, 'utf8'))
          // Some packages embed dependencies directly in dist/ (e.g. Mermaid's MathJax engine).
          // These notices are separate from their own license and invisible to the module graph.
          const files = readdirSync(m[1], { withFileTypes: true })
            .filter((f) => f.isFile() && /^(licen[sc]e|copying|notice|third_party_notices)(\.|$)/i.test(f.name))
            .map((f) => f.name)
            .sort()
          const text = files.length
            ? files.map((f) => readFileSync(join(m[1], f), 'utf8').trim()).join('\n\n')
            : '(no license file shipped; see the package repository)'
          let license = licenseOf(pkg)
          // Some packages omit the manifest field; fall back to the license text header.
          if (license === 'UNKNOWN' && /^\s*(The )?MIT License/i.test(text)) license = 'MIT'
          pkgs.set(m[1], { name: pkg.name, version: pkg.version, license, text })
        }
      }
      const list = [...pkgs.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
      const flagged = list.filter((p) => !PERMISSIVE.test(p.license))
      const out = [
        '# Third-party notices',
        '',
        `Mermaid Studio bundles ${list.length} third-party packages in \`editor/\`. Generated at build time from the bundle contents.`,
        '',
        '## Licenses that need attention',
        '',
        flagged.length
          ? '| Package | Version | License |\n| --- | --- | --- |\n' +
            flagged.map((p) => `| ${p.name} | ${p.version} | ${p.license} |`).join('\n')
          : 'None: every bundled package is under a permissive license.',
        '',
        '## All packages',
        '',
        '| Package | Version | License |',
        '| --- | --- | --- |',
        ...list.map((p) => `| ${p.name} | ${p.version} | ${p.license} |`),
        '',
        '## Offline architecture icons',
        '',
        '```text',
        readFileSync(resolve(__dirname, 'src/renderer/src/canvas/architecture/ICON_LICENSES.txt'), 'utf8').trim(),
        '```',
        '',
        '## License texts',
        '',
        ...list.flatMap((p) => [`### ${p.name}@${p.version} (${p.license})`, '', '```text', p.text, '```', ''])
      ].join('\n')
      this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_NOTICES.md', source: out })
      writeFileSync(rootCopy, out)
    }
  }
}

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  plugins: [react(), stripCrossorigin(), thirdPartyNotices(resolve(__dirname, 'THIRD_PARTY_NOTICES.md'))],
  resolve: {
    alias: { '@renderer': resolve(__dirname, 'src/renderer/src') },
    // node_modules is a symlink to node_modules.nosync (iCloud). Without this, Vite resolves
    // packages to their real `node_modules.nosync/...` path, stops treating them as
    // dependencies, and the dev server transforms them as source (khroma's tsconfig then fails).
    preserveSymlinks: true
  },
  build: {
    outDir: resolve(__dirname, 'editor'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      input: {
        mmd: resolve(__dirname, 'src/renderer/mmd.html'),
        md: resolve(__dirname, 'src/renderer/md.html'),
        json: resolve(__dirname, 'src/renderer/json.html'),
        yaml: resolve(__dirname, 'src/renderer/yaml.html')
      }
    }
  }
})
