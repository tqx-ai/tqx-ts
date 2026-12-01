export const DEFAULT_WEB_BASE_URL = 'https://www.tqx.ai'

export function configurationError(name: string): Error {
  // Configuration values can contain accidentally pasted credentials; never echo them.
  return new Error(`[mcp-config] Invalid or missing ${name}`)
}

export function parsePublicUrl(value: string, name: string, production: boolean): URL {
  try {
    const url = new URL(value)
    if (
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && !production)) ||
      url.username ||
      url.password ||
      value.includes('?') ||
      value.includes('#')
    ) {
      throw configurationError(name)
    }
    return url
  } catch {
    throw configurationError(name)
  }
}

export function parseWebBaseUrl(value: string | undefined, production: boolean): string {
  const name = 'TQX_WEB_BASE_URL'
  const url = parsePublicUrl(value?.trim() ?? DEFAULT_WEB_BASE_URL, name, production)
  if (url.pathname !== '/') throw configurationError(name)
  return url.origin
}

export function parseList(value: string, name: string, allowEmpty = false): string[] {
  if (!value && allowEmpty) return []
  const entries = value.split(',').map((entry) => entry.trim())
  if (entries.some((entry) => !entry)) throw configurationError(name)
  return [...new Set(entries)]
}
