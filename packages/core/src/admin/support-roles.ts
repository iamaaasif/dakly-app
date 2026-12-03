import type { StaffIdentity } from '@dakly/contracts/staff-auth';

export const supportRoles: StaffIdentity['role'][] = ['super_admin', 'support', 'trust_safety'];
export const storeSuspensionRoles: StaffIdentity['role'][] = ['super_admin', 'trust_safety'];
export const abuseReportReviewRoles: StaffIdentity['role'][] = ['super_admin', 'trust_safety'];
export const abuseReportFilingRoles: StaffIdentity['role'][] = [
  ...abuseReportReviewRoles,
  'support',
  'finance',
  'ops',
];
export const walletCreditRoles: StaffIdentity['role'][] = ['super_admin', 'support'];
// Feature 12: finance and super admins issue refunds (D28).
export const refundRoles: StaffIdentity['role'][] = ['super_admin', 'finance'];
// Feature 12 puts messaging providers and sender names with super admins and ops.
export const smsSenderReviewRoles: StaffIdentity['role'][] = ['super_admin', 'ops'];
// Feature 12: ops and super admins change providers and kill switches; analysts can only view.
export const killSwitchRoles: StaffIdentity['role'][] = ['super_admin', 'ops'];
export const killSwitchViewRoles: StaffIdentity['role'][] = ['super_admin', 'ops', 'analyst'];
// AI operations covers spend, so finance reads it too.
export const aiCostViewRoles: StaffIdentity['role'][] = [
  'super_admin',
  'ops',
  'finance',
  'analyst',
];
// Feature 12: finance and super admins edit plans and prices; analysts only read them.
export const planEditRoles: StaffIdentity['role'][] = ['super_admin', 'finance'];
export const planViewRoles: StaffIdentity['role'][] = ['super_admin', 'finance', 'analyst'];
// Feature 12: finance and super admins work the reconciliation queue; analysts can view it.
export const reconciliationEditRoles: StaffIdentity['role'][] = ['super_admin', 'finance'];
export const reconciliationViewRoles: StaffIdentity['role'][] = [
  'super_admin',
  'finance',
  'analyst',
];
// Feature 12: support and super admins handle data requests and undo a closure; deleting a store
// stays with super admins.
export const dataRequestRoles: StaffIdentity['role'][] = ['super_admin', 'support'];
