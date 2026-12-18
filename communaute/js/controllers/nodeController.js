/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : nodeController.js (Controllers)
 * RÔLE : Construction des nœuds du graphe en mémoire
 * ====================================================================
 * Chaque nœud de graph.json devient un L.marker JAMAIS ajouté à la carte :
 * il sert de conteneur de coordonnées (getLatLng) et de données (userData)
 * pour le routeur et la recherche. Les "pastilles blanches" ont disparu :
 * toucher une salle sur le plan passe par main.js (nœud le plus proche du
 * point touché) et seuls la sélection et le trajet sont dessinés (routeLayer.js).
 **/

import { state } from '../state.js';

export function renderNode(nodeData) {
    const marker = L.marker([nodeData.lat, nodeData.lng], { interactive: false, keyboard: false });
    marker.userData = nodeData;
    state.nodes.push(marker);
}
