import type { AudienceValues } from './changed-audience';

export type AudienceForm = AudienceValues;

// A draft reaches at most ten segments and leaves out at most ten, as the API allows.
export const maxSegments = 10;

// The design's one choice for skipping recent buyers; the API takes any number up to 90.
export const recentBuyerDays = 7;
