'use client';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

// The server page parses the address for the first paint. Until the address changes, that parsed
// value is right, server-only defaults included. After a change the browser address is the source
// of truth, so a tab or filter change needs no server round trip. The address is read from the
// browser and not from the Next.js router, so Back and Forward update it at once too.
const urlChanged = 'dakly:urlchange';
// Once the address has changed in the browser, the props from the last server render may be for
// an older address, such as after a shop switch remounts the screen, so they are no longer used.
let changedInBrowser = false;

function subscribe(onChange: () => void) {
  const markChanged = () => {
    changedInBrowser = true;
  };
  window.addEventListener('popstate', markChanged);
  window.addEventListener('popstate', onChange);
  window.addEventListener(urlChanged, onChange);
  return () => {
    window.removeEventListener('popstate', markChanged);
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(urlChanged, onChange);
  };
}

function useAddress() {
  const renderedText = useSearchParams().toString();
  const text = useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(window.location.search).toString(),
    () => renderedText,
  );
  const [rendered] = useState(renderedText);
  return { text, unchanged: text === rendered && !changedInBrowser };
}

export function useUrlQuery<Value>(
  initial: Value,
  parse: (raw: Record<string, string>) => Value | undefined,
): Value {
  const { text, unchanged } = useAddress();
  // `parse` is a plain function of the address, so it stays out of the dependencies.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const changed = useMemo(() => parse(Object.fromEntries(new URLSearchParams(text))), [text]);
  return unchanged ? initial : (changed ?? initial);
}

type Parse<Value> = (raw: Record<string, string>) => Value | undefined;

// The same as useUrlQuery, for a parser that pulls in zod. The first paint uses the value the
// server parsed, so the parser loads in idle time right after hydration, or at once if the address
// changes before that, and until it arrives the server value stays on screen.
export function useLazyUrlQuery<Value>(
  initial: Value,
  loadParse: () => Promise<Parse<Value>>,
): Value {
  const { text, unchanged } = useAddress();
  const [parse, setParse] = useState<Parse<Value>>();
  useEffect(() => {
    let current = true;
    const load = () =>
      void loadParse().then((loaded) => {
        if (current) setParse(() => loaded);
      });
    // Idle time after hydration, so a tap soon after the page opens finds the parser loaded.
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 200));
    if (unchanged) idle(load, { timeout: 1000 });
    else load();
    return () => {
      current = false;
    };
    // The loader is a module-level function that never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unchanged]);
  const changed = useMemo(
    () => (parse && !unchanged ? parse(Object.fromEntries(new URLSearchParams(text))) : undefined),
    [parse, text, unchanged],
  );
  return unchanged ? initial : (changed ?? initial);
}

export function changeUrl(href: string, mode: 'push' | 'replace' = 'push') {
  // A tab fires its change twice (on press and on focus). The second push would add a history entry
  // that looks the same, so Back would need two presses to leave one tab.
  const target = new URL(href, window.location.origin);
  if (target.pathname + target.search === window.location.pathname + window.location.search) return;
  if (mode === 'push') window.history.pushState(null, '', href);
  else window.history.replaceState(null, '', href);
  changedInBrowser = true;
  window.dispatchEvent(new Event(urlChanged));
}

// Same shape as the Next.js router calls these screens used, but with no server round trip.
export function useUrlRouter() {
  return useMemo(
    () => ({
      push: (href: string) => changeUrl(href, 'push'),
      replace: (href: string, _options?: { scroll?: boolean }) => changeUrl(href, 'replace'),
    }),
    [],
  );
}
