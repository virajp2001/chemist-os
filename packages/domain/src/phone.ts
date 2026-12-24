/** An Indian mobile number in E.164 form, e.g. "+919876543210". */
export type IndianMobile = string & { readonly __brand: 'IndianMobile' };

const SEPARATORS = /[\s\-().]/g;
const TEN_DIGIT_MOBILE = /^[6-9]\d{9}$/;

/**
 * Normalise what a user types into E.164, or return null if it is not an Indian mobile number.
 * Accepts "98765 43210", "098765-43210", "+91 98765 43210", "919876543210".
 * Indian mobile numbers have 10 digits and start with 6, 7, 8 or 9.
 */
export function normalizeIndianMobile(input: string): IndianMobile | null {
  let digits = input.trim().replace(SEPARATORS, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return TEN_DIGIT_MOBILE.test(digits) ? (`+91${digits}` as IndianMobile) : null;
}

/** "+919876543210" → "+91 ******3210". Safe to show on screen; still not for logs. */
export function maskPhone(phone: string): string {
  const last4 = phone.slice(-4);
  return `+91 ******${last4}`;
}
