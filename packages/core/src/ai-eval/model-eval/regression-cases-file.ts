import { readFileSync } from 'node:fs';

import { z } from 'zod';

import { goldenCaseSchema, type GoldenCase } from '../golden-case';

// The file is the owner's approved test cases from GET /ai-regression-cases/export.
export function parseRegressionCases(json: string): GoldenCase[] {
  return z.array(goldenCaseSchema).parse(JSON.parse(json));
}

export const readRegressionCases = (path: string) =>
  parseRegressionCases(readFileSync(path, 'utf8'));
