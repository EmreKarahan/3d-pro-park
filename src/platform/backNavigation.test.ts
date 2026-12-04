import { describe, expect, it } from 'vitest';
import { decideBackAction, type BackState } from './backNavigation';

const state = (overrides: Partial<BackState> = {}): BackState => ({
  screen: 'welcome',
  menuOpen: false,
  welcomeModalOpen: false,
  ...overrides,
});

describe('Android back navigation', () => {
  it('dismisses an open modal first, on any screen', () => {
    expect(decideBackAction(state({ welcomeModalOpen: true }))).toBe('close-modal');
    expect(
      decideBackAction(state({ screen: 'game', menuOpen: true, welcomeModalOpen: true })),
    ).toBe('close-modal');
  });

  it('closes the menu instead of leaving the game', () => {
    expect(decideBackAction(state({ screen: 'game', menuOpen: true }))).toBe('close-menu');
  });

  it('opens the menu while driving', () => {
    expect(decideBackAction(state({ screen: 'game' }))).toBe('open-menu');
  });

  it('returns to home from the menu shell', () => {
    expect(decideBackAction(state({ screen: 'menu' }))).toBe('go-home');
  });

  it('asks for confirmation on the welcome screen', () => {
    expect(decideBackAction(state({ screen: 'welcome' }))).toBe('confirm-exit');
  });
});
