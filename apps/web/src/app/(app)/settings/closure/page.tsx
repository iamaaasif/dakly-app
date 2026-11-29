import { CloseBusinessScreen } from '@/features/settings/components/close-business-screen';
import { requireSession } from '@/lib/require-session';

export default async function ClosurePage() {
  await requireSession();
  return <CloseBusinessScreen />;
}
