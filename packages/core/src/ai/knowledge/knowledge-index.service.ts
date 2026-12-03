import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { getResolvedPDFJS } from 'unpdf';
import { z } from 'zod';

import { knowledgeFileBytes } from '@dakly/contracts/knowledge';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import { LlmError } from '@dakly/providers/llm/llm-driver';

import { Clock } from '../../platform/clock';
import { StoreTransaction } from '../../platform/database/store-transaction';
import { AppError } from '../../platform/errors/app-error';
import { FILE_STORAGE_DRIVER } from '../../platform/file-storage/file-storage.provider';
import { UploadSafetyService } from '../../platform/file-storage/upload-safety.service';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { AiService } from '../ai.service';
import { knowledgeError } from './knowledge.errors';
import {
  KnowledgeRepository,
  type KnowledgeChunk,
  type KnowledgeItem,
} from './knowledge.repository';
import { readScannedPdfV1 } from './prompts/read-scanned-pdf.v1';
import { WebPageFetcher } from './web-page/web-page-fetcher';

const textLimit = 200_000;
// Reading a picture costs far more than reading text, so only short scans are read.
const scannedPageLimit = 20;
// A page with fewer letters than this has no text layer worth keeping.
const minimumLettersPerPage = 10;
const scannedTextSchema = z.strictObject({ text: z.string() });

type FileText = ({ text: string } | { rejection: string } | { scannerUnavailable: true }) & {
  sha256?: Buffer;
};
type PdfText = { text: string; pageCount: number } | { rejection: string };

@Injectable()
export class KnowledgeIndexService {
  constructor(
    @Inject(KnowledgeRepository) private readonly repository: KnowledgeRepository,
    @Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(WebPageFetcher) private readonly pages: WebPageFetcher,
    @Inject(UploadSafetyService) private readonly uploads: UploadSafetyService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async index(
    storeId: string,
    itemId: string,
    attempt: { revision: string; finalAttempt: boolean },
  ): Promise<void> {
    const item = await this.repository.find(storeId, itemId);
    if (!isCurrentRevision(item, attempt.revision)) return;
    const source = await this.sourceText(storeId, item, attempt.finalAttempt);
    if ('scannerUnavailable' in source) {
      // Another active item may already use this file. A scanner outage says nothing about it.
      await this.repository.finishIndex(storeId, item.id, item.updatedAt, { chunks: [] });
      return;
    }
    const rejection = 'rejection' in source ? source.rejection : 'knowledge_file_empty';
    const passages =
      'text' in source ? splitKnowledgeText(source.text.replaceAll('\u0000', '')) : [];

    const chunks = await this.embedPassages(storeId, passages, attempt.finalAttempt);
    const result = chunks
      ? { chunks, file: { rejection: chunks.length ? null : rejection, sha256: source.sha256 } }
      : { chunks: [], file: source.sha256 && { sha256: source.sha256 } };
    await this.transaction.run(storeId, async () => {
      const committed = await this.repository.finishIndex(storeId, item.id, item.updatedAt, result);
      if (committed && result.chunks.length) {
        await this.outbox.publish({
          type: 'knowledge.index_succeeded',
          storeId,
          occurredAt: this.clock.now().toISOString(),
          payload: { knowledgeItemId: item.id },
        });
      }
    });
  }

  private async embedPassages(
    storeId: string,
    passages: string[],
    finalAttempt: boolean,
  ): Promise<KnowledgeChunk[] | null> {
    const chunks: KnowledgeChunk[] = [];
    try {
      for (let start = 0; start < passages.length; start += 64)
        chunks.push(...(await this.embedBatch(storeId, passages.slice(start, start + 64))));
      return chunks;
    } catch (error) {
      if (!finalAttempt || !isIndexAiFailure(error)) throw error;
      return null;
    }
  }

  private async embedBatch(storeId: string, passages: string[]): Promise<KnowledgeChunk[]> {
    const { embeddings, model, usage } = await this.ai.embed(storeId, passages);
    const totalBytes = Buffer.byteLength(passages.join(''));
    let remaining = usage.inputTokens;
    return passages.map((content, index) => {
      const embedding = embeddings[index];
      if (!embedding) throw new Error('Embedding result is missing a vector');
      const tokenCount =
        index === passages.length - 1
          ? remaining
          : Math.floor((usage.inputTokens * Buffer.byteLength(content)) / totalBytes);
      remaining -= tokenCount;
      return { content, embedding, embeddingModel: model, tokenCount };
    });
  }

  private async sourceText(
    storeId: string,
    item: KnowledgeItem,
    finalAttempt: boolean,
  ): Promise<FileText> {
    if (item.fileId) return this.fileText(storeId, item.fileId, finalAttempt);
    if (item.sourceUrl) return this.pageText(item.sourceUrl, finalAttempt);
    return { text: policyText(item) };
  }

  private async pageText(link: string, finalAttempt: boolean): Promise<FileText> {
    const page = await this.pages.fetch(link);
    if (page.kind === 'rejected') {
      // A site that is down for a moment is tried again; the other reasons will not change.
      if (!finalAttempt && (page.reason === 'timeout' || page.reason === 'unreachable'))
        throw new Error(`The page could not be reached: ${page.reason}`);
      return { rejection: `web_page_${page.reason}` };
    }
    const text = [page.title, page.text].filter(Boolean).join('\n');
    return { text: text.slice(0, textLimit) };
  }

  private async fileText(
    storeId: string,
    fileId: string,
    finalAttempt: boolean,
  ): Promise<FileText> {
    const file = await this.repository.findFile(storeId, fileId);
    if (!file) return { rejection: 'knowledge_file_missing' };
    if (file.sizeBytes > knowledgeFileBytes) return { rejection: 'knowledge_file_size_limit' };
    const stored = await this.storage.readBytes(file.objectKey, file.sizeBytes);
    if (stored.kind === 'too_large') return { rejection: 'knowledge_file_size_limit' };
    if (stored.kind === 'missing') return { rejection: 'knowledge_file_missing' };
    const sha256 = createHash('sha256').update(stored.bytes).digest();
    if (stored.bytes.length !== file.sizeBytes)
      return { rejection: 'knowledge_file_invalid', sha256 };
    const source = await this.readScreenedDocument(
      storeId,
      stored.bytes,
      file.contentType,
      finalAttempt,
    );
    return { ...source, sha256 };
  }

  private async readScreenedDocument(
    storeId: string,
    bytes: Uint8Array,
    contentType: string,
    finalAttempt: boolean,
  ): Promise<FileText> {
    const document = await this.uploads.screenDocument(bytes, contentType);
    if (document.kind === 'pdf') return this.pdfText(storeId, bytes, finalAttempt);
    if (document.kind === 'text')
      return document.text.length > textLimit
        ? { rejection: 'knowledge_file_text_limit' }
        : { text: document.text };
    if (document.kind === 'unavailable') {
      if (!finalAttempt) throw knowledgeError('KNOWLEDGE_SCAN_UNAVAILABLE');
      return { scannerUnavailable: true };
    }
    return { rejection: `knowledge_file_${document.kind}` };
  }

  private async pdfText(
    storeId: string,
    bytes: Uint8Array,
    finalAttempt: boolean,
  ): Promise<FileText> {
    const layer = await readPdf(bytes).catch(() => ({ rejection: 'knowledge_file_invalid' }));
    if ('rejection' in layer || !isScanned(layer)) return layer;
    return this.readScan(storeId, bytes, layer, finalAttempt);
  }

  // A scan has pictures and no text layer, so the model reads it. It runs outside any
  // transaction, and outside the chat allowance, like reading a product photo.
  private async readScan(
    storeId: string,
    bytes: Uint8Array,
    layer: { text: string; pageCount: number },
    finalAttempt: boolean,
  ): Promise<FileText> {
    // A long file with some text keeps that text rather than paying to read every page.
    if (layer.pageCount > scannedPageLimit)
      return layer.text.trim() ? layer : { rejection: 'knowledge_file_scan_page_limit' };
    const result = await this.ai.run(storeId, {
      tier: 'vision',
      purpose: 'read_scanned_pdf',
      prompt: readScannedPdfV1,
      input: JSON.stringify({ pages: layer.pageCount }),
      images: [{ contentType: 'application/pdf', bytes }],
      output: scannedTextSchema,
    });
    if (result.kind === 'output') {
      const text = result.output.text.slice(0, textLimit);
      return text.trim() ? { text } : { rejection: 'knowledge_file_scan_unreadable' };
    }
    // A model that is down for a moment is tried again; a scan it cannot read will not change.
    const code = result.kind === 'failure' ? result.code : undefined;
    if (!finalAttempt && code && retryableScanFailures.has(code))
      throw new Error(`The scan could not be read: ${code}`);
    return { rejection: 'knowledge_file_scan_unavailable' };
  }
}

const retryableScanFailures = new Set([
  'AI_PAUSED',
  'AI_STORE_BUSY',
  'LLM_TIMEOUT',
  'LLM_RATE_LIMITED',
  'LLM_UNAVAILABLE',
  'LLM_REQUEST_FAILED',
  'LLM_INVALID_RESPONSE',
]);

function isScanned({ text, pageCount }: { text: string; pageCount: number }): boolean {
  return text.replace(/\s/g, '').length < pageCount * minimumLettersPerPage;
}

// The question and keywords are searched with the answer, so a customer's wording finds it.
function policyText(item: KnowledgeItem): string {
  const keywords = item.keywords.length ? `Keywords: ${item.keywords.join(', ')}` : null;
  return [item.question, item.answer, keywords].filter(Boolean).join('\n');
}

function isCurrentRevision(
  item: KnowledgeItem | undefined,
  revision: string,
): item is KnowledgeItem {
  return item?.status === 'processing' && item.updatedAt.toISOString() === revision;
}

function isIndexAiFailure(error: unknown): boolean {
  if (error instanceof LlmError) return true;
  return (
    error instanceof AppError && (error.code === 'AI_PAUSED' || error.code === 'AI_STORE_BUSY')
  );
}

async function readPdf(bytes: Uint8Array): Promise<PdfText> {
  const { getDocument } = await getResolvedPDFJS();
  const options = {
    data: new Uint8Array(bytes),
    // Keep font evaluation off on PDF.js builds that expose this option.
    isEvalSupported: false,
    disableFontFace: true,
    useWorkerFetch: false,
    useSystemFonts: false,
    stopAtErrors: true,
    verbosity: 0,
  };
  const loading = getDocument(options);
  try {
    const pdf = await loading.promise;
    if (pdf.numPages > 100) return { rejection: 'knowledge_file_page_limit' };
    let text = '';
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const reader = page.streamTextContent().getReader();
      const pageText = await readPdfPage(reader, textLimit - text.length);
      if (pageText === null) return { rejection: 'knowledge_file_text_limit' };
      text += pageText;
      page.cleanup();
    }
    return { text, pageCount: pdf.numPages };
  } finally {
    await loading.destroy();
  }
}

async function readPdfPage(
  reader: ReadableStreamDefaultReader<{
    items: object[];
  }>,
  limit: number,
): Promise<string | null> {
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return text;
    text += pdfTextItems(value.items);
    if (text.length > limit) {
      // Destroying the document stops PDF.js after the reader releases its lock.
      reader.releaseLock();
      return null;
    }
  }
}

function pdfTextItems(items: object[]): string {
  let text = '';
  for (const item of items) {
    if ('str' in item && typeof item.str === 'string')
      text += item.str + ('hasEOL' in item && item.hasEOL ? '\n' : ' ');
  }
  return text;
}

const chunkBytes = 2000;
const words = new Intl.Segmenter('bn', { granularity: 'word' });

export function splitKnowledgeText(text: string): string[] {
  const chunks: string[] = [];
  let chunk = '';
  let bytes = 0;
  function append(segment: string): void {
    const length = Buffer.byteLength(segment);
    if (bytes + length > chunkBytes) {
      chunks.push(chunk.trim());
      chunk = '';
      bytes = 0;
    }
    chunk += segment;
    bytes += length;
  }

  for (const { segment } of words.segment(text.trim())) {
    if (Buffer.byteLength(segment) <= chunkBytes) append(segment);
    else for (const codePoint of segment) append(codePoint);
  }
  chunks.push(chunk.trim());
  return chunks.filter(Boolean);
}
