import newFileTemplate from '../../../../templates/new.mmd?raw'

export const NEW_FILE_TEMPLATE = newFileTemplate.replace(/\r\n?/g, '\n')

function normalizeStarter(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
}

const NORMALIZED_NEW_FILE_TEMPLATE = normalizeStarter(NEW_FILE_TEMPLATE)

/** True only for a blank file or the unmodified New Mermaid guide template. */
export function isStarterSource(text: string): boolean {
  return text === '' || normalizeStarter(text) === NORMALIZED_NEW_FILE_TEMPLATE
}
