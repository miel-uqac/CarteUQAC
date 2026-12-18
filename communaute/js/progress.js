/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : progress.js
 * RÔLE : Avancement du guidage sur les segments réels de l'itinéraire
 * ====================================================================
 * * DESCRIPTION :
 * Sans DOM ni Leaflet (testable avec Node, voir tests/progress.test.js).
 * Les consignes groupées (stepGrouper.js) portent chacune une plage de
 * segments [pathStart, pathEnd). La référence de la progression est l'étape
 * ACTIVE : tout ce qui précède son premier segment est "confirmé" (l'utilisateur
 * a validé les étapes d'avant), ses propres segments sont "actifs", le reste
 * est "restant". Reculer d'une étape fait donc reculer la progression visuelle,
 * et l'indice d'étape suffit à restaurer le même état après un rechargement.
 * * FONCTIONS PRINCIPALES :
 * - getSegmentStates(steps, stepIndex, pathCount) : état de chaque segment.
 * - getConfirmedNodeIndex(steps, stepIndex) : indice, dans route.nodes, du
 *   dernier repère confirmé (le départ tant que rien n'est validé).
 * - getActiveAnchorIndex(steps, stepIndex) : où se trouve l'étape active.
 **/

// Plage [début, fin) de segments de la consigne, vide pour un virage ou le départ
export function getStepRange(steps, stepIndex) {
    const step = steps[stepIndex];
    if (!step) return [0, 0];
    return [step.pathStart, step.pathEnd];
}

// Plage mise en évidence : celle de la consigne, ou à défaut celle de la
// prochaine consigne qui parcourt un tronçon (un virage annonce le couloir suivant)
function getHighlightRange(steps, stepIndex) {
    for (let i = stepIndex; i < steps.length; i++) {
        const [start, end] = getStepRange(steps, i);
        if (end > start) return [start, end];
    }
    return [0, 0];
}

/**
 * États des pathCount segments. stepIndex = null : aperçu, aucun segment validé.
 * Valeurs : 'done' (confirmé), 'active' (étape en cours), 'todo' (restant).
 */
export function getSegmentStates(steps, stepIndex, pathCount) {
    const states = new Array(pathCount).fill('todo');
    if (stepIndex === null || stepIndex === undefined || !steps[stepIndex]) return states;

    const boundary = steps[stepIndex].pathStart;
    const [activeStart, activeEnd] = getHighlightRange(steps, stepIndex);
    for (let i = 0; i < pathCount; i++) {
        if (i < boundary) states[i] = 'done';
        else if (i >= activeStart && i < activeEnd) states[i] = 'active';
    }
    return states;
}

// Dernier repère confirmé : fin de la dernière étape validée, donc début de l'étape active
export function getConfirmedNodeIndex(steps, stepIndex) {
    if (!steps[stepIndex] || stepIndex <= 0) return 0;
    return steps[stepIndex].pathStart;
}

// Où est l'étape active : le début de son tronçon, ou le repère confirmé à défaut
export function getActiveAnchorIndex(steps, stepIndex) {
    const [start] = getHighlightRange(steps, stepIndex);
    return steps[stepIndex] && steps[stepIndex].pathEnd > steps[stepIndex].pathStart
        ? steps[stepIndex].pathStart
        : Math.max(start, getConfirmedNodeIndex(steps, stepIndex));
}
