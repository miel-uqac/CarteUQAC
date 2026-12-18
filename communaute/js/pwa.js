/**
 * ====================================================================
 * APPLICATION : OuQAC - Panel Communauté
 * FICHIER : pwa.js
 * RÔLE : Enregistre le service worker et relaie son état à l'application
 * ====================================================================
 * Événements sur window (écoutés par main.js) :
 *  - ouqac:cache-progress { loaded, total }  première préparation hors ligne
 *  - ouqac:cache-ready                       application complète en cache
 *  - ouqac:cache-error { missing }           préparation incomplète : "Réessayer"
 *  - ouqac:update-ready                      nouvelle version complète, en attente
 *  - ouqac:sw-unavailable                    pas de service worker ici
 * window.ouqacPwa :
 *  - retry()        relance la préparation (nouvelle installation)
 *  - applyUpdate()  active la version en attente puis recharge
 *  - pendingUpdate  true si une version complète attend
 * ?nosw=1 dans l'adresse désactive le service worker (développement : tout
 * vient alors du réseau) et supprime ses caches.
 **/

(function registerSW() {
    if (!('serviceWorker' in navigator)) return;

    const dispatch = (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail }));
    const api = { pendingUpdate: false, retry() {}, applyUpdate() {} };
    window.ouqacPwa = api;

    if (new URLSearchParams(window.location.search).has('nosw')) {
        navigator.serviceWorker.getRegistrations().then(list => list.forEach(reg => reg.unregister()));
        if (window.caches) caches.keys().then(keys => keys.forEach(key => key.startsWith('ouqac-') && caches.delete(key)));
        window.addEventListener('load', () => dispatch('ouqac:sw-unavailable', { message: 'nosw' }));
        return;
    }

    const hadController = Boolean(navigator.serviceWorker.controller);
    let registration = null;
    let reloading = false;

    function announceWaiting() {
        if (!registration || !registration.waiting) return;
        api.pendingUpdate = true;
        dispatch('ouqac:update-ready');
    }

    function watchInstalling(worker) {
        if (!worker) return;
        worker.addEventListener('statechange', () => {
            // "installed" avec un contrôleur actif : c'est une mise à jour complète qui attend
            if (worker.state === 'installed' && navigator.serviceWorker.controller) announceWaiting();
            // "redundant" : l'installation a échoué, l'ancienne version reste active
        });
    }

    navigator.serviceWorker.addEventListener('message', event => {
        const data = event.data || {};
        if (data.update) return; // mise à jour : annoncée par announceWaiting, échec silencieux (l'ancienne version reste)
        if (data.type === 'cache-progress') dispatch('ouqac:cache-progress', data);
        else if (data.type === 'cache-ready') dispatch('ouqac:cache-ready', data);
        else if (data.type === 'cache-error') dispatch('ouqac:cache-error', data);
    });

    // Une nouvelle version prend le contrôle : on recharge pour ne pas mêler ancien code et nouveau graphe
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloading) return;
        reloading = true;
        window.location.reload();
    });

    api.applyUpdate = () => {
        if (registration && registration.waiting) registration.waiting.postMessage({ type: 'skip-waiting' });
    };

    // Après un échec, le navigateur n'a plus de worker : on relance l'enregistrement, ce qui relance l'installation
    api.retry = () => {
        navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
            .then(reg => {
                registration = reg;
                watchInstalling(reg.installing);
                return reg.update().catch(() => {});
            })
            .catch(() => dispatch('ouqac:cache-error', { missing: [] }));
    };

    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
            .then(reg => {
                registration = reg;
                watchInstalling(reg.installing);
                reg.addEventListener('updatefound', () => watchInstalling(reg.installing));
                if (reg.waiting && navigator.serviceWorker.controller) announceWaiting();
                // Déjà installé et complet (une version active est toujours complète)
                if (reg.active && !reg.installing) dispatch('ouqac:cache-ready', {});
            })
            .catch(error => {
                console.warn('[PWA] Service worker indisponible dans ce contexte :', error && error.message);
                dispatch('ouqac:sw-unavailable', { message: error && error.message });
            });
    });
})();
