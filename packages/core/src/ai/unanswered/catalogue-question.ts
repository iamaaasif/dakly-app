// Price, stock and size come from the catalogue, never from a written answer, so a question about
// them is not collected for the owner to answer. Covers Bangla, Banglish and English wording.
const catalogueWords =
  /দাম|মূল্য|কত\s*টাকা|টাকা\s*কত|স্টক|সাইজ|ডিসকাউন্ট|\b(price|dam|daam|rate|cost|koto|kotto|stock|available|size|discount|taka)\b/iu;

export const isCatalogueQuestion = (question: string): boolean =>
  catalogueWords.test(question.normalize('NFKC'));
