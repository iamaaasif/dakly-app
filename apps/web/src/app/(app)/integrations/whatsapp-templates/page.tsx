import { StorePage } from '@/components/store-page';
import { WhatsAppTemplatesScreen } from '@/features/whatsapp-templates/components/whatsapp-templates-screen';
import { requireSession } from '@/lib/require-session';

export default async function WhatsAppTemplatesPage() {
  await requireSession();
  return (
    <StorePage permission="canViewStoreSettings">
      <WhatsAppTemplatesScreen />
    </StorePage>
  );
}
