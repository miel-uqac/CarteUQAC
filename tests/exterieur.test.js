/**
 * Test de graph/exterieur.json (cheminements extérieurs et pavillons sans plan, généré par
 * scripts/extraire-exterieur.mjs depuis OpenStreetMap).
 * Lance : npm test
 *
 * Vérifie que ce fichier complète graph.json sans le casser :
 * - identifiants uniques, y compris par rapport à graph.json ;
 * - chaque chemin relie deux nœuds connus (de ce fichier ou du graphe de l'équipe) ;
 * - tout est dans MAP_BOUNDS ;
 * - le graphe fusionné reste connexe (aucun pavillon ni sentier isolé) ;
 * - chaque pavillon est atteignable depuis une salle du Pavillon principal.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { SHARED_CONFIG } from '../shared/js/config.js';
import { isSearchable } from '../shared/js/places.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const graph = JSON.parse(readFileSync(join(root, 'graph', 'graph.json'), 'utf8'));
const outdoor = JSON.parse(readFileSync(join(root, 'graph', 'exterieur.json'), 'utf8'));
const { MAP_BOUNDS, TYPE_COLORS } = SHARED_CONFIG;

const nodes = [...graph.nodes, ...outdoor.nodes];
const paths = [...graph.paths, ...outdoor.paths];
const byId = new Map(nodes.map(n => [n.id, n]));

test('exterieur.json : identifiants uniques, aussi face à graph.json', () => {
    assert.equal(byId.size, nodes.length, 'identifiant de nœud en double');
    assert.equal(new Set(paths.map(p => p.id)).size, paths.length, 'identifiant de chemin en double');
});

test('exterieur.json : nœuds valides et dans MAP_BOUNDS', () => {
    const lats = MAP_BOUNDS.map(b => b[0]);
    const lngs = MAP_BOUNDS.map(b => b[1]);
    for (const n of outdoor.nodes) {
        assert.ok(Object.keys(TYPE_COLORS).includes(n.type), `type inconnu ${n.type} (${n.id})`);
        assert.ok(typeof n.name === 'string' && n.name.trim() !== '', `nom vide (${n.id})`);
        assert.ok(n.lat >= Math.min(...lats) && n.lat <= Math.max(...lats), `latitude hors zone (${n.id})`);
        assert.ok(n.lng >= Math.min(...lngs) && n.lng <= Math.max(...lngs), `longitude hors zone (${n.id})`);
    }
});

test('exterieur.json : chaque chemin relie deux nœuds connus, extérieur, avec une distance > 0', () => {
    for (const p of outdoor.paths) {
        assert.ok(byId.has(p.startNode) && byId.has(p.endNode), `chemin orphelin ${p.id}`);
        assert.equal(p.type, 'outdoor');
        assert.ok(Number(p.distance) > 0, `distance invalide ${p.id}`);
        assert.equal(typeof p.isPmr, 'boolean');
    }
});

function reachableFrom(startId) {
    const adjacency = new Map(nodes.map(n => [n.id, []]));
    paths.forEach(p => { adjacency.get(p.startNode).push([p.endNode, Number(p.distance)]); adjacency.get(p.endNode).push([p.startNode, Number(p.distance)]); });
    const dist = new Map([[startId, 0]]);
    const queue = [[0, startId]];
    while (queue.length) {
        queue.sort((a, b) => a[0] - b[0]);
        const [d, id] = queue.shift();
        if (d > dist.get(id)) continue;
        for (const [next, w] of adjacency.get(id)) {
            if (d + w < (dist.get(next) ?? Infinity)) { dist.set(next, d + w); queue.push([d + w, next]); }
        }
    }
    return dist;
}

test('le graphe fusionné reste connexe', () => {
    const reached = reachableFrom(graph.nodes[0].id);
    const lost = nodes.filter(n => !reached.has(n.id));
    assert.equal(lost.length, 0, `nœuds isolés : ${lost.slice(0, 5).map(n => n.name).join(', ')}`);
});

test('chaque pavillon sans plan est cherchable et atteignable depuis le Pavillon principal', () => {
    const pavilions = outdoor.nodes.filter(n => n.pavilion);
    assert.ok(pavilions.length >= 8, 'pavillons manquants');
    const room = graph.nodes.find(n => n.name === 'P1-6350') || graph.nodes.find(n => n.type === 'salle');
    const reached = reachableFrom(room.id);
    for (const p of pavilions) {
        assert.ok(isSearchable(p), `${p.name} n'est pas cherchable`);
        const d = reached.get(p.id);
        assert.ok(Number.isFinite(d) && d < 1500, `${p.name} : distance ${d}`);
    }
});
