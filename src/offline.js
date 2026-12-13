export async function installOffline(update) {
  if (!import.meta.env.PROD) {
    update('Mode développement');
    return;
  }
  const worker = navigator.serviceWorker;
  if (!worker) {
    update('Cache indisponible');
    return;
  }

  let checkId = 0;
  async function checkCache() {
    const controller = worker.controller;
    const id = ++checkId;
    if (!controller) return;
    const channel = new MessageChannel();
    const available = await new Promise(resolve => {
      const timeout = setTimeout(() => resolve(false), 5000);
      channel.port1.onmessage = event => {
        clearTimeout(timeout);
        resolve(event.data === true);
      };
      controller.postMessage('everyday-cache-status', [channel.port2]);
    }).catch(() => false);
    channel.port1.close();
    if (id === checkId) update(available ? 'Cache prêt' : 'Cache incomplet');
  }

  try {
    update('Préparation hors ligne…');
    worker.addEventListener('controllerchange', checkCache);
    window.addEventListener('pageshow', checkCache);
    const base = new URL(import.meta.env.BASE_URL, document.baseURI);
    const registration = await worker.register(new URL('sw.js', base), { updateViaCache: 'none' });
    const inspect = () => {
      const installing = registration.installing;
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'redundant' && !worker.controller) update('Cache indisponible');
      });
    };
    registration.addEventListener('updatefound', inspect);
    inspect();
    if (worker.controller) await checkCache();
  } catch {
    update('Cache indisponible');
  }
}
