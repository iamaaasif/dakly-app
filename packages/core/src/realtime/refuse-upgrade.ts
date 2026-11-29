import type { Duplex } from 'node:stream';

// A refused upgrade answers a plain HTTP error, so no socket is ever opened.
export function refuseUpgrade(socket: Duplex, status: number, reason: string) {
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}
