/**
 * ====================================================================
 * APPLICATION : OùQAC - Tests
 * FICHIER : pwa.test.js
 * RÔLE : Tests de la PWA du panel communauté
 * ====================================================================
 * * DESCRIPTION :
 * Vérifie que le manifest est complet et que ses icônes existent avec
 * la bonne taille. Vérifie aussi que chaque fichier listé dans le
 * précache du service worker existe : avec cache.addAll, un seul fichier
 * manquant fait échouer toute l'installation, et l'application ne
 * fonctionnerait plus hors ligne, sans erreur visible pour l'utilisateur.
 * * LANCEMENT (depuis la racine du dépôt, Node 20.11 ou plus, pour
 * import.meta.dirname et readdirSync récursif) :
 *   node --test tests/pwa.test.js
 * Aucune dépendance à installer.
 **/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { CONFIG } from '../communaute/js/config.js';

// Dossier du panel communauté : les chemins du manifest et du service
// worker sont relatifs à ce dossier
const COMMUNAUTE = resolve(import.meta.dirname, '../communaute');

// Lit la largeur et la hauteur d'un PNG dans son en-tête :
// après la signature (8 octets) vient le bloc IHDR, dont les octets
// 16 à 23 contiennent la largeur puis la hauteur (entiers 32 bits).
function pngSize(file) {
    const buffer = readFileSync(file);
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// ==========================================
// MANIFEST
// ==========================================

const manifestPath = resolve(COMMUNAUTE, 'manifest.webmanifest');

test('le manifest est un JSON valide avec les champs requis', () => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.name, 'OùQAC');
    assert.equal(manifest.display, 'standalone');
    // Chemins relatifs obligatoires : le site est servi sous /OuQAC/
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.scope, './');
});

test('chaque icône du manifest existe et a la taille annoncée', () => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    for (const icon of manifest.icons) {
        const file = resolve(COMMUNAUTE, icon.src);
        assert.ok(existsSync(file), `icône introuvable : ${icon.src}`);
        const { width, height } = pngSize(file);
        assert.equal(`${width}x${height}`, icon.sizes, `taille incorrecte : ${icon.src}`);
    }
});

test('le manifest fournit une icône 192, une icône 512 et une icône maskable', () => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const sizes = manifest.icons.map(icon => icon.sizes);
    assert.ok(sizes.includes('192x192'));
    assert.ok(sizes.includes('512x512'));
    assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'));
});

// ==========================================
// PRÉCACHE DU SERVICE WORKER
// ==========================================

// Exécute communaute/precache.js (fichier généré) dans un bac à sable avec un
// faux "self" et renvoie { version, urls }.
function loadPrecache() {
    const code = readFileSync(resolve(COMMUNAUTE, 'precache.js'), 'utf8');
    const fakeSelf = {};
    vm.runInNewContext(code, { self: fakeSelf });
    return fakeSelf.OUQAC_PRECACHE;
}

function loadPrecacheUrls() {
    return loadPrecache().urls;
}

test('precache.js est à jour (npm run precache)', async () => {
    const { buildPrecacheSource } = await import('../scripts/gen-precache.mjs');
    const expected = await buildPrecacheSource();
    assert.equal(readFileSync(resolve(COMMUNAUTE, 'precache.js'), 'utf8'), expected,
        'communaute/precache.js est périmé : lancer "npm run precache"');
});

test('la version du précache est une empreinte de contenu', () => {
    assert.match(loadPrecache().version, /^[0-9a-f]{12}$/);
});

test('le précache contient les 8 niveaux du pavillon Alphonse-Desjardins', () => {
    const urls = loadPrecacheUrls();
    for (let level = 0; level <= 7; level++) {
        assert.ok(urls.includes(`../plans/couleur/ph/ph_nv${level}.svg`), `plan couleur ph_nv${level}.svg absent`);
    }
});

test('chaque fichier local du précache existe', () => {
    const localUrls = loadPrecacheUrls().filter(url => !url.startsWith('https://'));
    for (const url of localUrls) {
        // "./" désigne le dossier : le serveur renvoie alors son index.html
        const file = url === './' ? resolve(COMMUNAUTE, 'index.html') : resolve(COMMUNAUTE, url);
        assert.ok(existsSync(file), `fichier du précache introuvable : ${url}`);
    }
});

test('chaque plan utilisé par le panel communauté est précaché', () => {
    // Les URL des plans sont relatives au panel communauté, comme le précache
    const urls = loadPrecacheUrls();
    for (const plan of CONFIG.PLANS) {
        assert.ok(urls.includes(plan.url), `plan absent du précache : ${plan.url}`);
    }
});

test('chaque ressource CDN de la page est précachée', () => {
    // Si l'équipe change la version de Leaflet dans index.html sans mettre à
    // jour sw.js, la nouvelle version ne serait pas disponible hors ligne
    const html = readFileSync(resolve(COMMUNAUTE, 'index.html'), 'utf8');
    const cdnUrls = [...html.matchAll(/(?:href|src)="(https:\/\/[^"]+)"/g)].map(match => match[1]);
    const urls = loadPrecacheUrls();
    assert.ok(cdnUrls.length > 0);
    for (const url of cdnUrls) {
        assert.ok(urls.includes(url), `ressource CDN absente du précache : ${url}`);
    }
});

test('chaque fichier JavaScript du panel communauté est précaché', () => {
    // Un nouveau contrôleur oublié dans le précache casserait les imports hors ligne
    const files = readdirSync(resolve(COMMUNAUTE, 'js'), { recursive: true })
        .filter(file => file.endsWith('.js'))
        .map(file => `js/${file.split('\\').join('/')}`);
    const urls = loadPrecacheUrls();
    for (const file of files) {
        assert.ok(urls.includes(file), `fichier JS absent du précache : ${file}`);
    }
});

// ==========================================
// COMPORTEMENT DU SERVICE WORKER (bac à sable avec faux caches et faux réseau)
// ==========================================

// Construit un faux environnement de service worker. "failing" : URL dont le téléchargement échoue.
function createWorker({ failing = [], hasActive = false, existingCaches = {} } = {}) {
    const store = new Map(Object.entries(existingCaches).map(([name, urls]) => [name, new Map(urls.map(u => [u, 'ok']))]));
    const handlers = {};
    const messages = [];
    const log = { skipWaiting: 0, fetched: [] };
    const toKey = url => new URL(url, 'http://localhost/communaute/sw.js').href;
    const caches = {
        async open(name) {
            if (!store.has(name)) store.set(name, new Map());
            const entries = store.get(name);
            return {
                async match(url) { return entries.get(toKey(url)); },
                async put(url, response) { entries.set(toKey(url), response); }
            };
        },
        async keys() { return [...store.keys()]; },
        async delete(name) { return store.delete(name); },
        async match() { return undefined; }
    };
    const self = {
        addEventListener(type, handler) { handlers[type] = handler; },
        registration: { active: hasActive ? {} : null },
        location: { origin: 'http://localhost' },
        skipWaiting() { log.skipWaiting++; },
        clients: {
            async matchAll() { return [{ postMessage: message => messages.push(message) }]; },
            async claim() {}
        }
    };
    const precacheCode = readFileSync(resolve(COMMUNAUTE, 'precache.js'), 'utf8');
    const context = {
        self, caches, console, URL,
        Request: class { constructor(url) { this.url = url; } },
        fetch: async request => {
            log.fetched.push(request.url);
            if (failing.some(f => request.url.includes(f))) return { ok: false, status: 404 };
            return { ok: true, status: 200 };
        },
        importScripts: () => vm.runInContext(precacheCode, context)
    };
    vm.createContext(context);
    vm.runInContext(readFileSync(resolve(COMMUNAUTE, 'sw.js'), 'utf8'), context);
    return { handlers, store, messages, log, context };
}

async function runInstall(worker) {
    let pending;
    await worker.handlers.install({ waitUntil: promise => { pending = promise; } });
    return pending;
}

test('installation complète : tous les fichiers sont dans le cache de la version, sans skipWaiting', async () => {
    const worker = createWorker();
    await runInstall(worker);
    const urls = loadPrecacheUrls();
    const cache = worker.store.get(`ouqac-${loadPrecache().version}`);
    assert.equal(cache.size, urls.length);
    assert.equal(worker.log.skipWaiting, 0, 'une version ne doit jamais s\'activer sans feu vert de la page');
    assert.ok(worker.messages.some(m => m.type === 'cache-ready'));
});

test('un fichier manquant fait échouer l\'installation et laisse l\'ancienne version intacte', async () => {
    const worker = createWorker({ failing: ['ph_nv5.svg'], hasActive: true, existingCaches: { 'ouqac-ancienne': ['a', 'b'] } });
    await assert.rejects(runInstall(worker), /incomplet/);
    assert.equal(worker.log.skipWaiting, 0);
    assert.ok(worker.store.has('ouqac-ancienne'), 'l\'ancien cache complet ne doit pas être touché');
    const failure = worker.messages.find(m => m.type === 'cache-error');
    assert.ok(failure && failure.missing.some(url => url.includes('ph_nv5.svg')));
    assert.equal(failure.update, true);
});

test('la nouvelle tentative ne retélécharge que les fichiers manquants', async () => {
    const first = createWorker({ failing: ['ph_nv5.svg'] });
    await assert.rejects(runInstall(first));
    const name = `ouqac-${loadPrecache().version}`;
    const partial = first.store.get(name);
    assert.ok(partial.size > 0 && partial.size < loadPrecacheUrls().length);

    const second = createWorker({ existingCaches: { [name]: [...partial.keys()] } });
    await runInstall(second);
    assert.deepEqual(second.log.fetched.filter(url => !url.includes('ph_nv5.svg')), [],
        'seul le fichier manquant doit être retéléchargé');
});

test('l\'activation supprime les anciens caches et pas celui de la version', async () => {
    const name = `ouqac-${loadPrecache().version}`;
    const worker = createWorker({ existingCaches: { 'ouqac-v3': ['x'], [name]: ['y'], autre: ['z'] } });
    let pending;
    worker.handlers.activate({ waitUntil: promise => { pending = promise; } });
    await pending;
    assert.ok(!worker.store.has('ouqac-v3'));
    assert.ok(worker.store.has(name));
    assert.ok(worker.store.has('autre'), 'un cache étranger à l\'application n\'est pas supprimé');
});

test('skipWaiting seulement sur message de la page', () => {
    const worker = createWorker();
    worker.handlers.message({ data: { type: 'skip-waiting' } });
    assert.equal(worker.log.skipWaiting, 1);
});
