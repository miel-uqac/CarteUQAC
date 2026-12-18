/**
 * ====================================================================
 * SCRIPT : extraire-empreintes.mjs
 * RÔLE : Extraire d'OpenStreetMap les contours des bâtiments qui ont un plan (aide au calibrage)
 * ====================================================================
 * Source : graph/sources/osm-campus.osm (© contributeurs OpenStreetMap, ODbL).
 * Écrit graph/sources/empreintes.json : { pp: {name, latlngs}, ph: {...}, pss: {...} }.
 * Ce fichier ne sert qu'à l'affichage de contrôle ?debug=1 (communaute/js/debug.js), il n'est pas déployé.
 * Usage : node scripts/extraire-empreintes.mjs
 **/

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const osm = readFileSync(join(root, 'graph', 'sources', 'osm-campus.osm'), 'utf8');

// Identifiants des bâtiments OSM (même source que scripts/extraire-exterieur.mjs)
const BUILDINGS = {
    pp: '213181721',   // Pavillon principal
    ph: '213181033',   // Pavillon Alphonse-Desjardins
    pss: '213211322'   // Pavillon de médecine et des sciences de la santé
};

const nodes = new Map();
for (const m of osm.matchAll(/<node id="(\d+)"[^>]*?lat="([\d.-]+)" lon="([\d.-]+)"/g)) nodes.set(m[1], [Number(m[2]), Number(m[3])]);

const out = {};
for (const [key, wayId] of Object.entries(BUILDINGS)) {
    const way = osm.match(new RegExp(`<way id="${wayId}"[^>]*>([\\s\\S]*?)</way>`));
    if (!way) throw new Error(`bâtiment OSM ${wayId} introuvable`);
    const latlngs = [...way[1].matchAll(/<nd ref="(\d+)"/g)].map(m => nodes.get(m[1])).filter(Boolean);
    const name = way[1].match(/k="name" v="([^"]*)"/)?.[1] || key;
    out[key] = { name, osmWay: wayId, latlngs };
    console.log(`${key} : ${name}, ${latlngs.length} sommets`);
}
writeFileSync(join(root, 'graph', 'sources', 'empreintes.json'), JSON.stringify(out));
