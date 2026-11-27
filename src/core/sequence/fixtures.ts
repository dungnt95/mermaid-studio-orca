/** Real-world style sequence diagrams used by the model, op and gate tests. */
export const SEQ_FIXTURES: Record<string, string> = {
  basic: `sequenceDiagram
    Alice->>John: Hello John, how are you?
    John-->>Alice: Great!
    Alice-)John: See you later!
`,
  declared: `sequenceDiagram
    participant A as Alice
    actor B as Bob
    participant C
    A->>B: Hello Bob
    B-->>A: Hi Alice
    B->>C: Forward
`,
  arrows: `sequenceDiagram
    participant A
    participant B
    A->B: open solid
    A-->B: open dotted
    A->>B: arrow solid
    A-->>B: arrow dotted
    A-xB: cross solid
    A--xB: cross dotted
    A-)B: async solid
    A--)B: async dotted
    A<<->>B: both solid
    A<<-->>B: both dotted
`,
  activations: `sequenceDiagram
    Alice->>+John: Hello John
    Alice->>+John: John, can you hear me?
    John-->>-Alice: Hi Alice, I can hear you!
    John-->>-Alice: I feel great!
    activate Alice
    Alice->>Alice: think
    deactivate Alice
`,
  notes: `sequenceDiagram
    participant John
    participant Alice
    Note right of John: Text in note
    Note left of Alice: Left note
    Note over Alice,John: A typical interaction
    note over John: single
`,
  blocks: `sequenceDiagram
    participant A
    participant B
    loop Every minute
        A->>B: ping
        B-->>A: pong
    end
    alt is sick
        A->>B: Not so good :(
    else is well
        A->>B: Feeling fresh like a daisy
    end
    opt Extra response
        B->>A: Thanks for asking
    end
`,
  nested: `sequenceDiagram
    participant A
    participant B
    loop retries
        alt ok
            A->>B: try
            par left
                A->>B: one
            and right
                A->>B: two
            end
        else failed
            A->>A: wait
            Note over A: backoff
        end
        B-->>A: done
    end
    critical connect
        A->>B: open
    option timeout
        A->>A: log
    end
    break stop
        B->>A: halt
    end
`,
  rects: `sequenceDiagram
    participant A
    participant B
    rect rgb(191, 223, 255)
    A->>B: inside rect
    rect rgba(0, 0, 255, .1)
    B->>A: nested rect
    end
    end
    A->>B: after
`,
  boxes: `sequenceDiagram
    box Purple Alice & John
    participant A
    participant J
    end
    box rgb(33,66,99) Team
    actor Bob
    end
    A->>J: Hello John
    J->>Bob: Hi
`,
  autonumber: `sequenceDiagram
    autonumber
    participant A as Alice
    participant B as Bob
    A->>B: first
    B-->>A: second
`,
  createDestroy: `sequenceDiagram
    participant A
    A->>B: Hello
    create participant C
    B->>C: Create
    create actor D as Donald
    A->>D: Hi D
    destroy C
    C-->>A: bye
    destroy B
    A-xB: end
`,
  comments: `%%{init: {"theme": "forest"}}%%
sequenceDiagram
    %% a comment
    participant A as Alice

    # hash comment
    A->>B: hi # trailing comment
    B-->>A: yo %% not a comment here?
`.replace(' %% not a comment here?', ''),
  frontmatter: `---
title: Login flow
config:
  theme: neutral
---
sequenceDiagram
    title: Sequence title
    accTitle: Accessible title
    accDescr: Accessible description
    participant U as User
    participant S as Server
    U->>S: POST /login
    S-->>U: 200 OK
`,
  crlf: 'sequenceDiagram\r\n    participant A\r\n    A->>B: one\r\n    B-->>A: two\r\n',
  semicolons: `sequenceDiagram
    participant A; participant B
    A->>B: one; B->>A: two
    A->>B: tab\t;
`,
  entities: `sequenceDiagram
    participant A as Alice #35;1
    A->>B: semi #59; colon #35; hash
    B-->>A: line<br/>break
    Note over A,B: wrap text here
`,
  spaces: `sequenceDiagram
    participant Alice Smith
    participant Bob as Bob Jones
    Alice Smith->>Bob: Hi
    Bob-->>Alice Smith: Hello
`,
  config: `sequenceDiagram
    participant API@{ "type": "boundary" }
    participant DB@{ "type": "database" } as Database
    API->>DB: query
    DB-->>API: rows
`,
  tabs: `sequenceDiagram
\tparticipant A
\tparticipant B
\tloop x
\t\tA->>B: tabbed
\tend
`
}
