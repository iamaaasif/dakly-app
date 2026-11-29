import {
  knowledgeAnswerSchema,
  knowledgeCsvMaxRows,
  knowledgeKeywordsSchema,
  knowledgeQuestionSchema,
  knowledgeTitleSchema,
  type KnowledgeCsvRowError,
} from '@dakly/contracts/knowledge';

import { csvRecords } from '../../platform/csv-records';
import { knowledgeError } from './knowledge.errors';

export type KnowledgeCsvAnswer = {
  title?: string;
  question: string;
  answer: string;
  keywords: string[];
};

const columnNames = ['title', 'question', 'answer', 'keywords'] as const;

// Keywords share one cell, so a shop can separate them with any of the marks people type,
// including the Bangla comma.
const keywordSeparators = /[,;|،]/;

export function readKnowledgeCsv(csv: string): {
  answers: { row: number; value: KnowledgeCsvAnswer }[];
  errors: KnowledgeCsvRowError[];
} {
  const records = csvRecords(csv);
  const header = records.next().value?.cells.map((cell) => cell.trim().toLowerCase()) ?? [];
  const position = Object.fromEntries(columnNames.map((name) => [name, header.indexOf(name)]));
  if (position.question === -1 || position.answer === -1)
    throw knowledgeError('KNOWLEDGE_CSV_COLUMNS_MISSING');

  const answers: { row: number; value: KnowledgeCsvAnswer }[] = [];
  const errors: KnowledgeCsvRowError[] = [];
  let seen = 0;
  for (const { rowNumber, cells, hasContent } of records) {
    if (!hasContent) continue;
    seen += 1;
    if (seen > knowledgeCsvMaxRows) throw knowledgeError('KNOWLEDGE_CSV_TOO_MANY_ROWS');
    const read = readRow(rowNumber, (name) => cells[position[name]!]?.trim() ?? '');
    if (read.errors.length) errors.push(...read.errors);
    else answers.push({ row: rowNumber, value: read.value });
  }
  if (seen === 0) throw knowledgeError('KNOWLEDGE_CSV_EMPTY');
  return { answers, errors };
}

function readRow(row: number, cell: (name: (typeof columnNames)[number]) => string) {
  const title = cell('title');
  const keywords = cell('keywords')
    .split(keywordSeparators)
    .map((word) => word.trim())
    .filter(Boolean);
  const errors = [
    check(row, 'question', knowledgeQuestionSchema.safeParse(cell('question'))),
    check(row, 'answer', knowledgeAnswerSchema.safeParse(cell('answer'))),
    title ? check(row, 'title', knowledgeTitleSchema.safeParse(title)) : undefined,
    check(row, 'keywords', knowledgeKeywordsSchema.safeParse(keywords)),
  ].filter((error) => error !== undefined);
  const value: KnowledgeCsvAnswer = {
    ...(title ? { title } : {}),
    question: cell('question'),
    answer: cell('answer'),
    keywords,
  };
  return { errors, value };
}

function check(
  row: number,
  column: KnowledgeCsvRowError['column'],
  result: { success: boolean; error?: { issues: { message: string }[] } },
): KnowledgeCsvRowError | undefined {
  if (result.success) return undefined;
  const reason = result.error?.issues[0]?.message ?? 'Invalid';
  return { row, column, message: `${column}: ${reason}` };
}
