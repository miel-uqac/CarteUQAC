/**
 * ====================================================================
 * APPLICATION : OùQAC - Outils
 * FICHIER : scripts/gen-precache.mjs
 * RÔLE : Génère communaute/precache.js (liste de précache + version)
 * ====================================================================
 * * DESCRIPTION :
 * Le service worker ne doit jamais mélanger deux versions de l'application
 * (un nouveau graph.json avec d'anciens plans). On lui donne donc :
 *  - la liste COMPLÈTE des fichiers à précacher : les modules JavaScript sont
 *    trouvés en suivant les import depuis main.js (rien n'est oublié), les plans
 *    viennent de CONFIG.PLANS (communaute/js/config.js : plans en couleur compris), le graphe est graph/graph.json, les
 *    ressources CDN viennent de index.html ;
 *  - une VERSION = empreinte (SHA-256) du contenu de tous ces fichiers locaux.
 *    Un seul octet modifié, un plan ajouté, un graphe édité : nouvelle version,
 *    donc nouveau cache entièrement téléchargé avant de remplacer l'ancien.
 * * UTILISATION (depuis la racine du dépôt) :
 *   npm run precache         écrit communaute/precache.js
 *   npm run precache:check   échoue si le fichier n'est pas à jour (utilisé par les tests)
 **/

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve, relative, sep, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const COMMUNAUTE = resolve(ROOT, 'communaute');
export const OUTPUT = resolve(COMMUNAUTE, 'precache.js');

// Polices Font Awesome appelées par le CSS du CDN (pas visibles dans index.html)
const EXTRA_CDN = [
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-solid-900.woff2',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-regular-400.woff2'
];

// Chemin relatif au dossier communaute/, en séparateurs "/"
function toUrl(absolute) {
    return relative(COMMUNAUTE, absolute).split(sep).join(posix.sep);
}

// Fichiers JavaScript atteints en suivant les import relatifs depuis un point d'entrée
function collectModules(entry, seen = new Set()) {
    if (seen.has(entry)) return seen;
    seen.add(entry);
    const source = readFileSync(entry, 'utf8');
    const pattern = /(?:from\s+|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g;
    for (const match of source.matchAll(pattern)) {
        const target = resolve(dirname(entry), match[1]);
        if (existsSync(target)) collectModules(target, seen);
    }
    return seen;
}

export async function listPrecache() {
    const { CONFIG } = await import(pathToFileURL(resolve(ROOT, 'communaute/js/config.js')).href);
    const html = readFileSync(resolve(COMMUNAUTE, 'index.html'), 'utf8');
    const manifest = JSON.parse(readFileSync(resolve(COMMUNAUTE, 'manifest.webmanifest'), 'utf8'));

    const local = new Set(['./', 'style.css', 'manifest.webmanifest', 'icons/icon.svg']);
    manifest.icons.forEach(icon => local.add(icon.src.replace(/^\.\//, '')));

    // pwa.js est une balise <script> classique, main.js un module : on part des deux
    ['js/main.js', 'js/pwa.js'].forEach(entry => {
        collectModules(resolve(COMMUNAUTE, entry)).forEach(file => local.add(toUrl(file)));
    });

    CONFIG.PLANS.forEach(plan => local.add(plan.url));
    local.add('../graph/graph.json');
    local.add('../graph/exterieur.json');

    const cdn = new Set([...html.matchAll(/(?:href|src)="(https:\/\/[^"]+)"/g)].map(m => m[1]));
    EXTRA_CDN.forEach(url => cdn.add(url));

    const localUrls = [...local].sort((a, b) => (a === './' ? -1 : b === './' ? 1 : a.localeCompare(b)));
    const cdnUrls = [...cdn].sort();

    // Empreinte : contenu de chaque fichier local + adresses des ressources CDN
    const hash = createHash('sha256');
    localUrls.forEach(url => {
        const file = url === './' ? resolve(COMMUNAUTE, 'index.html') : resolve(COMMUNAUTE, url);
        if (!existsSync(file)) throw new Error(`Fichier de précache introuvable : ${url}`);
        hash.update(`${url}\0`).update(readFileSync(file)).update('\0');
    });
    cdnUrls.forEach(url => hash.update(`${url}\0`));

    return { version: hash.digest('hex').slice(0, 12), urls: [...localUrls, ...cdnUrls] };
}

export async function buildPrecacheSource() {
    const { version, urls } = await listPrecache();
    return `/**
 * FICHIER GÉNÉRÉ par scripts/gen-precache.mjs : ne pas modifier à la main.
 * Régénérer avec : npm run precache
 * Contient la version de l'application (empreinte du contenu) et tous les
 * fichiers que le service worker doit télécharger avant de s'installer.
 **/
self.OUQAC_PRECACHE = {
    version: '${version}',
    urls: [
${urls.map(url => `        '${url}'`).join(',\n')}
    ]
};
`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const source = await buildPrecacheSource();
    if (process.argv.includes('--check')) {
        const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, 'utf8') : '';
        if (current !== source) {
            console.error('communaute/precache.js n\'est pas à jour : lancer "npm run precache".');
            process.exit(1);
        }
        console.log('communaute/precache.js est à jour.');
    } else {
        writeFileSync(OUTPUT, source);
        console.log(`communaute/precache.js écrit (${source.split('\n').length} lignes).`);
    }
}
