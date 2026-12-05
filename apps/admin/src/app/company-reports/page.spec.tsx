import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import CompanyReportsPage from './page';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`Redirect to ${path}`);
  },
}));
vi.mock('../../features/company-reports/company-reports-screen', () => ({
  CompanyReportsScreen: ({ staffId, role }: { staffId: string; role: StaffIdentity['role'] }) => (
    <p>
      Report session {staffId} {role}
    </p>
  ),
}));

describe('/company-reports app route', () => {
  beforeEach(() => {
    vi.stubEnv('ADMIN_ORIGIN', 'https://admin.example.test');
    vi.stubEnv('ADMIN_API_URL', 'https://api.example.test');
    vi.stubEnv('CLOUDFLARE_ACCESS_ISSUER', 'https://dakly.cloudflareaccess.com');
    vi.stubEnv('CLOUDFLARE_ACCESS_AUDIENCE', 'staff-app');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('redirects to sign-in when the staff session is missing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    await expect(CompanyReportsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      'Redirect to /sign-in',
    );
  });

  it('renders the reporting route for a signed-in staff member', async () => {
    const fetchSession = vi
      .fn()
      .mockResolvedValue(Response.json({ role: 'analyst', id: 'staff-id', name: 'Analyst' }));
    vi.stubGlobal('fetch', fetchSession);

    const html = renderToStaticMarkup(
      await CompanyReportsPage({ searchParams: Promise.resolve({}) }),
    );
    expect(fetchSession).toHaveBeenCalledWith(
      'https://api.example.test/admin/auth/session',
      expect.anything(),
    );
    expect(html).toContain('<h1');
    expect(html).toContain('Company reports');
    expect(html).toContain('href="/"');
    expect(html).toContain('Report session staff-id analyst');
  });
});
