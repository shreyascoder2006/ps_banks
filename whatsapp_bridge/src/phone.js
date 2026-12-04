// Phone numbers as WhatsApp wants them: country code + number, digits only, no '+'.
//
// People type "+91 98765 43210", "09876543210" or just "9876543210". A 10-digit number
// sent without its country code is read by WhatsApp as a number in another country (98... is
// Iran), so the pairing code goes nowhere. A bare 10-digit number gets DEFAULT_COUNTRY_CODE.

/** Digits WhatsApp expects, or '' when the input has no digits. */
export function normalizePhone(input, defaultCountryCode = '91') {
  let d = String(input ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2); // international prefix: 0091...
  if (defaultCountryCode) {
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1); // trunk prefix: 098765 43210
    if (d.length === 10) d = defaultCountryCode + d;
  }
  return d;
}

/** True when the digits can be a full international number (E.164: at most 15 digits). */
export const plausiblePhone = (digits) => /^[1-9]\d{7,14}$/.test(String(digits ?? ''));

