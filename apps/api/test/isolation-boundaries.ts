// These exact routes cross an account or staff boundary instead of the active shop boundary.
// Keep the owning integration proof beside each group; a newly registered route is never ignored.
const groups = [
  {
    evidence: 'website-chat/website-chat.int.spec.ts',
    boundary:
      'public website visitor routes: the store comes from the site key or signed visitor token',
    routes: [
      'GET /public/website-chat/bot-check',
      'OPTIONS /public/website-chat/session',
      'POST /public/website-chat/session',
      'OPTIONS /public/website-chat/messages',
      'POST /public/website-chat/messages',
      'GET /public/website-chat/messages',
      'OPTIONS /public/website-chat/poll',
      'POST /public/website-chat/poll',
      'OPTIONS /public/website-chat/phone',
      'POST /public/website-chat/phone',
      'OPTIONS /public/website-chat/identify',
      'POST /public/website-chat/identify',
      'OPTIONS /public/website-chat/callback',
      'POST /public/website-chat/callback',
      'OPTIONS /public/website-chat/uploads',
      'POST /public/website-chat/uploads',
    ],
  },
  {
    evidence: 'channels/meta-webhooks.int.spec.ts',
    boundary: 'public Meta verification and signed intake before store routing',
    routes: ['GET /webhooks/meta', 'POST /webhooks/meta'],
  },
  {
    evidence: 'payments/payments.int.spec.ts',
    boundary: 'public callback intake with merchant signature verification in the worker',
    routes: ['POST /webhooks/payments/:gateway'],
  },
  {
    evidence:
      'sessions/sessions-http.int.spec.ts; stores/stores.int.spec.ts; team/members.int.spec.ts; admin/staff-recovery.int.spec.ts',
    boundary: 'account membership, token recipient, or new-store creation',
    routes: [
      'GET /me',
      'PATCH /me',
      'GET /me/context',
      'GET /me/stores',
      'POST /me/active-store',
      'GET /me/sessions',
      'DELETE /me/sessions/:sessionId',
      'POST /me/sessions/sign-out-others',
      'POST /me/sessions/sign-out-all',
      'POST /auth/sign-out',
      'POST /stores',
      'POST /invites/accept',
      'GET /me/security-history',
    ],
  },
  {
    evidence:
      'auth/auth-http.int.spec.ts; auth/password-auth.int.spec.ts; auth/totp-auth.int.spec.ts; auth/google-auth.int.spec.ts; auth/facebook-auth.int.spec.ts',
    boundary: 'public authentication or authenticated account security',
    routes: [
      'POST /auth/code',
      'POST /auth/code/verify',
      'POST /auth/email/code',
      'POST /auth/email/code/verify',
      'POST /auth/password',
      'POST /auth/password-reset',
      'POST /auth/password-reset/confirm',
      'POST /auth/google',
      'POST /auth/google/email/verify',
      'GET /auth/facebook/start',
      'GET /auth/facebook/callback',
      'POST /auth/totp',
      'POST /auth/totp/recovery/code',
      'POST /auth/totp/recovery',
      'POST /auth/totp/recovery/cancel',
      'POST /auth/totp/recovery/complete',
      'POST /me/email/proof',
      'POST /me/email',
      'POST /me/email/verify',
      'POST /me/password/proof',
      'POST /me/password',
      'POST /me/totp/proof',
      'POST /me/totp/setup',
      'POST /me/totp/confirm',
      'POST /me/totp/disable',
    ],
  },
  {
    evidence: 'admin/staff-auth.int.spec.ts; admin/staff-proxy.int.spec.ts',
    boundary: 'Cloudflare Access and separate staff authentication',
    routes: [
      'POST /admin/auth/sign-in',
      'POST /admin/auth/enroll',
      'POST /admin/auth/totp',
      'POST /admin/auth/passkey/register',
      'POST /admin/auth/passkey/authenticate',
      'GET /admin/auth/session',
      'POST /admin/auth/sign-out',
    ],
  },
  {
    evidence: 'admin/staff-lifecycle.int.spec.ts',
    boundary: 'super admin only, audited disabling and revocation for global staff accounts',
    routes: ['POST /admin/staff/:staffId/disable', 'POST /admin/staff/:staffId/role'],
  },
  {
    evidence: 'admin/staff-roster.int.spec.ts',
    boundary:
      'super admin only, global staff account and session metadata without credential material',
    routes: ['GET /admin/staff'],
  },
  {
    evidence:
      'admin/support.int.spec.ts; admin/staff-history.spec.ts; admin/staff-seal.int.spec.ts; admin/staff-recovery.int.spec.ts',
    boundary: 'approved staff cross-store metadata, audited recovery and break-glass operations',
    routes: [
      'GET /admin/support/targets',
      'GET /admin/support',
      'POST /admin/support',
      'POST /admin/support/:id/handoff',
      'POST /admin/support/break-glass/preview',
      'POST /admin/support/break-glass',
      'GET /admin/audit',
      'POST /admin/audit/exports',
      'GET /admin/audit/exports/:id',
      'GET /admin/audit/exports/:id/download',
      'GET /admin/audit/verify',
      'GET /admin/alerts',
      'POST /admin/alerts/:id/retry',
      'POST /admin/account-recovery/lookup',
      'POST /admin/account-recovery/preview',
      'POST /admin/account-recovery/code',
      'POST /admin/account-recovery',
    ],
  },
  {
    evidence: 'admin/wallet-credit.int.spec.ts',
    boundary: 'confirmed and audited staff wallet credit for the store named in the path',
    routes: [
      'POST /admin/stores/:storeId/wallet-credits/preview',
      'POST /admin/stores/:storeId/wallet-credits',
    ],
  },
  {
    evidence: 'admin/refund.int.spec.ts',
    boundary:
      'audited staff refunds of billing payments, manual records and pending settlement, read and written inside the store named in the path; another shop payment is refused',
    routes: [
      'GET /admin/stores/:storeId/refunds/payments',
      'POST /admin/stores/:storeId/refunds',
      'POST /admin/stores/:storeId/refunds/record',
      'GET /admin/stores/:storeId/refunds/pending',
      'POST /admin/stores/:storeId/refunds/:refundId/resolve',
      'GET /admin/reconciliation/refunds',
    ],
  },
  {
    evidence: 'admin/shops.int.spec.ts',
    boundary:
      'staff shop list and detail through metadata-only definer functions, with the view audited',
    routes: ['GET /admin/stores', 'GET /admin/stores/:storeId'],
  },
  {
    evidence: 'admin/sms-sender-review.int.spec.ts',
    boundary: 'staff review of sender requests: definer-function queue and audited decisions',
    routes: [
      'GET /admin/sms-sender-ids',
      'POST /admin/stores/:storeId/sms-sender-ids/:smsSenderIdId/:decision',
    ],
  },
  {
    evidence: 'admin/abuse-reports.int.spec.ts',
    boundary:
      'staff-only queue and audited decisions restricted to reports for the shop named in the path',
    routes: [
      'GET /admin/abuse-reports',
      'POST /admin/stores/:storeId/abuse-reports',
      'POST /admin/stores/:storeId/abuse-reports/:reportId/resolve',
    ],
  },
  {
    evidence: 'admin/kill-switches.int.spec.ts',
    boundary:
      'audited staff kill switches: global control rows, or the store named in the path with a conflict check',
    routes: [
      'GET /admin/kill-switches',
      'PUT /admin/kill-switches/:feature',
      'PUT /admin/stores/:storeId/kill-switches/:feature',
    ],
  },
  {
    evidence: 'admin/plan-catalogue.int.spec.ts',
    boundary: 'audited staff edits of the global plan catalogue, which holds no shop data',
    routes: [
      'GET /admin/plans',
      'POST /admin/plans',
      'PUT /admin/plans/:code',
      'PUT /admin/plans/:code/ai-credits',
      'POST /admin/plans/:code/retire',
    ],
  },
  {
    evidence: 'admin/plan-catalogue.int.spec.ts',
    boundary: 'staff pricing catalogue and audited edits of global AI credit pack prices',
    routes: ['GET /admin/pricing', 'PUT /admin/pricing/packs/:packId'],
  },
  {
    evidence: 'ai-rate/ai-rate.int.spec.ts',
    boundary: 'audited staff change of the global AI exchange rate, which holds no shop data',
    routes: ['GET /admin/ai-rate', 'PUT /admin/ai-rate'],
  },
  {
    evidence: 'admin/admin-announcements.int.spec.ts',
    boundary: 'audited staff scheduling of platform announcements, which hold no shop data',
    routes: [
      'GET /admin/announcements',
      'GET /admin/announcements/plans',
      'POST /admin/announcements',
      'POST /admin/announcements/:id/cancel',
    ],
  },
  {
    evidence: 'admin/data-requests.int.spec.ts',
    boundary:
      'audited staff handling of data requests across shops through definer functions, and store reopen inside the shop transaction',
    routes: [
      'GET /admin/data-requests',
      'POST /admin/data-requests/:requestId/claim',
      'POST /admin/data-requests/:requestId/complete',
      'POST /admin/data-requests/:requestId/reject',
      'POST /admin/stores/:storeId/reopen',
    ],
  },
  {
    evidence: 'admin/data-requests.int.spec.ts',
    boundary:
      'audited suspension and unsuspension inside the shop named in the path, with live staff authorization',
    routes: ['POST /admin/stores/:storeId/suspend', 'POST /admin/stores/:storeId/unsuspend'],
  },
  {
    evidence: 'admin/reconciliation.int.spec.ts',
    boundary: 'audited staff closing of global gateway settlement lines, which hold no shop data',
    routes: ['GET /admin/reconciliation', 'POST /admin/reconciliation/lines/:lineId'],
  },
  {
    evidence: 'admin/reconciliation.int.spec.ts',
    boundary:
      'staff-only settlement reports, audited match in the verified payment’s shop and refunds bound to the matched line',
    routes: [
      'GET /admin/reconciliation/lines/:lineId/refund',
      'GET /admin/reconciliation/matched',
      'GET /admin/reconciliation/unconfirmed',
      'POST /admin/reconciliation/lines/:lineId/match',
      'POST /admin/reconciliation/lines/:lineId/refund',
      'POST /admin/reconciliation/lines/:lineId/refund/record',
    ],
  },
  {
    evidence: 'admin/ops-reports.int.spec.ts',
    boundary: 'staff-only aggregates and request metadata assigned to the current staff member',
    routes: ['GET /admin/home'],
  },
  {
    evidence: 'admin/ops-reports.int.spec.ts',
    boundary: 'staff-only company counts with new paying shops and revenue scoped by staff role',
    routes: ['GET /admin/company-reports'],
  },
  {
    evidence: 'admin/refund.int.spec.ts',
    boundary:
      'staff billing history in the selected shop and audited subscription changes in its transaction',
    routes: ['GET /admin/stores/:storeId/billing', 'POST /admin/stores/:storeId/billing/changes'],
  },
  {
    evidence: 'admin/ops-reports.int.spec.ts',
    boundary: 'staff reads of provider health and AI cost through definer functions, counts only',
    routes: ['GET /admin/provider-health', 'GET /admin/ai-cost'],
  },
  {
    evidence: 'route-access.int.spec.ts; stores/stores.int.spec.ts; admin/support.int.spec.ts',
    boundary: 'public health/catalogue or one-use support handoff (no shop session)',
    routes: ['GET /health', 'GET /plans', 'POST /support/exchange'],
  },
  {
    evidence: 'links/links.int.spec.ts',
    boundary: 'public tracked link and SMS opt-out page; the store comes from the link code',
    routes: ['GET /l/:code', 'GET /l/s/:code', 'POST /l/s/:code'],
  },
  {
    evidence: 'orders/order-confirmation.int.spec.ts',
    boundary: 'public order confirm page; the store comes from the hashed token, never the request',
    routes: ['GET /l/c/:token', 'POST /l/c/:token'],
  },
  {
    evidence: 'orders/order-link.int.spec.ts',
    boundary: 'public order link; the store comes from the slug on the server, never the request',
    routes: ['GET /l/o/:slug/:productId', 'POST /l/o/:slug/:productId/orders'],
  },
];
export const isolationBoundaries = new Map(
  groups.flatMap(({ routes, ...reason }) => routes.map((route) => [route, reason] as const)),
);
