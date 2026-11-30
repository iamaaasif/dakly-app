import { useState } from 'react';

export type PublishMode = 'now' | 'time';

// A picked time must be a real moment in the future; the API refuses anything else.
export function usePublishTime() {
  const [mode, setMode] = useState<PublishMode>('now');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [invalid, setInvalid] = useState(false);
  const scheduledFor = (): string | undefined => {
    // Shops run on Bangladesh time, which has no daylight saving.
    const at = new Date(`${date}T${time}:00+06:00`);
    const valid = date !== '' && time !== '' && at.getTime() > Date.now();
    setInvalid(!valid);
    return valid ? at.toJSON() : undefined;
  };
  return { mode, setMode, date, setDate, time, setTime, invalid, scheduledFor };
}

export type PublishTime = ReturnType<typeof usePublishTime>;
