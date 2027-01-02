export interface CountryCodeOption {
  code: string;
  dialCode: string;
  label: string;
  name: string;
}

export const COUNTRY_CODES: CountryCodeOption[] = [
  { code: 'TR', dialCode: '+90', label: 'TR +90', name: 'Türkiye / Turkey' },
  { code: 'US', dialCode: '+1', label: 'US +1', name: 'ABD / United States' },
  { code: 'JP', dialCode: '+81', label: 'JP +81', name: 'Japonya / Japan / 日本' },
  { code: 'GB', dialCode: '+44', label: 'GB +44', name: 'Birleşik Krallık / United Kingdom' },
  { code: 'DE', dialCode: '+49', label: 'DE +49', name: 'Almanya / Germany' },
  { code: 'AZ', dialCode: '+994', label: 'AZ +994', name: 'Azerbaycan / Azerbaijan' },
  { code: 'NL', dialCode: '+31', label: 'NL +31', name: 'Hollanda / Netherlands' },
  { code: 'FR', dialCode: '+33', label: 'FR +33', name: 'Fransa / France' },
  { code: 'CA', dialCode: '+1', label: 'CA +1', name: 'Kanada / Canada' },
  { code: 'OTHER', dialCode: '+', label: 'INTL +', name: 'Diğer / International' },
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
