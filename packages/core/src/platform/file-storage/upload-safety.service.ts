import { Inject, Injectable } from '@nestjs/common';
import sharp from 'sharp';

import type { MalwareScanDriver } from '@dakly/providers/malware-scan/malware-scan-driver';

export const MALWARE_SCAN_DRIVER = Symbol('MALWARE_SCAN_DRIVER');

type SafeDocument =
  | { kind: 'pdf' }
  | { kind: 'text'; text: string }
  | { kind: 'invalid' | 'infected' | 'unavailable' };

type SafeImage =
  | { kind: 'image'; bytes: Uint8Array }
  | { kind: 'invalid' | 'infected' | 'unavailable' | 'too_large' };

const imageFormats = new Map<string, 'jpeg' | 'png' | 'gif' | 'webp'>([
  ['image/jpeg', 'jpeg'],
  ['image/png', 'png'],
  ['image/gif', 'gif'],
  ['image/webp', 'webp'],
]);
const maxImagePixels = 24_000_000;
const jpegHeader = Buffer.from([0xff, 0xd8, 0xff]);
const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const pdfSignature = Buffer.from('%PDF-');

@Injectable()
export class UploadSafetyService {
  constructor(@Inject(MALWARE_SCAN_DRIVER) private readonly scanner: MalwareScanDriver) {}

  async screenImage(bytes: Uint8Array, contentType: string, maxBytes: number): Promise<SafeImage> {
    const format = imageFormats.get(contentType);
    if (!format) return { kind: 'invalid' };
    if (bytes.byteLength > maxBytes) return { kind: 'too_large' };
    if (!matchesImageHeader(bytes, format)) return { kind: 'invalid' };
    const verdict = await this.scanner.scan(bytes);
    if (verdict !== 'clean') return { kind: verdict };

    // Keep only decoded pixels before making a photo available to the inbox or model.
    try {
      const source = sharp(bytes, { animated: true, limitInputPixels: maxImagePixels });
      const metadata = await source.metadata();
      if (metadata.format !== format) return { kind: 'invalid' };
      const normalized = await source.autoOrient().toFormat(format).toBuffer();
      return normalized.byteLength <= maxBytes
        ? { kind: 'image', bytes: normalized }
        : { kind: 'too_large' };
    } catch {
      return { kind: 'invalid' };
    }
  }

  scan(bytes: Uint8Array) {
    return this.scanner.scan(bytes);
  }

  async screenDocument(bytes: Uint8Array, contentType: string): Promise<SafeDocument> {
    const document = documentOf(bytes, contentType);
    if (document.kind === 'invalid') return document;
    const verdict = await this.scanner.scan(bytes);
    return verdict === 'clean' ? document : { kind: verdict };
  }
}

function matchesImageHeader(bytes: Uint8Array, format: 'jpeg' | 'png' | 'gif' | 'webp') {
  const header = Buffer.from(bytes.subarray(0, 12));
  if (format === 'jpeg') return header.subarray(0, jpegHeader.length).equals(jpegHeader);
  if (format === 'png') return header.subarray(0, pngHeader.length).equals(pngHeader);
  if (format === 'gif') return ['GIF87a', 'GIF89a'].includes(header.toString('latin1', 0, 6));
  // The WebP signature follows the RIFF size field.
  return header.toString('latin1', 0, 4) === 'RIFF' && header.toString('latin1', 8) === 'WEBP';
}

function documentOf(bytes: Uint8Array, contentType: string): SafeDocument {
  const pdf = Buffer.from(bytes.subarray(0, pdfSignature.length)).equals(pdfSignature);
  if (contentType === 'application/pdf') return { kind: pdf ? 'pdf' : 'invalid' };
  if (pdf || contentType !== 'text/plain') return { kind: 'invalid' };
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return text.includes('\0') ? { kind: 'invalid' } : { kind: 'text', text };
  } catch {
    return { kind: 'invalid' };
  }
}
