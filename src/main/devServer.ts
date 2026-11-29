/**
 * The page `electron-vite dev` serves the renderer from. Never in a packaged
 * build: there an inherited ELECTRON_RENDERER_URL would load any page it named
 * into the window, with the whole window.hfgui bridge.
 */
export function devServerUrl(isPackaged: boolean, env: NodeJS.ProcessEnv = process.env): string | null {
  return (!isPackaged && env['ELECTRON_RENDERER_URL']) || null
}
