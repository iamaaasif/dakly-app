const hiddenElements =
  /<(script|style|noscript|template|svg|head|iframe|title)\b[\s\S]*?<\/\1\s*>/gi;
const blockElements =
  /<\/?(p|div|section|article|header|footer|main|nav|aside|li|ul|ol|table|tr|h[1-6]|br|hr|blockquote|pre|form)\b[^>]*>/gi;
const namedEntities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  taka: '৳',
};

export type PageText = { title: string | null; text: string };

export function extractPageText(html: string): PageText {
  const title = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1];
  const text = decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(hiddenElements, ' ')
      .replace(blockElements, '\n')
      .replace(/<[^>]*>/g, ' '),
  )
    .replaceAll('\u0000', '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  const cleanTitle = title ? decodeEntities(title).replace(/\s+/g, ' ').trim() : '';
  return { title: cleanTitle || null, text };
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code =
        name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isInteger(code) &&
        code > 0 &&
        code <= 0x10ffff &&
        !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : ' ';
    }
    return namedEntities[name.toLowerCase()] ?? whole;
  });
}
