import { cn } from '@dakly/ui/cn';

import { statusLabels, type CalendarEntry, type CalendarStatus } from '../post-calendar';
import { NetworkIcon } from './network-icon';
import { formatTime } from '@/lib/format-date';

// The chip and the legend swatch share these, so the legend always matches the calendar.
export const statusTones: Record<CalendarStatus, string> = {
  scheduled: 'border-info/30 bg-surface',
  needs_attention: 'border-warning/30 bg-warning-soft',
  published: 'border-border bg-surface-muted',
  failed: 'border-danger/30 bg-danger-soft',
};

export function postTitle(entry: CalendarEntry): string {
  return entry.post.caption?.trim() || (entry.post.kind === 'story' ? 'Story' : 'No caption');
}

type PostChipProps = {
  entry: CalendarEntry;
  draggable: boolean;
  onOpen: (entry: CalendarEntry) => void;
};

export function PostChip({ entry, draggable, onOpen }: PostChipProps) {
  const time = formatTime(entry.at);
  const title = postTitle(entry);
  return (
    <button
      type="button"
      aria-label={`${time}, ${title}, ${statusLabels[entry.status]}`}
      onClick={() => onOpen(entry)}
      draggable={draggable}
      onDragStart={(event) => event.dataTransfer.setData('text/plain', entry.post.id)}
      className={cn(
        'flex w-full min-w-0 flex-col items-center gap-1 rounded-md border px-1.5 py-1 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:flex-row',
        statusTones[entry.status],
      )}
    >
      <span aria-hidden="true" className="flex shrink-0 gap-0.5">
        {entry.kinds.map((kind) => (
          <NetworkIcon key={kind} kind={kind} size="small" />
        ))}
      </span>
      <span aria-hidden="true" className="hidden min-w-0 flex-1 truncate md:block">
        <span className="font-semibold">{time}</span> {title}
      </span>
    </button>
  );
}
