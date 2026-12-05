import { ChevronDown, ImagePlus } from 'lucide-react';
import Image from 'next/image';

import type { ProductPhotoResponse, ProductVariantResponse } from '@dakly/contracts/products';
import { Checkbox } from '@dakly/ui/checkbox';
import { cn } from '@dakly/ui/cn';

import { availableStock, rowKey, type VariantGroup } from '../product-variant-grid';
import { VariantPhotoChoices, VariantPhotoPopover } from './product-variant-photo-pick';

export const variantTableColumns =
  'grid-cols-[1.5rem_2.25rem_minmax(0,1fr)_2.5rem] gap-2 @lg:grid-cols-[1.5rem_2.25rem_minmax(0,1.5fr)_minmax(4rem,1fr)_minmax(4rem,1fr)_minmax(3.5rem,0.85fr)_2.5rem_1.75rem]';
type GroupDetails = {
  group: VariantGroup;
  savedById: Map<string, ProductVariantResponse>;
  photos: ProductPhotoResponse[];
  showStock: boolean;
};

export type VariantGroupHeaderProps = GroupDetails & {
  readOnly?: boolean;
  selected: ReadonlySet<string>;
  collapsed: boolean;
  onPhoto: (indexes: number[], fileId: string | null) => void;
  onToggle: () => void;
  onSelectGroup: (keys: string[], checked: boolean) => void;
};

function groupPhotoId({ group, savedById }: Pick<GroupDetails, 'group' | 'savedById'>) {
  const ids = group.rows.map(({ variant }) =>
    variant.imageFileId === undefined
      ? savedById.get(variant.id ?? '')?.imageFileId
      : variant.imageFileId,
  );
  return ids.every((id) => id === ids[0]) ? ids[0] : undefined;
}

export function VariantGroupHeader(props: VariantGroupHeaderProps) {
  const { group, savedById, showStock, collapsed, onToggle } = props;
  const { label, rows } = group;
  const available = rows.reduce(
    (sum, { variant }) => sum + availableStock(variant, savedById.get(variant.id ?? '')?.reserved),
    0,
  );
  const amount = showStock ? String(available) : 'Always available';

  return (
    <div
      className={cn(
        'grid items-center border-t border-variation-border bg-variation-surface/50 px-3 py-2',
        variantTableColumns,
      )}
    >
      <GroupSelection {...props} />
      <GroupPhotoControl {...props} />
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-label={label}
        onClick={onToggle}
        className="min-h-10 min-w-0 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-focus max-md:min-h-11 @lg:col-span-3"
      >
        <p className="truncate text-sm font-medium text-text">{label}</p>
        <p className="text-xs text-text-muted">
          {rows.length} {rows.length === 1 ? 'variant' : 'variants'}
          <span className="@lg:hidden"> · {showStock ? `${amount} available` : amount}</span>
        </p>
      </button>
      <span className="hidden px-2 text-sm text-text-muted tabular-nums @lg:col-start-6 @lg:row-start-1 @lg:block">
        {amount}
        {showStock && <span className="sr-only"> available</span>}
      </span>
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${label} variants`}
        onClick={onToggle}
        className="col-start-4 row-start-1 grid min-h-10 place-items-center rounded-md hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-focus max-md:min-h-11 max-md:min-w-11 @lg:col-start-8"
      >
        <ChevronDown aria-hidden="true" className={cn('size-4', !collapsed && 'rotate-180')} />
      </button>
    </div>
  );
}

function GroupPhotoControl({
  group,
  photos,
  savedById,
  readOnly,
  onPhoto,
}: VariantGroupHeaderProps) {
  const current = groupPhotoId({ group, savedById });
  const label = `${group.label} variants`;
  const photo = <VariantPhoto image={photos.find(({ id }) => id === current)} label={label} />;
  if (readOnly) return photo;
  const trigger = (
    <button
      type="button"
      aria-label={`Choose photo for ${label}`}
      className="rounded-md focus-visible:outline-2 focus-visible:outline-focus"
    >
      {photo}
    </button>
  );
  return (
    <VariantPhotoPopover {...{ label, trigger }}>
      {photos.length ? (
        <VariantPhotoChoices
          title="Photo for this group"
          {...{ label, photos, current }}
          choose={(id) =>
            onPhoto(
              group.rows.map(({ index }) => index),
              id,
            )
          }
        />
      ) : (
        <p className="text-sm text-text-muted">Add photos in Media to use them here.</p>
      )}
    </VariantPhotoPopover>
  );
}

function GroupSelection({ group, readOnly, selected, onSelectGroup }: VariantGroupHeaderProps) {
  if (readOnly) return <span />;
  const keys = group.rows.map(({ variant }) => rowKey(variant));
  const count = keys.filter((key) => selected.has(key)).length;
  return (
    <Checkbox
      aria-label={`Select all ${group.label} variants`}
      checked={count > 0 && (count === keys.length || 'indeterminate')}
      onCheckedChange={(value) => onSelectGroup(keys, value === true)}
    />
  );
}

export function VariantPhoto({ image, label }: { image?: ProductPhotoResponse; label: string }) {
  return image ? (
    <Image
      src={image.url}
      alt={`Photo for ${label}`}
      width={36}
      height={36}
      unoptimized
      className="size-9 rounded-md object-cover"
    />
  ) : (
    <span className="grid size-9 place-items-center rounded-md border border-dashed border-variation-border text-text-secondary">
      <ImagePlus aria-hidden="true" size={17} />
    </span>
  );
}
