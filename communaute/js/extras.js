/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : extras.js
 * RÔLE : Règles pures des petites aides (durée, lieux récents, position)
 * ====================================================================
 * Sans DOM ni Leaflet (testable avec Node, voir tests/extras.test.js).
 * - durée estimée : distance de marche à vitesse fixe + temps par changement de niveau ;
 * - lieux récents : liste courte, sans doublon, du plus récent au plus ancien ;
 * - position : distance au campus pour décider si le recentrage a un sens.
 * Rien n'est envoyé nulle part : la position ne quitte jamais l'appareil.
 **/

const EARTH_RADIUS_M = 6371000;
const WALK_SPEED = 1.2;      // m/s, marche tranquille en intérieur
const WALK_SPEED_PMR = 1.0;  // m/s, prudent pour le trajet sans escalier
const ELEVATOR_BASE_S = 40;  // attente + porte
const ELEVATOR_PER_LEVEL_S = 10;
const STAIRS_PER_LEVEL_S = 25;
export const CAMPUS_RADIUS_M = 1200;
export const MAX_RECENTS = 5;

const toRad = deg => (deg * Math.PI) / 180;

export function haversineMeters(a, b) {
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Longueur de marche d'une suite de points { lat, lng, floor }.
 * Deux points de niveaux différents (ascenseur, escalier) ne comptent pas : c'est du vertical.
 */
export function pathLengthMeters(points) {
    let total = 0;
    for (let i = 1; i < points.length; i++) {
        if (String(points[i].floor) !== String(points[i - 1].floor)) continue;
        total += haversineMeters(points[i - 1], points[i]);
    }
    return total;
}

/**
 * Secondes estimées. `transports` : [{ kind: 'elevator'|'stairs', levels }].
 */
export function estimateSeconds({ distanceM, transports = [], noStairs = false }) {
    const speed = noStairs ? WALK_SPEED_PMR : WALK_SPEED;
    let seconds = Math.max(0, distanceM) / speed;
    transports.forEach(t => {
        const levels = Math.max(1, Number(t.levels) || 1);
        seconds += t.kind === 'elevator' ? ELEVATOR_BASE_S + ELEVATOR_PER_LEVEL_S * levels : STAIRS_PER_LEVEL_S * levels;
    });
    return Math.round(seconds);
}

// "environ 4 min" : arrondi à la minute supérieure, 1 minute au minimum
export function formatDuration(seconds) {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    if (minutes >= 60) {
        const h = Math.floor(minutes / 60);
        const m = minutes % 60;
        return `environ ${h} h${m ? ` ${m} min` : ''}`;
    }
    return `environ ${minutes} min`;
}

// Ajoute un lieu en tête, sans doublon, borné à `max`
export function addRecent(list, id, max = MAX_RECENTS) {
    if (!id) return Array.isArray(list) ? list.slice(0, max) : [];
    const rest = (Array.isArray(list) ? list : []).filter(x => x !== id);
    return [id, ...rest].slice(0, max);
}

// Garde les identifiants encore présents dans le graphe (un lieu supprimé disparaît des récents)
export function filterRecents(list, existsFn) {
    return (Array.isArray(list) ? list : []).filter(id => typeof id === 'string' && existsFn(id)).slice(0, MAX_RECENTS);
}

// La position est-elle sur le campus ? Sinon un recentrage serait trompeur.
export function isOnCampus(position, campus, radiusM = CAMPUS_RADIUS_M) {
    if (!position || !campus) return false;
    return haversineMeters(position, campus) <= radiusM;
}

/**
 * Lieux les plus proches d'un repère, du plus pertinent au moins pertinent.
 * L'étage ne peut pas être lu sur l'appareil (le GPS ne donne pas l'étage) : la référence est
 * donc le niveau affiché sur la carte. On classe d'abord par écart de niveau, puis par distance.
 * `ref` : { lat, lng, floor }. Chaque candidat : { lat, lng, floor, ... }.
 */
export function floorGap(a, b) {
    if (String(a) === String(b)) return 0;
    const x = Number(a);
    const y = Number(b);
    return Number.isFinite(x) && Number.isFinite(y) ? Math.abs(x - y) : 1;
}

export function rankNearest(candidates, ref) {
    return (Array.isArray(candidates) ? candidates : [])
        .filter(c => c && Number.isFinite(c.lat) && Number.isFinite(c.lng))
        .map(data => ({
            data,
            gap: floorGap(data.floor, ref.floor),
            distance: haversineMeters(ref, data)
        }))
        .sort((a, b) => a.gap - b.gap || a.distance - b.distance);
}

/**
 * Message de signalement prêt à coller : contexte du trajet, jamais de donnée personnelle
 * (ni position, ni identifiant d'appareil).
 */
export function buildReport({ version, origin, destination, stepIndex, stepCount, stepTitle, noStairs, floor }) {
    // Sans départ ni destination (signalement depuis l'accueil), on ne parle pas d'un trajet
    const hasTrip = Boolean(origin || destination);
    const lines = [hasTrip ? 'Problème sur un trajet OùQAC' : 'Problème signalé sur OùQAC', `Version : ${version || 'inconnue'}`];
    if (hasTrip) {
        lines.push(`Départ : ${origin || 'non choisi'}`);
        lines.push(`Destination : ${destination || 'non choisie'}`);
        lines.push(`Option sans escalier : ${noStairs ? 'oui' : 'non'}`);
    }
    if (Number.isInteger(stepIndex) && stepCount) lines.push(`Étape : ${stepIndex + 1} sur ${stepCount}${stepTitle ? ` (${stepTitle})` : ''}`);
    if (floor !== undefined && floor !== null && floor !== '') lines.push(`Niveau affiché : ${floor}`);
    lines.push('', 'Ce qui ne marche pas :', '');
    return lines.join('\n');
}

// Zoom au pincement du trackpad (PC). Chrome et Firefox l'envoient comme une molette avec Ctrl
// (petits deltaY, plusieurs dizaines par seconde) : on les convertit en niveaux de zoom, en continu.
// Safari de bureau envoie plutôt un geste avec une échelle cumulée : zoom = départ + log2(échelle).
export const PINCH_LEVELS_PER_PX = 0.02;

export function clampZoom(zoom, min, max) {
    return Math.min(Math.max(zoom, min), max);
}

export function zoomFromWheel(zoom, deltaY, min, max, perPx = PINCH_LEVELS_PER_PX) {
    return clampZoom(zoom - deltaY * perPx, min, max);
}

export function zoomFromGestureScale(startZoom, scale, min, max) {
    if (!(scale > 0)) return clampZoom(startZoom, min, max);
    return clampZoom(startZoom + Math.log2(scale), min, max);
}
