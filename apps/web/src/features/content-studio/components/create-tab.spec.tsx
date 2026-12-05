// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { ContentStudioView } from '../content-studio-view';
import { CreateTab } from './create-tab';
import { sessionContextKey } from '@/lib/session-context';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const aiRunId = '00000000-0000-4000-8000-000000000001';
const editRunId = '00000000-0000-4000-8000-000000000002';
const weeklyPlanId = '00000000-0000-4000-8000-000000000003';
const requests: { method: string; url: string; body?: unknown }[] = [];

function weeklyPlanRequests() {
  let sharedPlan: object | null = null;
  return (url: string, headers: Record<string, string>) => {
    if (url.endsWith('/shared')) return Response.json({ plan: sharedPlan }, { headers });
    const plan = {
      id: weeklyPlanId,
      aiRunId,
      items: [
        {
          day: '2026-11-30',
          kind: 'instagram_caption',
          idea: 'New arrival',
          title: 'Show the new cotton scarves',
          productId: '22222222-2222-4222-8222-222222222222',
          productName: 'Cotton scarf',
        },
        {
          day: '2026-12-02',
          kind: 'facebook_post',
          idea: 'Thank you',
          title: 'Thank this week’s buyers',
          productId: null,
          productName: null,
        },
        {
          day: '2026-12-04',
          kind: 'whatsapp',
          idea: 'Sale or offer',
          title: 'Weekend offer reminder',
          productId: null,
          productName: null,
        },
      ],
    };
    if (url.endsWith(`/${weeklyPlanId}/approve`)) {
      sharedPlan = { ...plan, approvedAt: '2026-11-30T05:00:00Z' };
      return Response.json(sharedPlan, { headers });
    }
    return Response.json({ ...plan, approvedAt: null }, { headers });
  };
}

function generateResponse(
  operation: string,
  canWrite: () => boolean,
  headers: Record<string, string>,
) {
  if (operation !== 'generate')
    return Response.json({ aiRunId: editRunId, options: ['Edited option'] }, { headers });
  if (!canWrite())
    return Response.json(
      {
        error: {
          code: 'CONTENT_CREDITS_UNAVAILABLE',
          message: 'There are not enough AI credits',
        },
      },
      { status: 409, headers },
    );
  return Response.json(
    { aiRunId, options: ['First option', 'Second option', 'Third option'] },
    { headers },
  );
}

function show(
  brand: object = {},
  {
    remaining = 64,
    owner = false,
    canWrite = (): boolean => true,
    eligibility = (): boolean | undefined => undefined,
    starter = undefined as ContentStudioView['starter'],
  } = {},
) {
  const serveWeeklyPlan = weeklyPlanRequests();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    requests.push({ method: init.method ?? 'GET', url, body });
    const headers = { 'x-session-context': 'verified' };
    if (url.endsWith('/content-pieces/credits'))
      return Response.json(
        {
          allowance: 100,
          remaining,
          resetsAt: '2026-12-01T04:00:00.000Z',
          canWriteThreeOptions: eligibility(),
        },
        { headers },
      );
    if (url.endsWith('/content-pieces/generate'))
      return generateResponse(body.operation, canWrite, headers);
    if (url.includes('/content-pieces/weekly-plan')) return serveWeeklyPlan(url, headers);
    if (url.endsWith('/content-pieces'))
      return Response.json({ id: '11111111-1111-4111-8111-111111111111' }, { headers });
    if (url.endsWith('/brand-profile')) return Response.json(brand, { headers });
    return Response.json({ items: [], nextCursor: null }, { headers });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    currentStore: {
      canViewSocial: true,
      canEditSocial: true,
      canViewProducts: false,
      canViewBilling: owner,
      canTransferOwnership: owner,
    },
  });
  render(
    <QueryClientProvider client={client}>
      <CreateTab starter={starter} />
    </QueryClientProvider>,
  );
}

// The brand row reads the profile, so only writes count as requests the form made.
function posted() {
  return requests.filter(({ method }) => method !== 'GET');
}

beforeEach(() => {
  requests.length = 0;
  push.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('opens an editable welcome message without making a write request', () => {
  show({}, { starter: 'welcome' });

  expect(screen.getByRole('radio', { name: /WhatsApp message/ })).toHaveProperty('checked', true);
  expect(screen.getByLabelText(/Anything else Dakly should know/)).toHaveProperty(
    'value',
    'Write a short welcome message for new customers.',
  );
  const endWithOrder = screen.getByRole('checkbox', { name: 'End with how to order' });
  expect(endWithOrder.getAttribute('aria-checked')).toBe('false');
  expect(posted()).toEqual([]);
});

it.each([
  { script: 'Bangla', label: 'Bangla', language: 'bn', topic: 'নতুন ক্রেতাদের স্বাগত জানাও।' },
  {
    script: 'Romanized Bangla',
    label: 'Banglish',
    language: 'banglish',
    topic: 'Notun customer-der shagot janan.',
  },
  {
    script: 'mixed Bangla and English',
    label: 'Banglish',
    language: 'banglish',
    topic: 'Welcome! আমাদের দোকানে স্বাগতম।',
  },
])('keeps the $script welcome brief intact when writing', async ({ label, language, topic }) => {
  show({}, { starter: 'welcome' });
  const user = userEvent.setup();
  const notes = screen.getByLabelText(/Anything else Dakly should know/);
  await user.clear(notes);
  await user.type(notes, topic);
  await user.click(screen.getByRole('radio', { name: label }));
  expect(posted()).toEqual([]);

  await user.click(screen.getByRole('button', { name: 'Write 3 options' }));
  await screen.findByRole('list', { name: 'Written options' });
  expect(posted()).toEqual([
    {
      method: 'POST',
      url: '/api/content-pieces/generate',
      body: {
        operation: 'generate',
        kind: 'whatsapp',
        tone: 'friendly',
        language,
        length: 'short',
        hashtags: false,
        orderLine: false,
        topic,
      },
    },
  ]);
});

it('asks for the chosen settings and shows three options', async () => {
  const user = userEvent.setup();
  show();
  await user.type(screen.getByLabelText(/Anything else Dakly should know/), ' Winter kurtis ');
  await user.click(screen.getByRole('radio', { name: 'English' }));
  await user.click(screen.getByRole('radio', { name: 'Festive' }));
  await user.click(screen.getByRole('button', { name: /Write 3 options/ }));
  const options = await screen.findByRole('list', { name: 'Written options' });
  expect(within(options).getAllByRole('listitem')).toHaveLength(3);
  expect(requests.find(({ url }) => url.endsWith('/generate'))?.body).toEqual({
    operation: 'generate',
    kind: 'facebook_post',
    tone: 'festive',
    language: 'en',
    length: 'medium',
    hashtags: true,
    orderLine: true,
    topic: 'New arrival: Winter kurtis',
  });
});

it('sends the chosen length and leaves out hashtags and the order line when unticked', async () => {
  const user = userEvent.setup();
  show();
  await user.type(screen.getByLabelText(/Anything else Dakly should know/), 'Winter kurtis');
  await user.click(screen.getByRole('radio', { name: 'Short' }));
  await user.click(screen.getByRole('checkbox', { name: 'Add your hashtags' }));
  await user.click(screen.getByRole('checkbox', { name: 'End with how to order' }));
  await user.click(screen.getByRole('button', { name: /Write 3 options/ }));
  await screen.findByRole('list', { name: 'Written options' });
  expect(requests.find(({ url }) => url.endsWith('/generate'))?.body).toMatchObject({
    length: 'short',
    hashtags: false,
    orderLine: false,
  });
});

it('shows the saved brand voice with a link to edit it', async () => {
  show({ voice: 'Friendly, Warm' });
  expect(await screen.findByText('Friendly, Warm')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Edit' }).getAttribute('href')).toBe(
    '/content-studio?tab=brand',
  );
});

it('asks for a topic before writing and sends nothing', async () => {
  const user = userEvent.setup();
  show();
  await user.click(screen.getByRole('button', { name: 'New arrival' }));
  await user.click(screen.getByRole('button', { name: /Write 3 options/ }));
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Enter a topic or choose a saved product',
  );
  expect(posted()).toHaveLength(0);
});

it('asks for a saved product when writing a product description', async () => {
  const user = userEvent.setup();
  show();
  await user.click(screen.getByRole('radio', { name: /Product description/ }));
  expect(screen.queryByLabelText(/Anything else Dakly should know/)).toBeNull();
  await user.click(screen.getByRole('button', { name: /Write 3 options/ }));
  expect((await screen.findByRole('alert')).textContent).toBe('Choose a saved product');
});

it('saves an edited option to the library with its AI run', async () => {
  const user = userEvent.setup();
  show();
  await user.type(screen.getByLabelText(/Anything else Dakly should know/), 'Winter kurtis');
  await user.click(screen.getByRole('button', { name: /Write 3 options/ }));
  const [first] = await screen.findAllByRole('article');
  await user.click(within(first!).getByRole('button', { name: 'Edit' }));
  await user.type(within(first!).getByLabelText('Edit text'), ' today');
  await user.click(within(first!).getByRole('button', { name: 'Save' }));
  expect(await within(first!).findByRole('button', { name: 'Saved' })).toBeTruthy();
  expect(requests.find(({ url }) => url.endsWith('/content-pieces'))?.body).toEqual({
    kind: 'facebook_post',
    language: 'bn',
    body: 'First option today',
    aiRunId,
  });
});

it('opens Create post with the saved piece and offers no post for an SMS', async () => {
  const user = userEvent.setup();
  show();
  await user.type(screen.getByLabelText(/Anything else Dakly should know/), 'Winter kurtis');
  await user.click(screen.getByRole('button', { name: /Write 3 options/ }));
  const [first] = await screen.findAllByRole('article');
  await user.click(within(first!).getByRole('button', { name: 'Schedule post' }));
  await vi.waitFor(() =>
    expect(push).toHaveBeenCalledWith(
      '/social/posts/new?piece=11111111-1111-4111-8111-111111111111',
    ),
  );
  cleanup();
  show();
  await user.click(screen.getByRole('radio', { name: /SMS/ }));
  await user.type(screen.getByLabelText(/Anything else Dakly should know/), 'Sale');
  await user.click(screen.getByRole('button', { name: /Write 3 options/ }));
  await screen.findAllByRole('article');
  expect(screen.queryByRole('button', { name: 'Schedule post' })).toBeNull();
});

it('opens Create post with the piece already saved, and saves again only after an edit', async () => {
  const user = userEvent.setup();
  show();
  await user.type(screen.getByLabelText(/Anything else Dakly should know/), 'Winter kurtis');
  await user.click(screen.getByRole('button', { name: /Write 3 options/ }));
  const [first] = await screen.findAllByRole('article');
  const saves = () =>
    requests.filter(({ method, url }) => method === 'POST' && url.endsWith('/content-pieces'));
  await user.click(within(first!).getByRole('button', { name: 'Save' }));
  await within(first!).findByRole('button', { name: 'Saved' });
  push.mockClear();
  await user.click(within(first!).getByRole('button', { name: 'Schedule post' }));
  await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  expect(saves()).toHaveLength(1);

  await user.click(within(first!).getByRole('button', { name: 'Edit' }));
  await user.type(within(first!).getByLabelText('Edit text'), ' today');
  await user.click(within(first!).getByRole('button', { name: 'Schedule post' }));
  await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(2));
  expect(saves()).toHaveLength(2);
});

it('rewrites one option with a Make it tool and saves it with the new AI run', async () => {
  const user = userEvent.setup();
  show();
  await user.type(screen.getByLabelText(/Anything else Dakly should know/), 'Winter kurtis');
  await user.click(screen.getByRole('button', { name: /Write 3 options/ }));
  const [first] = await screen.findAllByRole('article');
  await user.click(within(first!).getByRole('button', { name: 'Translate to English' }));
  expect(await within(first!).findByText('Edited option')).toBeTruthy();
  expect(posted().at(-1)?.body).toEqual({
    operation: 'translate',
    kind: 'facebook_post',
    tone: 'friendly',
    language: 'en',
    body: 'First option',
  });
  expect(within(first!).getByRole('button', { name: 'Translate to Bangla' })).toBeTruthy();
  await user.click(within(first!).getByRole('button', { name: 'Save' }));
  await vi.waitFor(() =>
    expect(posted().at(-1)?.body).toEqual({
      kind: 'facebook_post',
      language: 'en',
      body: 'Edited option',
      aiRunId: editRunId,
    }),
  );
});

it('plans the week and fills the form from the idea chosen, without writing anything yet', async () => {
  const user = userEvent.setup();
  show();
  await user.click(screen.getByRole('button', { name: 'Plan my week' }));
  const planned = await screen.findByRole('list', { name: 'Planned posts' });
  const rows = within(planned).getAllByRole('listitem');
  expect(rows).toHaveLength(3);
  expect(rows[0]!.textContent).toContain('Mon, Nov 30 · Instagram caption · Cotton scarf');
  await user.click(within(rows[1]!).getByRole('button', { name: /Write this/ }));
  expect(
    (screen.getByLabelText(/Anything else Dakly should know/) as HTMLTextAreaElement).value,
  ).toBe('Thank this week’s buyers');
  expect(screen.getByRole('radio', { name: /Facebook post/ })).toHaveProperty('checked', true);
  expect(requests.some(({ url }) => url.endsWith('/content-pieces/generate'))).toBe(false);
  expect(screen.getByRole('button', { name: 'Plan again' })).toBeTruthy();
});

it('shows the reason when the plan cannot be made', async () => {
  const user = userEvent.setup();
  show();
  vi.stubGlobal('fetch', async () =>
    Response.json(
      {
        error: { code: 'CONTENT_CREDITS_UNAVAILABLE', message: 'There are not enough AI credits' },
      },
      { status: 409, headers: { 'x-session-context': 'verified' } },
    ),
  );
  await user.click(screen.getByRole('button', { name: 'Plan my week' }));
  expect((await screen.findByRole('alert')).textContent).toContain('not enough AI credits');
});

it('offers the owner a top-up after a credit error and lets them retry the same form', async () => {
  let funded = false;
  show({}, { remaining: 0, owner: true, canWrite: () => funded });
  await userEvent.type(screen.getByLabelText(/Anything else Dakly should know/), 'New stock');
  await userEvent.click(screen.getByRole('button', { name: 'Write 3 options' }));
  expect((await screen.findByRole('alert')).textContent).toContain('not enough AI credits');
  expect(await screen.findByText('Credits reset on Dec 1, 2026.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Add AI credits' }).getAttribute('href')).toBe(
    '/billing#add-ai-credits',
  );
  funded = true;
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('First option')).toBeTruthy();
  const attempts = posted().filter(({ url }) => url.endsWith('/content-pieces/generate'));
  expect(attempts).toHaveLength(2);
  expect(attempts[0]?.body).toEqual(attempts[1]?.body);
});

it('directs staff to the owner after a credit error', async () => {
  show({}, { remaining: 0, canWrite: () => false });
  await userEvent.click(screen.getByRole('button', { name: 'Write 3 options' }));
  expect(await screen.findByText('Ask the store owner to add AI credits.')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Add AI credits' })).toBeNull();
});

it('can write from purchased credits when the plan balance shows zero', async () => {
  show({}, { remaining: 0, eligibility: () => true });
  await screen.findByText('Uses 3 AI credits · 0 AI credits left');
  expect(screen.queryByRole('link', { name: 'Add AI credits' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Write 3 options' }));
  expect(await screen.findByText('First option')).toBeTruthy();
});

it('blocks a confirmed shortage and checks again without clearing the form', async () => {
  let eligible = false;
  show({}, { remaining: 0, owner: true, eligibility: () => eligible });
  expect(
    await screen.findByText('There are not enough AI credits to write 3 options.'),
  ).toBeTruthy();
  const write = screen.getByRole<HTMLButtonElement>('button', { name: 'Write 3 options' });
  expect(write.disabled).toBe(true);
  await userEvent.click(write);
  expect(posted()).toEqual([]);
  const notes = screen.getByLabelText<HTMLTextAreaElement>(/Anything else Dakly should know/);
  await userEvent.type(notes, 'New stock');
  eligible = true;
  await userEvent.click(screen.getByRole('button', { name: 'Check credits again' }));
  await waitFor(() => expect(write.disabled).toBe(false));
  expect(notes.value).toBe('New stock');
  await userEvent.click(write);
  expect(await screen.findByText('First option')).toBeTruthy();
});

it('shares every idea in one approval without generating or publishing a post', async () => {
  const user = userEvent.setup();
  show();
  await user.click(screen.getByRole('button', { name: 'Plan my week' }));
  await user.click(await screen.findByRole('button', { name: 'Approve all' }));
  const shared = await screen.findByRole('list', { name: 'Shared ideas' });
  expect(within(shared).getAllByRole('listitem')).toHaveLength(3);
  expect(requests.filter(({ method }) => method === 'POST').map(({ url }) => url)).toEqual([
    expect.stringMatching(/\/content-pieces\/weekly-plan$/),
    expect.stringMatching(new RegExp(`/content-pieces/weekly-plan/${weeklyPlanId}/approve$`)),
  ]);
});

it('offers festivals that are coming up and fills the notes from the one chosen', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-29T06:00:00Z'));
  try {
    const user = userEvent.setup();
    show();
    const victory = screen.getByRole('button', { name: /Victory Day/ });
    expect(victory.textContent).toContain('in 17 days');
    expect(screen.getByText(/Eid and Ramadan follow the moon/)).toBeTruthy();
    await user.click(victory);
    expect(
      (screen.getByLabelText(/Anything else Dakly should know/) as HTMLTextAreaElement).value,
    ).toBe('Victory Day, Dec 16');
  } finally {
    vi.useRealTimers();
  }
});
