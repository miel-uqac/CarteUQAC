/**
 * ====================================================================
 * APPLICATION : OùQAC - Outils
 * FICHIER : e2e-parcours.mjs
 * RÔLE : Test de bout en bout du parcours public (téléphone puis PC)
 * ====================================================================
 * Lance un petit serveur statique et un Chrome sans fenêtre, puis rejoue :
 * accueil, recherche, fiche, choix du départ, aperçu, guidage, bouton "Arrêter"
 * (confirmation personnalisée), arrivée, retour à l'accueil.
 * À chaque écran, on vérifie qu'aucun élément ne dépasse de la fiche ou de la fenêtre.
 *
 * Usage : npm run e2e
 *   CHROME_PATH=/chemin/vers/chrome (par défaut : Google Chrome sur macOS)
 * Code de sortie 0 si tout passe, 1 sinon. Aucun paquet npm n'est ajouté ;
 * ce test n'est pas dans `npm test` (il demande Chrome), mais se lance à la main ou en CI.
 **/

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TYPES = {
    '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
    '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
    '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon'
};
const sleep = ms => new Promise(done => setTimeout(done, ms));

function serve() {
    const server = createServer((req, res) => {
        let path = decodeURIComponent(req.url.split('?')[0]);
        if (path.endsWith('/')) path += 'index.html';
        const file = resolve(ROOT, '.' + path);
        if (!file.startsWith(ROOT) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
        res.end(readFileSync(file));
    });
    return new Promise(done => server.listen(0, '127.0.0.1', () => done(server)));
}

async function launchChrome(port) {
    const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'ouqac-e2e-'))}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
    let target = null;
    for (let i = 0; i < 60 && !target; i++) {
        try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch { await sleep(250); }
    }
    if (!target) { chrome.kill(); throw new Error(`Chrome introuvable ou non démarré (${CHROME}). Définir CHROME_PATH.`); }
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise(done => ws.addEventListener('open', done));
    let id = 0;
    const pending = new Map();
    const errors = [];
    ws.addEventListener('message', event => {
        const message = JSON.parse(event.data);
        if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); return; }
        if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    });
    const send = (method, params = {}) => new Promise(done => { const i = ++id; pending.set(i, done); ws.send(JSON.stringify({ id: i, method, params })); });
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    return {
        errors,
        size: (width, height, mobile) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }),
        goto: async url => { await send('Page.navigate', { url }); await sleep(2500); },
        run: async code => {
            const result = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true });
            if (result.result.exceptionDetails) throw new Error(result.result.exceptionDetails.exception?.description || 'erreur de script');
            return result.result.result.value;
        },
        close: () => { ws.close(); chrome.kill(); }
    };
}

// Outils exécutés dans la page
const PAGE_TOOLS = `
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (test, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { if (test()) return true; await wait(100); } return false; };
const screen = () => document.getElementById('sheet').dataset.screen;
const type = async (id, text) => { const i = document.getElementById(id); i.focus(); i.value = text; i.dispatchEvent(new Event('input', { bubbles: true })); await wait(250); };
const buttonByText = (root, text) => [...root.querySelectorAll('button')].find(b => b.offsetParent && b.textContent.trim() === text);
// Éléments visibles de l'écran courant qui dépassent de la fenêtre
const overflowing = async () => {
    await wait(400); // les écrans arrivent en fondu avec un léger glissement : on mesure une fois posés
    const out = [];
    document.querySelectorAll('.screen:not([hidden]) *, #sheet').forEach(e => {
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height || e.closest('[hidden]')) return;
        let p = e.parentElement, clipped = false;
        while (p && p.id !== 'sheet') { const o = getComputedStyle(p).overflowY; if (/(auto|scroll)/.test(o)) { const pr = p.getBoundingClientRect(); if (r.bottom > pr.bottom + 1 || r.top < pr.top - 1) clipped = true; break; } p = p.parentElement; }
        if (!clipped && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || r.top < -1)) out.push((e.id || e.className || e.tagName) + ' ' + Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.right) + ',' + Math.round(r.bottom));
    });
    return out.slice(0, 5);
};
`;

const failures = [];
function check(label, ok, detail = '') {
    console.log(`${ok ? '  ok ' : '  ECHEC'} ${label}${!ok && detail ? ` : ${detail}` : ''}`);
    if (!ok) failures.push(label);
}

async function scenario(chrome, base, name, { width, height, mobile }) {
    console.log(`\n${name} (${width}x${height})`);
    await chrome.size(width, height, mobile);
    await chrome.goto(`${base}/communaute/?nosw=1`);
    const run = code => chrome.run(PAGE_TOOLS + code);

    check('accueil affiché', await run(`return await until(() => screen() === 'home')`));
    check('accueil sans débordement', JSON.stringify(await run(`return overflowing()`)) === '[]', JSON.stringify(await run(`return overflowing()`)));
    if (!mobile) {
        const restHeight = await run(`await wait(300); return Math.round(document.getElementById('sheet').getBoundingClientRect().height)`);
        check('PC : au repos, le panneau d\'accueil se limite à la recherche', restHeight < 220, `${restHeight} px`);
        const openHeight = await run(`document.getElementById('search-input').focus(); await wait(400); return Math.round(document.getElementById('sheet').getBoundingClientRect().height)`);
        check('PC : le panneau se déploie au clic dans le champ', openHeight > restHeight + 150, `${restHeight} puis ${openHeight} px`);
        await run(`document.getElementById('search-input').blur(); return 1`);
    }

    await run(`await type('search-input', 'V2-1460'); return 1`);
    check('la recherche trouve V2-1460', await run(`return await until(() => document.querySelector('#results button'))`));
    check('les résultats sont numérotés sur le plan', await run(`return await until(() => document.querySelectorAll('.pin-result').length > 0)`));
    await run(`document.querySelector('#results button').click(); return 1`);
    check('fiche du lieu', await run(`return await until(() => screen() === 'place')`));
    check('fiche sans débordement', JSON.stringify(await run(`return overflowing()`)) === '[]', JSON.stringify(await run(`return overflowing()`)));

    await run(`buttonByText(document, 'Y aller').click(); return 1`);
    check('choix du départ', await run(`return await until(() => screen() === 'origin')`));
    check('départ sans débordement', JSON.stringify(await run(`return overflowing()`)) === '[]', JSON.stringify(await run(`return overflowing()`)));
    await run(`await type('origin-input', 'P1-6350'); return 1`);
    check('un résultat de départ est proposé', await run(`return await until(() => document.querySelector('#origin-results button'))`));
    await run(`document.querySelector('#origin-results button').click(); return 1`);
    check('aperçu du trajet', await run(`return await until(() => screen() === 'preview')`));
    check('aperçu : étapes listées', await run(`return document.getElementById('preview-steps').children.length > 3`));
    check('aperçu : choix intérieur / extérieur', await run(`
        const btns = [...document.querySelectorAll('#pref-environment .seg-btn')];
        if (btns.length !== 3 || btns[0].getAttribute('aria-checked') !== 'true') return false;
        btns[1].click(); await new Promise(r => setTimeout(r, 500));
        const ok = document.querySelector('#pref-environment [data-env="any"]').getAttribute('aria-checked') === 'true'
            && document.getElementById('preview-steps').children.length > 3 && document.getElementById('env-note').textContent.includes('plus court');
        document.querySelector('#pref-environment [data-env="indoor"]').click(); await new Promise(r => setTimeout(r, 500));
        return ok && document.querySelector('#pref-environment [data-env="indoor"]').getAttribute('aria-checked') === 'true';`));
    check('aperçu sans débordement', JSON.stringify(await run(`return overflowing()`)) === '[]', JSON.stringify(await run(`return overflowing()`)));

    await run(`document.getElementById('btn-start').click(); return 1`);
    check('guidage démarré', await run(`return await until(() => screen() === 'guide')`));
    check('bouton Arrêter visible', await run(`const b = document.getElementById('btn-stop-guide'); const r = b.getBoundingClientRect(); return !!b.offsetParent && r.bottom <= innerHeight && r.right <= innerWidth`));
    for (let i = 0; i < 3; i++) await run(`document.getElementById('btn-next').click(); await wait(130); return 1`);
    await sleep(1200);
    check('guidage sans débordement après 3 étapes rapides', JSON.stringify(await run(`return overflowing()`)) === '[]', JSON.stringify(await run(`return overflowing()`)));

    // Arrêter : "Continuer" garde le trajet, "Arrêter" l'abandonne
    await run(`document.getElementById('btn-stop-guide').click(); return 1`);
    check('confirmation personnalisée ouverte', await run(`return await until(() => document.getElementById('confirm-dialog').open)`));
    await run(`document.getElementById('confirm-cancel').click(); return 1`);
    await sleep(300);
    check('Continuer garde le guidage', await run(`return screen() === 'guide' && !document.getElementById('confirm-dialog').open`));
    await run(`document.getElementById('btn-stop-guide').click(); await wait(300); document.getElementById('confirm-ok').click(); return 1`);
    check('Arrêter ramène à l\'accueil', await run(`return await until(() => screen() === 'home')`));
    check('après le trajet : plus d\'annonce « Étape x sur y »', await run(`await wait(300); return !/Étape \\d+ sur \\d+/.test(document.getElementById('sr-status').textContent)`));
    check('après le trajet : « Signaler un problème » sans « sur ce trajet »', await run(`
        document.getElementById('btn-help').click(); await wait(300);
        const label = document.getElementById('report-label').textContent.trim();
        document.getElementById('help-close').click(); await wait(300);
        return label === 'Signaler un problème';`));
}

// Pavillon sans plan intérieur : cherché, ouvert, puis atteint par l'extérieur depuis une salle du Principal
async function pavilionScenario(chrome, base) {
    console.log('\nPavillon sans plan (extérieur)');
    await chrome.size(390, 844, true);
    await chrome.goto(`${base}/communaute/?nosw=1`);
    const run = code => chrome.run(PAGE_TOOLS + code);
    await run(`await until(() => screen() === 'home'); await type('search-input', 'pavillon des arts'); return 1`);
    check('la recherche trouve le pavillon des arts', await run(`return await until(() => document.querySelector('#results button'))`));
    await run(`document.querySelector('#results button').click(); return 1`);
    check('fiche du pavillon', await run(`return await until(() => screen() === 'place')`));
    check('la fiche annonce l\'absence de plan intérieur', await run(`return document.getElementById('place-sub').textContent.includes('plan intérieur non disponible')`));
    await run(`buttonByText(document, 'Y aller').click(); return 1`);
    await run(`await until(() => screen() === 'origin'); await type('origin-input', 'P1-6350'); return 1`);
    await run(`await until(() => document.querySelector('#origin-results button')); document.querySelector('#origin-results button').click(); return 1`);
    check('aperçu du trajet vers le pavillon', await run(`return await until(() => screen() === 'preview')`));
    check('trajet par l\'extérieur : sortie du bâtiment et arrivée au pavillon', await run(`
        const text = document.getElementById('preview-steps').textContent;
        return /Sor(s|tir)/.test(text) && text.includes('Pavillon des arts');`));
    check('aperçu du pavillon sans erreur de calcul', await run(`return !document.getElementById('preview-error').offsetParent && document.getElementById('preview-steps').children.length > 2`));
}

// Petit écran (360 x 640) : le bouton fixe du pied ne doit pas recouvrir l'option « Sans escalier »
async function smallScreenScenario(chrome, base) {
    console.log('\nPetit écran (360x640)');
    await chrome.size(360, 640, true);
    await chrome.goto(`${base}/communaute/?nosw=1&depuis=P2-3040&vers=P3-3070`);
    const run = code => chrome.run(PAGE_TOOLS + code);
    check('aperçu P2-3040 vers P3-3070', await run(`return await until(() => screen() === 'preview')`));
    check('l\'option « Sans escalier » reçoit bien le toucher (rien ne la recouvre)', await run(`
        const box = document.getElementById('pref-no-stairs').closest('label');
        box.scrollIntoView({ block: 'nearest' }); await wait(300);
        const r = box.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return Boolean(hit && box.contains(hit));`));
    if (process.env.E2E_DUMP) console.log(JSON.stringify(await run(`
        const q = sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), Math.round(e.scrollHeight), Math.round(e.clientHeight)]; };
        const sc = '.screen[data-screen="preview"]';
        return { vh: innerHeight, sheet: q('#sheet'), head: q(sc + ' .screen-head'), scroll: q(sc + ' .screen-scroll'), foot: q(sc + ' .screen-foot'), pmr: q('#pref-no-stairs'), steps: q('#preview-steps') };`)));
    check('toucher la case l\'active et garde l\'aperçu ouvert', await run(`
        const box = document.getElementById('pref-no-stairs'); const r = box.closest('label').getBoundingClientRect();
        document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).click(); await wait(600);
        return screen() === 'preview' && document.getElementById('pref-no-stairs').checked;`));
    check('aperçu sans débordement', JSON.stringify(await run(`return overflowing()`)) === '[]', JSON.stringify(await run(`return overflowing()`)));
}

// Lien direct vers un autre départ pendant un guidage : nouveau trajet, pas de reprise de l'ancienne étape
async function linkScenario(chrome, base) {
    console.log('\nLien direct pendant un guidage');
    await chrome.size(390, 844, true);
    const run = code => chrome.run(PAGE_TOOLS + code);
    await chrome.goto(`${base}/communaute/?nosw=1&depuis=P2-3045&vers=P4-3240`);
    await run(`await until(() => screen() === 'preview'); buttonByText(document, 'Démarrer le guidage').click(); await until(() => screen() === 'guide'); document.getElementById('btn-next').click(); await wait(300); document.getElementById('btn-next').click(); await wait(300); return 1`);
    await chrome.goto(`${base}/communaute/?nosw=1&depuis=P2-3045&vers=P4-3240`);
    check('même lien : le trajet reprend', await run(`return await until(() => screen() === 'guide')`));
    await chrome.goto(`${base}/communaute/?nosw=1&depuis=P2-3040&vers=P4-3240`);
    check('autre départ : l\'aperçu s\'ouvre', await run(`return await until(() => screen() === 'preview')`));
    check('l\'aperçu affiche le nouveau départ', await run(`return document.getElementById('preview-from').textContent.trim() === 'P2-3040'`));
    check('le résumé annonce « Du niveau 2 au niveau 4 »', await run(`return document.getElementById('preview-stats').textContent.includes('Du niveau 2 au niveau 4')`));
}

// Arrivée : tout le tracé en vert, pastille et bouton entièrement visibles (petit écran compris)
async function arrivalScenario(chrome, base) {
    console.log('\nArrivée');
    const run = code => chrome.run(PAGE_TOOLS + code);
    await chrome.size(360, 640, true);
    await chrome.goto(`${base}/communaute/?nosw=1&depuis=P2-3040&vers=P3-3070`);
    await run(`await until(() => screen() === 'preview'); buttonByText(document, 'Démarrer le guidage').click(); await until(() => screen() === 'guide');
        for (let i = 0; i < 20; i++) { const a = document.getElementById('btn-arrived'); if (a && !a.hidden) { a.click(); break; } document.getElementById('btn-next').click(); await wait(400); }
        return await until(() => screen() === 'arrived')`);
    await run(`await wait(1500); return 1`);
    check('arrivée : tout le tracé est en vert', await run(`
        const colors = [...document.querySelectorAll('.leaflet-overlay-pane path')].map(p => p.getAttribute('stroke')).filter(c => c && c !== '#ffffff');
        return colors.length > 0 && colors.every(c => c === '#2f8a3f');`));
    check('arrivée : la pastille verte et le bouton Terminer sont entièrement visibles', await run(`
        const sheet = document.getElementById('sheet').getBoundingClientRect();
        const check = document.querySelector('.arrived-check').getBoundingClientRect();
        const end = document.getElementById('btn-end').getBoundingClientRect();
        return check.top >= sheet.top + 10 && check.bottom <= end.top && end.bottom <= innerHeight + 1;`));
}

// Points du trajet cliquables, et recherche du départ qui reste visible avec le clavier ouvert (zone basse)
async function routePointsScenario(chrome, base) {
    console.log('\nPoints du trajet et recherche du départ');
    const run = code => chrome.run(PAGE_TOOLS + code);
    await chrome.size(390, 844, true);
    await chrome.goto(`${base}/communaute/?nosw=1&depuis=P2-3040&vers=P3-3070`);
    await run(`return await until(() => screen() === 'preview')`);
    check('toucher le départ ouvre « D\'où pars-tu ? »', await run(`document.getElementById('point-from').click(); return await until(() => screen() === 'origin')`));
    await chrome.goto(`${base}/communaute/?nosw=1&depuis=P2-3040&vers=P3-3070`);
    await run(`return await until(() => screen() === 'preview')`);
    check('toucher la destination ramène à la recherche', await run(`document.getElementById('point-to').click(); return await until(() => screen() === 'home')`));
    await chrome.goto(`${base}/communaute/?nosw=1&depuis=P2-3040&vers=P3-3070`);
    await run(`await until(() => screen() === 'preview'); document.getElementById('btn-add-stop').click(); await until(() => screen() === 'origin');
        document.getElementById('origin-input').value = 'P3-3020'; document.getElementById('origin-input').dispatchEvent(new Event('input', { bubbles: true }));
        const first = document.querySelector('#origin-results [role=option]'); first.click(); return await until(() => screen() === 'preview' && !document.getElementById('preview-final-row').hidden)`);
    check('avec un arrêt : l\'arrêt et la destination finale se touchent', await run(`
        document.getElementById('point-to').click(); const stop = await until(() => screen() === 'origin');
        return stop`));
    // Clavier de 336 px simulé (la zone visible rétrécit, la fenêtre non) : la fiche garde sa taille, le champ reste au-dessus du clavier
    await chrome.size(390, 844, true);
    await chrome.goto(`${base}/communaute/?nosw=1&depuis=P2-3040&vers=P3-3070`);
    const before = await run(`await until(() => screen() === 'preview'); await wait(500); return Math.round(document.getElementById('sheet').getBoundingClientRect().height)`);
    check('aperçu à la grande taille (ni coupé ni réduit)', before > 844 * 0.8, `${before} px`);
    await run(`document.getElementById('point-from').click(); await until(() => screen() === 'origin'); await wait(600);
        Object.defineProperty(window.visualViewport, 'height', { get: () => 508, configurable: true });
        window.visualViewport.dispatchEvent(new Event('resize'));
        document.getElementById('origin-input').dispatchEvent(new Event('focus')); await wait(700); return 1`);
    check('clavier ouvert : la fiche de recherche garde sa grande taille', await run(`
        const h = Math.round(document.getElementById('sheet').getBoundingClientRect().height);
        return h > 844 * 0.8;`));
    check('clavier ouvert : le champ reste au-dessus du clavier', await run(`
        return document.getElementById('origin-input').getBoundingClientRect().bottom < 508 && getComputedStyle(document.documentElement).getPropertyValue('--kb').trim() === '336px';`));
    // Clavier ouvert simulé : zone visible basse
    await chrome.size(390, 420, true);
    await chrome.goto(`${base}/communaute/?nosw=1&depuis=P2-3040&vers=P3-3070`);
    await run(`await until(() => screen() === 'preview'); document.getElementById('point-from').click(); await until(() => screen() === 'origin');
        const o = document.getElementById('origin-input'); o.dispatchEvent(new Event('focus')); o.value = 'P'; o.dispatchEvent(new Event('input', { bubbles: true })); await wait(700); return 1`);
    check('clavier ouvert : le champ de recherche du départ et un résultat restent visibles', await run(`
        const input = document.getElementById('origin-input').getBoundingClientRect();
        const result = document.querySelector('#origin-results [role=option]').getBoundingClientRect();
        return input.top >= 0 && input.bottom <= innerHeight && result.top < innerHeight - 20 && result.top >= input.bottom;`));
}

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
let chrome = null;
try {
    chrome = await launchChrome(9600 + Math.floor(Math.random() * 300));
    await scenario(chrome, base, 'Téléphone', { width: 390, height: 844, mobile: true });
    await scenario(chrome, base, 'PC', { width: 1280, height: 720, mobile: false });
    await pavilionScenario(chrome, base);
    await smallScreenScenario(chrome, base);
    await linkScenario(chrome, base);
    await arrivalScenario(chrome, base);
    await routePointsScenario(chrome, base);
    check('aucune erreur JavaScript', chrome.errors.length === 0, chrome.errors.join(' | '));
} catch (error) {
    console.error(error.message);
    failures.push('exécution');
} finally {
    if (chrome) chrome.close();
    server.close();
}
console.log(failures.length === 0 ? '\nParcours complet : tout passe.' : `\n${failures.length} vérification(s) en échec.`);
process.exit(failures.length === 0 ? 0 : 1);
