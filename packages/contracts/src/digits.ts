const banglaDigits = '০১২৩৪৫৬৭৮৯';

export const toAsciiDigits = (text: string) =>
  text.replace(/[০-৯]/g, (digit) => String(banglaDigits.indexOf(digit)));

export const toBanglaDigits = (text: string) =>
  text.replace(/[0-9]/g, (digit) => banglaDigits.charAt(Number(digit)));
