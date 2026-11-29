// Shows a Fix now alert sent by the server and opens its page when tapped. Plain JavaScript
// because the browser loads this file as is, outside the app bundle.
self.addEventListener('push', (event) => {
  const message = event.data ? event.data.json() : null;
  if (!message || !message.title) return;
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body || undefined,
      data: { url: message.url || '/' },
      icon: '/dakly-mark.png',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data.url, self.location.origin);
  // Only this site's own pages: a message can never send the person elsewhere.
  if (target.origin !== self.location.origin) return;
  event.waitUntil(self.clients.openWindow(target.href));
});
