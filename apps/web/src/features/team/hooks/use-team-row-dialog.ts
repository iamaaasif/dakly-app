import { useEffect, useRef, useState } from 'react';

export function useTeamRowDialog<Action extends string>() {
  const [action, setAction] = useState<Action | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!action) return;
    const button = trigger.current;
    return () => {
      requestAnimationFrame(() => {
        // A successful removal takes the row and its overflow button out of the list.
        const target = button?.isConnected
          ? button
          : document.getElementById('team-active-section');
        target?.focus();
      });
    };
  }, [action]);
  return { action, setAction, trigger };
}
