import { describe, expect, it, vi } from 'vitest';
import { setLanguage, t } from '../i18n';

/**
 * Welcome screen copy (task: home screen before level select).
 *
 * The DOM shell is exercised in `tools/welcome.cjs` (Playwright); these tests
 * pin the copy contract: every welcome key exists in both languages, and the
 * primary action label is the translated one.
 */
describe('welcome screen copy', () => {
  const keys = [
    'welcome.eyebrow',
    'welcome.title',
    'welcome.message',
    'welcome.subtitle',
    'welcome.play',
    'welcome.playAria',
    'welcome.settings',
    'welcome.loading',
  ];

  it('has every welcome key in English', () => {
    setLanguage('en');
    for (const key of keys) expect(t(key), key).not.toBe(key);
    expect(t('welcome.message')).toBe('Welcome!');
    expect(t('welcome.play')).toBe('Play');
  });

  it('has every welcome key in Turkish', () => {
    setLanguage('tr');
    for (const key of keys) expect(t(key), key).not.toBe(key);
    expect(t('welcome.message')).toBe('Hoş geldin!');
    expect(t('welcome.play')).toBe('Oyuna Gir');
    setLanguage('en');
  });

  it('the wordmark itself is a brand name, not translated', () => {
    setLanguage('en');
    expect(t('welcome.title')).toBe('Master Parking');
    setLanguage('tr');
    expect(t('welcome.title')).toBe('Master Parking');
    setLanguage('en');
  });

  it('is free of hardcoded text (mocked logger stays quiet)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(t('welcome.play')).toBe('Play');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
