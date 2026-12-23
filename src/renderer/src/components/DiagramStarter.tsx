import { ArrowLeftRight, CirclePlay, FilePenLine, GitFork, Network, Workflow } from 'lucide-react'

const starters = [
  {
    label: 'Flowchart',
    icon: Workflow,
    source:
      'flowchart TD\n  A([Start]) --> B{Ready?}\n  B -->|Yes| C([Done])\n  B -->|No| D[Review]\n'
  },
  {
    label: 'Sequence Diagram',
    icon: ArrowLeftRight,
    source: 'sequenceDiagram\n  Client->>Server: Request\n  Server-->>Client: Response\n'
  },
  {
    label: 'State Diagram',
    icon: CirclePlay,
    source: 'stateDiagram-v2\n  [*] --> Draft\n  Draft --> Published\n  Published --> [*]\n'
  },
  {
    label: 'Mindmap',
    icon: GitFork,
    source: 'mindmap\n  Project\n    Goals\n    Tasks\n    Team\n'
  },
  {
    label: 'Architecture',
    icon: Network,
    source:
      'architecture-beta\n  service api(server)[API]\n  service db(database)[Database]\n  api:R --> L:db\n'
  }
]

export function DiagramStarter({
  scratch,
  onBrowseTemplates,
  onStart
}: {
  scratch: boolean
  onBrowseTemplates: () => void
  onStart: (source?: string) => void
}): React.JSX.Element {
  return (
    <section className="diagram-starter" aria-label="New diagram">
      <div>
        {scratch ? (
          <>
            <p>Type or paste Mermaid code in the editor to see a preview.</p>
            <button type="button" className="tb-btn" onClick={onBrowseTemplates}>
              Browse templates
            </button>
          </>
        ) : (
          <>
            <h2>Start a diagram</h2>
            <p>Choose a template or paste Mermaid code in the editor.</p>
            <div className="starter-options">
              {starters.map(({ label, icon: Icon, source }) => (
                <button type="button" key={label} onClick={() => onStart(source)}>
                  <Icon size={20} aria-hidden="true" />
                  {label}
                </button>
              ))}
              <button type="button" onClick={() => onStart()}>
                <FilePenLine size={20} aria-hidden="true" />
                Start from scratch
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
