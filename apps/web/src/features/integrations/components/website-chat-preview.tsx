import { MessageCircle } from 'lucide-react';

type WebsiteChatPreviewProps = {
  color: string;
  greeting: string;
  hoursMessage: string;
  position: 'left' | 'right';
};

// A picture of the window, close to what visitors see. The real widget picks a dark or light text
// on the shop's colour for itself; this one keeps to white.
export function WebsiteChatPreview({
  color,
  greeting,
  hoursMessage,
  position,
}: WebsiteChatPreviewProps) {
  return (
    <div
      aria-label="Chat window preview"
      className="flex min-h-56 flex-col overflow-hidden rounded-lg border border-border bg-surface-muted"
    >
      <div
        className="px-4 py-3 text-sm font-semibold text-on-primary"
        style={{ backgroundColor: color }}
      >
        Chat with us
      </div>
      <div className="flex-1 space-y-2 p-3">
        <p className="max-w-[80%] rounded-lg bg-surface px-3 py-2 text-sm">{greeting}</p>
        {hoursMessage ? <p className="text-xs text-text-muted">{hoursMessage}</p> : null}
      </div>
      <div className={position === 'left' ? 'p-3' : 'flex justify-end p-3'}>
        <span
          className="grid size-10 place-items-center rounded-full text-on-primary"
          style={{ backgroundColor: color }}
        >
          <MessageCircle aria-hidden="true" size={20} />
        </span>
      </div>
    </div>
  );
}
