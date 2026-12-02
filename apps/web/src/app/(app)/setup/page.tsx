import { redirect } from 'next/navigation';

// The old setup screen is gone; its one step now lives at the second sign-up step.
export default function SetupPage() {
  redirect('/sign-up/business');
}
