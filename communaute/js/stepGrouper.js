/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : stepGrouper.js
 * RÔLE : Transforme les étapes brutes du routeController en consignes groupées
 * ====================================================================
 * DESCRIPTION :
 * Le routeController génère une étape par nœud (ex. "Avancer jusqu'à P2-C1").
 * Pour le guidage, l'utilisateur veut UNE consigne forte à la fois : les
 * segments successifs d'un même couloir sont regroupés, et un changement
 * d'étage en ascenseur qui dessert plusieurs niveaux donne une seule
 * instruction "Prendre l'ascenseur jusqu'au niveau N".
 *
 * Chaque consigne produite contient :
 *  - kind : "start" | "walk" | "turn" | "stairs" | "elevator" | "door" | "arrive"
 *  - title : texte court pour la carte de guidage
 *  - detail : contexte (repère, segment, niveau)
 *  - fromFloor / toFloor : utile pour les changements d'étage
 *  - rawFromIndex / rawToIndex : plage d'étapes brutes couvertes
 *  - node : le nœud où placer le marqueur
 *  - pathIndex : index du premier chemin couvert
 *  - pathStart / pathEnd : segments RÉELS de l'itinéraire couverts, [pathStart, pathEnd).
 *    Le segment i relie route.nodes[i] à route.nodes[i + 1]. Un virage ou le
 *    départ couvrent 0 segment ; la consigne de marche suivante couvre le couloir.
 *    La progression (progress.js) s'appuie sur ces bornes.
 **/

import { publicLabel, publicPhrase } from '../../shared/js/places.js';

const RE_TURN_LEFT = /tourner à gauche/i;
const RE_TURN_RIGHT = /tourner à droite/i;
const RE_TURN_BACK = /demi-tour/i;
// Les deux patterns suivants ne doivent matcher que l'instruction GPS
// "Prendre l'ascenseur…" / "Prendre les escaliers…", pas un simple nom de
// nœud qui contient le mot ("Avancer jusqu'à P2-Ascenseur").
const RE_ELEVATOR = /^prendre l'ascenseur/i;
const RE_STAIRS = /^prendre les escaliers/i;
const RE_EXIT = /sortir du b/i;
const RE_ENTER = /entrer dans le b/i;
const RE_LANDMARK = /^avancer jusqu'à (.+)$/i;
const RE_START = /^départ/i;
const RE_ARRIVE = /^arrivée/i;
const RE_LEVEL = /niveau (-?\d+)/i;

function extractFloor(text, fallback) {
    const match = text.match(RE_LEVEL);
    if (match) return match[1];
    return fallback;
}

// Donnée d'un nœud (userData du marqueur ou objet brut)
function dataOf(node) {
    return node && node.userData ? node.userData : node || null;
}

function isRising(fromFloor, toFloor) {
    return Number(toFloor) > Number(fromFloor);
}

// Titre d'un changement de niveau : annonce toujours le niveau d'arrivée FINAL
function levelTitle(fromFloor, toFloor) {
    if (fromFloor === null || fromFloor === undefined || Number.isNaN(Number(fromFloor))) return `Va au niveau ${toFloor}`;
    return `${isRising(fromFloor, toFloor) ? 'Monte' : 'Descends'} au niveau ${toFloor}`;
}

/**
 * Chaque consigne publique : UNE phrase principale (title) et, au besoin, une seconde
 * ligne (detail) : repère reconnaissable, moyen de transport, précision. Les
 * identifiants techniques de couloirs ne sont jamais affichés.
 */
export function groupSteps(rawSteps, pathCount = null) {
    if (!Array.isArray(rawSteps) || rawSteps.length === 0) return [];

    const grouped = [];
    let walkBuffer = null; // regroupe les "avancer" successifs

    function flushWalk() {
        if (!walkBuffer) return;
        grouped.push(walkBuffer);
        walkBuffer = null;
    }

    function walkDetail(landmarkNode) {
        const phrase = publicPhrase(dataOf(landmarkNode));
        return phrase ? `Jusqu'à ${phrase}` : '';
    }

    for (let i = 0; i < rawSteps.length; i++) {
        const step = rawSteps[i];
        const text = step.text;
        const data = dataOf(step.node);

        if (RE_START.test(text)) {
            const phrase = publicLabel(data);
            grouped.push({
                kind: 'start',
                title: phrase ? `Pars de ${data.type === 'salle' || data.type === 'wc' ? phrase : publicPhrase(data)}` : 'Pars d\'ici',
                detail: '',
                node: step.node,
                pathIndex: step.pathIndex,
                rawFromIndex: i,
                rawToIndex: i
            });
            continue;
        }

        if (RE_ARRIVE.test(text)) {
            flushWalk();
            grouped.push({
                kind: 'arrive',
                title: 'Arrivée',
                detail: publicLabel(data),
                node: step.node,
                pathIndex: step.pathIndex,
                rawFromIndex: i,
                rawToIndex: i
            });
            continue;
        }

        const isLift = RE_ELEVATOR.test(text);
        if (isLift || RE_STAIRS.test(text)) {
            flushWalk();
            const kind = isLift ? 'elevator' : 'stairs';
            const fromFloor = data && data.floor !== undefined ? String(data.floor) : null;
            const toFloor = extractFloor(text, fromFloor);
            const means = isLift ? 'En ascenseur' : 'Par les escaliers';
            // Plusieurs niveaux d'affilée avec le même moyen : une seule consigne, niveau d'arrivée final
            const last = grouped[grouped.length - 1];
            if (last && last.kind === kind && last.toFloor !== null) {
                last.toFloor = toFloor;
                last.title = levelTitle(last.fromFloor, toFloor);
                last.rawToIndex = i;
                continue;
            }
            grouped.push({
                kind,
                title: levelTitle(fromFloor, toFloor),
                detail: means,
                fromFloor,
                toFloor,
                node: step.node,
                pathIndex: step.pathIndex,
                rawFromIndex: i,
                rawToIndex: i
            });
            continue;
        }

        if (RE_EXIT.test(text) || RE_ENTER.test(text)) {
            flushWalk();
            grouped.push({
                kind: 'door',
                title: RE_EXIT.test(text) ? 'Sors du bâtiment' : 'Entre dans le bâtiment',
                detail: '',
                node: step.node,
                pathIndex: step.pathIndex,
                rawFromIndex: i,
                rawToIndex: i
            });
            continue;
        }

        if (RE_TURN_LEFT.test(text) || RE_TURN_RIGHT.test(text) || RE_TURN_BACK.test(text)) {
            flushWalk();
            let title;
            if (RE_TURN_LEFT.test(text)) title = 'Tourne à gauche';
            else if (RE_TURN_RIGHT.test(text)) title = 'Tourne à droite';
            else title = 'Fais demi-tour';
            const phrase = publicPhrase(data);
            grouped.push({
                kind: 'turn',
                title,
                detail: phrase ? `Près de ${phrase}` : '',
                node: step.node,
                pathIndex: step.pathIndex,
                rawFromIndex: i,
                rawToIndex: i
            });
            continue;
        }

        // Continuer tout droit ou avancer : on accumule
        const landmark = text.match(RE_LANDMARK);

        if (!walkBuffer) {
            walkBuffer = {
                kind: 'walk',
                title: 'Continue tout droit',
                detail: landmark ? walkDetail(step.landmarkNode) : '',
                landmarkNode: landmark ? step.landmarkNode : null,
                node: step.node,
                pathIndex: step.pathIndex,
                rawFromIndex: i,
                rawToIndex: i
            };
        } else {
            walkBuffer.rawToIndex = i;
            if (landmark && step.landmarkNode) {
                walkBuffer.landmarkNode = step.landmarkNode;
                walkBuffer.detail = walkDetail(step.landmarkNode) || walkBuffer.detail;
            }
        }
    }

    flushWalk();
    assignPathRanges(grouped, rawSteps, pathCount);
    return grouped;
}

// Chaque consigne commence au premier segment de sa première étape brute et
// finit où commence la suivante. L'arrivée est placée après le dernier segment.
function assignPathRanges(grouped, rawSteps, pathCount) {
    const inferredCount = rawSteps.reduce((max, step) => Math.max(max, (step.pathIndex ?? 0) + 1), 0);
    const total = Number.isInteger(pathCount) ? pathCount : inferredCount;
    grouped.forEach(step => {
        step.pathStart = step.kind === 'arrive' ? total : Math.min(rawSteps[step.rawFromIndex].pathIndex ?? 0, total);
    });
    grouped.forEach((step, index) => {
        const next = grouped[index + 1];
        step.pathEnd = next ? Math.max(next.pathStart, step.pathStart) : Math.max(total, step.pathStart);
    });
}

/**
 * Icone FontAwesome à utiliser pour un type de consigne.
 */
export function iconForStep(step) {
    if (!step) return 'fa-person-walking';
    switch (step.kind) {
        case 'start': return 'fa-flag';
        case 'arrive': return 'fa-flag-checkered';
        case 'elevator': return 'fa-elevator';
        case 'stairs': return 'fa-stairs';
        case 'door': return 'fa-door-open';
        case 'turn':
            if (/gauche/i.test(step.title)) return 'fa-arrow-turn-up fa-flip-horizontal';
            if (/droite/i.test(step.title)) return 'fa-arrow-turn-up';
            return 'fa-rotate';
        case 'walk': return 'fa-arrow-up';
        default: return 'fa-person-walking';
    }
}
