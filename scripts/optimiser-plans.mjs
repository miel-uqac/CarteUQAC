/**
 * ====================================================================
 * APPLICATION : OùQAC - Outils
 * FICHIER : scripts/optimiser-plans.mjs
 * RÔLE : Allège les plans SVG servis au public (svgo), sans changer leur rendu
 * ====================================================================
 * Fichiers traités (sur place) :
 *  - plans/pp/*.svg        plans du pavillon Principal (utilisés tels quels)
 *  - plans/couleur/**.svg  plans en couleur de PH et PSS (générés par colorier-plans.mjs)
 * Les originaux de PH et PSS (plans/ph, plans/pss) ne sont PAS traités : colorier-plans.mjs
 * lit leur texte (styles en ligne, calques Inkscape) et ne fonctionnerait plus.
 *
 * Réglages : viewBox, largeur et hauteur conservés (le calage des plans en dépend),
 * coordonnées arrondies au centième d'unité (moins de 1 cm sur le terrain).
 * Un fichier déjà optimisé n'est pas réécrit s'il ne gagne rien.
 *
 * Usage : npm run plans:optimiser   (après npm run plans:couleur), puis npm run precache
 **/

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { optimize } from 'svgo';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FOLDERS = ['plans/pp', 'plans/couleur'];

// svgo 4 : preset-default garde le viewBox (removeViewBox n'en fait plus partie).
// Les plans sont affichés en <img> : aucun script ne lit leurs identifiants internes.
export const SVGO_CONFIG = {
    multipass: true,
    floatPrecision: 2,
    plugins: ['preset-default']
};

// Images base64 coupées par des retours à la ligne encodés (&#xA;) : le décodage base64 les ignore,
// mais leur nombre dépasse la limite d'entités du lecteur XML de svgo. On les retire avant.
export function joinBase64(svg) {
    return svg.replace(/(;base64,)([^"']*)/g, (match, prefix, data) => prefix + data.replace(/&#xA;|&#10;|\s+/g, ''));
}

function listSvg(folder) {
    return readdirSync(folder).flatMap(name => {
        const path = join(folder, name);
        if (statSync(path).isDirectory()) return listSvg(path);
        return name.endsWith('.svg') ? [path] : [];
    });
}

let before = 0;
let after = 0;
for (const folder of FOLDERS) {
    for (const file of listSvg(resolve(ROOT, folder))) {
        const source = readFileSync(file, 'utf8');
        let data = source;
        try {
            data = optimize(joinBase64(source), { ...SVGO_CONFIG, path: file }).data;
        } catch (error) {
            // Fichier que svgo ne sait pas lire (ex. trop d'entités XML) : laissé tel quel
            console.warn(`${relative(ROOT, file)} : ignoré (${error.reason || error.message})`);
        }
        const kept = data.length < source.length ? data : source;
        if (kept !== source) writeFileSync(file, kept);
        before += Buffer.byteLength(source);
        after += Buffer.byteLength(kept);
        console.log(`${relative(ROOT, file)} : ${Math.round(Buffer.byteLength(source) / 1024)} Ko -> ${Math.round(Buffer.byteLength(kept) / 1024)} Ko`);
    }
}
console.log(`Total : ${(before / 1048576).toFixed(1)} Mo -> ${(after / 1048576).toFixed(1)} Mo`);
