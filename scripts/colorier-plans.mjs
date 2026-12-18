/**
 * ====================================================================
 * APPLICATION : OùQAC - Outils
 * FICHIER : colorier-plans.mjs
 * RÔLE : Fabrique les plans en couleur de PH et PSS (plans/couleur/...)
 * ====================================================================
 * Les plans du pavillon Principal sont colorés dans leur SVG ; ceux de PH et PSS
 * sont des dessins au trait. Ce script remplit chaque pièce fermée d'une couleur
 * (palette du PP) : l'image PNG obtenue est insérée SOUS le dessin d'origine, dans
 * une copie du SVG. Les originaux (plans/ph, plans/pss) ne sont jamais modifiés.
 *
 * Usage : npm run plans:couleur
 *   CHROME_PATH=/chemin/vers/chrome (par défaut : Google Chrome sur macOS)
 * Chrome sert à dessiner le SVG sur un canvas ; aucun paquet npm n'est ajouté.
 *
 * Réglages par plan (voir PLANS plus bas) :
 *  - footprint : le SVG contient un fond gris (empreinte du bâtiment, plans issus de la base d'origine).
 *    Sans fond gris (plans PDF des niveaux 3 à 7 de PH), on referme les trous des murs (close).
 *  - maxFrac : une région plus grande que cette part de l'image est l'extérieur, pas une pièce.
 **/

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PALETTE = ['cfbfff', '9affff', 'ffbfff', 'f7abae', 'ffc9a8', 'd9dc7a'];
const SCALE = 2;

const withFootprint = { footprint: true, close: 1, grow: 4, maxFrac: 0.3 };
const withoutFootprint = { footprint: false, close: 5, grow: 10, maxFrac: 0.15 };
const PLANS = [
    ...[0, 1, 2].map(n => ({ file: `ph/ph_nv${n}`, ...withFootprint })),
    ...[3, 4, 5, 6, 7].map(n => ({ file: `ph/ph_nv${n}`, ...withoutFootprint })),
    ...[1, 2].map(n => ({ file: `pss/pss_nv${n}`, ...withFootprint }))
];

// Petit serveur statique : la page doit être de la même origine que les SVG pour lire leurs pixels
function serve() {
    const types = { '.svg': 'image/svg+xml', '.html': 'text/html' };
    const server = createServer((req, res) => {
        const path = decodeURIComponent(req.url.split('?')[0]);
        const file = path === '/blank' ? null : resolve(ROOT, '.' + path);
        if (file === null) { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>x</title>'); return; }
        if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
        res.end(readFileSync(file));
    });
    return new Promise(done => server.listen(0, '127.0.0.1', () => done(server)));
}

async function launchChrome(port) {
    const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'ouqac-couleur-'))}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
    let target = null;
    for (let i = 0; i < 60 && !target; i++) {
        try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch { await new Promise(r => setTimeout(r, 250)); }
    }
    if (!target) { chrome.kill(); throw new Error(`Chrome introuvable ou non démarré (${CHROME}). Définir CHROME_PATH.`); }
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise(r => ws.addEventListener('open', r));
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', event => { const m = JSON.parse(event.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
    const send = (method, params = {}) => new Promise(done => { const i = ++id; pending.set(i, done); ws.send(JSON.stringify({ id: i, method, params })); });
    return {
        send,
        async evaluate(expression) {
            const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
            if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'erreur dans la page');
            return r.result.result.value;
        },
        close() { ws.close(); chrome.kill(); }
    };
}

// Insère le PNG sous le dessin : après </defs> (SVG exportés par Cairo) ou avant le premier calque Inkscape
function compose(svgText, png, width, height) {
    let svg = svgText.replace(/fill:#b6b7b9/gi, 'fill:none'); // le fond gris d'origine cacherait les couleurs
    if (!/xmlns:xlink=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
    const image = `<image x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none" xlink:href="data:image/png;base64,${png.toString('base64')}" id="ouqac-fond-couleur"/>\n`;
    const layer = svg.match(/<g\s[^>]*inkscape:groupmode="layer"/);
    const at = layer ? svg.indexOf(layer[0]) : svg.lastIndexOf('</defs>') + '</defs>'.length;
    return svg.slice(0, at) + (layer ? '' : '\n') + image + svg.slice(at);
}

const server = await serve();
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await launchChrome(9400 + Math.floor(Math.random() * 500));
try {
    await browser.send('Page.enable');
    await browser.send('Page.navigate', { url: `${origin}/blank` });
    await new Promise(r => setTimeout(r, 800));
    const page = readFileSync(resolve(ROOT, 'scripts/lib/colorier-page.js'), 'utf8');
    for (const plan of PLANS) {
        const options = { thr: 176, minArea: 120, palette: PALETTE, ...plan };
        const result = await browser.evaluate(`(${page})('${origin}/plans/${plan.file}.svg', ${SCALE}, ${JSON.stringify(options)})`);
        const png = Buffer.from(result.png.split(',')[1], 'base64');
        const out = resolve(ROOT, 'plans/couleur', `${plan.file}.svg`);
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, compose(readFileSync(resolve(ROOT, 'plans', `${plan.file}.svg`), 'utf8'), png, result.vbw, result.vbh));
        console.log(`${plan.file} : ${result.kept} pièces colorées`);
    }
} finally {
    browser.close();
    server.close();
}
