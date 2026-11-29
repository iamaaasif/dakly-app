import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { WebSocketServer, type WebSocket } from 'ws';

type Message = { id: string; from: 'visitor' | 'shop'; text: string; createdAt: string };

// The visitor API of the real server, with the same routes, frames and status codes, so the widget
// is tested in a real browser without Postgres. The server's own tests cover the real thing.
export class FakeChatServer {
  readonly messages: Message[] = [];
  readonly received: string[] = [];
  readonly phones: string[] = [];
  blocksSockets = false;
  private readonly sockets = new Set<WebSocket>();
  private readonly waiting = new Set<() => void>();
  private server?: Server;
  private wss = new WebSocketServer({
    noServer: true,
    handleProtocols: (set) => [...set][0] ?? false,
  });

  get url() {
    return `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
  }

  async start() {
    this.server = createServer((request, response) => void this.route(request, response));
    this.server.on('upgrade', (request, socket, head) => {
      if (this.blocksSockets) return socket.destroy();
      this.wss.handleUpgrade(request, socket, head, (ws) => this.attach(ws));
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
  }

  async stop() {
    for (const socket of this.sockets) socket.terminate();
    this.server?.closeAllConnections();
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  // The shop answers: stored, then pushed to the socket and to any waiting poll.
  reply(text: string) {
    const message = this.add('shop', text);
    for (const socket of this.sockets)
      socket.send(JSON.stringify({ type: 'message', id: message.id, data: message }));
    for (const wake of this.waiting) wake();
  }

  dropSockets() {
    for (const socket of this.sockets) socket.terminate();
  }

  private add(from: Message['from'], text: string) {
    // Ids sort by time, like the real server's UUID v7.
    const id = `00000000-0000-7000-8000-${String(this.messages.length + 1).padStart(12, '0')}`;
    const message = { id, from, text, createdAt: new Date().toISOString() };
    this.messages.push(message);
    return message;
  }

  private attach(ws: WebSocket) {
    this.sockets.add(ws);
    ws.on('close', () => this.sockets.delete(ws));
    ws.on('message', (data) => {
      const { lastId } = JSON.parse(data.toString()) as { lastId?: string };
      for (const message of this.after(lastId))
        ws.send(JSON.stringify({ type: 'message', id: message.id, data: message }));
      ws.send(JSON.stringify({ type: 'ready' }));
    });
  }

  private after(lastId: string | undefined) {
    const at = lastId ? this.messages.findIndex((message) => message.id === lastId) : -1;
    return this.messages.slice(at + 1);
  }

  private async route(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://x');
    const origin = request.headers.origin;
    if (origin) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (request.method === 'OPTIONS') return void response.writeHead(204).end();
    if (url.pathname === '/page') return this.page(response);
    if (url.pathname === '/widget.js')
      return void response
        .writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' })
        .end(readFileSync('dist/widget.js'));
    const body = request.method === 'POST' ? await readJson(request) : {};
    this.api(url, request, body, response);
  }

  private api(url: URL, request: IncomingMessage, body: unknown, response: ServerResponse) {
    const json = (data: unknown, status = 200) =>
      void response
        .writeHead(status, { 'Content-Type': 'application/json' })
        .end(JSON.stringify(data));
    const route = url.pathname.replace('/public/website-chat/', '');
    if (route === 'session')
      return json({
        visitorToken: 'visitor-token',
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        botCheckSiteKey: null,
        isAiLive: true,
        widget: {
          color: '#1a7f5a',
          greeting: 'আসসালামু আলাইকুম, কীভাবে সাহায্য করতে পারি?',
          hoursMessage: '',
          position: 'right',
        },
      });
    if (route === 'messages' && request.method === 'GET')
      return json({ messages: this.after(url.searchParams.get('after') ?? undefined) });
    if (route === 'messages') {
      const { clientMessageId, text } = body as { clientMessageId: string; text: string };
      if (this.received.includes(clientMessageId)) return json({ stored: false });
      this.received.push(clientMessageId);
      const message = this.add('visitor', text);
      for (const socket of this.sockets)
        socket.send(JSON.stringify({ type: 'message', id: message.id, data: message }));
      return json({ stored: true });
    }
    if (route === 'phone') {
      this.phones.push((body as { phone: string }).phone);
      return json({ saved: true });
    }
    if (route === 'poll') return this.poll(body as { lastId?: string }, response);
    response.writeHead(404).end();
  }

  private poll({ lastId }: { lastId?: string }, response: ServerResponse) {
    const answer = () => {
      this.waiting.delete(answer);
      clearTimeout(timer);
      const frames = this.after(lastId).map((message) => ({
        type: 'message',
        id: message.id,
        data: message,
      }));
      response
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ frames }));
    };
    const timer = setTimeout(answer, 3_000);
    if (this.after(lastId).length) answer();
    else this.waiting.add(answer);
    response.on('close', () => this.waiting.delete(answer));
  }

  private page(response: ServerResponse) {
    response
      .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      .end(
        `<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shop</title></head><body><h1>দোকান</h1><script src="/widget.js" data-site-key="dk_site_${'a'.repeat(32)}" data-api="${this.url}" async></script></body></html>`,
      );
  }
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
}
