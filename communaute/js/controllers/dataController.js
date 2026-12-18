/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : dataController.js (Controllers)
 * RÔLE : Gestionnaire de chargement des données du graphe (Fetch JSON)
 * ====================================================================
 * * DESCRIPTION :
 * Ce fichier est responsable de l'initialisation des données de la carte 
 * au lancement de l'application publique. Il fait le pont entre le fichier 
 * de sauvegarde généré par le panel Admin (graph.json) et la mémoire de 
 * l'application mobile (state.js).
 * * FONCTIONS PRINCIPALES :
 * - loadGraphData() : Fonction asynchrone qui effectue une requête HTTP 
 * pour récupérer le fichier de configuration de l'université. Elle analyse 
 * (parse) le JSON, puis délègue la reconstruction visuelle des objets aux 
 * contrôleurs spécifiques (NodeCtrl et PathCtrl) avant d'appliquer le 
 * filtre d'affichage initial.
 * * FLUX DE DONNÉES / TRAVAIL :
 * 1. Déclenchement : Appelée automatiquement par main.js (DOMContentLoaded) 
 * au démarrage de la web-app.
 * 2. Récupération : Elle va lire le fichier physique `../graph/graph.json` 
 * hébergé sur le serveur.
 * 3. Instanciation : Elle boucle sur les tableaux de nœuds et de chemins, 
 * demandant aux contrôleurs de les recréer sur la carte Leaflet et de 
 * les injecter dans l'état global.
 * 4. Rendu : Une fois le graphe entièrement chargé en arrière-plan, elle 
 * rend la main à main.js : les nœuds ne sont jamais ajoutés à la carte,
 * seuls la sélection et le trajet y sont dessinés (routeLayer.js).
 **/

import * as NodeCtrl from './nodeController.js';
import * as PathCtrl from './pathController.js';
import * as UI from '../views/ui.js';
import { state } from '../state.js';

// Extérieur du campus et pavillons sans plan (graph/exterieur.json, généré depuis OpenStreetMap). Il complète le graphe
// de l'équipe sans le modifier : s'il manque ou est illisible, l'application garde le graphe intérieur seul.
async function loadOutdoorData() {
    try {
        const response = await fetch('../graph/exterieur.json', { cache: 'no-store' });
        if (!response.ok) return {};
        const data = await response.json();
        return Array.isArray(data.nodes) && Array.isArray(data.paths) ? data : {};
    } catch (error) {
        console.warn("Extérieur du campus indisponible (graph/exterieur.json) :", error);
        return {};
    }
}

export async function loadGraphData(onRetry) {
    // Indicateur de chargement tant que la recherche n'est pas prête
    UI.showLoadingIndicator();
    UI.hideDataError();
    // Nouvelle tentative : on repart de zéro pour ne jamais dupliquer les lieux ou les chemins
    state.nodes.length = 0;
    state.paths.length = 0;
    state.dataReady = false;

    try {
        // Chemin vers graph.json
        const response = await fetch('../graph/graph.json', { cache: 'no-store' });

        if (!response.ok) {
            throw new Error(`Erreur HTTP: ${response.status}`);
        }

        const data = await response.json();
        const outdoor = await loadOutdoorData();

        // On dessine tous les nœuds (graphe de l'équipe, puis extérieur du campus)
        [data, outdoor].forEach(part => (part.nodes || []).forEach(nodeData => NodeCtrl.renderNode(nodeData)));

        // Ensuite on dessine les chemins
        [data, outdoor].forEach(part => (part.paths || []).forEach(pathData => PathCtrl.renderPath(pathData)));

        state.dataReady = true;
        UI.hideLoadingIndicator();
        return true;

    } catch (error) {
        console.error("Impossible de charger le fichier graph.json :", error);
        state.dataReady = false;
        UI.hideLoadingIndicator();
        // Message + bouton « Réessayer » au lieu d'une carte vide
        UI.showDataError(
            "Impossible de charger les données du campus. Vérifiez votre connexion.",
            () => (onRetry ? onRetry() : loadGraphData())
        );
        return false;
    }
}