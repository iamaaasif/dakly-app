import type { SocialAccount } from '../api/get-social-accounts';
import { networkNames } from '../social-labels';

const tones = {
  facebook_page: 'bg-facebook/10 text-facebook',
  instagram: 'bg-instagram/10 text-instagram',
} as const;

export function PlatformPills({ kinds }: { kinds: SocialAccount['kind'][] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {kinds.map((kind) => (
        <span
          key={kind}
          className={`rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tones[kind]}`}
        >
          {networkNames[kind]}
        </span>
      ))}
    </span>
  );
}
