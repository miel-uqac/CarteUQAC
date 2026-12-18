/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Admin
 * FICHIER : main.js
 * RÔLE : Point d'entrée principal (Chef d'orchestre)
 * ====================================================================
 * * DESCRIPTION :
 * Ce fichier agit comme le routeur principal et le chef d'orchestre de 
 * l'interface Admin. Il connecte les interactions de l'utilisateur (clics, 
 * saisies) avec la logique métier des contrôleurs et l'affichage de la carte.
 * * FONCTIONS PRINCIPALES :
 * - changeMode(mode, btn) : Gère le basculement entre les modes interactifs 
 * (View, Node, Path). Elle s'assure de nettoyer l'interface (fermeture des 
 * panneaux, réinitialisation des formulaires) et de désélectionner les 
 * éléments visuels sur la carte pour éviter les conflits d'état.
 * - Gestionnaire de clic Leaflet : Écoute les clics directs sur la carte. 
 * En mode "Nœud", il ordonne la création d'un point ; dans les autres modes, 
 * il agit comme un bouton d'échappement (reset de la sélection).
 * - Initialisation (DOMContentLoaded) : Lie (bind) tous les éléments HTML 
 * (boutons, inputs, sélecteurs) à leurs actions respectives. Il configure 
 * notamment la sauvegarde automatique "à la volée" lors de la modification 
 * des formulaires, la navigation rapide entre les nœuds d'un chemin, et 
 * le chargement des données initiales.
 * * FLUX DE DONNÉES / TRAVAIL :
 * 1. Écoute : L'utilisateur interagit avec le DOM ou la carte Leaflet.
 * 2. Interception : main.js capte l'événement (ex: 'input' sur le nom d'un nœud).
 * 3. Délégation : Il appelle les modules spécialisés (ex: NodeCtrl.updateCurrentNode() 
 * ou setFloor()).
 * 4. Les contrôleurs appelés vont alors modifier le state.js et ordonner 
 * à ui.js de rafraîchir l'écran, bouclant ainsi le flux sans surcharger main.js.
 **/

import { map, setFloor, filterMapElements } from './map.js';
import { state, removeNodeFromState } from './state.js';
import * as NodeCtrl from './controllers/nodeController.js';
import * as PathCtrl from './controllers/pathController.js';
import * as IOCtrl from './controllers/ioController.js';
import * as ValidationCtrl from './controllers/validationController.js';
import * as UI from './views/ui.js';
import { CONFIG } from './config.js';

// ==========================================
// GESTION GLOBALE
// ==========================================

// Changement de mode
export function changeMode(mode, btn) {
    state.currentMode = mode;
    
    // Reset visuel global
    state.nodes.forEach(n => NodeCtrl.refreshNodeStyle(n, false));
    PathCtrl.clearHighlight();

    // Reset formulaires
    UI.clearNodeForm();
    UI.clearPathForm();
    PathCtrl.resetPathSelection();

    // UI Boutons
    document.querySelectorAll('.btn-mode').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');

    // UI Panneaux
    ['view', 'node', 'path'].forEach(m => {
        document.getElementById('panel-' + m).classList.add('hidden');
    });
    document.getElementById('panel-' + mode).classList.remove('hidden');
}

// Clic sur la carte (Logique principale)
map.on('click', function(e) {
    if (state.currentMode === 'node') {
        // Reset styles (Désélection visuelle des autres)
        state.nodes.forEach(n => NodeCtrl.refreshNodeStyle(n, false));
        
        // Création du nouveau nœud
        NodeCtrl.createNode(e.latlng.lat, e.latlng.lng);
    } else {
        // Mode View ou Path : clic dans le vide = reset
        UI.clearNodeForm();
        UI.clearPathForm();
        PathCtrl.resetPathSelection();
        PathCtrl.clearHighlight();
        state.nodes.forEach(n => NodeCtrl.refreshNodeStyle(n, false));
    }
});

// ==========================================
// BINDINGS (Attacher les événements HTML)
// ==========================================

document.addEventListener('DOMContentLoaded', async () => {
    // Menu des catégories de lieux courants (avant tout chargement de nœud)
    UI.fillCategoryOptions(CONFIG.PLACE_CATEGORIES);

    // Boutons modes
    const btns = document.querySelectorAll('.btn-mode');
    btns[0].onclick = () => changeMode('view', btns[0]);
    btns[1].onclick = () => changeMode('node', btns[1]);
    btns[2].onclick = () => changeMode('path', btns[2]);
    
    // Select Layer (Changement d'étage)
    document.getElementById('sel-layer').addEventListener('change', (e) => {
        const floor = e.target.value;
        setFloor(floor);
        filterMapElements(floor);
        
        // Reset visuel (pour éviter qu'un élément caché reste "blanc/sélectionné")
        state.nodes.forEach(n => NodeCtrl.refreshNodeStyle(n, false));
        PathCtrl.clearHighlight();
    });

    // Node Form
    document.getElementById('btn-del-node').onclick = NodeCtrl.deleteCurrentNode;
    // SAUVEGARDE AUTO : Quand on écrit le nom
    document.getElementById('node-name').addEventListener('input', () => {
        NodeCtrl.updateCurrentNode();
    });

    // SAUVEGARDE AUTO + VISUEL : Quand on change le type
    document.getElementById('node-type').addEventListener('change', () => {
        NodeCtrl.updateCurrentNode();
    });
    
    // Changement type noeud -> preview couleur
    document.getElementById('node-type').addEventListener('change', () => {
        if(state.selectedNode) NodeCtrl.refreshNodeStyle(state.selectedNode, true); // true = keep selected border
    });

    // SAUVEGARDE AUTO : Champs de lieu courant (case, catégorie, mots-clés)
    ['node-featured', 'node-category'].forEach(id => {
        document.getElementById(id).addEventListener('change', () => NodeCtrl.updateCurrentNode());
    });
    document.getElementById('node-keywords').addEventListener('input', () => {
        NodeCtrl.updateCurrentNode();
    });

    // SAUVEGARDE AUTO + VISUEL : Déplacement manuel via input coordonnée
    document.getElementById('node-coords').addEventListener('input', () => {
        NodeCtrl.updateNodePositionFromInput();
    });

    // Path Form
    document.getElementById('btn-del-path').onclick = PathCtrl.deleteCurrentPath;
    
    // SAUVEGARDE AUTO : Changement de type (Style + Données)
    document.getElementById('path-type').addEventListener('change', () => {
        PathCtrl.updateCurrentPath();
    });

    // SAUVEGARDE AUTO : Changement PMR (Style + Données)
    document.getElementById('path-pmr').addEventListener('change', () => {
        PathCtrl.updateCurrentPath();
    });

    // SAUVEGARDE AUTO : Distance manuelle (Données uniquement, pas de changement visuel)
    document.getElementById('path-dist-manual').addEventListener('input', () => {
        PathCtrl.updateCurrentPath();
    });

    // Navigation rapide : Clic sur l'input A ou B dans le panel chemin
    const navigateToNodeFromPath = (isNodeA) => {
        if (!state.selectedPath) return;
        
        // On récupère l'ID du nœud cible
        const targetId = isNodeA ? state.selectedPath.userData.startId : state.selectedPath.userData.endId;
        const targetNode = state.nodes.find(n => n.userData.id === targetId);
        
        if (targetNode) {
            const floor = targetNode.userData.floor;
            
            // Changement d'étage dans le select et sur la carte
            document.getElementById('sel-layer').value = floor;
            setFloor(floor);
            filterMapElements(floor);
            
            // Bascule en mode 'node'
            const btnNode = document.querySelectorAll('.btn-mode')[1];
            changeMode('node', btnNode);
            
            // Sélection du nœud ciblé
            NodeCtrl.selectNode(targetNode);
        }
    };

    document.getElementById('path-node-a').addEventListener('click', () => navigateToNodeFromPath(true));
    document.getElementById('path-node-b').addEventListener('click', () => navigateToNodeFromPath(false));

    // Search & Filter
    document.getElementById('search-room').addEventListener('input', () => {
        UI.updateRoomList();
    });
    document.getElementById('search-type').addEventListener('change', () => {
        UI.updateRoomList();
    });

    // Import / Export
    document.getElementById('btn-save').onclick = IOCtrl.exportGraph;
    document.getElementById('btn-import').onclick = () => document.getElementById('import-file').click();
    document.getElementById('import-file').onchange = IOCtrl.importGraph;
    // D4 : recharger à la demande le graphe du dépôt (donnée de référence)
    document.getElementById('btn-load-repo').onclick = async () => {
        try {
            const count = await IOCtrl.loadFromRepo();
            alert(`Graphe du dépôt chargé : ${count} noeuds.`);
        } catch (err) {
            console.error(err);
            alert("Impossible de charger graph.json depuis le dépôt.");
        }
    };

    // D5 : le sélecteur d'étages est généré dynamiquement depuis SHARED_CONFIG.PLANS
    UI.buildFloorSelector();

    // Validation du graphe
    document.getElementById('btn-validate-graph').onclick = ValidationCtrl.runValidation;
    document.getElementById('btn-close-validation').onclick = UI.hideValidationReport;

    // Initialisation
    // D4 : priorité au graphe du dépôt (graph.json), fallback sur le cache local
    try {
        await IOCtrl.loadFromRepo();
    } catch (err) {
        console.warn("Pas de graphe du dépôt, fallback localStorage :", err.message);
        const dataLoaded = IOCtrl.loadFromLocalStorage();
        // Si rien n'a été chargé on met à jour la liste vide
        if (!dataLoaded) {
            UI.updateRoomList();
        }
    }
});