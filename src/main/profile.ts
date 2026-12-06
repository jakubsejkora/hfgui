/**
 * Where this run keeps its settings and downloads. A dev build (`npm run dev`)
 * gets a profile of its own beside the installed app's: sharing it, the dev
 * build would either quit at once (the installed hfgui holds the single-instance
 * lock) or read and write that copy's real settings and download queue.
 * HFGUI_USER_DATA_DIR, set by the e2e drivers, wins over both.
 */
export function userDataPath(defaultPath: string, isPackaged: boolean, env: NodeJS.ProcessEnv = process.env): string {
  if (env.HFGUI_USER_DATA_DIR) return env.HFGUI_USER_DATA_DIR
  return isPackaged ? defaultPath : `${defaultPath}-dev`
}
