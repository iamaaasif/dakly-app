import { toAsciiDigits } from './digits';

// A polished text may drop words but never add a number or link the person did not type.
export function keepsFacts(draft: string, polished: string): boolean {
  const facts = (text: string) =>
    toAsciiDigits(text.normalize('NFKC')).match(/https?:\/\/\S+|\d+/gu) ?? [];
  const typed = new Set(facts(draft));
  return facts(polished).every((fact) => typed.has(fact));
}
