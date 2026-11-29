/**
 * Whether a window installs its e2e hooks (window.__hfguiTest). A run from
 * source always does: that is what the drivers launch. A packaged build does
 * only when asked to, as the self-update test asks its throwaway builds — the
 * app people download carries no test surface.
 */
export function testHooksEnabled(isPackaged: boolean, env: NodeJS.ProcessEnv = process.env): boolean {
  return !isPackaged || env['HFGUI_TEST_HOOKS'] === '1'
}
