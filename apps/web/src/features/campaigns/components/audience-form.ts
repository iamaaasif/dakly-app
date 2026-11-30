export type AudienceForm = { includeSegmentIds: string[]; excludeSegmentIds: string[] };

// A draft reaches at most ten segments and leaves out at most ten, as the API allows.
export const maxSegments = 10;
