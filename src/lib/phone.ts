export interface CountryCodeOption {
  code: string;
  dialCode: string;
  label: string;
}

export const COUNTRY_CODES: CountryCodeOption[] = [
  { code: 'TR', dialCode: '+90', label: '🇹🇷 +90' },
  { code: 'US', dialCode: '+1', label: '🇺🇸 +1' },
  { code: 'GB', dialCode: '+44', label: '🇬🇧 +44' },
  { code: 'DE', dialCode: '+49', label: '🇩🇪 +49' },
  { code: 'AZ', dialCode: '+994', label: '🇦🇿 +994' },
  { code: 'NL', dialCode: '+31', label: '🇳🇱 +31' },
  { code: 'FR', dialCode: '+33', label: '🇫🇷 +33' },
  { code: 'OTHER', dialCode: '+', label: '🌍 +' },
];

/**
 * Normalizes user-entered phone numbers into Telegram E.164 format (+countrycode...).
 * If the user starts with '+', their explicit country code is always preserved.
 * Otherwise, the selected dialCode (default '+90') is applied cleanly.
 */
export function normalizePhoneNumber(raw: string, defaultDialCode: string = '+90'): string {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return '';

  if (cleaned.startsWith('+')) {
    return `+${cleaned.slice(1).replace(/\D/g, '')}`;
  }

  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('00') && digits.length > 4) {
    return `+${digits.slice(2)}`;
  }

  const dialDigits = defaultDialCode.replace(/\D/g, '');
  if (!dialDigits) {
    return `+${digits}`;
  }

  // Strip national trunk leading '0' (e.g. TR 0530..., DE 0151..., UK 07...)
  const national = digits.startsWith('0') ? digits.slice(1) : digits;
  if (national.startsWith(dialDigits) && national.length >= dialDigits.length + 7) {
    return `+${national}`;
  }
  return `+${dialDigits}${national}`;
}
