// Some formats declare their container type without identifying its tracks.
const containerTypes: Readonly<Record<string, readonly string[]>> = {
  'audio/mp4': ['audio/x-m4a', 'video/mp4'],
  'audio/webm': ['video/webm'],
};

export async function matchesInboundBinaryType(bytes: Uint8Array, declared: string) {
  const { fileTypeFromBuffer } = await import('file-type');
  let detected;
  try {
    detected = await fileTypeFromBuffer(bytes);
  } catch {
    // A truncated or malformed container can fail before it identifies its type.
    return false;
  }
  const mime = detected?.mime.split(';', 1)[0];
  if (!mime) return false;
  if (declared === 'application/msword' && mime === 'application/x-cfb')
    return hasWordStream(bytes);
  return mime === declared || (containerTypes[declared]?.includes(mime) ?? false);
}

const wordStream = Buffer.from('WordDocument\0', 'utf16le');

function hasWordStream(bytes: Uint8Array): boolean {
  // CFB directory entries are 128 bytes and identify their entry type and name length.
  const binary = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 512; offset + 128 <= binary.length; offset += 128) {
    if (
      binary[offset + 66] === 2 &&
      binary.readUInt16LE(offset + 64) === wordStream.length &&
      binary.subarray(offset, offset + wordStream.length).equals(wordStream)
    )
      return true;
  }
  return false;
}
