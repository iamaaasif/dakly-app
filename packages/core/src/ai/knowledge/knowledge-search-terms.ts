// Words that open or end almost any customer question. Left in, they match most passages and
// bury the word that names the topic. Listed in English, Banglish and Bangla.
const fillerWords = new Set([
  ...['the', 'a', 'an', 'is', 'are', 'do', 'does', 'can', 'could', 'i', 'you', 'we', 'my', 'your'],
  ...['to', 'of', 'for', 'in', 'on', 'at', 'it', 'this', 'that', 'how', 'what', 'will', 'please'],
  ...['me', 'with', 'and', 'or', 'if', 'not', 'be', 'have', 'has', 'from', 'by', 'as', 'there'],
  ...['ki', 'ke', 'kemon', 'ache', 'achhe', 'hobe', 'hoy', 'hole', 'jabe', 'jay', 'dibo', 'den'],
  ...['diben', 'dite', 'dewa', 'deya', 'pabo', 'ami', 'amar', 'apni', 'apnar', 'apnara', 'amra'],
  ...['er', 'te', 'ta', 'naki', 'na', 'vai', 'bhai', 'apu', 'ar', 'kore', 'korte', 'chai', 'koto'],
  ...['কি', 'কী', 'কত', 'আছে', 'হবে', 'হয়', 'হলে', 'যাবে', 'দেন', 'দিবেন', 'দিতে', 'পাবো', 'পাব'],
  ...['আমি', 'আমার', 'আপনি', 'আপনার', 'আপনাদের', 'এর', 'টা', 'না', 'কেন', 'করে', 'করতে', 'চাই'],
]);

const wordPattern = /[\p{L}\p{M}\p{N}]+/gu;

// Keeps the question as typed when every word is filler, so a short question still searches.
export function withoutFillerWords(query: string): string {
  const words = query.normalize('NFC').match(wordPattern) ?? [];
  const meaningful = words.filter((word) => !fillerWords.has(word.toLowerCase()));
  return meaningful.length ? meaningful.join(' ') : query;
}
