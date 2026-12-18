/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : roomLabels.js
 * RÔLE : Numéros des salles affichés sur le plan, cliquables (W2)
 * ====================================================================
 * - Chaque salle du niveau affiché porte une étiquette avec son numéro,
 *   posée un peu à l'intérieur de la salle (même repère que la sélection).
 * - Les étiquettes n'apparaissent qu'à partir d'un zoom suffisant (sinon le
 *   plan devient illisible) et seulement dans la zone visible.
 * - Toucher une étiquette fait la même chose que toucher la salle sur le
 *   plan (main.js décide : ouvrir la fiche ou choisir comme départ).
 * - Au clavier et au lecteur d'écran, les salles s'atteignent par la
 *   recherche : les numéros restent hors de l'ordre de tabulation.
 **/

import { map } from './map.js';
import { state } from './state.js';
import { displayLatLng } from './routeLayer.js';

// En dessous de ce zoom, les numéros se chevauchent : on ne les montre pas
export const MIN_LABEL_ZOOM = 19;

const labelsGroup = L.layerGroup();
let onSelect = () => {};
let shouldShow = () => false;
let excluded = () => [];

/** Texte de l'étiquette : le numéro sans le préfixe du pavillon (« P1-4000 » → « 4000 ») */
export function roomLabelText(name) {
    const text = String(name || '').trim();
    const dash = text.indexOf('-');
    return dash > 0 && dash < text.length - 1 ? text.slice(dash + 1) : text;
}

/** Une salle reçoit une étiquette si elle a un nom et qu'elle est au niveau demandé */
export function isLabelledRoom(data, floor) {
    return Boolean(data) && data.type === 'salle' && String(data.name || '').trim() !== '' && String(data.floor) === String(floor);
}

function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function labelIcon(data) {
    return L.divIcon({
        className: 'room-label-icon',
        html: `<span class="room-label">${escapeHtml(roomLabelText(data.name))}</span>`,
        iconSize: null // dimensionnée par le CSS, centrée sur le point par translate(-50%, -50%)
    });
}

/**
 * select(node)  : appelé quand on touche (ou active au clavier) un numéro.
 * show()        : faut-il des numéros sur l'écran courant ?
 * exclude()     : nœuds déjà représentés par un repère (destination, départ).
 * Les étiquettes se recalculent à chaque déplacement ou zoom de la carte ;
 * main.js appelle aussi refreshRoomLabels() quand l'écran ou le niveau change.
 */
export function mountRoomLabels({ select, show, exclude }) {
    if (!map.getPane('ouqacRoomLabels')) {
        // Sous les repères de sélection et de trajet (pane 650), au-dessus des plans
        map.createPane('ouqacRoomLabels').style.zIndex = '620';
    }
    onSelect = select;
    shouldShow = show;
    excluded = exclude;
    labelsGroup.addTo(map);
    map.on('zoomend moveend', refreshRoomLabels);
}

export function refreshRoomLabels() {
    labelsGroup.clearLayers();
    if (!shouldShow() || map.getZoom() < MIN_LABEL_ZOOM) return;
    const hidden = new Set(excluded().filter(Boolean));
    const visible = map.getBounds().pad(0.2);
    state.nodes.forEach(node => {
        const data = node.userData;
        if (hidden.has(node) || !isLabelledRoom(data, state.currentFloor)) return;
        const latlng = displayLatLng(node);
        if (!visible.contains(latlng)) return;
        const label = `Salle ${data.name}`;
        // Hors de l'ordre de tabulation et masqués aux lecteurs d'écran : des dizaines de numéros passeraient avant
        // la recherche. Au clavier, la recherche (numéro de salle) donne accès aux mêmes salles.
        const marker = L.marker(latlng, {
            icon: labelIcon(data), pane: 'ouqacRoomLabels', keyboard: false, title: label, riseOnHover: true
        });
        // Marqueur interactif : Leaflet ne transmet pas ce clic au plan en dessous
        marker.on('click', () => onSelect(node));
        marker.addTo(labelsGroup);
        const el = marker.getElement();
        if (el) el.setAttribute('aria-hidden', 'true');
    });
}
