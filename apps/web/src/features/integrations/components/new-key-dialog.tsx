import { Button } from '@dakly/ui/button';

import { SessionDialog as Dialog } from '@/components/session-dialog';

type NewKeyDialogProps = {
  isPending: boolean;
  error: Error | null;
  onConfirm: () => void;
  onClose: () => void;
};

// The old key stops at once, so a chat already on the shop's site goes quiet until the new code
// is pasted in.
export function NewKeyDialog({ isPending, error, onConfirm, onClose }: NewKeyDialogProps) {
  return (
    <Dialog open title="Make a new key?" onClose={onClose}>
      <p>
        The chat on your website stops working at once. It works again when you paste the new code
        into every page that has the chat.
      </p>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error.message}
        </p>
      ) : null}
      <div className="mt-6 flex justify-end gap-3 border-t border-border pt-4">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" loading={isPending} onClick={onConfirm}>
          Make a new key
        </Button>
      </div>
    </Dialog>
  );
}
