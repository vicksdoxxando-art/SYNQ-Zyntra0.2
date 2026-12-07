/* Service Worker for in-browser WebTorrent P2P video streaming under scope /wt/ */
const PORT_TIMEOUT_MS = 5000;
let cancellable = false;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const res = handleWebTorrentFetch(event);
  if (res) event.respondWith(res);
});

function handleWebTorrentFetch(event) {
  const { url } = event.request;
  const scope = self.registration.scope;
  if (!url.includes(`${scope}webtorrent/`)) return null;
  if (url.includes(`${scope}webtorrent/keepalive/`)) return new Response();
  if (url.includes(`${scope}webtorrent/cancel/`)) {
    return new Response(
      new ReadableStream({
        cancel() {
          cancellable = true;
        },
      })
    );
  }
  return serveStream(event);
}

async function serveStream({ request }) {
  const { url, method, headers, destination } = request;
  const clientList = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });

  if (!clientList.length) {
    return new Response('No active SYNQ client', { status: 503 });
  }

  const [data, port] = await new Promise((resolve) => {
    for (const client of clientList) {
      const channel = new MessageChannel();
      const { port1, port2 } = channel;
      port1.onmessage = ({ data: msgData }) => {
        resolve([msgData, port1]);
      };
      client.postMessage(
        {
          url,
          method,
          headers: Object.fromEntries(headers.entries()),
          scope: self.registration.scope,
          destination,
          type: 'webtorrent',
        },
        [port2]
      );
    }
  });

  let timeoutId = null;
  const cleanup = () => {
    try {
      port.postMessage(false);
    } catch {
      // ignore
    }
    if (timeoutId) clearTimeout(timeoutId);
    port.onmessage = null;
  };

  if (data.body !== 'STREAM') {
    cleanup();
    return new Response(data.body, data);
  }

  return new Response(
    new ReadableStream({
      pull(controller) {
        return new Promise((resolve) => {
          port.onmessage = ({ data: chunk }) => {
            if (chunk) {
              controller.enqueue(chunk);
            } else {
              cleanup();
              controller.close();
            }
            resolve();
          };
          if (!cancellable) {
            if (timeoutId) clearTimeout(timeoutId);
            if (destination !== 'document') {
              timeoutId = setTimeout(() => {
                cleanup();
                resolve();
              }, PORT_TIMEOUT_MS);
            }
          }
          port.postMessage(true);
        });
      },
      cancel() {
        cleanup();
      },
    }),
    data
  );
}
