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
      className="rounded-2xl flex min-h-56 flex-col overflow-hidden border border-border bg-surface-muted"
    >
      <div
        className="flex items-center gap-3 px-4 py-3 text-on-primary"
        style={{ backgroundColor: color }}
      >
        <span className="grid size-9 place-items-center rounded-full bg-on-primary/20">
          <MessageCircle aria-hidden="true" size={18} />
        </span>
        <span className="text-sm font-semibold">Chat with us</span>
      </div>
      <div className="flex-1 space-y-2 p-3">
        <p className="rounded-2xl shadow-sm max-w-[80%] rounded-bl-md bg-surface px-3 py-2 text-sm leading-relaxed">
          {greeting}
        </p>
        {hoursMessage ? <p className="text-xs text-text-muted">{hoursMessage}</p> : null}
      </div>
      <div className={position === 'left' ? 'p-3' : 'flex justify-end p-3'}>
        <span
          className="shadow-lg grid size-12 place-items-center rounded-full text-on-primary"
          style={{ backgroundColor: color }}
        >
          <MessageCircle aria-hidden="true" size={20} />
        </span>
      </div>
    </div>
  );
}
