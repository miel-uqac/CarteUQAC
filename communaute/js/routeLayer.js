/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : routeLayer.js
 * RÔLE : Dessin du trajet, de la progression et des repères sur la carte
 * ====================================================================
 * DESCRIPTION :
 * - Segments : confirmé (vert, trait plein épais), actif (orange, trait plein
 *   très épais cerné de blanc), restant (orange, pointillé fin). L'aperçu
 *   (aucune étape validée) est un trait orange plein. La différence de trait
 *   garde la lecture possible sans les couleurs.
 * - Seuls les segments du niveau affiché sont tracés. Les points techniques
 *   intermédiaires ne sont jamais dessinés, mais toute la géométrie du
 *   trajet reste dans route.paths.
 * - Repères : départ, arrivée, escaliers / ascenseurs réellement empruntés
 *   (pictogramme), étape active (anneau + "Étape n sur N").
 * - Une couche de sélection montre la salle visée et le départ choisi.
 **/

import { map } from './map.js';
import { state } from './state.js';
import { getSegmentStates, getActiveAnchorIndex } from './progress.js';
import { iconForStep } from './stepGrouper.js';
import { insidePoint } from './anchor.js';

const SELECTION_PANE_Z = 650;
const routeGroup = L.layerGroup();
const selectionGroup = L.layerGroup();
const searchGroup = L.layerGroup();

export function mountLayers() {
    if (!map.getPane('ouqacMarkers')) {
        map.createPane('ouqacMarkers').style.zIndex = String(SELECTION_PANE_Z);
    }
    routeGroup.addTo(map);
    selectionGroup.addTo(map);
    searchGroup.addTo(map);
}

// Où dessiner le repère d'un lieu : une salle est posée sur sa porte dans le graphe, on la dessine un peu
// à l'intérieur (voir anchor.js). Les autres lieux (couloirs, escaliers, ascenseurs) restent sur leur point.
export function displayLatLng(node) {
    const here = node.getLatLng();
    if (node.userData.type !== 'salle') return here;
    const id = node.userData.id;
    const link = state.paths.find(path => path.userData && (path.userData.startNode === id || path.userData.endNode === id));
    if (!link) return here;
    const otherId = link.userData.startNode === id ? link.userData.endNode : link.userData.startNode;
    const other = nodeAt(otherId);
    if (!other || other.userData.type === 'salle') return here;
    const point = insidePoint({ lat: here.lat, lng: here.lng }, { lat: other.getLatLng().lat, lng: other.getLatLng().lng });
    return L.latLng(point.lat, point.lng);
}

function nodeAt(id) {
    return state.nodes.find(n => n.userData.id === id) || null;
}

// Le contenu est dans un <div class="mk"> : c'est lui qu'on contre-tourne quand la carte est orientée
// (le conteneur du marqueur porte déjà la translation de Leaflet, on n'y touche pas).
function icon(html, className, size = 34, anchorY = size / 2) {
    return L.divIcon({
        className: 'ouqac-icon',
        html: `<div class="mk ${className}" style="width:${size}px;height:${size}px">${html}</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, anchorY]
    });
}

function marker(latlng, markerIcon, label) {
    return L.marker(latlng, {
        icon: markerIcon, pane: 'ouqacMarkers', interactive: false, keyboard: false,
        title: label, alt: label
    });
}

const SEGMENT_STYLES = {
    done: { color: '#2f8a3f', weight: 7, opacity: 0.95, dashArray: null },
    active: { color: '#f4792b', weight: 9, opacity: 1, dashArray: null },
    todo: { color: '#f4792b', weight: 4, opacity: 0.85, dashArray: '2 9' },
    preview: { color: '#f4792b', weight: 6, opacity: 0.95, dashArray: null }
};

function segmentLatLngs(path, from, to) {
    // Un segment relie nodes[i] à nodes[i+1] ; on suit ce sens, quelle que soit l'orientation stockée du chemin
    const points = path.getLatLngs();
    if (points.length < 2) return [from.getLatLng(), to.getLatLng()];
    return points;
}

// Niveaux traversés par le trajet, dans l'ordre
export function routeFloors(route) {
    const floors = [];
    route.nodes.forEach(id => {
        const node = nodeAt(id);
        const floor = node ? String(node.userData.floor) : null;
        if (floor && !floors.includes(floor)) floors.push(floor);
    });
    return floors;
}

// Points d'un trajet pour le cadrer : tous, ou seulement ceux du niveau demandé
export function routeLatLngs(route, floor = null) {
    return route.nodes
        .map(nodeAt)
        .filter(node => node && (floor === null || String(node.userData.floor) === String(floor)))
        .map(node => node.getLatLng());
}

/**
 * Redessine le trajet pour le niveau affiché.
 * steps : consignes groupées ; stepIndex : null en aperçu ; finished : trajet terminé, tout le tracé en vert.
 */
export function drawRoute({ route, steps, stepIndex, floor, arrowDeg = 0, finished = false }) {
    routeGroup.clearLayers();
    if (!route) return;
    const nodes = route.nodes.map(nodeAt);
    const states = finished
        ? new Array(route.paths.length).fill('done')
        : stepIndex === null || stepIndex === undefined
            ? new Array(route.paths.length).fill('preview')
            : getSegmentStates(steps, stepIndex, route.paths.length);

    // Dessous : les restants, puis les confirmés, puis l'actif au-dessus
    const order = ['todo', 'preview', 'done', 'active'];
    order.forEach(kind => {
        route.paths.forEach((path, i) => {
            if (states[i] !== kind) return;
            const from = nodes[i];
            const to = nodes[i + 1];
            if (!from || !to) return;
            if (String(from.userData.floor) !== String(floor) || String(to.userData.floor) !== String(floor)) return;
            const points = segmentLatLngs(path, from, to);
            // Le tronçon actif (et son liseré) apparaît en fondu ; les autres restent tels quels pour ne pas clignoter à chaque étape
            const fade = kind === 'active' ? 'route-seg-in' : undefined;
            if (kind === 'active' || kind === 'done') {
                L.polyline(points, { color: '#ffffff', weight: SEGMENT_STYLES[kind].weight + 4, opacity: 0.9, interactive: false, lineCap: 'round', className: fade }).addTo(routeGroup);
            }
            L.polyline(points, { ...SEGMENT_STYLES[kind], interactive: false, lineCap: 'round', lineJoin: 'round', className: fade }).addTo(routeGroup);
        });
    });

    const used = new Set();
    const place = (node, markerIcon, label) => {
        if (!node || String(node.userData.floor) !== String(floor)) return;
        const key = node.userData.id;
        if (used.has(key)) return;
        used.add(key);
        marker(displayLatLng(node), markerIcon, label).addTo(routeGroup);
    };

    // Départ et arrivée en premier : ils gardent la place en cas de recouvrement
    place(nodes[0], icon('<i class="fa-solid fa-circle-dot"></i>', 'pin-start', 34), 'Départ');
    place(nodes[nodes.length - 1], icon('<i class="fa-solid fa-flag-checkered"></i>', 'pin-end', 38), 'Arrivée');

    // Escaliers et ascenseurs réellement empruntés : UNE paire de repères par traversée
    // (plusieurs niveaux d'affilée = un seul pictogramme, qui annonce le niveau d'arrivée final)
    for (let i = 0; i < nodes.length - 1; i++) {
        const a = nodes[i];
        const b = nodes[i + 1];
        if (!a || !b || String(a.userData.floor) === String(b.userData.floor)) continue;
        let end = i + 1;
        while (end < nodes.length - 1 && nodes[end + 1] && String(nodes[end].userData.floor) !== String(nodes[end + 1].userData.floor)) end++;
        const first = nodes[i];
        const last = nodes[end];
        const run = nodes.slice(i, end + 1);
        const lift = run.some(n => n && n.userData.type === 'ascenseur');
        const glyph = lift ? 'fa-elevator' : 'fa-stairs';
        const label = lift ? 'Ascenseur' : 'Escaliers';
        place(first, icon(`<i class="fa-solid ${glyph}"></i><b>${last.userData.floor}</b>`, 'pin-transport', 36), `${label} vers le niveau ${last.userData.floor}`);
        place(last, icon(`<i class="fa-solid ${glyph}"></i><b>${first.userData.floor}</b>`, 'pin-transport', 36), `${label} depuis le niveau ${first.userData.floor}`);
        i = end - 1;
    }

    // Étape active : anneau + compteur
    if (stepIndex !== null && stepIndex !== undefined && steps[stepIndex]) {
        const anchor = nodes[Math.min(getActiveAnchorIndex(steps, stepIndex), nodes.length - 1)];
        if (anchor && String(anchor.userData.floor) === String(floor)) {
            const chip = `Étape ${stepIndex + 1} sur ${steps.length}`;
            // Virage : le pictogramme montre le sens du virage, pas le sens de marche
            const turn = steps[stepIndex].kind === 'turn' ? iconForStep(steps[stepIndex]) : null;
            const glyph = turn
                ? `<i class="fa-solid ${turn} active-arrow is-turn"></i>`
                : `<i class="fa-solid fa-arrow-up active-arrow" style="transform:rotate(${Math.round(arrowDeg)}deg)"></i>`;
            L.marker(anchor.getLatLng(), {
                // Anneau + flèche : la flèche indique le sens de marche du tronçon (en haut quand la carte suit l'itinéraire)
                icon: icon(`<span class="active-ring"></span>${glyph}<span class="step-chip">${turn ? `${chip} : ${steps[stepIndex].title}` : chip}</span>`, 'pin-active', 44),
                pane: 'ouqacMarkers', interactive: false, keyboard: false, alt: chip, title: chip, zIndexOffset: 500
            }).addTo(routeGroup);
        }
    }
}

export function clearRoute() {
    routeGroup.clearLayers();
}

/**
 * Dernier repère confirmé ("Je me suis perdu") : toujours présenté comme un
 * repère validé par l'utilisateur, jamais comme une position GPS.
 */
export function drawLandmark(node) {
    if (!node) return;
    const label = 'Dernier repère confirmé';
    L.marker(displayLatLng(node), {
        icon: icon('<i class="fa-solid fa-location-dot"></i>', 'pin-landmark', 44, 44),
        pane: 'ouqacMarkers', interactive: false, keyboard: false, alt: label, title: label, zIndexOffset: 800
    }).addTo(routeGroup);
}

// Sélection : salle visée (orange, pulsante) et départ choisi (bleu)
export function drawSelection({ target, origin, floor }) {
    selectionGroup.clearLayers();
    const show = (node, className, glyph, label, size, anchorY) => {
        if (!node || String(node.userData.floor) !== String(floor)) return;
        marker(displayLatLng(node), icon(`<i class="fa-solid ${glyph}"></i>`, className, size, anchorY), label).addTo(selectionGroup);
    };
    show(origin, 'pin-origin', 'fa-circle-dot', 'Départ choisi', 34);
    // Épingle classique : la pointe (bas du pictogramme) est exactement sur le lieu
    show(target, 'pin-target', 'fa-location-dot', 'Destination', 44, 44);
}

export function clearSelection() {
    selectionGroup.clearLayers();
}

// Résultats d'une recherche : petits repères numérotés (même ordre que la liste) pour les lieux du niveau affiché
export function drawSearchPins(nodes) {
    searchGroup.clearLayers();
    nodes.forEach((node, index) => {
        marker(displayLatLng(node), icon(`<b>${index + 1}</b>`, 'pin-result', 26), `Résultat ${index + 1}`).addTo(searchGroup);
    });
}

export function clearSearchPins() {
    searchGroup.clearLayers();
}
