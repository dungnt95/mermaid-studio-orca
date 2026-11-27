/** Round-trip corpus: every fixture must parse without error and agree with Mermaid's own db. */
export const FIXTURES: Record<string, string> = {
  simple: `stateDiagram-v2
    A --> B
    B --> C : done
`,
  startEnd: `stateDiagram-v2
    [*] --> Still
    Still --> [*]
    Still --> Moving
    Moving --> Still
    Moving --> Crash
    Crash --> [*]
`,
  descriptions: `stateDiagram-v2
    state "Long description here" as Long
    Short : first line
    Short : second line
    Long --> Short
    plain
`,
  compositeNested: `stateDiagram-v2
    [*] --> First
    state First {
        [*] --> second
        second --> [*]
        state Inner {
            [*] --> deep
            deep --> [*]
        }
        second --> Inner
    }
    First --> Last
    Last --> [*]
`,
  concurrency: `stateDiagram-v2
    [*] --> Active
    state Active {
        [*] --> NumLockOff
        NumLockOff --> NumLockOn : EvNumLockPressed
        --
        [*] --> CapsLockOff
        CapsLockOff --> CapsLockOn : EvCapsLockPressed
    }
`,
  pseudoStates: `stateDiagram-v2
    state fork_state <<fork>>
    [*] --> fork_state
    fork_state --> State2
    fork_state --> State3
    state join_state <<join>>
    State2 --> join_state
    State3 --> join_state
    state if_state <<choice>>
    join_state --> if_state
    if_state --> False : if n < 0
    if_state --> True : if n >= 0
`,
  notes: `stateDiagram-v2
    State1 --> State2
    note right of State1 : Important information!
    note left of State2
        Multi line
        note text
    end note
`,
  direction: `stateDiagram-v2
    direction LR
    A --> B
    B --> C
`,
  classes: `stateDiagram-v2
    classDef hot fill:#f00,color:white
    classDef cold fill:#00f
    A --> B
    class A hot
    class B,C cold
    D:::hot --> E:::cold
    F:::hot
`,
  trivia: `---
title: Demo
---
%%{init: {"theme": "forest"}}%%
stateDiagram-v2
    %% a comment
    A --> B %% trailing comment

    B --> C : go %% another

    %% closing comment
`,
  crlf: 'stateDiagram-v2\r\n    A --> B : go\r\n    state C {\r\n        D --> E\r\n    }\r\n    B --> C\r\n',
  noTrailingNewline: 'stateDiagram-v2\n    A --> B\n    B --> C',
  labels: `stateDiagram-v2
    A --> B : a: b with colon
    B --> C : two<br/>lines
    C --> A : "quoted" label
    D : desc with: colon
`,
  v1: `stateDiagram
    [*] --> Idle
    Idle --> Busy : start
    Busy --> Idle : stop
`,
  compositeTitle: `stateDiagram-v2
    state "Pretty title" as Comp {
        a --> b
    }
    Start --> Comp
    state Empty {
    }
`,
  styles: `stateDiagram-v2
    A --> B
    style A fill:#f9f,stroke:#333
    click A href "https://example.com"
    accTitle: My accessible title
    hide empty description
`,
  tabsAndUnits: `stateDiagram-v2
\tA --> B
\tstate C {
\t\tD --> E
\t}
`
}
