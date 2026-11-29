// The browser states a photo's type and nothing else checks it, so the first bytes must agree.
// This keeps a script or a page renamed .png out of storage and away from the model.
export function matchesImageType(bytes: Uint8Array, contentType: string): boolean {
  const starts = (...signature: number[]) => signature.every((byte, at) => bytes[at] === byte);
  if (contentType === 'image/jpeg') return starts(0xff, 0xd8, 0xff);
  if (contentType === 'image/png') return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  // RIFF, four size bytes, then WEBP.
  if (contentType === 'image/webp')
    return (
      starts(0x52, 0x49, 0x46, 0x46) &&
      [0x57, 0x45, 0x42, 0x50].every((b, at) => bytes[8 + at] === b)
    );
  return false;
}
