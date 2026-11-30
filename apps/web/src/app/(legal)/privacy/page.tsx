import type { Metadata } from 'next';

import { PrivacyPolicy } from '@/features/legal/components/privacy-policy';

export const metadata: Metadata = { title: 'Privacy policy - Dakly' };

export default function Page() {
  return <PrivacyPolicy />;
}
