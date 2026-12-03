import { z } from 'zod';

type MessageUrl = { start: number; end: number; target: string };

const httpToken = /(?<!\S)([[(]?)https?:\/\/\S+/giu;
const sentencePunctuation = /[.,!?;:।]+$/u;
const messageUrl = z.url({ normalize: true });

export function messageUrls(text: string): MessageUrl[] {
  const urls: MessageUrl[] = [];
  for (const match of text.matchAll(httpToken)) {
    const prefix = match[1] ?? '';
    const start = match.index + prefix.length;
    let url = match[0].slice(prefix.length).replace(sentencePunctuation, '');
    for (let close = url.at(-1); close === ')' || close === ']'; close = url.at(-1)) {
      const open = close === ')' ? '(' : '[';
      if (url.split(close).length <= url.split(open).length) break;
      url = url.slice(0, -1).replace(sentencePunctuation, '');
    }
    const parsed = messageUrl.safeParse(url);
    if (parsed.success) urls.push({ start, end: start + url.length, target: parsed.data });
  }
  return urls;
}

export function replaceMessageUrls(
  text: string,
  urls: MessageUrl[],
  replacement: (index: number, link: MessageUrl) => string,
): string {
  let body = '';
  let cursor = 0;
  for (const [index, url] of urls.entries()) {
    body += text.slice(cursor, url.start) + replacement(index, url);
    cursor = url.end;
  }
  return body + text.slice(cursor);
}
