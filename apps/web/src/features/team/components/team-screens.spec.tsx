// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SessionContext } from '@dakly/contracts/sessions';

import { InviteForm } from './invite-form';
import { MembersScreen } from './members-screen';
import { RoleForm } from './role-form';
import { RolePicker } from './role-picker';
import { RolesScreen } from './roles-screen';
import { TransferRequest } from './transfer-request';
import { sessionContextKey } from '@/lib/session-context';

const permissions = { areas: {}, seeFullPhone: false, exportLists: false, refund: false };
function show(child: ReactNode, edit = false, canViewBilling = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const context: SessionContext = {
    user: { id: 'actor', name: 'Actor' },
    currentStore: {
      storeId: 'shop',
      name: 'Shop',
      canViewTeam: true,
      canEditTeam: edit,
      canViewProducts: false,
      canEditProducts: false,
      canViewOrders: false,
      canEditOrders: false,
      canExportOrders: false,
      canPrintShippingLabels: false,
      canViewDueBook: false,
      canViewBilling,
      canEditDueBook: false,
      canViewCampaigns: false,
      canViewAnalytics: false,
      canChangeAttributionWindow: false,
      canEditCampaigns: false,
      canViewSocial: false,
      canEditSocial: false,
      canViewAutomations: false,
      canEditAutomations: false,
      canViewCustomers: false,
      canCreateCustomer: false,
      canExportCustomers: false,
      canViewChats: false,
      canEditChats: false,
      canViewSegments: false,
      canEditSegments: false,
      canApproveSupport: false,
      canTransferOwnership: false,
      canCloseStore: false,
      canViewStoreSettings: false,
      canEditStoreSettings: false,
      canChangeExtensions: false,
    },
    contextTag: 'verified',
    hasMemberships: true,
  };
  client.setQueryData(sessionContextKey, context);
  return render(child, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}
const response = (body: unknown) =>
  Response.json(body, { headers: { 'x-session-context': 'verified' } });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe('Team screens', () => {
  it.each([
    { used: 5, canViewBilling: true, showsPlans: true },
    { used: 5, canViewBilling: false, showsPlans: false },
    { used: 4, canViewBilling: true, showsPlans: false },
  ])(
    'offers plans only at the seat limit with billing access ($used seats, billing $canViewBilling)',
    async ({ used, canViewBilling, showsPlans }) => {
      vi.stubGlobal('fetch', async () =>
        response({ seats: { used, limit: 5 }, items: [], nextCursor: null }),
      );
      show(<MembersScreen />, true, canViewBilling);
      await screen.findByRole('meter', { name: 'Team seats' });

      const plans = screen.queryByRole('link', { name: 'View plans' });
      expect(plans?.getAttribute('href') ?? null).toBe(showsPlans ? '/billing/plans' : null);
    },
  );

  it.each(['email', 'phone'] as const)(
    'keeps invitations on email when the configured mode is %s',
    (channel) => {
      vi.stubGlobal('fetch', async () =>
        response({ seats: { used: 1, limit: 3 }, items: [], nextCursor: null }),
      );
      show(<InviteForm defaultChannel={channel} onDone={() => {}} />, true);
      expect(screen.getByLabelText('Email')).toBeTruthy();
      expect(
        screen.getByRole('option', { name: /Mobile number.*Coming soon/ }).hasAttribute('disabled'),
      ).toBe(true);
    },
  );
  it('shows masked contact, exact activity and plan seats without granting edit controls', async () => {
    vi.stubGlobal('fetch', async () =>
      response({
        seats: { used: 1, limit: 1 },
        items: [
          {
            id: 'member',
            userId: 'actor',
            roleId: null,
            name: 'Rina',
            phone: '01712-XXX678',
            email: null,
            builtInRole: 'owner',
            status: 'active',
            lastActiveAt: '2026-01-10T09:30:00Z',
            inviteExpiresAt: null,
          },
        ],
        nextCursor: null,
      }),
    );
    show(<MembersScreen />);
    await screen.findByRole('heading', { name: 'Rina' });
    expect(screen.getByText('01712-XXX678')).toBeTruthy();
    expect(screen.getByText('10 Jan 2026, 15:30 (Asia/Dhaka)')).toBeTruthy();
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('1');
    expect(screen.queryByRole('button', { name: 'Invite member' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove member' })).toBeNull();
  });
  it.each([
    ['owner', 'builtInRole'],
    ['3fed7e62-29a6-43ed-b0cf-49b78a189ed4', 'roleId'],
  ] as const)('sends role %s and status to the API before pagination', async (role, key) => {
    const fetch = vi.fn(async () =>
      response({ seats: { used: 5, limit: 10 }, items: [], nextCursor: 'next-member' }),
    );
    vi.stubGlobal('fetch', fetch);
    show(
      <MembersScreen
        filters={{ role, status: 'invited', search: 'Rina' }}
        onChangeFilters={() => {}}
      />,
    );
    const next = await screen.findByRole('link', { name: 'Next page' });
    expect(fetch).toHaveBeenCalledWith(
      `/api/members?limit=50&${key}=${role}&status=invited`,
      expect.anything(),
    );
    expect(next.getAttribute('href')).toBe(
      `/team?tab=members&search=Rina&role=${role}&status=invited&cursor=next-member`,
    );
    expect(screen.getByText('Search applies to members on this page.')).toBeTruthy();
  });
  it('keeps built-in roles read-only and carries the custom-role cursor in the URL', async () => {
    vi.stubGlobal('fetch', async () =>
      response({
        items: [],
        builtInRoles: [{ builtInRole: 'owner', permissions }],
        nextCursor: 'next-role',
      }),
    );
    show(<RolesScreen />);
    await screen.findByRole('heading', { name: 'Owner' });
    expect(screen.getByText('Built-in roles are read-only.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe(
      '/team?tab=roles&cursor=next-role',
    );
    expect(screen.queryByRole('button', { name: 'Edit role' })).toBeNull();
  });
  it('sends complete custom permissions with the context tag and maps name field errors', async () => {
    let body: Record<string, unknown> | undefined;
    let headers: HeadersInit | undefined;
    vi.stubGlobal('fetch', async (_path: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      headers = init.headers;
      return Response.json(
        {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'Check name',
            fields: [{ path: 'name', message: 'Choose another name' }],
          },
        },
        { status: 400 },
      );
    });
    show(<RoleForm onDone={() => undefined} />, true);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Role name'), 'Reader');
    await user.click(
      within(screen.getByRole('group', { name: 'Team' })).getByRole('radio', { name: 'View' }),
    );
    await user.click(screen.getByLabelText('See full phone numbers'));
    expect(
      within(screen.getByRole('group', { name: 'Billing' })).queryByRole('radio', { name: 'Edit' }),
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save role' }));
    await screen.findByText('Choose another name');
    expect(screen.getByLabelText('Role name').getAttribute('aria-invalid')).toBe('true');
    expect(headers).toMatchObject({ 'X-Session-Context': 'verified' });
    expect(body).toMatchObject({
      name: 'Reader',
      permissions: {
        areas: { team: 'view', billing: 'none' },
        seeFullPhone: true,
        exportLists: false,
        refund: false,
      },
    });
  });
  it('shows a retry when the members request fails', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ error: { code: 'FAILED', message: 'Try again' } }, { status: 503 }),
    );
    show(<MembersScreen />);
    await screen.findByRole('button', { name: 'Retry members' });
    expect(screen.getByRole('alert').textContent).toContain('Try again');
  });
});

describe('Member role selection', () => {
  it('preserves a current role beyond the first page and loads further options only on request', async () => {
    const pages: string[] = [];
    vi.stubGlobal('fetch', async (path: string) => {
      pages.push(path);
      return response(
        path.includes('cursor=next-page')
          ? {
              items: [{ id: 'current-role', name: 'Current custom role name', permissions }],
              builtInRoles: [],
              nextCursor: null,
            }
          : {
              items: [{ id: 'first-role', name: 'First role', permissions }],
              builtInRoles: [],
              nextCursor: 'next-page',
            },
      );
    });
    show(<RolePicker value={{ roleId: 'current-role' }} onChange={() => undefined} />);
    const select = await screen.findByRole('combobox', { name: 'Role' });
    expect((select as HTMLSelectElement).value).toBe('current-role');
    expect(pages).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Load more roles' }));
    await screen.findByRole('option', { name: 'Current custom role name' });
    expect((select as HTMLSelectElement).value).toBe('current-role');
    expect(pages).toHaveLength(2);
    expect(pages[1]).toContain('cursor=next-page');
  });
});

describe('Role permission errors', () => {
  it('associates a server area error with the permission selector', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json(
        {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'Check permissions',
            fields: [
              { path: 'permissions.areas.team', message: 'Choose a lower Team access level' },
            ],
          },
        },
        { status: 400 },
      ),
    );
    show(<RoleForm onDone={() => undefined} />, true);
    await userEvent.type(screen.getByLabelText('Role name'), 'Reader');
    await userEvent.click(screen.getByRole('button', { name: 'Save role' }));
    await screen.findByText('Check permissions');
    expect(screen.getByRole('group', { name: 'Team' }).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Choose a lower Team access level')).toBeTruthy();
  });
});

describe('Ownership recipient pages', () => {
  it('does not send a code to a selection from the previous page', async () => {
    const firstId = '11111111-1111-4111-8111-111111111111';
    const secondId = '22222222-2222-4222-8222-222222222222';
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      if (init.body) {
        sent.push(JSON.parse(String(init.body)));
        return new Response(null, { status: 204, headers: { 'x-session-context': 'verified' } });
      }
      const later = path.includes('cursor=');
      return response({
        items: [
          {
            id: later ? secondId : firstId,
            userId: later ? 'second' : 'first',
            name: later ? 'Sumi' : 'Rina',
            phone: null,
            email: null,
            builtInRole: 'support_agent',
            roleId: null,
            status: 'active',
            inviteExpiresAt: null,
            lastActiveAt: null,
          },
        ],
        seats: { used: 3, limit: 5 },
        nextCursor: later ? null : firstId,
      });
    });
    const view = show(<TransferRequest />);
    await screen.findByRole('option', { name: 'Rina' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'New Owner' }), firstId);
    view.rerender(<TransferRequest cursor={firstId} />);
    await screen.findByRole('option', { name: 'Sumi' });
    await userEvent.click(screen.getByRole('button', { name: 'Send ownership code' }));
    expect(sent).toHaveLength(0);
  });
});
