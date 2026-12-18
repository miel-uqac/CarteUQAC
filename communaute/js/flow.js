/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : flow.js
 * RÔLE : Règles de navigation de l'écran public (sans DOM ni Leaflet)
 * ====================================================================
 * * DESCRIPTION :
 * Regroupe les décisions qui ne dépendent pas de l'affichage, pour les tester
 * avec Node (tests/flow.test.js) :
 * - ce que fait un toucher sur une salle de la carte selon l'écran en cours ;
 * - où mène "Retour" depuis chaque écran ;
 * - le contenu de l'état "Je me suis perdu" (repère confirmé, jamais une
 *   position GPS) ;
 * - le choix d'un nouveau départ, qui garde la destination et les préférences.
 **/

// Écrans de la fiche basse
export const SCREENS = ['home', 'place', 'origin', 'preview', 'guide', 'lost', 'arrived'];

/**
 * Toucher sur une salle de la carte :
 * - exploration (home, place) : ouvre la fiche de la salle ;
 * - "D'où pars-tu ?" : choisit le départ, la destination reste ;
 * - aperçu, guidage, repère, arrivée : ignoré, un toucher accidentel ne doit pas remplacer le trajet.
 */
export function getMapTapAction(screen) {
    if (screen === 'home' || screen === 'place') return 'open-place';
    if (screen === 'origin') return 'choose-origin';
    return 'ignore';
}

/**
 * Écran atteint par "Retour".
 * originMode précise d'où l'on est venu dans "D'où pars-tu ?" :
 * 'new' (depuis la fiche), 'change' (depuis l'aperçu), 'stop' (choix d'un arrêt, depuis l'aperçu),
 * 'lost' (depuis "Je me suis perdu").
 */
export function getBackTarget(screen, originMode = 'new') {
    switch (screen) {
        case 'place': return 'home';
        case 'origin':
            if (originMode === 'change' || originMode === 'stop') return 'preview';
            if (originMode === 'lost') return 'lost';
            return 'place';
        case 'preview': return 'place';
        case 'lost': return 'guide';
        default: return null;
    }
}

/**
 * "Je me suis perdu" : sur quel repère recentrer et que conserver.
 * Rien n'est modifié ici : l'itinéraire, la destination, les préférences et la
 * progression restent tels quels tant qu'un nouveau départ n'est pas confirmé.
 * `confirmedNodeIndex` vient de progress.getConfirmedNodeIndex.
 */
export function describeLostState({ routeNodeIds, confirmedNodeIndex, stepIndex, destinationId, noStairs }) {
    const index = Math.min(Math.max(confirmedNodeIndex, 0), routeNodeIds.length - 1);
    return {
        landmarkNodeId: routeNodeIds[index],
        isStart: index === 0,
        keep: { routeNodeIds, stepIndex, destinationId, noStairs }
    };
}

/**
 * Choix d'un nouveau départ : seul le départ change. La destination et la
 * préférence sont reprises telles quelles, la progression repart à zéro.
 */
export function applyNewOrigin(session, originId) {
    return {
        ...session,
        originId,
        stepIndex: 0
    };
}

/**
 * Faut-il reprendre sans rien demander ? Oui après un simple rechargement ou un
 * verrouillage (même session du navigateur), non après une fermeture complète :
 * on propose alors de reprendre ou de terminer.
 */
export function shouldAutoResume({ hasSavedTrip, sameBrowserSession }) {
    return Boolean(hasSavedTrip && sameBrowserSession);
}

/**
 * Un lien direct (?depuis=...&vers=...) ouvert pendant un guidage de la même session : reprend-on le trajet en cours ?
 * Oui seulement si c'est le même trajet : même destination, et soit le lien n'impose pas de départ, soit c'est le même.
 * Un autre départ est un nouveau trajet : l'aperçu s'ouvre avec ce départ, sans instruction de l'ancien parcours.
 */
export function shouldResumeOverLink({ saved, sameTab, fromId = null, toId = null }) {
    if (!toId || !saved || !sameTab) return false;
    if (saved.screen !== 'guide' || !saved.originId) return false;
    if (saved.destinationId !== toId) return false;
    return !fromId || saved.originId === fromId;
}

/**
 * Écran à enregistrer pour la reprise après un rechargement.
 * - "Je me suis perdu" et la recherche d'un nouveau départ pendant le guidage
 *   (originMode 'lost') reprennent sur le guidage : le trajet en cours n'est
 *   remplacé qu'une fois le nouveau départ choisi ;
 * - la recherche d'un autre départ depuis l'aperçu reprend sur l'aperçu.
 * - `tripAtRisk` : un nouveau départ vient d'être choisi mais le guidage
 *   précédent n'est pas encore abandonné (aperçu du nouveau trajet).
 */
export function getPersistedScreen(screen, originMode = 'new', tripAtRisk = false) {
    if (screen === 'lost') return 'guide';
    if (screen === 'origin') {
        if (originMode === 'lost') return 'guide';
        if (originMode === 'change' || originMode === 'stop') return 'preview';
        return 'place';
    }
    if (screen === 'preview' && tripAtRisk) return 'guide';
    return screen;
}

/**
 * "Retour" (bouton de la fiche ou du navigateur) : action selon l'écran.
 * 'leave' : rien à défaire, le navigateur quitte la page (accueil) ;
 * 'stay' : guidage ou arrivée, on reste sur place pour ne pas perdre le trajet ;
 * 'resume-previous' : aperçu d'un nouveau départ pendant le guidage, on reprend le trajet précédent.
 */
export function getPopAction(screen, originMode = 'new', hasPreviousTrip = false) {
    if (screen === 'home') return { type: 'leave' };
    if (hasPreviousTrip && (screen === 'preview' || screen === 'origin')) return { type: 'resume-previous' };
    const target = getBackTarget(screen, originMode);
    return target ? { type: 'go', target } : { type: 'stay' };
}
