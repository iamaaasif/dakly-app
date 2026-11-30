'use client';
import { Copy, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';

import type { ProductResponse } from '@dakly/contracts/products';
import { Button } from '@dakly/ui/button';
import { DropdownMenuItem } from '@dakly/ui/dropdown-menu';
import { RowActionsMenu } from '@dakly/ui/row-actions-menu';
import { useToast } from '@dakly/ui/toast';

import { useDuplicateProduct } from '../api/duplicate-product';
import { ArchiveProductDialog } from './archive-product-dialog';
import { useUrlRouter } from '@/lib/use-url-query';

type ProductActionsProps = {
  product: ProductResponse;
  presentation: 'menu' | 'buttons';
  onArchived?: () => void;
  onHidden?: (product: ProductResponse) => void;
};

function useDuplicate(product: ProductResponse) {
  const router = useUrlRouter();
  const showToast = useToast();
  const duplicate = useDuplicateProduct(product.id);
  const copy = () =>
    duplicate.mutate(undefined, {
      onSuccess: (copied) => {
        showToast(`${product.name} copied as a draft.`);
        router.push(`/products/${copied.id}`);
      },
      onError: (error) => showToast(error.message),
    });
  return { copy, pending: duplicate.isPending };
}

export function ProductActions({
  product,
  presentation,
  onArchived,
  onHidden,
}: ProductActionsProps) {
  const [archiving, setArchiving] = useState(false);
  const { copy, pending } = useDuplicate(product);
  const openDelete = () => setArchiving(true);
  return (
    <>
      {presentation === 'buttons' ? (
        <>
          <Button variant="secondary" className="px-3 text-sm" loading={pending} onClick={copy}>
            Duplicate
          </Button>
          <Button
            variant="secondary"
            className="px-3 text-sm text-danger"
            disabled={pending}
            onClick={openDelete}
          >
            Delete
          </Button>
        </>
      ) : (
        <ProductActionsMenu
          name={product.name}
          pending={pending}
          onCopy={copy}
          onDelete={openDelete}
        />
      )}
      {archiving ? (
        <ArchiveProductDialog
          product={product}
          onClose={() => setArchiving(false)}
          onArchived={onArchived}
          onHidden={onHidden}
        />
      ) : null}
    </>
  );
}

type ProductActionsMenuProps = {
  name: string;
  pending: boolean;
  onCopy: () => void;
  onDelete: () => void;
};

function ProductActionsMenu({ name, pending, onCopy, onDelete }: ProductActionsMenuProps) {
  const openAfterClose = useRef(false);
  return (
    <RowActionsMenu
      label={`More actions for ${name}`}
      onCloseAutoFocus={() => {
        if (!openAfterClose.current) return;
        openAfterClose.current = false;
        // Let the menu restore focus to its button before the dialog opens.
        setTimeout(onDelete, 0);
      }}
    >
      <DropdownMenuItem disabled={pending} onSelect={onCopy}>
        <Copy size={16} aria-hidden="true" />
        Duplicate
      </DropdownMenuItem>
      <DropdownMenuItem
        className="text-danger"
        onSelect={() => {
          openAfterClose.current = true;
        }}
      >
        <Trash2 size={16} aria-hidden="true" />
        Delete
      </DropdownMenuItem>
    </RowActionsMenu>
  );
}
