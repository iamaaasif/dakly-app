import { useState } from 'react';

// The server pages by cursor, so the page number comes from the pages this visit has seen.
export function usePageTrail<Cursor extends number | string>(
  cursor: Cursor | undefined,
  go: (cursor: Cursor | undefined) => void,
) {
  const [trail, setTrail] = useState<(Cursor | undefined)[]>(
    cursor ? [undefined, cursor] : [undefined],
  );
  const index = Math.max(trail.indexOf(cursor), 0);
  return {
    page: index + 1,
    next: (next: Cursor) => {
      setTrail([...trail.slice(0, index + 1), next]);
      go(next);
    },
    previous: () => go(trail[index - 1]),
  };
}
