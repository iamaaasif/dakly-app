import { describe, expect, it, vi } from 'vitest';

import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import { FakeMalwareScanDriver } from '@dakly/providers/malware-scan/fake-malware-scan-driver';

import type { StoreTransaction } from '../../platform/database/store-transaction';
import { UploadSafetyService } from '../../platform/file-storage/upload-safety.service';
import type { OutboxService } from '../../platform/outbox/outbox.service';
import type { AiService } from '../ai.service';
import { KnowledgeIndexService, splitKnowledgeText } from './knowledge-index.service';
import type { KnowledgeItem, KnowledgeRepository } from './knowledge.repository';
import type { WebPageFetcher, WebPageResult } from './web-page/web-page-fetcher';

const safeUploads = new UploadSafetyService(new FakeMalwareScanDriver());

describe('splitKnowledgeText', () => {
  it('preserves Bangla words and drops blank passages', () => {
    expect(splitKnowledgeText('  ঢাকায় ডেলিভারি ৬০ টাকা।\n')).toEqual(['ঢাকায় ডেলিভারি ৬০ টাকা।']);
    expect(splitKnowledgeText(' \n  ')).toEqual([]);
  });

  it('keeps large inputs bounded without breaking an astral character', () => {
    const text = String.fromCodePoint(0x10437).repeat(3000);
    const passages = splitKnowledgeText(text);
    expect(passages.length).toBeGreaterThan(1);
    expect(passages.every((passage) => Buffer.byteLength(passage) <= 2000)).toBe(true);
    expect(passages.join('')).toBe(text);
  });
});

describe('KnowledgeIndexService website links', () => {
  const updatedAt = new Date('2026-11-29T08:00:00Z');
  const link: KnowledgeItem = {
    id: '8aa450d6-bf5b-4aef-945b-2777caff81e9',
    kind: 'url',
    question: null,
    answer: null,
    keywords: [],
    fileId: null,
    sourceUrl: 'https://rumi.example/delivery',
    status: 'processing',
    factsCount: 0,
    timesUsed: 0,
    createdAt: updatedAt,
    updatedAt,
  };

  function fixture(result: WebPageResult, revisionCommitted = true) {
    const finished: { chunks: unknown[] }[] = [];
    const embedded: string[][] = [];
    const publish = vi.fn<OutboxService['publish']>();
    const transaction = { run: (_storeId: string, commit: () => Promise<void>) => commit() };
    const service = new KnowledgeIndexService(
      {
        find: () => Promise.resolve(link),
        finishIndex: (
          _store: string,
          _id: string,
          _revision: Date,
          outcome: { chunks: unknown[] },
        ) => {
          finished.push(outcome);
          return Promise.resolve(revisionCommitted);
        },
      } as unknown as KnowledgeRepository,
      {} as FileStorageDriver,
      {
        embed: (_store: string, passages: string[]) => {
          embedded.push(passages);
          return Promise.resolve({
            embeddings: passages.map(() => [0.1]),
            model: 'test-embedding',
            usage: { inputTokens: passages.length },
          });
        },
      } as unknown as AiService,
      { fetch: () => Promise.resolve(result) } as unknown as WebPageFetcher,
      safeUploads,
      transaction as StoreTransaction,
      { publish } as unknown as OutboxService,
      { now: () => updatedAt },
    );
    return { service, finished, embedded, publish };
  }

  const attempt = { revision: updatedAt.toISOString(), finalAttempt: false };

  it('learns the title and text of the page', async () => {
    const { service, finished, embedded, publish } = fixture({
      kind: 'page',
      finalUrl: 'https://rumi.example/delivery',
      title: 'ডেলিভারি',
      text: 'ঢাকার ভিতরে ৬০ টাকা। Exchange within 3 days.',
    });

    await service.index('store', link.id, attempt);

    expect(embedded).toEqual([['ডেলিভারি\nঢাকার ভিতরে ৬০ টাকা। Exchange within 3 days.']]);
    expect(finished[0]?.chunks).toHaveLength(1);
    expect(publish).toHaveBeenCalledExactlyOnceWith({
      type: 'knowledge.index_succeeded',
      storeId: 'store',
      occurredAt: attempt.revision,
      payload: { knowledgeItemId: link.id },
    });
  });

  it('does not publish a completed index when a newer revision wins', async () => {
    const { service, publish } = fixture(
      {
        kind: 'page',
        finalUrl: 'https://rumi.example/delivery',
        title: 'ডেলিভারি',
        text: 'Exchange within 3 days.',
      },
      false,
    );
    await service.index('store', link.id, attempt);
    expect(publish).not.toHaveBeenCalled();
  });

  it('fails the item when the page is refused', async () => {
    const { service, finished, publish } = fixture({ kind: 'rejected', reason: 'address_blocked' });
    await service.index('store', link.id, attempt);
    expect(finished).toHaveLength(1);
    expect(finished[0]?.chunks).toEqual([]);
    expect(publish).not.toHaveBeenCalled();
  });

  it('tries again when the site did not answer, and fails on the last try', async () => {
    const { service, finished } = fixture({ kind: 'rejected', reason: 'timeout' });
    await expect(service.index('store', link.id, attempt)).rejects.toThrow('timeout');
    await service.index('store', link.id, { ...attempt, finalAttempt: true });
    expect(finished).toHaveLength(1);
  });
});

describe('KnowledgeIndexService PDF files', () => {
  const updatedAt = new Date('2026-11-29T08:00:00Z');
  const item = {
    id: '8aa450d6-bf5b-4aef-945b-2777caff81e9',
    kind: 'file',
    fileId: 'f1',
    sourceUrl: null,
    status: 'processing',
    updatedAt,
  } as unknown as KnowledgeItem;

  // A page with no text layer, as a scanner makes it. PDF.js rebuilds the offsets it needs.
  function pdfWithPages(count: number, text = ''): Uint8Array {
    const content = text ? `BT /F1 12 Tf 10 100 Td (${text}) Tj ET` : '';
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Kids [${Array.from({ length: count }, (_, i) => `${4 + i} 0 R`).join(' ')}] /Count ${count} >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      ...Array.from(
        { length: count },
        () =>
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 3 0 R >> >> /Contents ${4 + count} 0 R >>`,
      ),
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ];
    const body = objects.map((object, i) => `${i + 1} 0 obj\n${object}\nendobj\n`).join('');
    return new TextEncoder().encode(
      `%PDF-1.4\n${body}trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\n%%EOF`,
    );
  }

  type Reading = { kind: 'output'; output: { text: string } } | { kind: 'failure'; code: string };

  function fixture(bytes: Uint8Array, reading: Reading) {
    const finished: { chunks: unknown[]; file?: { rejection?: string | null } }[] = [];
    const embedded: string[][] = [];
    const runs: { purpose: string; tier: string; images: { contentType: string }[] }[] = [];
    const service = new KnowledgeIndexService(
      {
        find: () => Promise.resolve(item),
        findFile: () =>
          Promise.resolve({
            id: 'f1',
            objectKey: 'k',
            sizeBytes: bytes.length,
            contentType: 'application/pdf',
          }),
        finishIndex: (_s: string, _i: string, _r: Date, outcome: (typeof finished)[number]) => {
          finished.push(outcome);
          return Promise.resolve(true);
        },
      } as unknown as KnowledgeRepository,
      {
        readBytes: () => Promise.resolve({ kind: 'found', bytes }),
      } as unknown as FileStorageDriver,
      {
        run: (_store: string, request: (typeof runs)[number]) => {
          runs.push(request);
          return Promise.resolve(reading);
        },
        embed: (_store: string, passages: string[]) => {
          embedded.push(passages);
          return Promise.resolve({
            embeddings: passages.map(() => [0.1]),
            model: 'test-embedding',
            usage: { inputTokens: passages.length },
          });
        },
      } as unknown as AiService,
      {} as WebPageFetcher,
      safeUploads,
      { run: (_storeId: string, commit: () => Promise<void>) => commit() } as StoreTransaction,
      { publish: vi.fn() } as unknown as OutboxService,
      { now: () => updatedAt },
    );
    return { service, finished, embedded, runs };
  }

  const attempt = { revision: updatedAt.toISOString(), finalAttempt: false };
  const scan = {
    kind: 'output',
    output: { text: 'রিটার্ন পলিসি: ৩ দিনের মধ্যে exchange.' },
  } as const;

  it('reads a scan with the model and learns its Bangla and English text', async () => {
    const { service, finished, embedded, runs } = fixture(pdfWithPages(2), scan);
    await service.index('store', item.id, attempt);
    expect(runs).toMatchObject([
      { purpose: 'read_scanned_pdf', tier: 'vision', images: [{ contentType: 'application/pdf' }] },
    ]);
    expect(embedded).toEqual([['রিটার্ন পলিসি: ৩ দিনের মধ্যে exchange.']]);
    expect(finished[0]?.file?.rejection).toBeNull();
  });

  it('does not call the model for a PDF that already has text', async () => {
    const { service, embedded, runs } = fixture(
      pdfWithPages(1, 'Delivery in Dhaka costs 60 taka.'),
      scan,
    );
    await service.index('store', item.id, attempt);
    expect(runs).toEqual([]);
    expect(embedded[0]?.[0]).toContain('Delivery in Dhaka');
  });

  it('rejects a long scan without calling the model', async () => {
    const { service, finished, runs } = fixture(pdfWithPages(21), scan);
    await service.index('store', item.id, attempt);
    expect(runs).toEqual([]);
    expect(finished[0]?.file?.rejection).toBe('knowledge_file_scan_page_limit');
  });

  it('rejects a scan with no readable text', async () => {
    const { service, finished } = fixture(pdfWithPages(1), {
      kind: 'output',
      output: { text: '  \n' },
    });
    await service.index('store', item.id, attempt);
    expect(finished[0]?.chunks).toEqual([]);
    expect(finished[0]?.file?.rejection).toBe('knowledge_file_scan_unreadable');
  });

  it('tries again when the model is busy, and rejects on the last try', async () => {
    const { service, finished } = fixture(pdfWithPages(1), {
      kind: 'failure',
      code: 'LLM_UNAVAILABLE',
    });
    await expect(service.index('store', item.id, attempt)).rejects.toThrow('LLM_UNAVAILABLE');
    await service.index('store', item.id, { ...attempt, finalAttempt: true });
    expect(finished[0]?.file?.rejection).toBe('knowledge_file_scan_unavailable');
  });
});
