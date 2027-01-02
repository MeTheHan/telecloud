import { describe, it, expect } from 'vitest';
import { t, DEFAULT_LOCALE, TRANSLATIONS } from '../i18n';

describe('i18n', () => {
  it('defaults to Turkish and interpolates params', () => {
    expect(DEFAULT_LOCALE).toBe('tr');
    expect(t('transfer.floodWait', 'tr', { seconds: 15 })).toContain('15');
    expect(t('nav.myFiles', 'en')).toBe('My Files');
  });

  it('has identical key sets for tr, en, and ja and avoids banned jargon in primary UI keys', () => {
    const trKeys = Object.keys(TRANSLATIONS.tr).sort();
    expect(trKeys).toEqual(Object.keys(TRANSLATIONS.en).sort());
    expect(trKeys).toEqual(Object.keys(TRANSLATIONS.ja).sort());
    for (const dict of [TRANSLATIONS.tr, TRANSLATIONS.en, TRANSLATIONS.ja]) {
      const primaryKeys = Object.entries(dict).filter(
        ([k]) => !k.startsWith('settings.advanced') && !k.startsWith('auth.setup'),
      );
      for (const [, val] of primaryKeys) {
        expect(val).not.toMatch(/MTProto|api_hash|StringSession|messageId/i);
      }
    }
  });
});
