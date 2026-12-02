import type { WebsiteChannelSettings } from '@dakly/contracts/website-channel';

type Widget = WebsiteChannelSettings['widget'];
type Rule = Widget['pageGreetings'][number];

const trimSlash = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path);

function matches(rule: Rule, path: string): boolean {
  if (!rule.path.endsWith('/*')) return trimSlash(rule.path) === path;
  const section = trimSlash(rule.path.slice(0, -2) || '/');
  return path === section || path.startsWith(`${section}/`);
}

// "/shoes" matches that page only; "/shop/*" matches every page below /shop. The longest rule
// wins, so a page rule beats a section rule, and no match keeps the shop's usual greeting.
// A copy saved by an older widget version has no list.
export function greetingForPage(widget: Widget, pathname: string): string {
  const path = trimSlash(pathname);
  const found = (widget.pageGreetings ?? [])
    .filter((rule) => matches(rule, path))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return found?.greeting ?? widget.greeting;
}
