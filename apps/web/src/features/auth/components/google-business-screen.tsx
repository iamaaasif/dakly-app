'use client';
import { AuthFrame } from './auth-frame';
import { GoogleBusinessStep } from './google-business-step';

export function GoogleBusinessScreen({ name }: { name: string }) {
  return (
    <AuthFrame
      title="Tell us about your business"
      subtitle="Dakly uses this to set up the right tools for you."
      step={{ current: 2, total: 2 }}
    >
      <GoogleBusinessStep name={name} />
    </AuthFrame>
  );
}
