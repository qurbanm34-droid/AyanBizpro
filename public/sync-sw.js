// Custom Service Worker extension for IPKbizpro Background Sync (loaded via Workbox importScripts)
self.addEventListener('sync', (event) => {
  if (event.tag === 'ipkbizpro-sync') {
    event.waitUntil(
      self.clients.matchAll({includeUncontrolled: true, type: 'window'}).then((clients) => {
        for (const client of clients) {
          client.postMessage({type: 'IPK_BACKGROUND_SYNC_TRIGGER'});
        }
      }),
    );
  }
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
