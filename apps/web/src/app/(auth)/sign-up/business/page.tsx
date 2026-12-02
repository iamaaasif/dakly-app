import { redirect } from 'next/navigation';

import { GoogleBusinessScreen } from '@/features/auth/components/google-business-screen';
import { requireSession } from '@/lib/require-session';

export const dynamic = 'force-dynamic';
// Where a first-time Google or Facebook sign-in lands, before it has a shop.
export default async function SignUpBusinessPage() {
  const session = await requireSession();
  if (session.hasMemberships) redirect('/dashboard');
  return <GoogleBusinessScreen name={session.user.name} />;
}
