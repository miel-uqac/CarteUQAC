/**
 * ====================================================================
 * APPLICATION : OuQAC - Panel Communauté
 * FICHIER : sw.js
 * RÔLE : Service worker (fonctionnement hors ligne et mises à jour sûres)
 * ====================================================================
 * Principe : UNE version = UN cache ("ouqac-<empreinte>"), rempli en entier.
 *
 * Installation : télécharge tous les fichiers de precache.js (liste générée,
 *   voir scripts/gen-precache.mjs) dans le cache de CETTE version. Si un seul
 *   fichier manque, l'installation ÉCHOUE : la version précédente, complète,
 *   reste active et rien n'est remplacé. Les fichiers déjà téléchargés restent
 *   dans le cache de la version en cours d'installation, la nouvelle tentative
 *   (bouton "Réessayer") ne télécharge que ce qui manque.
 * Attente     : une version complète attend. Elle ne s'active JAMAIS d'elle-même
 *   (pas de skipWaiting automatique) : la page l'active quand aucun guidage
 *   n'est en cours (message "skip-waiting").
 * Activation  : supprime les caches des anciennes versions et prend le contrôle.
 * Fetch       : tout ce qui est de la version vient de SON cache (graphe, plans,
 *   scripts) : jamais un nouveau graphe avec d'anciens plans. Les tuiles de
 *   fond de carte, hors précache, passent par le réseau.
 **/

importScripts('precache.js');

const { version: VERSION, urls: PRECACHE_URLS } = self.OUQAC_PRECACHE;
const CACHE_PREFIX = 'ouqac-';
const CACHE_NAME = `${CACHE_PREFIX}${VERSION}`;
const CDN_HOSTS = ['unpkg.com', 'cdn.jsdelivr.net', 'cdnjs.cloudflare.com'];

function toPrecacheRequest(url) {
    // "reload" : on ne se contente pas du cache HTTP du navigateur
    return new Request(url, { mode: 'cors', cache: 'reload' });
}

async function broadcast(message) {
    const clients = await self.clients.matchAll({ includeUncontrolled: true });
    clients.forEach(client => client.postMessage(message));
}

// true si une version complète contrôle déjà l'application (donc il s'agit d'une mise à jour)
function isUpdate() {
    return Boolean(self.registration && self.registration.active);
}

async function precacheAll() {
    const cache = await caches.open(CACHE_NAME);
    const total = PRECACHE_URLS.length;
    const update = isUpdate();
    const missing = [];
    let loaded = 0;

    for (const url of PRECACHE_URLS) {
        const request = toPrecacheRequest(url);
        try {
            // Reprise : ce qui est déjà complet dans ce cache n'est pas retéléchargé
            if (!(await cache.match(url, { ignoreVary: true }))) {
                const response = await fetch(request);
                if (!response || !response.ok) throw new Error(`HTTP ${response && response.status}`);
                await cache.put(url, response);
            }
        } catch (error) {
            missing.push({ url, message: error && error.message });
        }
        loaded++;
        if (loaded % 4 === 0 || loaded === total) {
            await broadcast({ type: 'cache-progress', loaded, total, update, version: VERSION });
        }
    }

    if (missing.length > 0) {
        await broadcast({ type: 'cache-error', missing: missing.map(item => item.url), total, update, version: VERSION });
        // L'installation échoue : l'ancienne version, si elle existe, reste en place
        throw new Error(`Précache incomplet : ${missing.length} fichier(s) manquant(s)`);
    }
    await broadcast({ type: 'cache-ready', total, update, version: VERSION });
}

self.addEventListener('install', event => {
    // Pas de skipWaiting ici : une mise à jour attend le feu vert de la page
    event.waitUntil(precacheAll());
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('message', event => {
    const data = event.data || {};
    if (data.type === 'skip-waiting') {
        self.skipWaiting();
    } else if (data.type === 'get-version' && event.source) {
        event.source.postMessage({ type: 'version', version: VERSION });
    }
});

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    const sameOrigin = url.origin === self.location.origin;
    if (sameOrigin || CDN_HOSTS.includes(url.hostname)) {
        event.respondWith(fromVersionCache(request));
    }
});

async function fromVersionCache(request) {
    const navigate = request.mode === 'navigate';
    const options = { cacheName: CACHE_NAME, ignoreVary: true, ignoreSearch: navigate };
    const hit = await caches.match(request, options);
    if (hit) return hit;
    if (navigate) {
        const page = await caches.match('./', { cacheName: CACHE_NAME, ignoreSearch: true });
        if (page) return page;
    }
    return fetch(request);
}
