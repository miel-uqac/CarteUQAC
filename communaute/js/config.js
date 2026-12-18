/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : config.js
 * RÔLE : Configuration spécifique et fusion partagée
 * ====================================================================
 * * DESCRIPTION :
 * Importe les constantes globales (SHARED_CONFIG) et les fusionne 
 * avec les options optimisées pour l'expérience mobile (Zoom très fin, 
 * désactivation des boutons natifs).
 * ====================================================================
 */

import { SHARED_CONFIG } from '../../shared/js/config.js';

// Fond de plan en couleur : les plans PH et PSS sont des dessins au trait ; scripts/colorier-plans.mjs
// en tire des copies où chaque pièce est remplie (plans/couleur/...), comme les plans du pavillon Principal
// (déjà colorés dans leur SVG). Les originaux ne sont pas modifiés et restent ceux de l'admin.
const COLORED_BUILDINGS = ['ph', 'pss'];
export function planUrl(plan) {
    return COLORED_BUILDINGS.includes(plan.building) ? plan.url.replace('../plans/', '../plans/couleur/') : plan.url;
}

export const CONFIG = {
    ...SHARED_CONFIG, // On injecte toutes les variables communes
    PLANS: SHARED_CONFIG.PLANS.map(plan => ({ ...plan, url: planUrl(plan) })),
    
    // Configuration de la carte (Spécifique Communauté - Mobile)
    MAP_OPTS: {
        zoomSnap: 0,
        zoomDelta: 1,            // boutons +/-, clavier, double-clic : un niveau entier par geste (0,25 était imperceptible)
        wheelPxPerZoomLevel: 20, // molette : environ 0,6 niveau par cran (60 donnait 0,2, trop faible avec zoomSnap 0)
        wheelDebounceTime: 30,
        maxZoom: 22,
        minZoom: 16,
        maxBoundsViscosity: 1.0,
        zoomControl: false // Désactivé pour un look mobile natif
    }
};