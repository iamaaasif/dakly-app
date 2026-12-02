import { afterEach, describe, expect, it, vi } from 'vitest';

import { MetaRequestError } from '../channel-driver';
import {
  editWhatsAppTemplate,
  listWhatsAppTemplates,
  submitWhatsAppTemplate,
  uploadWhatsAppTemplateExample,
} from './whatsapp-templates';

const content = {
  language: 'bn',
  category: 'marketing',
  body: 'হ্যালো {{1}}, আপনার অর্ডার {{2}} পাঠানো হয়েছে।',
  bodyExamples: ['রিনা', '#1042'],
  footer: 'রিনার দোকান',
  buttons: [
    { type: 'quick_reply', text: 'ধন্যবাদ' },
    { type: 'url', text: 'ট্র্যাক করুন', url: 'https://shop.example.test/track' },
  ],
} as const;

describe('WhatsApp templates', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads every page and maps Meta statuses, reasons and ratings', async () => {
    const pages = [
      {
        data: [
          {
            id: '11',
            name: 'order_shipped',
            language: 'bn',
            category: 'UTILITY',
            status: 'APPROVED',
            rejected_reason: 'NONE',
            quality_score: { score: 'GREEN' },
            components: [
              { type: 'HEADER', format: 'IMAGE' },
              {
                type: 'BODY',
                text: 'হ্যালো {{1}}',
                example: { body_text: [['রিনা']] },
              },
              { type: 'FOOTER', text: 'রিনার দোকান' },
              {
                type: 'BUTTONS',
                buttons: [
                  { type: 'QUICK_REPLY', text: 'ঠিক আছে' },
                  { type: 'PHONE_NUMBER', text: 'Call', phone_number: '+8801700000000' },
                ],
              },
            ],
          },
        ],
        paging: { cursors: { after: 'next-page' }, next: 'https://graph.facebook.com/next' },
      },
      {
        data: [
          {
            id: '12',
            name: 'eid_sale',
            language: 'en',
            category: 'MARKETING',
            status: 'REJECTED',
            rejected_reason: 'INVALID_FORMAT',
            components: [{ type: 'BODY', text: 'Eid sale' }],
          },
          {
            id: '13',
            name: 'new_one',
            language: 'en',
            category: 'MARKETING',
            status: 'IN_APPEAL',
            components: [{ type: 'BODY', text: 'Hello' }],
          },
        ],
      },
    ];
    const requests: URL[] = [];
    vi.stubGlobal('fetch', async (url: URL) => {
      requests.push(url);
      return Response.json(pages[requests.length - 1]);
    });
    const templates = await listWhatsAppTemplates('business-credential', '555');
    expect(requests[0]?.pathname).toMatch(/\/555\/message_templates$/);
    expect(requests[1]?.searchParams.get('after')).toBe('next-page');
    expect(templates).toEqual([
      {
        externalId: '11',
        name: 'order_shipped',
        language: 'bn',
        category: 'utility',
        status: 'approved',
        rejectionReason: null,
        qualityRating: 'green',
        headerText: null,
        hasMediaHeader: true,
        headerFormat: 'image',
        body: 'হ্যালো {{1}}',
        bodyExamples: ['রিনা'],
        footer: 'রিনার দোকান',
        buttons: [{ type: 'quick_reply', text: 'ঠিক আছে' }],
      },
      expect.objectContaining({
        externalId: '12',
        status: 'rejected',
        rejectionReason: 'INVALID_FORMAT',
        qualityRating: 'unknown',
      }),
      expect.objectContaining({ externalId: '13', status: 'pending' }),
    ]);
  });

  it('refuses a list that never ends instead of returning part of it', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({
        data: [],
        paging: { cursors: { after: 'again' }, next: 'https://graph.facebook.com/next' },
      }),
    );
    await expect(listWhatsAppTemplates('business-credential', '555')).rejects.toMatchObject({
      code: 'invalid_response',
    });
  });

  it('puts the image header with its upload handle before the body', async () => {
    vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
      const components = ((await new Request(url, init).json()) as { components: unknown[] })
        .components;
      expect(components[0]).toEqual({
        type: 'HEADER',
        format: 'IMAGE',
        example: { header_handle: ['4::handle'] },
      });
      expect(components[1]).toMatchObject({ type: 'BODY' });
      return Response.json({ id: '99', status: 'PENDING' });
    });
    await submitWhatsAppTemplate('business-credential', '555', {
      ...content,
      name: 'eid_offer',
      headerHandle: '4::handle',
    });
  });

  it('opens an upload session for the app, then sends the bytes and returns the handle', async () => {
    const calls: { path: string; query: string; method: string; headers: Headers; size: number }[] =
      [];
    vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
      const request = new Request(url, init);
      calls.push({
        path: url.pathname,
        query: url.search,
        method: request.method,
        headers: request.headers,
        size: (await request.arrayBuffer()).byteLength,
      });
      return Response.json(
        calls.length === 1 ? { id: 'upload:MTphdHRhY2htZW50Ojk=?sig=ARZ' } : { h: '4::handle' },
      );
    });
    const bytes = new Uint8Array([1, 2, 3, 4]);
    await expect(
      uploadWhatsAppTemplateExample('777', 'business-credential', {
        bytes,
        contentType: 'image/png',
      }),
    ).resolves.toBe('4::handle');
    expect(calls[0]?.path).toMatch(/\/777\/uploads$/);
    expect(calls[0]?.query).toContain('file_length=4');
    expect(calls[0]?.query).toContain('file_type=image%2Fpng');
    expect(calls[1]?.path).toMatch(/\/upload%3AMTphdHRhY2htZW50Ojk%3D$/);
    expect(calls[1]?.query).toBe('?sig=ARZ');
    expect(calls[1]?.headers.get('authorization')).toBe('OAuth business-credential');
    expect(calls[1]?.headers.get('file_offset')).toBe('0');
    expect(calls[1]?.size).toBe(4);
  });

  it('fails when Meta answers the upload without a handle', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ id: 'upload:abc' }));
    await expect(
      uploadWhatsAppTemplateExample('777', 'business-credential', {
        bytes: new Uint8Array([1]),
        contentType: 'image/jpeg',
      }),
    ).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('submits the body with its examples, footer and buttons', async () => {
    vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
      const request = new Request(url, init);
      expect(request.method).toBe('POST');
      expect(url.pathname).toMatch(/\/555\/message_templates$/);
      expect(await request.json()).toEqual({
        name: 'order_shipped',
        language: 'bn',
        category: 'MARKETING',
        components: [
          { type: 'BODY', text: content.body, example: { body_text: [['রিনা', '#1042']] } },
          { type: 'FOOTER', text: 'রিনার দোকান' },
          {
            type: 'BUTTONS',
            buttons: [
              { type: 'QUICK_REPLY', text: 'ধন্যবাদ' },
              { type: 'URL', text: 'ট্র্যাক করুন', url: 'https://shop.example.test/track' },
            ],
          },
        ],
      });
      return Response.json({ id: '99', status: 'PENDING', category: 'MARKETING' });
    });
    await expect(
      submitWhatsAppTemplate('business-credential', '555', { ...content, name: 'order_shipped' }),
    ).resolves.toEqual({ externalId: '99', status: 'pending' });
  });

  it('turns a Meta refusal of a duplicate name into a rejected request', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ error: { code: 100, error_subcode: 2388024 } }, { status: 400 }),
    );
    await expect(
      submitWhatsAppTemplate('business-credential', '555', { ...content, name: 'order_shipped' }),
    ).rejects.toMatchObject({
      code: 'rejected',
      graphError: { code: 100, subcode: 2388024 },
    });
  });

  it('edits a template by its Meta id', async () => {
    vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
      expect(url.pathname).toMatch(/\/99$/);
      expect(new Request(url, init).method).toBe('POST');
      return Response.json({ success: false });
    });
    await expect(editWhatsAppTemplate('business-credential', '99', content)).rejects.toBeInstanceOf(
      MetaRequestError,
    );
  });
});
