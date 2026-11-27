/** `data-tip` text: label plus its shortcut when there is one (e.g. `Duplicate  ⌘D`). */
export function tipLabel(label: string, shortcut?: string): string {
  return shortcut ? `${label}  ${shortcut}` : label
}
