/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : map.js
 * RÔLE : Carte Leaflet : plans par niveau, cadrage mesuré, toucher sur une salle
 * ====================================================================
 * DESCRIPTION :
 * - Aucune limite de déplacement (maxBounds = null) : la fiche basse cache le
 *   bas de la carte, il faut pouvoir faire remonter une salle vers le haut.
 * - Les plans de tous les pavillons au niveau affiché sont montrés ; le
 *   sélecteur de niveaux, lui, est propre au pavillon (shared/js/buildings.js).
 * - Le cadrage (focusOn, fitLatLngs) utilise la zone RÉELLEMENT libre, mesurée
 *   dans le DOM : sous la barre du haut, au-dessus de la fiche (ou à droite du
 *   panneau latéral sur grand écran et en paysage).
 **/

import { CONFIG } from './config.js';
import { state } from './state.js';
import { zoomFromWheel, zoomFromGestureScale } from './extras.js';
import { createMapInstance, createOverlays, updateFloorOverlays } from '../../shared/js/map.js';

export const map = createMapInstance(CONFIG.MAP_OPTS, null, CONFIG.UQAC_COORDS);
const allOverlays = createOverlays(CONFIG.PLANS);

const FADE_MS = 300;
const removeTimers = new Map();
let floorShownOnce = false;

setFloor('0');

// Changement de niveau : les plans se fondent l'un dans l'autre (le plan qui part reste le temps du fondu) au lieu
// de claquer d'un coup. Le tout premier appel, avant que la carte soit affichée, reste immédiat.
export function setFloor(floorId) {
    state.currentFloor = String(floorId);
    if (!floorShownOnce) {
        floorShownOnce = true;
        updateFloorOverlays(map, allOverlays, CONFIG.PLANS, floorId);
        return;
    }
    const wanted = new Set(CONFIG.PLANS.filter(plan => String(plan.floor) === state.currentFloor).map(plan => plan.id));
    Object.entries(allOverlays).forEach(([id, overlay]) => {
        clearTimeout(removeTimers.get(id));
        const shown = map.hasLayer(overlay);
        if (wanted.has(id)) {
            if (!shown) {
                overlay.setOpacity(0);
                overlay.addTo(map);
                requestAnimationFrame(() => requestAnimationFrame(() => overlay.setOpacity(1)));
            } else {
                overlay.setOpacity(1);
            }
        } else if (shown) {
            overlay.setOpacity(0);
            // Retiré une fois le fondu fini, sauf si ce plan est redevenu celui du niveau affiché entre-temps
            removeTimers.set(id, setTimeout(() => {
                if (!CONFIG.PLANS.some(plan => plan.id === id && String(plan.floor) === state.currentFloor)) map.removeLayer(overlay);
            }, FADE_MS + 40));
        }
    });
}

// Panneau latéral : grand écran ou paysage bas (la fiche n'est plus au bas de l'écran)
export function isSidePanel() {
    return window.matchMedia('(min-width: 720px), (orientation: landscape) and (max-height: 520px) and (min-width: 560px)').matches;
}

// ---- Orientation de la carte (guidage) ----
// Le conteneur Leaflet est agrandi à la diagonale de l'écran, centré, puis tourné en CSS :
// aucun coin vide. Pendant la rotation les gestes sont coupés (ils suivraient les axes
// de l'écran et non ceux de la carte) ; le bouton boussole rend la main.
let rotation = 0;
const PAN_SECONDS = 0.9; // durée commune du glissement et de la rotation (voir --rot-time dans style.css)
// Marge ajoutée tout autour du conteneur tourné : le glissement d'une étape à l'autre décale le conteneur (voir glideRotated),
// sans cette marge un coin vide apparaîtrait pendant le mouvement
const GLIDE_SLACK = 150;

export function getRotation() {
    return rotation;
}

export function setRotation(deg, force = false) {
    const mapEl = map.getContainer();
    const app = document.getElementById('app');
    const next = Math.round(deg * 10) / 10;
    if (!force && next === rotation && (next === 0) === !mapEl.classList.contains('is-rotated')) return;
    const entering = rotation === 0 && next !== 0;
    const leaving = rotation !== 0 && next === 0;
    rotation = next;
    const root = document.documentElement;
    root.style.setProperty('--map-rot', `${rotation}deg`);
    if (rotation === 0) {
        mapEl.classList.remove('is-rotated');
        Object.assign(mapEl.style, { left: '', top: '', width: '', height: '', transform: '', translate: '' });
        ['dragging', 'touchZoom', 'scrollWheelZoom', 'doubleClickZoom', 'boxZoom'].forEach(h => map[h] && map[h].enable());
    } else {
        const w = app.clientWidth;
        const h = app.clientHeight;
        const d = Math.ceil(Math.hypot(w, h)) + 4 + 2 * GLIDE_SLACK;
        mapEl.classList.add('is-rotated');
        Object.assign(mapEl.style, {
            left: `${(w - d) / 2}px`, top: `${(h - d) / 2}px`, width: `${d}px`, height: `${d}px`,
            transform: `rotate(${rotation}deg)`
        });
        ['dragging', 'touchZoom', 'scrollWheelZoom', 'doubleClickZoom', 'boxZoom'].forEach(h2 => map[h2] && map[h2].disable());
    }
    // La taille du conteneur ne change qu'en entrant ou sortant de la rotation (ou sur demande) : pas à chaque angle
    if (force || entering || leaving) map.invalidateSize({ pan: false });
}

/**
 * Zone libre de la carte en pixels du conteneur : {top, left, width, height}.
 * À appeler une fois la hauteur de la fiche définitive (Sheet.settled()).
 */
export function getFreeRect() {
    const mapRect = document.getElementById('app').getBoundingClientRect();
    const sheet = document.getElementById('sheet');
    const topBar = document.getElementById('top-bar');
    const margin = 8;
    let top = margin;
    let left = margin;
    let bottom = mapRect.height - margin;
    let right = mapRect.width - margin;

    if (topBar && !topBar.hidden) {
        const bar = topBar.getBoundingClientRect();
        top = Math.max(top, bar.bottom - mapRect.top + margin);
    }
    if (sheet) {
        const rect = sheet.getBoundingClientRect();
        if (isSidePanel()) left = Math.max(left, rect.right - mapRect.left + margin);
        else bottom = Math.min(bottom, rect.top - mapRect.top - margin);
    }
    // Zone minimale pour ne jamais obtenir une hauteur négative
    if (bottom - top < 80) bottom = top + 80;
    if (right - left < 80) right = left + 80;
    return { top, left, width: right - left, height: bottom - top };
}

// Animations de cadrage : si l'on en relance une pendant qu'une autre court (étapes enchaînées vite),
// l'interruption laisse le tracé décalé du plan pendant l'animation de zoom (le plan et le tracé ne sont
// pas animés par le même mécanisme). On saute alors directement au cadrage final.
let animatingUntil = 0;
function claimAnimation(seconds) {
    const free = Date.now() >= animatingUntil;
    if (free) animatingUntil = Date.now() + seconds * 1000;
    else map.stop();
    return free;
}

// Glissement à la même courbe que la rotation CSS (cubic-bezier(0.45, 0, 0.25, 1), voir --rot-time) : la carte qui tourne
// et celle qui glisse partent, accélèrent et s'arrêtent ensemble. Le panTo de Leaflet a sa propre courbe (frein brutal
// en fin de course), d'où un décalage entre les deux mouvements.
function bezierEase(x1, y1, x2, y2) {
    const coord = (t, a, b) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
    return x => {
        let lo = 0, hi = 1, t = x;
        for (let i = 0; i < 24; i++) {
            const cx = coord(t, x1, x2);
            if (Math.abs(cx - x) < 1e-5) break;
            if (cx < x) lo = t; else hi = t;
            t = (lo + hi) / 2;
        }
        return coord(t, y1, y2);
    };
}
const ROTATION_EASE = bezierEase(0.45, 0, 0.25, 1);
let panFrame = 0;
function glideTo(center, seconds) {
    cancelAnimationFrame(panFrame);
    const total = map.project(center).subtract(map.project(map.getCenter()));
    if (Math.abs(total.x) + Math.abs(total.y) < 0.5) return;
    const start = performance.now();
    let applied = L.point(0, 0);
    const stop = () => cancelAnimationFrame(panFrame);
    map.once('dragstart', stop);
    const tick = now => {
        const p = Math.min(1, (now - start) / (seconds * 1000));
        const wanted = total.multiplyBy(ROTATION_EASE(p));
        const step = wanted.subtract(applied);
        applied = wanted;
        if (Math.abs(step.x) > 0.01 || Math.abs(step.y) > 0.01) map.panBy(step, { animate: false });
        if (p < 1) panFrame = requestAnimationFrame(tick);
        else map.off('dragstart', stop);
    };
    panFrame = requestAnimationFrame(tick);
}

// Carte déjà tournée : on place la vue sur la destination tout de suite, puis le conteneur revient de l'ancienne position
// à la nouvelle par une transition CSS de `translate`, avec la même durée et la même courbe que la rotation. Plus aucun
// calcul par image côté JavaScript : rotation et glissement sont animés ensemble par le navigateur.
function cssVector(value) {
    const parts = String(value || '').match(/-?[\d.]+/g);
    return parts && parts.length ? { x: Number(parts[0]), y: Number(parts[1] ?? 0) } : { x: 0, y: 0 };
}
function glideRotated(center, zoom) {
    const mapEl = map.getContainer();
    const style = getComputedStyle(mapEl);
    const matrix = new DOMMatrix(style.transform === 'none' ? undefined : style.transform);
    const current = cssVector(style.translate === 'none' ? '' : style.translate);
    const before = map.project(map.getCenter(), map.getZoom());
    const after = map.project(center, map.getZoom());
    const delta = { x: after.x - before.x, y: after.y - before.y };
    // Position visuelle de départ (écran) = décalage en cours + déplacement de la vue tourné de l'angle visuel actuel
    const start = {
        x: current.x + matrix.a * delta.x + matrix.c * delta.y,
        y: current.y + matrix.b * delta.x + matrix.d * delta.y
    };
    if (Math.hypot(start.x, start.y) > GLIDE_SLACK * 0.95) return false; // trop loin pour la marge : glissement classique
    cancelAnimationFrame(panFrame);
    map.stop();
    map.setView(center, zoom, { animate: false });
    // Saut sans transition vers la position de départ, puis retour animé à zéro (la rotation en cours n'est pas interrompue)
    mapEl.style.transition = 'transform var(--rot-time, 0.9s) cubic-bezier(0.45, 0, 0.25, 1)';
    mapEl.style.translate = `${start.x}px ${start.y}px`;
    void mapEl.offsetWidth;
    mapEl.style.transition = '';
    mapEl.style.translate = '0px 0px';
    return true;
}

// Place un point au centre de la zone libre
export function focusOn(latlng, { zoom = 20, animate = true } = {}) {
    if (!latlng) return;
    cancelAnimationFrame(panFrame);
    const targetZoom = Math.min(Math.max(zoom, map.getMinZoom() || 16), map.getMaxZoom() || 22);
    const free = getFreeRect();
    const app = document.getElementById('app');
    // Décalage voulu à l'écran, ramené dans le repère (éventuellement tourné) de la carte
    const sx = free.left + free.width / 2 - app.clientWidth / 2;
    const sy = free.top + free.height / 2 - app.clientHeight / 2;
    const rad = (rotation * Math.PI) / 180;
    const dx = sx * Math.cos(rad) + sy * Math.sin(rad);
    const dy = -sx * Math.sin(rad) + sy * Math.cos(rad);
    const point = map.project(latlng, targetZoom).subtract([dx, dy]);
    const center = map.unproject(point, targetZoom);
    const sameZoom = Math.abs(map.getZoom() - targetZoom) < 0.01;
    if (animate && sameZoom && rotation !== 0 && map.getContainer().classList.contains('is-rotated') && glideRotated(center, targetZoom)) return;
    if (animate) animate = claimAnimation(PAN_SECONDS + 0.3);
    if (!animate) map.setView(center, targetZoom, { animate: false });
    // Même zoom : simple glissement lent, synchronisé avec la rotation (flyTo saccade sur une carte tournée)
    else if (sameZoom) glideTo(center, PAN_SECONDS);
    else map.flyTo(center, targetZoom, { duration: PAN_SECONDS + 0.3 });
    return;
}

// Cadre un ensemble de points dans la zone libre
export function fitLatLngs(latlngs, { maxZoom = 20, animate = true } = {}) {
    const points = (latlngs || []).filter(Boolean);
    if (points.length === 0) return;
    const free = getFreeRect();
    const size = map.getSize();
    const bounds = L.latLngBounds(points);
    if (animate) animate = claimAnimation(PAN_SECONDS + 0.3);
    map.fitBounds(bounds, {
        paddingTopLeft: [free.left + 12, free.top + 12],
        paddingBottomRight: [size.x - (free.left + free.width) + 12, size.y - (free.top + free.height) + 12],
        maxZoom,
        animate
    });
}

/**
 * Nœud le plus proche d'un point touché, au niveau affiché, à moins de maxPx
 * pixels. `accept(data)` filtre les nœuds possibles. Le plan SVG ne décrit pas
 * la surface des salles : le nœud documenté du graphe sert de repère de toucher.
 */
export function nodeNear(latlng, floor, accept, maxPx = 44) {
    const touch = map.latLngToContainerPoint(latlng);
    let best = null;
    let bestDistance = maxPx;
    state.nodes.forEach(marker => {
        const data = marker.userData;
        if (String(data.floor) !== String(floor) || !accept(data)) return;
        const distance = touch.distanceTo(map.latLngToContainerPoint(marker.getLatLng()));
        if (distance <= bestDistance) {
            best = marker;
            bestDistance = distance;
        }
    });
    return best;
}

// ---- Zoom au pincement du trackpad (PC) ----
// Leaflet traite le pincement comme une molette ordinaire : deltas minuscules, zoom presque nul.
// On l'intercepte (molette + Ctrl) pour zoomer en continu autour du curseur. Safari de bureau
// n'envoie pas de molette mais des gestes (gesturestart/gesturechange), gérés plus bas.
// Seulement avec un pointeur précis : sur écran tactile, Leaflet garde le pincement à deux doigts.
(function enableTrackpadZoom() {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const container = map.getContainer();
    const bounds = () => [map.getMinZoom(), map.getMaxZoom()];
    const pointOf = event => {
        const rect = container.getBoundingClientRect();
        return L.point(event.clientX - rect.left, event.clientY - rect.top);
    };

    let pending = 0;
    let pendingPoint = null;
    let frame = 0;
    container.addEventListener('wheel', event => {
        if (!event.ctrlKey) return; // molette seule : réglage de Leaflet (wheelPxPerZoomLevel)
        event.preventDefault();
        event.stopPropagation();
        // deltaMode 1 = lignes : on revient en pixels pour garder la même sensibilité
        pending += event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
        pendingPoint = rotation === 0 ? pointOf(event) : map.getSize().divideBy(2);
        if (frame) return;
        // Un seul recalcul toutes les ~16 ms, même si le trackpad envoie plus d'événements
        frame = setTimeout(() => {
            frame = 0;
            const [min, max] = bounds();
            map.setZoomAround(pendingPoint, zoomFromWheel(map.getZoom(), pending, min, max), { animate: false });
            pending = 0;
        }, 16);
    }, { passive: false, capture: true });

    let gestureStart = null;
    const onMap = event => container.contains(event.target);
    document.addEventListener('gesturestart', event => {
        if (!onMap(event)) return;
        event.preventDefault();
        gestureStart = { zoom: map.getZoom() };
    });
    document.addEventListener('gesturechange', event => {
        if (!gestureStart || !onMap(event)) return;
        event.preventDefault();
        const [min, max] = bounds();
        const point = rotation === 0 && Number.isFinite(event.clientX) ? pointOf(event) : map.getSize().divideBy(2);
        map.setZoomAround(point, zoomFromGestureScale(gestureStart.zoom, event.scale, min, max), { animate: false });
    });
    document.addEventListener('gestureend', () => { gestureStart = null; });
})();
