import { useId } from 'react';

export function ShopSuspensionBanner({ reason }: { reason: string | null }) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="space-y-1 rounded-lg bg-danger-soft p-4 text-text"
    >
      <h2 id={titleId} className="font-semibold text-danger">
        Shop suspended
      </h2>
      {reason ? <p className="wrap-anywhere whitespace-pre-wrap">{reason}</p> : null}
      <p className="text-sm">
        Sending and AI are blocked. The owner can still sign in and export data.
      </p>
    </section>
  );
}
