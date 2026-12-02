'use client';

import { Button } from '@dakly/ui/button';

import { SessionDialog } from '@/components/session-dialog';

type RemoveVariationsDialogProps = {
  onClose: () => void;
  onRemove: () => void;
};

export function RemoveVariationsDialog({ onClose, onRemove }: RemoveVariationsDialogProps) {
  return (
    <SessionDialog title="Remove all variations?" open onClose={onClose}>
      <p className="text-sm text-text-muted">
        On save, the product gets a new default with zero stock and a blank SKU. It uses the product
        price.
      </p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onRemove}>
          Remove variations
        </Button>
      </div>
    </SessionDialog>
  );
}
