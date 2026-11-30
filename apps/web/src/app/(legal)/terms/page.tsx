import type { Metadata } from 'next';

import { TermsOfService } from '@/features/legal/components/terms-of-service';

export const metadata: Metadata = { title: 'Terms of service - Dakly' };

export default function Page() {
  return <TermsOfService />;
}
