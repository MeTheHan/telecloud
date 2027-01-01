import { describe, it, expect } from 'vitest';
import { normalizePhoneNumber } from '../phone';

describe('normalizePhoneNumber', () => {
  it('auto-normalizes Turkish numbers with or without leading 0, +90, or spaces', () => {
    expect(normalizePhoneNumber('0555 123 45 67', '+90')).toBe('+905551234567');
    expect(normalizePhoneNumber('5551234567', '+90')).toBe('+905551234567');
    expect(normalizePhoneNumber('905551234567', '+90')).toBe('+905551234567');
    expect(normalizePhoneNumber('+90 (555) 123-45-67', '+90')).toBe('+905551234567');
  });

  it('supports +1 and other international numbers both via explicit + and selected country code', () => {
    expect(normalizePhoneNumber('+1 (555) 123-4567', '+90')).toBe('+15551234567');
    expect(normalizePhoneNumber('555 123 4567', '+1')).toBe('+15551234567');
    expect(normalizePhoneNumber('+44 7700 900077', '+90')).toBe('+447700900077');
    expect(normalizePhoneNumber('0151 23456789', '+49')).toBe('+4915123456789');
  });
});
