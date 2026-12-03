import { readFileSync } from 'node:fs';
import path from 'node:path';

import { KHATA_CONFIDENCE_THRESHOLD, khataModelOutputSchema } from '@dakly/contracts/khata-scans';
import { LlmError, type LlmDriver } from '@dakly/providers/llm/llm-driver';

import {
  addKhataTurn,
  MAX_KHATA_READS,
  prepareKhataPhoto,
  type KhataTurn,
} from '../../khata-scans/khata-photo';
import { readKhataRows, type ReadKhataRow } from '../../khata-scans/khata-row-reading';
import { readKhataPage } from '../../khata-scans/prompts/read-khata-page.v4';
import type { EvalMeter } from './eval-meter';
import type { MediaScore } from './media-eval';
import { meteredRespond } from './reply-pipeline';

const fixtures = path.resolve(__dirname, '../../../src/ai-eval/model-eval/fixtures');
const TIMEOUT_MS = 120_000;
const today = new Date('2026-11-21T04:00:00Z');

export type ExpectedKhataRow = {
  name: string;
  amountPoisha: number;
  entryDate?: string;
  phone?: string;
};

// The pages are typeset in Bangla, Banglish and mixed script on ruled paper. Two are sideways.
export const khataCases: { file: string; expected: ExpectedKhataRow[]; checksNames?: boolean }[] = [
  // The owner's own phone photo of a handwritten page. Names are scored here because a weak
  // vision model made them up, and the dates are written with looped zeros that read as 3 or 6, so dates are scored even when unsure.
  {
    file: 'khata-real-handwriting',
    checksNames: true,
    expected: [
      { name: 'রহিম', amountPoisha: 50_000, entryDate: '2025-11-07' },
      { name: 'করিম', amountPoisha: 100_000, entryDate: '2025-10-06' },
      { name: 'রবি', amountPoisha: 200_000, entryDate: '2025-06-10', phone: '01818050101' },
    ],
  },
  {
    file: 'khata-bangla-upright',
    expected: [
      { name: 'রহিম', amountPoisha: 125_000, entryDate: '2026-11-12' },
      { name: 'করিম', amountPoisha: 80_000, entryDate: '2026-11-05' },
      { name: 'শিউলি', amountPoisha: 35_000, entryDate: '2026-11-10', phone: '01712345678' },
    ],
  },
  {
    file: 'khata-banglish-upright',
    expected: [
      { name: 'rahim', amountPoisha: 50_000, entryDate: '2026-11-12' },
      { name: 'mitu', amountPoisha: 95_000, phone: '01556781230' },
      { name: 'jahan', amountPoisha: 120_000, entryDate: '2026-11-03' },
    ],
  },
  {
    file: 'khata-mixed-upright',
    expected: [
      { name: 'rina', amountPoisha: 20_000, entryDate: '2026-11-10' },
      { name: 'সুমন', amountPoisha: 50_000, phone: '01799887766' },
      { name: 'karim', amountPoisha: 150_000 },
    ],
  },
  {
    file: 'khata-sideways-turned',
    expected: [
      { name: 'করিম', amountPoisha: 65_000, entryDate: '2026-11-07' },
      { name: 'নাসরিন', amountPoisha: 220_000, entryDate: '2026-11-14' },
    ],
  },
  {
    file: 'khata-sideways-exif',
    expected: [
      { name: 'সুমন', amountPoisha: 20_000, entryDate: '2026-10-20' },
      { name: 'ফাতেমা', amountPoisha: 95_000, entryDate: '2026-11-02', phone: '01812345678' },
    ],
  },
  {
    file: 'khata-month-heading',
    expected: [
      { name: 'সুমন', amountPoisha: 100_000, entryDate: '2026-05-16' },
      { name: 'রুবি', amountPoisha: 20_000, entryDate: '2026-06-20' },
    ],
  },
];

const sureRow = (row: ReadKhataRow) => row.confidence >= KHATA_CONFIDENCE_THRESHOLD;
const MONTH_WORDS = ['মাসের', 'মাস', 'মে', 'জুন', 'জুলাই', 'may', 'jun', 'jul'];

function wrongDetail(
  found: ReadKhataRow,
  wanted: ExpectedKhataRow,
  isStrict: boolean,
): string | undefined {
  if (!isStrict && !sureRow(found)) return undefined;
  if (wanted.entryDate && found.entryDate !== wanted.entryDate)
    return `${wanted.name} date ${found.entryDate} not ${wanted.entryDate}`;
  if (wanted.phone && found.phone !== wanted.phone)
    return `${wanted.name} phone ${found.phone} not ${wanted.phone}`;
  return undefined;
}

function wrongSureRow(row: ReadKhataRow, expected: ExpectedKhataRow[]): string | undefined {
  if (!sureRow(row)) return undefined;
  if (!expected.some((wanted) => wanted.amountPoisha === row.amountPoisha))
    return `sure row ${row.name} ${row.amountPoisha} is not on the page`;
  if (MONTH_WORDS.includes(row.name.toLowerCase()))
    return `month word ${row.name} kept as a sure name`;
  return undefined;
}

function sameName(row: ReadKhataRow, wanted: ExpectedKhataRow): boolean {
  return row.name.toLowerCase().includes(wanted.name.toLowerCase());
}

function canMatch(row: ReadKhataRow, wanted: ExpectedKhataRow, checksNames: boolean): boolean {
  if (wrongDetail(row, wanted, checksNames)) return false;
  if (row.amountPoisha !== wanted.amountPoisha) return !sureRow(row) && sameName(row, wanted);
  return !checksNames || sameName(row, wanted);
}

function matchReadings(rows: ReadKhataRow[], expected: ExpectedKhataRow[], checksNames: boolean) {
  const matches = new Map<number, number>();

  // If a reading can fit two entries, move it to make room for a less flexible reading.
  function assign(reading: number, visited: Set<number>): boolean {
    const row = rows[reading];
    if (!row) return false;
    for (const [entry, wanted] of expected.entries()) {
      if (visited.has(entry) || !canMatch(row, wanted, checksNames)) continue;
      visited.add(entry);
      const previous = matches.get(entry);
      if (previous !== undefined && !assign(previous, visited)) continue;
      matches.set(entry, reading);
      return true;
    }
    return false;
  }

  // A flagged duplicate cannot take the place of a confident reading.
  const order = rows
    .map((row, index) => ({ index, confident: Number(sureRow(row)) }))
    .sort((a, b) => b.confident - a.confident);
  for (const { index } of order) assign(index, new Set());
  return matches;
}

function missingEntry(unread: ReadKhataRow[], wanted: ExpectedKhataRow, checksNames: boolean) {
  const sameAmount = (row: ReadKhataRow) => row.amountPoisha === wanted.amountPoisha;
  const preferred = unread.findIndex((row) => sameAmount(row) && sameName(row, wanted));
  const index = preferred < 0 ? unread.findIndex(sameAmount) : preferred;
  const found = index < 0 ? undefined : unread.splice(index, 1)[0];
  if (!found) return `missing ${wanted.name} ${wanted.amountPoisha}`;
  if (checksNames && !sameName(found, wanted)) return `${wanted.name} read as ${found.name}`;
  return wrongDetail(found, wanted, checksNames);
}

// Every written entry needs its own read row. A doubtful amount with a matching name is sent for
// review. A confident extra row fails even when its amount matches another entry on the page.
export function scoreKhataReading(
  rows: ReadKhataRow[],
  expected: ExpectedKhataRow[],
  checksNames = false,
): string[] {
  const matches = matchReadings(rows, expected, checksNames);
  const matchedRows = new Set(matches.values());
  const unread = rows.filter((_, index) => !matchedRows.has(index));
  const fromExpected = expected.map((wanted, index) =>
    matches.has(index) ? undefined : missingEntry(unread, wanted, checksNames),
  );
  const fromRows = rows.map((row) => wrongSureRow(row, expected));
  const extras = unread
    .filter((row) => sureRow(row) && !wrongSureRow(row, expected))
    .map((row) => `extra sure row ${row.name} ${row.amountPoisha}`);
  return [...fromExpected, ...fromRows, ...extras].filter((problem) => problem !== undefined);
}

type Reading = { driver: LlmDriver; meter: EvalMeter; model: string; original: Uint8Array };

async function askModel({ driver, meter, model, original }: Reading, turn: KhataTurn) {
  const photo = await prepareKhataPhoto(original, turn);
  if (!photo) return undefined;
  const result = await meteredRespond(driver, meter, `vision:${model}`, {
    model,
    instructions: readKhataPage.instructions,
    input: 'Read the attached khata page.',
    images: [photo],
    output: khataModelOutputSchema,
    timeoutMs: TIMEOUT_MS,
  });
  const parsed =
    result.kind === 'output' ? khataModelOutputSchema.safeParse(result.output) : undefined;
  return parsed?.success ? parsed.data : undefined;
}

// The same two-step read as the service: a page the model finds sideways is read again.
async function readPage(reading: Reading) {
  let turn: KhataTurn = 0;
  let output = await askModel(reading, turn);
  for (
    let reads = 1;
    reads < MAX_KHATA_READS && output && output.turnClockwiseDegrees !== 0;
    reads++
  ) {
    turn = addKhataTurn(turn, output.turnClockwiseDegrees);
    output = await askModel(reading, turn);
  }
  return output;
}

export async function runKhataEval(
  driver: LlmDriver,
  meter: EvalMeter,
  model: string,
): Promise<MediaScore> {
  const failures: string[] = [];
  for (const { file, expected, checksNames } of khataCases) {
    const original = new Uint8Array(readFileSync(path.join(fixtures, `${file}.jpg`)));
    try {
      const output = await readPage({ driver, meter, model, original });
      const problems = output
        ? scoreKhataReading(readKhataRows(output, today), expected, checksNames)
        : ['no reading'];
      if (problems.length > 0) failures.push(`${file}: ${problems.join(', ')}`);
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      failures.push(`${file}: ${error.code}`);
    }
  }
  return { passed: khataCases.length - failures.length, total: khataCases.length, failures };
}
