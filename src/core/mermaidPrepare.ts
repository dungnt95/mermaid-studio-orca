import mermaid, { type Prepared } from 'mermaid'

/** Keep the experimental parser entry point behind one boundary for all editor gates. */
export function prepareMermaid(text: string): Promise<Prepared> {
  return mermaid.prepare(text)
}
