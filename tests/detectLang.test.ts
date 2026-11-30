// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';

vi.stubGlobal('navigator', { languages: ['pl-PL'], language: 'pl-PL' });
const { detectLang } = await import('../src/i18n');

describe('detectLang', () => {
  it('wybiera polski dla pl-PL', () => expect(detectLang(['pl-PL', 'en-US'])).toBe('pl'));
  it('wybiera angielski dla en-US i innych języków', () => {
    expect(detectLang(['en-US'])).toBe('en');
    expect(detectLang(['de-DE'])).toBe('en');
    expect(detectLang(['de-DE', 'pl'])).toBe('pl');
  });
});
