import Image from 'next/image';

import type { ProductCardElement } from '@dakly/contracts/product-card';
import { Card } from '@dakly/ui/card';

type ProductCardPreviewProps = {
  name: string;
  card: ProductCardElement;
  photoUrl?: string;
  note?: string;
};

export function ProductCardPreview({ name, card, photoUrl, note }: ProductCardPreviewProps) {
  return (
    <Card className="space-y-3">
      <h2 className="text-base font-semibold text-text">How Dakly shows this in chat</h2>
      <div className="max-w-80 overflow-hidden rounded-lg border border-border bg-surface">
        {photoUrl ? (
          <Image
            src={photoUrl}
            alt={`${name} in chat`}
            width={320}
            height={168}
            unoptimized
            className="aspect-[1.91] w-full object-cover"
          />
        ) : null}
        <div className="space-y-1 p-3">
          <p className="font-semibold wrap-anywhere text-text">{card.title}</p>
          <p className="text-sm text-text-muted">{card.subtitle}</p>
        </div>
        {card.buttons.length ? (
          <ul className="divide-y divide-border border-t border-border">
            {card.buttons.map((button) => (
              <li
                key={button.type === 'postback' ? button.payload : button.url}
                className="p-2.5 text-center text-sm font-medium text-action"
              >
                {button.title}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {note ? <p className="text-xs text-text-muted">{note}</p> : null}
    </Card>
  );
}
