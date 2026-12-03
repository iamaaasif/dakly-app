import { Inject, Injectable } from '@nestjs/common';

import type { MalwareScanDriver } from '@dakly/providers/malware-scan/malware-scan-driver';

export const MALWARE_SCAN_DRIVER = Symbol('MALWARE_SCAN_DRIVER');

type SafeDocument =
  | { kind: 'pdf' }
  | { kind: 'text'; text: string }
  | { kind: 'invalid' | 'infected' | 'unavailable' };

const pdfSignature = Buffer.from('%PDF-');

@Injectable()
export class UploadSafetyService {
  constructor(@Inject(MALWARE_SCAN_DRIVER) private readonly scanner: MalwareScanDriver) {}

  async screenDocument(bytes: Uint8Array, contentType: string): Promise<SafeDocument> {
    const document = documentOf(bytes, contentType);
    if (document.kind === 'invalid') return document;
    const verdict = await this.scanner.scan(bytes);
    return verdict === 'clean' ? document : { kind: verdict };
  }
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
