/**
 * ====================================================================
 * SCRIPT : extraire-exterieur.mjs
 * RÔLE : Produire graph/exterieur.json (cheminements extérieurs + pavillons sans plan)
 * ====================================================================
 * Source : graph/sources/osm-campus.osm, export d'OpenStreetMap (© contributeurs OpenStreetMap, ODbL),
 * zone = MAP_BOUNDS. Le graphe de l'équipe (graph/graph.json) n'est PAS modifié : ce script écrit un fichier
 * à part, que l'application fusionne au chargement.
 *
 * Étapes :
 *  1. lecture du réseau marchable d'OSM (sentiers, trottoirs, escaliers, rues de service du campus) ;
 *  2. rattachement aux sorties déjà documentées (P1-Sortie-1, V1-Ext-Sortie-1...) et à chaque pavillon sans plan ;
 *  3. simplification : on ne garde que les carrefours, les bouts et les virages marqués (tolérance 3 m) ;
 *  4. on ne garde que la partie du réseau reliée aux points d'ancrage ;
 *  5. écriture de graph/exterieur.json (même format de nœuds et de chemins que graph.json).
 *
 * Usage : node scripts/extraire-exterieur.mjs      (puis : npm run precache)
 **/

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SHARED_CONFIG } from '../shared/js/config.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OSM = join(root, 'graph', 'sources', 'osm-campus.osm');
const OUT = join(root, 'graph', 'exterieur.json');

// Types de voies parcourues à pied. Les grandes routes (boulevard, rue Newton) restent hors réseau : leurs trottoirs
// sont des voies à part dans OSM. Les rues de service du campus sont marchables, sauf allées de stationnement et accès privés.
const WALKABLE = new Set(['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'service', 'living_street', 'residential']);
const SKIP_SERVICE = new Set(['parking_aisle', 'driveway', 'drive-through']);

// Pavillons sans plan intérieur : lettre (liste des pavillons de l'UQAC), nom officiel, identifiant du bâtiment OSM
const PAVILIONS = [
    { letter: 'A', name: 'Pavillon des arts', way: '213183625' },
    { letter: 'B', name: 'Pavillon de recherche sur le bois', way: '213211011' },
    { letter: 'F', name: 'Pavillon de recherche forestière', way: '213211010' },
    { letter: 'G', name: 'Pavillon de recherche sur le givrage', way: '213182250' },
    { letter: 'K', name: 'Pavillon de la culture des peuples autochtones Rio Tinto', way: '461995231' },
    { letter: 'M', name: 'Aréna et terrain synthétique', way: '213210133' },
    { letter: 'R', name: 'Pavillon Parc technologique', way: '213209352' },
    { letter: 'S', name: 'Pavillon sportif', way: null }, // bâtiment OSM qui contient le repère « Pavillon sportif de l'UQAC »
    { letter: 'T', name: 'Pavillon Rio Tinto, Laboratoire CURAL', way: '213209353' },
    { letter: 'U', name: 'Pavillon Promotion Saguenay', way: '291896059' }
];

// Sorties déjà documentées dans graph.json : le réseau extérieur s'y raccroche
const EXISTING_ANCHORS = ['node_1776212471151', 'node_1776212511899', 'node_1776212528247', 'node_1776212487968'];

const MAX_SNAP_M = 90;       // distance maximale pavillon (ou sortie) à un chemin
const SIMPLIFY_M = 3;
// La carte est bornée (MAP_BOUNDS) : un sommet au-delà ne pourrait pas être affiché, on le laisse de côté (marge 5 m)
const [[SOUTH, WEST], [NORTH, EAST]] = SHARED_CONFIG.MAP_BOUNDS;
const MARGIN = 0.00005;
const insideBounds = p => p.lat > SOUTH + MARGIN && p.lat < NORTH - MARGIN && p.lng > WEST + MARGIN && p.lng < EAST - MARGIN;        // tolérance de simplification des courbes

// ---------- géométrie ----------
const R = 6371000;
const rad = d => (d * Math.PI) / 180;
function meters(a, b) {
    const dLat = rad(b.lat - a.lat);
    const dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}
// Plan local en mètres autour du campus (suffisant à cette échelle)
const LAT0 = 48.4195;
const toXY = p => ({ x: rad(p.lng) * R * Math.cos(rad(LAT0)), y: rad(p.lat) * R });
function closestOnSegment(p, a, b) {
    const P = toXY(p), A = toXY(a), B = toXY(b);
    const dx = B.x - A.x, dy = B.y - A.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2));
    return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}
function closestOnPolygon(p, ring) {
    let best = null;
    for (let i = 0; i < ring.length - 1; i++) {
        const c = closestOnSegment(p, ring[i], ring[i + 1]);
        const d = meters(p, c);
        if (!best || d < best.d) best = { ...c, d };
    }
    return best;
}
function pointInRing(p, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const crosses = (ring[i].lat > p.lat) !== (ring[j].lat > p.lat)
            && p.lng < ((ring[j].lng - ring[i].lng) * (p.lat - ring[i].lat)) / (ring[j].lat - ring[i].lat) + ring[i].lng;
        if (crosses) inside = !inside;
    }
    return inside;
}
// Distance d'un point à la droite (a,b) en mètres, pour Douglas-Peucker
function distToLine(p, a, b) {
    const c = closestOnSegment(p, a, b);
    return meters(p, c);
}
function douglasPeucker(points, tol) {
    if (points.length < 3) return points;
    let worst = -1, index = 0;
    for (let i = 1; i < points.length - 1; i++) {
        const d = distToLine(points[i], points[0], points.at(-1));
        if (d > worst) { worst = d; index = i; }
    }
    if (worst <= tol) return [points[0], points.at(-1)];
    const left = douglasPeucker(points.slice(0, index + 1), tol);
    const right = douglasPeucker(points.slice(index), tol);
    return [...left.slice(0, -1), ...right];
}

// ---------- lecture OSM ----------
function parseOsm(text) {
    const nodes = new Map();
    const ways = new Map();
    for (const m of text.matchAll(/<node id="(\d+)"[^>]*?lat="([\d.-]+)"[^>]*?lon="([\d.-]+)"[^>]*?(?:\/>|>([\s\S]*?)<\/node>)/g)) {
        nodes.set(m[1], { lat: Number(m[2]), lng: Number(m[3]), tags: tagsOf(m[4] || '') });
    }
    for (const m of text.matchAll(/<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g)) {
        ways.set(m[1], { refs: [...m[2].matchAll(/<nd ref="(\d+)"/g)].map(x => x[1]), tags: tagsOf(m[2]) });
    }
    return { nodes, ways };
}
function tagsOf(chunk) {
    const tags = {};
    for (const t of chunk.matchAll(/<tag k="([^"]*)" v="([^"]*)"/g)) {
        tags[t[1]] = t[2].replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    }
    return tags;
}

const { nodes: osmNodes, ways: osmWays } = parseOsm(readFileSync(OSM, 'utf8'));
const graph = JSON.parse(readFileSync(join(root, 'graph', 'graph.json'), 'utf8'));
const existingById = new Map(graph.nodes.map(n => [n.id, n]));

// ---------- réseau marchable ----------
const adjacency = new Map(); // id OSM -> Map(id voisin -> { way })
const wayOf = [];
function link(a, b, way) {
    if (a === b) return;
    if (!adjacency.has(a)) adjacency.set(a, new Map());
    if (!adjacency.has(b)) adjacency.set(b, new Map());
    adjacency.get(a).set(b, way);
    adjacency.get(b).set(a, way);
}
for (const [id, way] of osmWays) {
    const t = way.tags;
    if (!WALKABLE.has(t.highway)) continue;
    if (t.indoor || t.access === 'private' || t.access === 'no' || SKIP_SERVICE.has(t.service)) continue;
    wayOf.push(id);
    for (let i = 0; i < way.refs.length - 1; i++) {
        if (osmNodes.has(way.refs[i]) && osmNodes.has(way.refs[i + 1]) && insideBounds(osmNodes.get(way.refs[i])) && insideBounds(osmNodes.get(way.refs[i + 1]))) link(way.refs[i], way.refs[i + 1], { id, tags: t });
    }
}

// Composantes connexes
const component = new Map();
let componentCount = 0;
const componentSize = [];
for (const start of adjacency.keys()) {
    if (component.has(start)) continue;
    const stack = [start];
    component.set(start, componentCount);
    let size = 0;
    while (stack.length) {
        const id = stack.pop();
        size++;
        for (const next of adjacency.get(id).keys()) {
            if (!component.has(next)) { component.set(next, componentCount); stack.push(next); }
        }
    }
    componentSize.push(size);
    componentCount++;
}
const mainComponent = componentSize.indexOf(Math.max(...componentSize));

function nearestVertex(point, maxM = MAX_SNAP_M, mustBeMain = true) {
    let best = null;
    for (const [id] of adjacency) {
        if (mustBeMain && component.get(id) !== mainComponent) continue;
        const d = meters(point, osmNodes.get(id));
        if (d <= maxM && (!best || d < best.d)) best = { id, d };
    }
    return best;
}

// ---------- ancrages ----------
const report = [];
const anchors = []; // { kind, name, point, vertex }
for (const id of EXISTING_ANCHORS) {
    const node = existingById.get(id);
    if (!node) throw new Error(`Nœud documenté introuvable : ${id}`);
    const hit = nearestVertex(node, 60);
    if (!hit) { report.push(`SANS RACCORD : ${node.name} (aucun chemin à moins de 60 m)`); continue; }
    anchors.push({ kind: 'existing', id, name: node.name, vertex: hit.id, dist: hit.d });
}

function ringOf(wayId) {
    const way = osmWays.get(wayId);
    return way ? way.refs.map(r => osmNodes.get(r)).filter(Boolean) : null;
}
const sportsNode = [...osmNodes.values()].find(n => n.tags.name === "Pavillon sportif de l'UQAC");
const pavilionNodes = [];
for (const pav of PAVILIONS) {
    let wayId = pav.way;
    if (!wayId) {
        // Pavillon sportif : le bâtiment OSM qui contient le repère « Pavillon sportif de l'UQAC »
        for (const [id, way] of osmWays) {
            const ring = ringOf(id);
            if (way.tags.building && ring && sportsNode && pointInRing(sportsNode, ring)) wayId = id;
        }
    }
    const ring = wayId && ringOf(wayId);
    if (!ring) { report.push(`INTROUVABLE : ${pav.letter} ${pav.name} (bâtiment OSM absent de la zone)`); continue; }
    // Sommet du réseau le plus proche du contour du bâtiment
    let best = null;
    for (const [id] of adjacency) {
        if (component.get(id) !== mainComponent) continue;
        const v = osmNodes.get(id);
        if (pointInRing(v, ring)) continue;
        const c = closestOnPolygon(v, ring);
        if (c.d <= MAX_SNAP_M && (!best || c.d < best.d)) best = { id, door: { lat: c.lat, lng: c.lng }, d: c.d };
    }
    if (!best) { report.push(`SANS RACCORD : ${pav.letter} ${pav.name} (aucun chemin à moins de ${MAX_SNAP_M} m)`); continue; }
    // Porte posée sur un sommet du réseau (chemin qui touche le bâtiment) : on la recule de 2 m vers l'intérieur du
    // bâtiment, sinon la direction d'arrivée serait indéfinie (demi-tour annoncé à tort)
    let door = best.door;
    if (meters(door, osmNodes.get(best.id)) < 2) {
        const center = { lat: ring.reduce((t, p) => t + p.lat, 0) / ring.length, lng: ring.reduce((t, p) => t + p.lng, 0) / ring.length };
        const away = meters(door, center) || 1;
        const k = 2 / away;
        door = { lat: door.lat + (center.lat - door.lat) * k, lng: door.lng + (center.lng - door.lng) * k };
    }
    pavilionNodes.push({ ...pav, wayId, door, vertex: best.id, dist: best.d });
}

// ---------- simplification ----------
const keep = new Set([...anchors.map(a => a.vertex), ...pavilionNodes.map(p => p.vertex)]);
// On ne retient que ce qui est relié à un ancrage : composante principale uniquement
const usable = new Set([...adjacency.keys()].filter(id => component.get(id) === mainComponent));
for (const id of usable) {
    const degree = adjacency.get(id).size;
    if (degree !== 2) keep.add(id); // bouts et carrefours
}
// Les nœuds de degré 2 passent d'un type de voie à un autre : on garde ces changements (escalier / sentier)
for (const id of usable) {
    const kinds = new Set([...adjacency.get(id).values()].map(w => w.tags.highway));
    if (kinds.size > 1) keep.add(id);
}

// Chaînes entre deux nœuds retenus, puis Douglas-Peucker sur chaque chaîne
const edges = []; // { a, b, distance, way }
const seen = new Set();
const edgeKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
for (const startId of keep) {
    for (const [firstNext, way] of adjacency.get(startId)) {
        if (!usable.has(firstNext) || seen.has(edgeKey(startId, firstNext))) continue;
        const chain = [startId];
        let prev = startId, cur = firstNext;
        seen.add(edgeKey(prev, cur));
        while (!keep.has(cur)) {
            chain.push(cur);
            const next = [...adjacency.get(cur).keys()].find(n => n !== prev);
            if (!next) break;
            prev = cur; cur = next;
            seen.add(edgeKey(prev, cur));
        }
        chain.push(cur);
        const simplified = douglasPeucker(chain.map(id => ({ id, ...osmNodes.get(id) })), SIMPLIFY_M);
        simplified.forEach(p => keep.add(p.id));
        for (let i = 0; i < simplified.length - 1; i++) {
            edges.push({ a: simplified[i].id, b: simplified[i + 1].id, way });
        }
    }
}
// Les virages ajoutés par la simplification ne sont pas dans keep au moment du parcours : on les a ajoutés ci-dessus

// ---------- sortie ----------
const nodeId = osmId => `ext_${osmId}`;
const usedVertices = new Set();
edges.forEach(e => { usedVertices.add(e.a); usedVertices.add(e.b); });

const outNodes = [];
const outPaths = [];
const clean = n => Number(n.toFixed(7));
for (const id of usedVertices) {
    const v = osmNodes.get(id);
    outNodes.push({ id: nodeId(id), name: 'Chemin extérieur', type: 'couloir', floor: '1', lat: clean(v.lat), lng: clean(v.lng) });
}
let pathCounter = 0;
const addPath = (startNode, endNode, a, b, highway) => {
    const d = Math.max(meters(a, b), 1); // minimum 1 m : une porte posée sur un sommet du réseau reste reliée
    outPaths.push({
        id: `ext_path_${++pathCounter}`, startNode, endNode, type: 'outdoor',
        distance: d.toFixed(2),
        // Escaliers : pas de passage sans escalier (PMR). Le reste est supposé praticable : OSM ne dit rien de la pente ni de la neige.
        isPmr: highway !== 'steps'
    });
};
const dedup = new Set();
for (const e of edges) {
    const k = edgeKey(e.a, e.b);
    if (dedup.has(k)) continue;
    dedup.add(k);
    addPath(nodeId(e.a), nodeId(e.b), osmNodes.get(e.a), osmNodes.get(e.b), e.way.tags.highway);
}
// Raccords : sorties déjà documentées
for (const a of anchors) {
    const ex = existingById.get(a.id);
    addPath(a.id, nodeId(a.vertex), ex, osmNodes.get(a.vertex), 'footway');
}
// Pavillons : un nœud (type salle) sur le contour du bâtiment, relié au réseau
const pavilions = [];
for (const p of pavilionNodes) {
    const id = `pav_${p.letter.toLowerCase()}`;
    outNodes.push({
        id, name: p.name, type: 'salle', floor: '1', lat: clean(p.door.lat), lng: clean(p.door.lng),
        pavilion: p.letter, keywords: [`pavillon ${p.letter}`]
    });
    addPath(id, nodeId(p.vertex), p.door, osmNodes.get(p.vertex), 'footway');
    pavilions.push({ letter: p.letter, name: p.name, osmWay: p.wayId, distanceToPath: Number(p.dist.toFixed(1)) });
}

// Les raccords peuvent référencer un nœud OSM retiré par la simplification : on garde seulement ceux qui existent
const outIds = new Set(outNodes.map(n => n.id));
const finalPaths = outPaths.filter(p => (outIds.has(p.startNode) || existingById.has(p.startNode)) && (outIds.has(p.endNode) || existingById.has(p.endNode)));

const output = {
    metadata: {
        name: 'OùQAC - Extérieur du campus',
        generatedBy: 'scripts/extraire-exterieur.mjs',
        source: 'OpenStreetMap, export graph/sources/osm-campus.osm (© contributeurs OpenStreetMap, ODbL)',
        schemaVersion: 2,
        note: "Cheminements extérieurs et pavillons sans plan intérieur. Fusionné à graph/graph.json au chargement ; graph.json n'est pas modifié."
    },
    pavilions,
    nodes: outNodes,
    paths: finalPaths
};
writeFileSync(OUT, `${JSON.stringify(output, null, 1)}\n`);

console.log(`Réseau OSM : ${adjacency.size} sommets, ${componentCount} composantes (principale : ${componentSize[mainComponent]} sommets)`);
console.log(`Écrit ${OUT}`);
console.log(`  ${outNodes.length} nœuds (dont ${pavilions.length} pavillons), ${finalPaths.length} chemins`);
console.log(`  raccords aux sorties documentées : ${anchors.map(a => `${a.name} (${a.dist.toFixed(0)} m)`).join(', ') || 'aucun'}`);
pavilions.forEach(p => console.log(`  pavillon ${p.letter} : ${p.name}, chemin à ${p.distanceToPath} m`));
report.forEach(line => console.log(`  ! ${line}`));
