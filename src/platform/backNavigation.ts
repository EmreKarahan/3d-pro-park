/**
 * Android hardware back button rules (pure, no DOM).
 *
 * The web shell has three screens (welcome -> menu -> game) plus modals. Back
 * walks one step towards home and only asks to quit from the home screen.
 */

export type ShellScreen = 'welcome' | 'menu' | 'game';

export type BackAction =
  /** A confirmation/modal is open: just close it. */
  | 'close-modal'
  /** The level-select/settings menu is open: close it (game resumes or home). */
  | 'close-menu'
  /** Driving: open the pause/level menu. */
  | 'open-menu'
  /** Menu shell without an overlay: go back to the welcome screen. */
  | 'go-home'
  /** Home: ask "quit the game?" before closing the app. */
  | 'confirm-exit';

export interface BackState {
  screen: ShellScreen;
  menuOpen: boolean;
  /** True while the welcome screen's exit confirm / thanks modal is visible. */
  welcomeModalOpen: boolean;
}

export function decideBackAction(state: BackState): BackAction {
  // Modals win: back dismisses the dialog, never the whole app.
  if (state.welcomeModalOpen) return 'close-modal';
  if (state.menuOpen) return 'close-menu';
  if (state.screen === 'game') return 'open-menu';
  if (state.screen === 'menu') return 'go-home';
  return 'confirm-exit';
}
