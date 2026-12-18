/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : routeController.js (Controllers)
 * RÔLE : Moteur de recherche d'itinéraire (GPS) et Pathfinding (A*)
 * ====================================================================
 * * DESCRIPTION :
 * Ce fichier est le "cerveau" mathématique et logique de l'application. 
 * Il ne gère pas d'interface, mais s'occupe de calculer le trajet le plus 
 * court ou le plus adapté entre deux points, puis de traduire ce tracé 
 * vectoriel en instructions de navigation humaines (GPS).
 * * FONCTIONS PRINCIPALES :
 * - buildGraph() : Convertit les données brutes (state.nodes et state.paths) 
 * en une structure de graphe (liste d'adjacence). C'est ici que s'appliquent 
 * les filtres dynamiques : elle ignore les chemins inaccessibles si l'option 
 * PMR est cochée, et multiplie artificiellement le "coût" des chemins pour 
 * privilégier l'intérieur ou l'extérieur selon les préférences.
 * - calculateRoute(startNode, endNode) & heuristic(idA, idB) : Implémentation 
 * de l'algorithme de recherche A* (A-Star). Cherche le chemin optimal en 
 * combinant le coût réel (distance) et une estimation (distance à vol d'oiseau).
 * - generateItinerarySteps(route) : Le traducteur. Il parcourt les nœuds 
 * de l'itinéraire trouvé et utilise la trigonométrie (getBearing, Math.atan2) 
 * pour calculer les angles entre les points. Il en déduit s'il faut dire 
 * "Tourner à gauche", "Prendre l'ascenseur" ou "Sortir du bâtiment".
 * * FLUX DE DONNÉES / TRAVAIL :
 * 1. Déclenchement : L'utilisateur clique sur "C'est parti" dans `main.js`.
 * 2. Modélisation : Le contrôleur génère le graphe pondéré à l'instant T 
 * en fonction des options de mobilité choisies.
 * 3. Calcul : L'algorithme A* trouve la séquence optimale de nœuds et chemins.
 * 4. Traduction : La liste des points est envoyée au générateur d'étapes qui 
 * construit le tableau des instructions textuelles.
 * 5. Retour : Le tableau final est renvoyé à `main.js` pour lancer l'interface GPS.
 **/

import { state } from '../state.js';
import { map } from '../map.js';

// ==========================================
// GENERATIION DE L'ITINERAIRE
// ==========================================

// Coût réaliste d'un changement d'étage, exprimé en "mètres équivalents"
// (la distance brute rendait un escalier quasi gratuit).
// Hors mode PMR, l'escalier est PRIORITAIRE sur l'ascenseur : gravir un étage
// à pied est généralement plus rapide que d'attendre une cabine.
// En mode PMR, les escaliers sont de toute façon exclus du graphe (voir filtre PMR).
const FLOOR_CHANGE_COST = {
    ascenseurBase: 60,      // attente + trajet en cabine : pénalisé pour un usager valide
    escalierBase: 10,       // léger surcoût de fatigue pour un étage à pied
    escalierFactor: 1.5     // la distance du tronçon d'escalier compte un peu plus que la marche
};

// Index id -> nœud, construit une seule fois par recherche (évite les find() O(n) partout)
function buildNodeIndex() {
    const nodeById = new Map();
    state.nodes.forEach(node => nodeById.set(node.userData.id, node));
    return nodeById;
}

// Construit la liste d'adjacence
function buildGraph(nodeById = buildNodeIndex()) {
    const graph = new Map();

    // Initialise un tableau vide pour chaque nœud
    state.nodes.forEach(node => {
        graph.set(node.userData.id, []);
    });

    // Remplit les tableaux avec les connexions
    state.paths.forEach(path => {
        const u = path.userData.startNode;
        const v = path.userData.endNode;
        const nodeA = nodeById.get(u);
        const nodeB = nodeById.get(v);
        // Schéma v2 : distance est un nombre (mètres). Plus de fallback || 1 qui masquait les invalides.
        let cost = Number(path.userData.distance);
        if (!Number.isFinite(cost) || cost <= 0) return; // chemin invalide : ignoré, pas deviné

        // --- Filtre PMR ---
        // Si l'utilisateur a choisi PMR :
        // 1. on ignore les chemins non accessibles PMR ;
        // 2. on exclut automatiquement tout chemin touchant un nœud escalier
        //    (les 6 chemins isPmr=true actuels qui passent par des escaliers sont ainsi écartés,
        //    et les nœuds escalier deviennent inatteignables puisqu'aucun chemin ne les relie).
        // Les liens ascenseur sont conservés sur tous les étages : quand le floor 0 sera saisi,
        // la chaîne ascenseur permettra automatiquement de rejoindre le RDC en mode PMR.
        if (state.routePrefPmr) {
            if (path.userData.isPmr === false) return;
            if ((nodeA && nodeA.userData.type === 'escalier') || (nodeB && nodeB.userData.type === 'escalier')) return;
        }

        // --- Coût réaliste des changements d'étage ---
        // Hors PMR, l'escalier est favorisé (coût faible) et l'ascenseur pénalisé
        // par son temps d'attente ; en PMR les escaliers sont déjà exclus plus haut.
        if (nodeA && nodeB && String(nodeA.userData.floor) !== String(nodeB.userData.floor)) {
            const isElevator = nodeA.userData.type === 'ascenseur' || nodeB.userData.type === 'ascenseur';
            if (isElevator) {
                cost += FLOOR_CHANGE_COST.ascenseurBase;
            } else {
                cost = cost * FLOOR_CHANGE_COST.escalierFactor + FLOOR_CHANGE_COST.escalierBase;
            }
        }

        // --- Pénalité d'Environnement ---
        // On multiplie artificiellement le coût par 15 pour décourager A* de prendre ce chemin,
        // tout en le laissant disponible s'il n'y a absolument pas d'autre choix
        if (state.routePrefEnvironment === 'indoor' && path.userData.type === 'outdoor') {
            cost *= 15;
        } else if (state.routePrefEnvironment === 'outdoor' && path.userData.type === 'indoor') {
            cost *= 15;
        }

        if (graph.has(u)) graph.get(u).push({ target: v, path: path, cost: cost });
        if (graph.has(v)) graph.get(v).push({ target: u, path: path, cost: cost });
    });

    return graph;
}

// Calcul de l'heuristique entre un noeud A et B (via l'index id -> nœud)
function heuristic(idA, idB, nodeById) {
    const nodeA = nodeById.get(idA);
    const nodeB = nodeById.get(idB);
    if (!nodeA || !nodeB) return 0;

    // Fonction native de Leaflet pour calculer la distance
    return map.distance(nodeA.getLatLng(), nodeB.getLatLng());
}

// File de priorité (tas min) pour l'openSet de A* : O(log n) au lieu du scan linéaire O(n²)
class MinHeap {
    constructor() {
        this.items = []; // { id, priority }
    }
    get size() {
        return this.items.length;
    }
    push(id, priority) {
        const items = this.items;
        items.push({ id, priority });
        let i = items.length - 1;
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (items[parent].priority <= items[i].priority) break;
            [items[parent], items[i]] = [items[i], items[parent]];
            i = parent;
        }
    }
    pop() {
        const items = this.items;
        const top = items[0];
        const last = items.pop();
        if (items.length > 0) {
            items[0] = last;
            let i = 0;
            for (;;) {
                const left = 2 * i + 1;
                const right = left + 1;
                let smallest = i;
                if (left < items.length && items[left].priority < items[smallest].priority) smallest = left;
                if (right < items.length && items[right].priority < items[smallest].priority) smallest = right;
                if (smallest === i) break;
                [items[smallest], items[i]] = [items[i], items[smallest]];
                i = smallest;
            }
        }
        return top;
    }
}

// L'algorithme A*
export function calculateRoute(startNode, endNode) {
    if (!startNode || !endNode) return null;

    const nodeById = buildNodeIndex();
    const graph = buildGraph(nodeById);
    const startId = startNode.userData.id;
    const endId = endNode.userData.id;

    const openSet = new MinHeap(); // Nœuds à évaluer, triés par F croissant
    const closedSet = new Set();  // Nœuds déjà évalués
    const cameFrom = new Map(); // Pour reconstruire le chemin à la fin

    // Coût depuis le départ (G)
    const gScore = new Map();
    // Coût total estimé Départ -> Arrivée (F = G + Heuristique)
    const fScore = new Map();

    state.nodes.forEach(node => {
        gScore.set(node.userData.id, Infinity);
        fScore.set(node.userData.id, Infinity);
    });

    gScore.set(startId, 0);
    fScore.set(startId, heuristic(startId, endId, nodeById));
    openSet.push(startId, fScore.get(startId));

    while (openSet.size > 0) {
        // Nœud de l'openSet avec le F le plus bas
        const { id: currentId, priority } = openSet.pop();

        // Entrée périmée (un meilleur F a déjà été trouvé depuis) ou nœud déjà traité
        if (priority > fScore.get(currentId)) continue;
        if (closedSet.has(currentId)) continue;
        closedSet.add(currentId);

        // Si on est arrivé, on reconstruit le chemin
        if (currentId === endId) {
            return reconstructPath(cameFrom, currentId);
        }

        const neighbors = graph.get(currentId) || [];

        // On analyse les voisins
        for (const neighbor of neighbors) {
            const neighborId = neighbor.target;
            if (closedSet.has(neighborId)) continue;
            const tentativeGScore = gScore.get(currentId) + neighbor.cost;

            // Si c'est un meilleur chemin vers ce voisin
            if (tentativeGScore < gScore.get(neighborId)) {
                cameFrom.set(neighborId, { prevId: currentId, path: neighbor.path });
                gScore.set(neighborId, tentativeGScore);
                const newF = tentativeGScore + heuristic(neighborId, endId, nodeById);
                fScore.set(neighborId, newF);
                openSet.push(neighborId, newF);
            }
        }
    }

    return null; // Aucun chemin possible trouvé
}

// Remonte à l'envers depuis l'arrivée pour lister les étapes
function reconstructPath(cameFrom, currentId) {
    const pathNodes = [currentId];
    const pathEdges = [];

    while (cameFrom.has(currentId)) {
        const data = cameFrom.get(currentId);
        pathEdges.unshift(data.path); 
        currentId = data.prevId;
        pathNodes.unshift(currentId);
    }

    return { nodes: pathNodes, paths: pathEdges };
}

// ==========================================
// GÉNÉRATEUR D'ÉTAPES TEXTUELLES
// ==========================================
export function generateItinerarySteps(route) {
    const steps = [];
    const nodes = route.nodes.map(id => state.nodes.find(n => n.userData.id === id));
    const paths = route.paths;

    if (nodes.length < 2) return steps;

    // Fonction utilitaire pour calculer le cap vers le prochain point
    const getBearing = (p1, p2) => {
        const dLat = p2.lat - p1.lat;
        const dLng = p2.lng - p1.lng;
        
        // Calcul du cap en degrés
        const bearing = (Math.atan2(dLng, dLat) * 180) / Math.PI; 
        
        return -bearing; 
    };

    let currentEnvironment = paths[0].userData.type;

    // Étape de départ
    steps.push({
        text: `Départ de ${nodes[0].userData.name || 'votre position'}`,
        node: nodes[0],
        pathIndex: 0,
        angle: getBearing(nodes[0].getLatLng(), nodes[1].getLatLng())
    });

    for (let i = 0; i < nodes.length - 1; i++) {
        const current = nodes[i];
        const next = nodes[i + 1];
        const path = paths[i];
        const currentAngle = getBearing(current.getLatLng(), next.getLatLng());
        const stepsBefore = steps.length;

        // Changement d'étage
        if (current.userData.floor !== next.userData.floor) {
            const transport = (current.userData.type === 'ascenseur' || next.userData.type === 'ascenseur') ? "l'ascenseur" : "les escaliers";
            steps.push({
                text: `Prendre ${transport} jusqu'au niveau ${next.userData.floor}`,
                node: current,
                pathIndex: i,
                angle: currentAngle
            });
            continue; 
        }

        // Changement d'environnement
        if (path.userData.type !== currentEnvironment) {
            steps.push({
                text: path.userData.type === 'outdoor' ? `Sortir du bâtiment` : `Entrer dans le bâtiment`,
                node: current,
                pathIndex: i,
                angle: currentAngle
            });
            currentEnvironment = path.userData.type;
        }

        // Calcul direction (Virages)
        if (i > 0) {
            const prev = nodes[i - 1];
            if (prev.userData.floor === current.userData.floor) {
                const angle1 = Math.atan2(current.getLatLng().lat - prev.getLatLng().lat, current.getLatLng().lng - prev.getLatLng().lng) * 180 / Math.PI;
                const angle2 = Math.atan2(next.getLatLng().lat - current.getLatLng().lat, next.getLatLng().lng - current.getLatLng().lng) * 180 / Math.PI;
                
                let diff = angle2 - angle1;
                while (diff > 180) diff -= 360;
                while (diff < -180) diff += 360;

                let turnInstruction = null;
                if (diff >= 30 && diff <= 150) turnInstruction = "Tourner à gauche";
                else if (diff <= -30 && diff >= -150) turnInstruction = "Tourner à droite";
                else if (diff > 150 || diff < -150) turnInstruction = "Faire demi-tour";

                if (turnInstruction) {
                    const locationContext = current.userData.name ? ` près de ${current.userData.name}` : '';
                    steps.push({
                        text: `${turnInstruction}${locationContext}`,
                        node: current,
                        pathIndex: i,
                        angle: currentAngle
                    });
                }
            }
        }

        // Point de repère
        if (i + 1 !== nodes.length - 1 && next.userData.name && next.userData.type !== 'couloir') {
            const lastStep = steps.length > 0 ? steps[steps.length - 1].text : "";
            if (!lastStep.includes(`près de ${next.userData.name}`)) {
                steps.push({
                    text: `Avancer jusqu'à ${next.userData.name}`,
                    node: current,
                    landmarkNode: next,
                    pathIndex: i,
                    angle: currentAngle
                });
            }
        }

        // Étape de repli : chaque segment de l'itinéraire doit avoir au moins une étape,
        // sinon la progression (slice sur pathIndex) saute des points et la ligne orange
        // ne rejoint plus tous les nœuds.
        if (steps.length === stepsBefore) {
            steps.push({
                text: "Continuer tout droit",
                node: current,
                pathIndex: i,
                angle: currentAngle
            });
        }
    }

    // L'arrivée
    steps.push({
        text: `Arrivée à ${nodes[nodes.length - 1].userData.name || 'votre destination'}`,
        node: nodes[nodes.length - 1],
        pathIndex: paths.length - 1,
        angle: 0
    });

    return steps;
}