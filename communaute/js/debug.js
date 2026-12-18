/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : debug.js
 * RÔLE : Affichage de contrôle du calibrage des plans (?debug=1)
 * ====================================================================
 * Dessine par-dessus la carte, pour chaque bâtiment qui a un plan :
 *  - en rouge, son contour dans OpenStreetMap (graph/sources/empreintes.json, voir scripts/extraire-empreintes.mjs) ;
 *  - en bleu pointillé, le cadre de la page du plan, d'après le calibrage de shared/js/config.js.
 * Le tableau de la console donne la taille en mètres de chacun et le rapport entre les deux, pour repérer un plan
 * à une autre échelle que ses voisins. Chargé à la demande par main.js : jamais téléchargé en usage normal ni
 * précaché ; le fichier d'empreintes n'est pas déployé, donc l'affichage ne marche qu'en développement.
 **/

import { map } from './map.js';
import { CONFIG } from './config.js';
import { planPolygon } from '../../shared/js/buildings.js';

const M_PER_DEG = 111320;

// Longueur en mètres entre deux points [lat, lng]
function metres(a, b) {
    const dLat = (a[0] - b[0]) * M_PER_DEG;
    const dLng = (a[1] - b[1]) * M_PER_DEG * Math.cos(a[0] * Math.PI / 180);
    return Math.hypot(dLat, dLng);
}

// Surface d'un polygone en m2 (projection locale, formule des lacets)
function area(poly) {
    const lat0 = poly[0][0];
    const pts = poly.map(([la, ln]) => [(ln - poly[0][1]) * M_PER_DEG * Math.cos(lat0 * Math.PI / 180), (la - lat0) * M_PER_DEG]);
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        s += x1 * y2 - x2 * y1;
    }
    return Math.abs(s) / 2;
}

export async function showCalibration() {
    let footprints;
    try {
        footprints = await (await fetch('../graph/sources/empreintes.json')).json();
    } catch {
        console.warn('[debug] graph/sources/empreintes.json introuvable (npm run precache inutile ; lancer node scripts/extraire-empreintes.mjs)');
        return;
    }
    const rows = [];
    for (const [id, fp] of Object.entries(footprints)) {
        L.polygon(fp.latlngs, { color: '#e11d48', weight: 2, fill: false, interactive: false }).addTo(map);
        const plan = CONFIG.PLANS.find(p => p.building === id);
        if (!plan) continue;
        const poly = planPolygon(plan);
        L.polygon(poly, { color: '#2563eb', weight: 2, dashArray: '6 4', fill: false, interactive: false }).addTo(map);
        const osmArea = area(fp.latlngs);
        const planArea = area(poly);
        rows.push({
            bâtiment: fp.name,
            'plan (m)': `${Math.round(metres(poly[0], poly[1]))} x ${Math.round(metres(poly[0], poly[3]))}`,
            'plan (m2)': Math.round(planArea),
            'OSM (m2)': Math.round(osmArea),
            'plan / OSM': Number((planArea / osmArea).toFixed(2))
        });
    }
    console.table(rows);
}
