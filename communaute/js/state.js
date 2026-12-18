/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : state.js
 * RÔLE : Gestionnaire d'État central
 * ====================================================================
 **/

export const state = {
    // Données du graphe
    nodes: [],
    paths: [],
    dataReady: false,

    // Niveau affiché et pavillon courant (id de SHARED_CONFIG.BUILDINGS)
    currentFloor: '0',
    currentBuilding: 'pp',

    // Écran actif : home, place, origin, preview, guide, lost, arrived (voir flow.js)
    screen: 'home',
    // D'où l'on est arrivé dans "D'où pars-tu ?" : new, change, lost
    originMode: 'new',
    // Arrêt intermédiaire : endNode est alors l'arrêt, finalNode la destination finale
    finalNode: null,

    // Trajet en cours mis de côté pendant la recherche d'un nouveau départ ({ startNode, stepIndex, noStairs })
    previousTrip: null,

    // Lieu visé (fiche)
    targetNode: null,

    // Itinéraire préparé / actif
    startNode: null,
    endNode: null,
    activeRouteNodes: [], // ids
    activeRoutePaths: [], // polylines

    // Résultat du routeController (nodes/paths bruts)
    activeRoute: null,

    // Étapes groupées pour le guidage et l'aperçu
    groupedSteps: [],
    stepIndex: 0,

    // Recherche de l'accueil, mémorisée pour que Retour la retrouve telle quelle
    searchSnapshot: { query: '', scrollTop: 0 },

    // Préférences utilisateur
    routePrefPmr: false,            // lu par le routeController et par le pilote de tests (= noStairs)
    routePrefEnvironment: 'indoor',
    noStairs: false
};
