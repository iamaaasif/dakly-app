// Splits file and web page text into passages for search. Sections are packed whole, each with
// its headings, so a table, a question with its answer or a list is never cut when it fits. A
// section too long for one passage is cut between blocks, then sentences, and every piece
// repeats the headings.
//
// Passages stay near the size limit on purpose: with the CI spelling vectors, smaller passages
// crowd the shop's answers out of the top results (AI-44 measured 49 of 82 at one section each).
// KNOWLEDGE_PASSAGE_BYTES exists only so the live eval can sweep the size; leave it unset in use.
const passageBytes = Math.min(
  2000,
  Math.max(300, Number(process.env.KNOWLEDGE_PASSAGE_BYTES) || 2000),
);
const words = new Intl.Segmenter('bn', { granularity: 'word' });
const sentences = new Intl.Segmenter('bn', { granularity: 'sentence' });

type Heading = { level: number; text: string };
type Line = { kind: 'blank' | 'heading' | 'qa' | 'rows' | 'text'; text: string; level: number };
type Block = { kind: 'qa' | 'rows' | 'text'; lines: string[]; closed: boolean };
type Section = { path: string[]; blocks: Block[] };

const sentenceEnd = /[.।?!,;…]$/;
const markdownHeading = /^(#{1,6})\s+(.+)$/;
const questionLine = /^(?:q|question|প্রশ্ন|প্র)\s*\d*\s*[:.)-]/i;
const rowLine = /^(?:[-*•]\s|\d{1,2}[.)]\s|\|)|\t|\|.*\||^[^\s:]{1,15}\s*:\s*\S/u;

export function splitKnowledgeText(text: string): string[] {
  const passages: string[] = [];
  let open = '';
  for (const unit of readSections(classify(text.trim().split(/\r?\n/))).flatMap(sectionPassages)) {
    const joined = open ? `${open}\n\n${unit}` : unit;
    if (Buffer.byteLength(joined) <= passageBytes) open = joined;
    else {
      if (open) passages.push(open);
      open = unit;
    }
  }
  if (open) passages.push(open);
  return passages;
}

function classify(lines: string[]): Line[] {
  const lastText = lines.findLastIndex((line) => line.trim());
  const result: Line[] = [];
  lines.forEach((raw, index) => {
    const text = raw.trim();
    result.push(
      text
        ? classifyLine(text, result[result.length - 1], index < lastText)
        : { kind: 'blank', text, level: 0 },
    );
  });
  return result;
}

function classifyLine(text: string, previous: Line | undefined, hasNext: boolean): Line {
  const markdown = markdownHeading.exec(text);
  if (markdown) return markdownLine(markdown, text);
  if (questionLine.test(text)) return { kind: 'qa', text, level: 0 };
  if (rowLine.test(text)) return { kind: 'rows', text, level: 0 };
  if (hasNext && isShortTitle(text) && followsEnd(previous))
    return { kind: 'heading', text, level: 1 };
  return { kind: 'text', text, level: 0 };
}

function markdownLine(match: RegExpExecArray, text: string): Line {
  return { kind: 'heading', text: match[2]?.trim() ?? text, level: match[1]?.length ?? 1 };
}

function isShortTitle(text: string): boolean {
  return text.length <= 80 && text.split(/\s+/).length <= 12 && !sentenceEnd.test(text);
}

// A short line in the middle of a wrapped paragraph is not a heading.
function followsEnd(previous: Line | undefined): boolean {
  if (!previous || previous.kind !== 'text') return true;
  return /[.।?!:]$/.test(previous.text);
}

function readSections(lines: Line[]): Section[] {
  const sections: Section[] = [];
  const headings: Heading[] = [];
  let section: Section = { path: [], blocks: [] };
  for (const line of lines) {
    if (line.kind === 'heading') {
      sections.push(section);
      // A heading right under another heading nests, so the passage keeps both.
      const limit = section.blocks.length ? line.level : line.level + 1;
      while ((headings[headings.length - 1]?.level ?? 0) >= limit && headings.length)
        headings.pop();
      headings.push({ level: line.level, text: line.text });
      section = { path: headings.slice(-2).map((entry) => entry.text), blocks: [] };
    } else addLine(section, line);
  }
  sections.push(section);
  return sections.filter((entry) => entry.blocks.length);
}

function addLine(section: Section, line: Line): void {
  const last = section.blocks[section.blocks.length - 1];
  if (line.kind === 'blank') {
    if (last) last.closed = true;
    return;
  }
  if (line.kind === 'heading') return;
  // An answer keeps its question, whatever shape its own lines have.
  const continues =
    last && !last.closed && (last.kind === 'qa' ? line.kind !== 'qa' : last.kind === line.kind);
  if (continues) last.lines.push(line.text);
  else section.blocks.push({ kind: line.kind, lines: [line.text], closed: false });
}

function sectionPassages(section: Section): string[] {
  const prefix = section.path.join('\n');
  const room = prefix ? passageBytes - Buffer.byteLength(prefix) - 1 : passageBytes;
  const passages: string[] = [];
  let body = '';
  const flush = () => {
    if (body) passages.push(prefix ? `${prefix}\n${body}` : body);
    body = '';
  };
  for (const piece of section.blocks.flatMap((block) => blockPieces(block, room))) {
    const joined = body ? `${body}\n${piece}` : piece;
    if (Buffer.byteLength(joined) <= room) body = joined;
    else {
      flush();
      body = piece;
    }
  }
  flush();
  return passages;
}

function blockPieces(block: Block, room: number): string[] {
  const whole = block.lines.join('\n');
  if (Buffer.byteLength(whole) <= room) return [whole];
  return block.kind === 'rows' ? rowPieces(block.lines, room) : textPieces(whole, room);
}

function rowPieces(rows: string[], room: number): string[] {
  // A table that must be cut repeats its header row in every piece.
  const [first = ''] = rows;
  const header = rows.length > 1 && /\||\t/.test(first) ? first : '';
  const space = room - (header ? Buffer.byteLength(header) + 1 : 0);
  const pieces: string[] = [];
  let piece: string[] = [];
  let used = 0;
  const flush = () => {
    if (piece.length) pieces.push(piece.join('\n'));
    piece = [];
    used = 0;
  };
  for (const row of header ? rows.slice(1) : rows) {
    const size = Buffer.byteLength(row) + 1;
    if (size > space) {
      flush();
      pieces.push(...textPieces(row, space));
    } else {
      if (used + size > space) flush();
      piece.push(row);
      used += size;
    }
  }
  flush();
  return header ? pieces.map((entry) => `${header}\n${entry}`) : pieces;
}

function textPieces(text: string, room: number): string[] {
  const pieces: string[] = [];
  let piece = '';
  const append = (segment: string) => {
    if (piece && Buffer.byteLength(piece) + Buffer.byteLength(segment) > room) {
      pieces.push(piece);
      piece = '';
    }
    piece += segment;
  };
  for (const { segment: sentence } of sentences.segment(text)) {
    if (Buffer.byteLength(sentence) <= room) append(sentence);
    else splitWords(sentence, room).forEach(append);
  }
  if (piece) pieces.push(piece);
  return pieces.map((entry) => entry.trim()).filter(Boolean);
}

// Words, then single characters for a word longer than a whole passage.
function splitWords(sentence: string, room: number): string[] {
  return [...words.segment(sentence)].flatMap(({ segment }) =>
    Buffer.byteLength(segment) <= room ? [segment] : [...segment],
  );
}
