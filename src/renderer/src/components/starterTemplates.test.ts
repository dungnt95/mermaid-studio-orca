import { describe, expect, it } from 'vitest'
import { buildModel, splitStatements } from '../../../core/flow'
import { detectDiagramKind } from '../../../core/lint'
import { NEW_FILE_TEMPLATE, isStarterSource } from './starterTemplates'

describe('starterTemplates', () => {
  it('ships a valid flowchart TD guide pointing to Mermaid Studio', () => {
    expect(NEW_FILE_TEMPLATE.startsWith('flowchart TD\n')).toBe(true)
    expect(NEW_FILE_TEMPLATE).toContain('Mermaid Studio')
    expect(detectDiagramKind(NEW_FILE_TEMPLATE)).toBe('flowchart')

    const model = buildModel(splitStatements(NEW_FILE_TEMPLATE))
    expect(model.nodes.size).toBeGreaterThanOrEqual(4)
    expect(model.edges.length).toBeGreaterThanOrEqual(3)
  })

  it('matches only empty files and the exact unmodified guide template', () => {
    expect(isStarterSource('')).toBe(true)
    expect(isStarterSource(NEW_FILE_TEMPLATE)).toBe(true)
    expect(isStarterSource(NEW_FILE_TEMPLATE.trimEnd())).toBe(true)
    expect(isStarterSource(NEW_FILE_TEMPLATE.replace(/\n/g, '\r\n'))).toBe(true)

    expect(isStarterSource(' ')).toBe(false)
    expect(isStarterSource('\n')).toBe(false)
    expect(isStarterSource(`${NEW_FILE_TEMPLATE}\n`)).toBe(false)
    expect(isStarterSource(NEW_FILE_TEMPLATE.replace('Mermaid Studio', 'My App'))).toBe(false)
    expect(isStarterSource(`${NEW_FILE_TEMPLATE}  %% custom\n`)).toBe(false)
    expect(isStarterSource('flowchart TD\n  A --> B\n')).toBe(false)
  })
})
