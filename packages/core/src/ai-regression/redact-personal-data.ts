const digit = '[0-9০-৯]';
// A Bangladesh mobile number in any common spelling: 01712345678, +880 1712-345678, ০১৭১২৩৪৫৬৭৮.
const mobileNumber = new RegExp(
  `(?<!${digit})(?:\\+?[8৮][8৮][ -]?)?[0০][1১][3-9৩-৯](?:[ -]?${digit}){8}(?!${digit})`,
  'g',
);
// An order, account or transaction number. Prices are at most five digits, so six or more is not one.
const longNumber = new RegExp(`${digit}{6,}`, 'g');
const emailAddress = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const webLink = /(?:https?:\/\/|www\.)\S+/gi;

const escapeForPattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Names are matched by their words so "Rahim" alone is caught as well as "Rahim Uddin".
function namePattern(names: string[]) {
  const words = names
    .flatMap((name) => name.split(/\s+/))
    .filter((word) => word.length >= 3)
    .map(escapeForPattern);
  if (words.length === 0) return null;
  return new RegExp(`(?<![\\p{L}\\p{M}])(?:${words.join('|')})`, 'giu');
}

// Removes what identifies a customer before a chat line is kept as a test case. Addresses cannot
// be found reliably, so the owner reads every case before it is used.
export function redactPersonalData(text: string, customerNames: string[] = []): string {
  const nameRule = namePattern(customerNames);
  const redacted = text
    .replace(emailAddress, '[email]')
    .replace(webLink, '[link]')
    .replace(mobileNumber, '[phone]')
    .replace(longNumber, '[number]');
  return nameRule ? redacted.replace(nameRule, '[name]') : redacted;
}
