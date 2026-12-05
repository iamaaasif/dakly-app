import { describe, expect, it } from 'vitest';

import { detectCustomerVoiceType } from './customer-voice';

describe('detectCustomerVoiceType', () => {
  it.each([
    ['audio/webm', [0x1a, 0x45, 0xdf, 0xa3]],
    ['audio/mp4', [0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]],
    ['audio/ogg', [0x4f, 0x67, 0x67, 0x53]],
    ['audio/wav', [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]],
    ['audio/mpeg', [0x49, 0x44, 0x33]],
    ['audio/mpeg', [0xff, 0xfb, 0x90, 0x64]],
  ] as const)('recognises %s from its header', (type, header) => {
    expect(detectCustomerVoiceType(Uint8Array.from(header))).toBe(type);
  });

  it.each([
    { header: [0x4f, 0x67, 0x67] },
    { header: [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50] },
    { header: [0xff, 0xf1, 0x50, 0x00] },
  ])('does not identify an incomplete or unsupported header ($header)', ({ header }) => {
    expect(detectCustomerVoiceType(Uint8Array.from(header))).toBeUndefined();
  });
});
