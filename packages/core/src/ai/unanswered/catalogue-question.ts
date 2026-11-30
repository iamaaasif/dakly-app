// Price, stock, size and discount come from the catalogue, never from a written answer, so a question about
// them is not collected for the owner to answer. Covers Bangla, Banglish and English wording.
const catalogueWords =
  /দাম|মূল্য|স্টক|সাইজ|ডিসকাউন্ট|\b(price|dam|daam|stock|available|size|discount)\b/iu;

export const isCatalogueQuestion = (question: string): boolean =>
  catalogueWords.test(question.normalize('NFKC'));
