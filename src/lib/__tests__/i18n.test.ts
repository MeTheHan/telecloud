import { describe, it, expect } from 'vitest';
import { t, DEFAULT_LOCALE, TRANSLATIONS } from '../i18n';

describe('i18n', () => {
  it('defaults to Turkish and interpolates params', () => {
    expect(DEFAULT_LOCALE).toBe('tr');
    expect(t('transfer.floodWait', 'tr', { seconds: 15 })).toContain('15');
    expect(t('nav.myFiles', 'en')).toBe('My Files');
  });

  it('has identical key sets for tr and en and avoids banned jargon in primary UI keys', () => {
    expect(Object.keys(TRANSLATIONS.tr).sort()).toEqual(Object.keys(TRANSLATIONS.en).sort());
    const primaryKeys = Object.entries(TRANSLATIONS.tr).filter(
      ([k]) => !k.startsWith('settings.advanced') && !k.startsWith('auth.setup'),
    );
    for (const [, val] of primaryKeys) {
      expect(val).not.toMatch(/MTProto|api_hash|StringSession|messageId/i);
    }
  });
});
