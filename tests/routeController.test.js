/**
 * ====================================================================
 * APPLICATION : OùQAC - Tests
 * FICHIER : routeController.test.js
 * RÔLE : Tests unitaires du moteur d'itinéraire (coûts, PMR, A*)
 * ====================================================================
 * * DESCRIPTION :
 * Vérifie communaute/js/controllers/routeController.js sur de petits
 * graphes jouets, sans DOM ni réseau :
 *   1. coût des changements d'étage (escalier prioritaire hors PMR) ;
 *   2. exclusion des escaliers en mode PMR ;
 *   3. optimalité de l'A* à file de priorité (comparaison à Dijkstra).
 * Leaflet est remplacé par un bouchon minimal (map.distance) avant import.
 * * LANCEMENT (depuis la racine du dépôt, Node 20 ou plus) :
 *   node --test tests/routeController.test.js
 **/

import { test } from 'node:test';
import assert from 'node:assert/strict';

// ---------------------------------------------------------------------------
// Bouchon Leaflet minimal : routeController importe communaute/js/map.js qui
// instancie la carte au chargement du module.
// ---------------------------------------------------------------------------
globalThis.L = {
    map: () => ({
        setView() { return this; },
        on() {},
        hasLayer: () => false,
        removeLayer() {},
        distance(a, b) {
            const dx = (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
            const dy = (b.lat - a.lat) * 110540;
            return Math.hypot(dx, dy);
        }
    }),
    tileLayer: () => ({ addTo() {} }),
    imageOverlay: { rotated: () => ({ addTo() {} }) },
    latLng: (lat, lng) => ({ lat, lng })
};

const { state } = await import('../communaute/js/state.js');
const { calculateRoute, generateItinerarySteps } = await import('../communaute/js/controllers/routeController.js');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function node(id, type, floor, lat, lng, name = '') {
    return { userData: { id, type, floor, name }, getLatLng: () => ({ lat, lng }) };
}
function path(id, startNode, endNode, distance, type = 'indoor', isPmr = true) {
    return { userData: { id, startNode, endNode, distance: String(distance), type, isPmr } };
}
function install(nodes, paths, { pmr = false, environment = 'indoor' } = {}) {
    state.nodes = nodes;
    state.paths = paths;
    state.routePrefPmr = pmr;
    state.routePrefEnvironment = environment;
}
function routeCost(route) {
    const graph = new Map();
    state.nodes.forEach(n => graph.set(n.userData.id, []));
    state.paths.forEach(p => {
        const u = p.userData.startNode;
        const v = p.userData.endNode;
        graph.get(u).push({ target: v, path: p });
        graph.get(v).push({ target: u, path: p });
    });
    // Coût recalculé comme dans buildGraph : on relit le coût via A* indirectement
    let total = 0;
    for (const p of route.paths) {
        const u = p.userData.startNode;
        const v = p.userData.endNode;
        const a = state.nodes.find(n => n.userData.id === u);
        const b = state.nodes.find(n => n.userData.id === v);
        let cost = parseFloat(p.userData.distance) || 1;
        if (String(a.userData.floor) !== String(b.userData.floor)) {
            const isElevator = a.userData.type === 'ascenseur' || b.userData.type === 'ascenseur';
            cost = isElevator ? cost + 60 : cost * 1.5 + 10;
        }
        total += cost;
    }
    return total;
}

// Graphe 1 : deux niveaux, escalier court vs ascenseur plus long au sol
const twoFloorNodes = () => [
    node('A', 'salle', '1', 48.4200, -71.0520),
    node('S1', 'escalier', '1', 48.42001, -71.0520),
    node('S2', 'escalier', '2', 48.42002, -71.0520),
    node('E1', 'ascenseur', '1', 48.42010, -71.0521),
    node('E2', 'ascenseur', '2', 48.42011, -71.0521),
    node('B', 'salle', '2', 48.42012, -71.0521)
];
const twoFloorPaths = () => [
    path('pAS1', 'A', 'S1', 1),
    path('pS1S2', 'S1', 'S2', 3),
    path('pS2B', 'S2', 'B', 2),
    path('pAE1', 'A', 'E1', 8),
    path('pE1E2', 'E1', 'E2', 3),
    path('pE2B', 'E2', 'B', 2)
];

// ---------------------------------------------------------------------------
// 1. Coût des changements d'étage
// ---------------------------------------------------------------------------
test('hors PMR, l’escalier est prioritaire sur l’ascenseur', () => {
    install(twoFloorNodes(), twoFloorPaths());
    const route = calculateRoute(state.nodes[0], state.nodes[5]);
    assert.ok(route, 'un itinéraire doit exister');
    assert.ok(route.nodes.includes('S1'), 'le trajet doit passer par l’escalier');
    assert.ok(!route.nodes.includes('E1'), 'le trajet ne doit pas prendre l’ascenseur');
    // 1 + (3*1.5+10) + 2 = 17.5 contre 8 + (3+60) + 2 = 73 pour l'ascenseur
    assert.equal(routeCost(route), 17.5);
});

// ---------------------------------------------------------------------------
// 2. Mode PMR
// ---------------------------------------------------------------------------
test('en mode PMR, aucun itinéraire ne traverse un escalier', () => {
    install(twoFloorNodes(), twoFloorPaths(), { pmr: true });
    const route = calculateRoute(state.nodes[0], state.nodes[5]);
    assert.ok(route, 'un itinéraire PMR doit exister via l’ascenseur');
    assert.deepEqual(route.nodes, ['A', 'E1', 'E2', 'B']);
    assert.ok(!route.nodes.includes('S1'));
});

test('en mode PMR, sans ascenseur il n’y a pas d’itinéraire (pas de repli escalier)', () => {
    const paths = twoFloorPaths().filter(p => !['pAE1', 'pE1E2', 'pE2B'].includes(p.userData.id));
    install(twoFloorNodes(), paths, { pmr: true });
    assert.equal(calculateRoute(state.nodes[0], state.nodes[5]), null);
});

test('un chemin non PMR est ignoré en mode PMR', () => {
    const nodes = [node('A', 'salle', '1', 48.42, -71.052), node('B', 'salle', '1', 48.4201, -71.052)];
    install(nodes, [path('p', 'A', 'B', 10, 'indoor', false)], { pmr: true });
    assert.equal(calculateRoute(nodes[0], nodes[1]), null);
    state.routePrefPmr = false;
    assert.ok(calculateRoute(nodes[0], nodes[1]));
});

// ---------------------------------------------------------------------------
// 3. Optimalité de l'A* à file de priorité (MinHeap)
// ---------------------------------------------------------------------------
// Graphe mono-étage pseudo-aléatoire : le coût d'un chemin vaut sa distance
// géographique, exactement ce que calcule l'heuristique. L'A* doit donc être
// aussi bon qu'un Dijkstra, qui sert de référence indépendante.
function geoDistance(a, b) {
    const dx = (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
    const dy = (b.lat - a.lat) * 110540;
    return Math.hypot(dx, dy);
}

test('l’A* à file de priorité donne le même coût optimal que Dijkstra', () => {
    // Générateur pseudo-aléatoire déterministe (LCG), pour un test reproductible.
    let seed = 42;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

    const nodes = [];
    const paths = [];
    for (let i = 0; i < 40; i++) {
        nodes.push(node('n' + i, 'couloir', '1', 48.42 + rand() * 0.001, -71.052 + rand() * 0.001));
    }
    for (let i = 0; i < 120; i++) {
        const a = 'n' + Math.floor(rand() * 40);
        const b = 'n' + Math.floor(rand() * 40);
        if (a === b) continue;
        const na = nodes.find(n => n.userData.id === a);
        const nb = nodes.find(n => n.userData.id === b);
        paths.push(path('p' + i, a, b, geoDistance(na.getLatLng(), nb.getLatLng()).toFixed(2)));
    }
    install(nodes, paths);

    // Dijkstra de référence, sur les mêmes distances géographiques.
    const adjacency = new Map(nodes.map(n => [n.userData.id, []]));
    for (const p of paths) {
        const u = p.userData.startNode;
        const v = p.userData.endNode;
        const nu = nodes.find(n => n.userData.id === u).getLatLng();
        const nv = nodes.find(n => n.userData.id === v).getLatLng();
        const d = geoDistance(nu, nv);
        adjacency.get(u).push([v, d]);
        adjacency.get(v).push([u, d]);
    }
    const dijkstra = (start, end) => {
        const dist = new Map(nodes.map(n => [n.userData.id, Infinity]));
        const done = new Set();
        dist.set(start, 0);
        for (;;) {
            let current = null;
            let best = Infinity;
            for (const [id, d] of dist) {
                if (!done.has(id) && d < best) { best = d; current = id; }
            }
            if (current === null) break;
            if (current === end) return dist.get(end);
            done.add(current);
            for (const [next, weight] of adjacency.get(current)) {
                if (dist.get(current) + weight < dist.get(next)) {
                    dist.set(next, dist.get(current) + weight);
                }
            }
        }
        return dist.get(end);
    };

    let checked = 0;
    for (let t = 0; t < 20; t++) {
        const start = nodes[Math.floor(rand() * 40)];
        const end = nodes[Math.floor(rand() * 40)];
        const expected = dijkstra(start.userData.id, end.userData.id);
        const route = calculateRoute(start, end);
        if (expected === Infinity) {
            assert.equal(route, null, 'aucun chemin ne doit être trouvé quand le graphe est déconnecté');
            continue;
        }
        assert.ok(route, 'un itinéraire doit exister');
        let total = 0;
        for (const p of route.paths) {
            const a = nodes.find(n => n.userData.id === p.userData.startNode).getLatLng();
            const b = nodes.find(n => n.userData.id === p.userData.endNode).getLatLng();
            total += geoDistance(a, b);
        }
        assert.ok(Math.abs(total - expected) < 1e-6, `coût A* ${total} != Dijkstra ${expected}`);
        checked++;
    }
    assert.ok(checked > 5, 'le test doit comparer plusieurs trajets');
});
