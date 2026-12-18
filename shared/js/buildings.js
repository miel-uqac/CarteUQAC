/**
 * ====================================================================
 * APPLICATION : OùQAC - Partagé (Admin & Communauté)
 * FICHIER : buildings.js
 * RÔLE : Pavillons, niveaux documentés et disponibilité du guidage
 * ====================================================================
 * * DESCRIPTION :
 * Chaque plan de SHARED_CONFIG.PLANS porte un champ "building" (pp, ph, pss).
 * Ce fichier en déduit, sans toucher au DOM ni à Leaflet (donc testable avec
 * Node, voir tests/buildings.test.js) :
 * - les niveaux qui ont un plan, pavillon par pavillon ;
 * - le pavillon qui contient un point (l'emprise est celle des plans) ;
 * - pour chaque niveau, deux disponibilités distinctes : le PLAN (on peut
 *   l'explorer) et le GUIDAGE (le graphe contient des nœuds à ce niveau,
 *   dans l'emprise du pavillon). Un niveau avec plan mais sans nœud reste
 *   consultable ; on n'y invente ni salle ni liaison.
 * * FONCTIONS PRINCIPALES :
 * - getBuildings(plans, buildings) : pavillons avec leurs niveaux, triés.
 * - getBuildingFloors(plans, buildingId) : niveaux d'un pavillon.
 * - buildingAtPoint(plans, latlng) / nearestBuilding(plans, latlng).
 * - buildingOfNode(plans, node) : pavillon d'un nœud du graphe.
 * - getFloorAvailability(plans, nodes, buildingId) : [{ floor, plan, guidance }].
 **/

function floorKey(floor) {
    return String(floor);
}

function byFloorAscending(a, b) {
    return Number(a) - Number(b);
}

// Quatre coins du plan (le quatrième se déduit des trois documentés)
export function planPolygon(plan) {
    const [lat1, lng1] = plan.coords.topLeft;
    const [lat2, lng2] = plan.coords.topRight;
    const [lat3, lng3] = plan.coords.bottomLeft;
    return [[lat1, lng1], [lat2, lng2], [lat2 + (lat3 - lat1), lng2 + (lng3 - lng1)], [lat3, lng3]];
}

export function pointInPolygon(lat, lng, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [yi, xi] = polygon[i];
        const [yj, xj] = polygon[j];
        const crosses = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
        if (crosses) inside = !inside;
    }
    return inside;
}

function planCenter(plan) {
    const poly = planPolygon(plan);
    return [
        poly.reduce((sum, p) => sum + p[0], 0) / poly.length,
        poly.reduce((sum, p) => sum + p[1], 0) / poly.length
    ];
}

function plansOf(plans, buildingId) {
    return (Array.isArray(plans) ? plans : []).filter(plan => plan.building === buildingId);
}

// Niveaux (chaînes) qui ont un plan pour ce pavillon, du plus bas au plus haut
export function getBuildingFloors(plans, buildingId) {
    const floors = new Set(plansOf(plans, buildingId).map(plan => floorKey(plan.floor)));
    return [...floors].sort(byFloorAscending);
}

// [{ id, name, floors }] ; le nom vient de la liste "buildings" de la configuration
export function getBuildings(plans, buildings) {
    return (Array.isArray(buildings) ? buildings : []).map(building => ({
        id: building.id,
        name: building.name,
        floors: getBuildingFloors(plans, building.id)
    }));
}

// Pavillon dont un plan contient le point, sinon null. Si deux emprises se
// recouvrent, on garde celle dont le centre est le plus proche.
export function buildingAtPoint(plans, latlng) {
    if (!latlng || !Array.isArray(plans)) return null;
    let best = null;
    let bestDistance = Infinity;
    plans.forEach(plan => {
        if (!plan.building || !pointInPolygon(latlng.lat, latlng.lng, planPolygon(plan))) return;
        const [cLat, cLng] = planCenter(plan);
        const distance = Math.hypot(latlng.lat - cLat, latlng.lng - cLng);
        if (distance < bestDistance) {
            best = plan.building;
            bestDistance = distance;
        }
    });
    return best;
}

// Pavillon le plus proche d'un point, même s'il est hors de toute emprise
export function nearestBuilding(plans, latlng) {
    if (!latlng || !Array.isArray(plans)) return null;
    let best = null;
    let bestDistance = Infinity;
    plans.forEach(plan => {
        if (!plan.building) return;
        const [cLat, cLng] = planCenter(plan);
        const distance = Math.hypot(latlng.lat - cLat, latlng.lng - cLng);
        if (distance < bestDistance) {
            best = plan.building;
            bestDistance = distance;
        }
    });
    return best;
}

// Pavillon d'un nœud du graphe (format graph.json ou userData) : son emprise
// au niveau du nœud d'abord, puis toutes les emprises du pavillon.
export function buildingOfNode(plans, node) {
    if (!node || !Array.isArray(plans)) return null;
    const floor = floorKey(node.floor);
    const sameFloor = plans.filter(plan => plan.building && floorKey(plan.floor) === floor);
    const hit = sameFloor.find(plan => pointInPolygon(node.lat, node.lng, planPolygon(plan)));
    if (hit) return hit.building;
    return buildingAtPoint(plans, { lat: node.lat, lng: node.lng });
}

// Niveaux d'un pavillon avec leurs deux disponibilités :
// plan : le plan est affichable ; guidage : le graphe a au moins un nœud à ce niveau dans le pavillon.
export function getFloorAvailability(plans, nodes, buildingId) {
    const guided = new Set();
    (Array.isArray(nodes) ? nodes : []).forEach(node => {
        if (node && buildingOfNode(plans, node) === buildingId) guided.add(floorKey(node.floor));
    });
    return getBuildingFloors(plans, buildingId).map(floor => ({
        floor,
        plan: true,
        guidance: guided.has(floor)
    }));
}
