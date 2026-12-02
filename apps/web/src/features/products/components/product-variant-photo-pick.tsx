import { Check } from 'lucide-react';
import Image from 'next/image';
import { useContext, type ReactElement, type ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';

import type {
  ProductFormValues,
  ProductResponse,
  ProductVariantResponse,
} from '@dakly/contracts/products';
import { cn } from '@dakly/ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '@dakly/ui/popover';

import { ProductPhotos } from './product-photos';
import { SessionInteraction } from '@/components/session-interaction';

export function VariantPhotoPopover({
  label,
  trigger,
  children,
}: {
  label: string;
  trigger: ReactElement;
  children: ReactNode;
}) {
  const blocked = useContext(SessionInteraction);
  return (
    <Popover>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      {!blocked ? (
        <PopoverContent
          aria-label={`Photos for ${label}`}
          className="max-h-96 space-y-3 overflow-y-auto"
        >
          {children}
        </PopoverContent>
      ) : null}
    </Popover>
  );
}

export function ProductVariantPhotos({
  index,
  label,
  product,
  photos,
  saved,
}: ProductVariantPhotoPickProps & {
  product?: ProductResponse;
}) {
  return (
    <>
      <ProductVariantPhotoPick {...{ index, label, photos, saved }} />
      {saved && product ? (
        <ProductPhotos product={product} variant={{ ...saved, title: label }} />
      ) : (
        <p className="text-sm text-text-muted">
          {photos.length
            ? 'Save the variant to upload its own photos.'
            : 'Add photos in Media to use them here.'}
        </p>
      )}
    </>
  );
}

type ProductVariantPhotoPickProps = {
  index: number;
  label: string;
  photos: ProductResponse['photos'];
  saved?: ProductVariantResponse;
};

// One click gives this size one of the product's photos. Until a photo is picked here the
// variant keeps whatever it has, so a size with its own photos is not changed by opening this.
function ProductVariantPhotoPick({ index, label, photos, saved }: ProductVariantPhotoPickProps) {
  const form = useFormContext<ProductFormValues>();
  const picked = form.watch(`variants.${index}.imageFileId`);
  const current = picked === undefined ? (saved?.imageFileId ?? null) : picked;
  const choose = (fileId: string | null) =>
    form.setValue(`variants.${index}.imageFileId`, fileId, { shouldDirty: true });
  return (
    <VariantPhotoChoices {...{ label, photos, current, choose }} title="Photo for this variant" />
  );
}

export function VariantPhotoChoices({
  label,
  photos,
  current,
  choose,
  title,
}: {
  label: string;
  photos: ProductResponse['photos'];
  current?: string | null;
  choose: (id: string | null) => void;
  title: string;
}) {
  if (!photos.length) return null;
  return (
    <div role="group" aria-label={`Photo for ${label}`} className="space-y-2">
      <p className="text-sm font-medium text-text">{title}</p>
      <ul className="flex flex-wrap gap-2">
        {photos.map(({ id, url }, position) => (
          <li key={id}>
            <button
              type="button"
              aria-pressed={current === id}
              aria-label={`Use photo ${position + 1}`}
              onClick={() => choose(current === id ? null : id)}
              className={cn(
                'relative block size-14 overflow-hidden rounded-md border-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                current === id ? 'border-primary' : 'border-transparent hover:border-border-strong',
              )}
            >
              <Image
                src={url}
                alt=""
                width={56}
                height={56}
                unoptimized
                className="size-full object-cover"
              />
              {current === id ? (
                <span className="absolute right-0.5 bottom-0.5 grid size-4 place-items-center rounded-full bg-primary text-on-primary">
                  <Check aria-hidden="true" size={10} strokeWidth={3} />
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
