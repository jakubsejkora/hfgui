/**
 * Whether a request from the window gets the stored Hugging Face token: reads
 * of the Hub API only. The window never writes to the Hub, so a page that got
 * into it can't create or delete repos with the user's token either.
 */
export function wantsHubToken(url: string, method: string): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.host === 'huggingface.co' && u.pathname.startsWith('/api/')
  } catch {
    return false
  }
}
