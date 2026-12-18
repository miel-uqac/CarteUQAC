/**
 * ====================================================================
 * APPLICATION : OùQAC - Partagé (Admin & Communauté)
 * FICHIER : places.js
 * RÔLE : Logique des lieux courants (filtrage, recherche, mots-clés)
 * ====================================================================
 * * DESCRIPTION :
 * Un nœud du graphe peut être marqué comme "lieu courant" grâce à trois
 * champs facultatifs : featured (affiché dans la liste), category
 * (identifiant de PLACE_CATEGORIES) et keywords (mots-clés de recherche).
 * Ce fichier regroupe toute la logique qui les exploite. Il ne dépend ni du
 * DOM ni de Leaflet : il travaille sur les objets nœuds bruts (format
 * graph.json / userData), ce qui le rend testable avec Node
 * (voir tests/places.test.js).
 * * FONCTIONS PRINCIPALES :
 * - normalizeText(text) : Minuscules, sans accents ni espaces superflus,
 * pour comparer "Bibliothèque" et "bibliotheque".
 * - getCommonPlaces(nodes) : Les nœuds marqués featured, triés par nom.
 * - matchesSearch(node, query) : La requête est-elle dans le nom ou un mot-clé ?
 * - isSearchable(node) : Le nœud peut-il être proposé par la recherche ?
 * (salles, toilettes, ascenseurs, escaliers, sorties et lieux courants ; pas les couloirs)
 * - parseKeywords(text) & formatKeywords(keywords) : Conversion entre le champ
 * texte de l'admin ("manger, café") et le tableau stocké dans graph.json.
 * - getPlaceFields(data) : Ne garde que les champs de lieu utiles, pour que
 * l'export de l'admin n'alourdisse pas graph.json.
 * * FLUX DE DONNÉES / TRAVAIL :
 * 1. Admin : le formulaire "Édition Nœud" utilise parseKeywords/formatKeywords,
 * et l'export utilise getPlaceFields.
 * 2. Communauté : au chargement du graphe, main.js appelle getCommonPlaces pour
 * construire la liste, puis matchesSearch à chaque frappe dans la recherche.
 * * RÉFÉRENCE : docs/lieux-courants.md
 **/

// Lettres qui ne se décomposent pas en « lettre + accent » : on les ramène à leur équivalent usuel
const LETTER_FOLDS = { 'ß': 'ss', 'œ': 'oe', 'æ': 'ae', 'ø': 'o', 'ł': 'l', 'đ': 'd', 'ı': 'i' };

// Texte comparable : peu importe la casse (y compris MAJUSCULES du clavier iPhone), les accents, les formes
// larges ou typographiques (ｐ, ﬁ, ², tirets longs, apostrophes courbes), les espaces insécables ou invisibles.
export function normalizeText(text) {
    if (typeof text !== 'string') return '';
    return text
        .normalize('NFKD')                         // « é » devient « e » + accent ; « ｐ », « ﬁ », « ² » reprennent leur forme usuelle
        .replace(/[̀-ͯ]/g, '')          // on retire les accents combinants
        .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, '') // espaces de largeur nulle, trait d'union conditionnel
        .toLowerCase()
        .replace(/[ßœæøłđı]/g, letter => LETTER_FOLDS[letter])
        .replace(/[‐-―−﹘﹣－]/g, '-')    // tous les tirets (insécable, demi-cadratin, moins...) valent « - »
        .replace(/[‘’‚‛′`´ʼ]/g, "'")                // apostrophes courbes et accents graves
        .trim()
        .replace(/\s+/g, ' ');                     // \s couvre aussi l'espace insécable
}

// Lieux courants : nœuds featured avec un nom, triés par ordre alphabétique français.
// filter() renvoie un nouveau tableau : le tableau reçu n'est pas modifié par le tri.
export function getCommonPlaces(nodes) {
    if (!Array.isArray(nodes)) return [];
    return nodes
        .filter(node => node && node.featured === true && typeof node.name === 'string' && node.name.trim() !== '')
        .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
}

// Variante compacte : lettres et chiffres seulement, en minuscules.
// "V2-1450", "v2 1450", "V2 - 1450" -> "v21450"
// Permet de retrouver un code de salle quelle que soit la façon dont il est tapé.
export function normalizeCode(text) {
    return normalizeText(text).replace(/[^a-z0-9]/g, '');
}

// Mots que l'on tape pour trouver un type de lieu, même si son nom ne les contient pas
// ("toilettes" pour un nœud wc, "élévateur" pour un ascenseur, "porte" pour une sortie).
const TYPE_KEYWORDS = {
    wc: ['toilettes', 'wc'],
    ascenseur: ['ascenseur', 'élévateur'],
    escalier: ['escalier', 'escaliers', 'marches']
};
const GROUP_KEYWORDS = {
    entrees: ['sortie', 'entrée', 'porte', 'dehors'],
    passerelles: ['passerelle']
};

// Mots-clés d'un nœud : ceux saisis dans l'admin, plus ceux implicites de son type de lieu
export function searchKeywords(node) {
    if (!node) return [];
    const own = Array.isArray(node.keywords) ? node.keywords : [];
    const group = landmarkGroup(node);
    return [...own, ...(TYPE_KEYWORDS[node.type] || []), ...((group && GROUP_KEYWORDS[group]) || [])];
}

// Vrai si la requête apparaît dans le nom ou dans un des mots-clés du nœud.
// Deux passes : texte normalisé (accents, espaces) et code compact (sans espaces
// ni tirets), pour que "v2 1450", "V2-1450" et "v21450" retrouvent tous "V2-1450".
export function matchesSearch(node, query) {
    const q = normalizeText(query);
    if (q === '' || !node) return false;
    if (normalizeText(node.name).includes(q)) return true;

    const qCode = normalizeCode(query);
    if (qCode !== '' && normalizeCode(node.name).includes(qCode)) return true;

    return searchKeywords(node).some(keyword => {
        const nk = normalizeText(keyword);
        if (nk.includes(q)) return true;
        return qCode !== '' && normalizeCode(keyword).includes(qCode);
    });
}

// Distance d'édition (insertion, suppression, substitution, et inversion de deux lettres voisines,
// la faute de frappe la plus courante : "cafeteira"). Petites chaînes seulement.
export function editDistance(a, b) {
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            row[j] = Math.min(rows[i - 1][j] + 1, row[j - 1] + 1, rows[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                row[j] = Math.min(row[j], rows[i - 2][j - 2] + 1);
            }
        }
        rows.push(row);
    }
    return rows[a.length][b.length];
}

// Erreurs tolérées selon la longueur du mot tapé : aucune sous 4 lettres (trop de faux
// positifs), une jusqu'à 7 lettres, deux au-delà.
function allowedTypos(length) {
    if (length < 4) return 0;
    return length <= 7 ? 1 : 2;
}

// Un mot tapé ressemble-t-il à un mot du lieu ? Les mots contenant un chiffre doivent être
// exacts (V2-1450 et V2-1451 sont deux salles différentes). Sinon on compare au mot entier
// et à son début (pour qu'une saisie en cours, "cafete", reste tolérante).
function wordsClose(typed, word) {
    if (/\d/.test(typed) || /\d/.test(word)) return word.startsWith(typed);
    const max = allowedTypos(typed.length);
    if (max === 0) return word.startsWith(typed);
    if (editDistance(typed, word) <= max) return true;
    return editDistance(typed, word.slice(0, typed.length)) <= max;
}

// Recherche tolérante aux fautes : chaque mot tapé doit ressembler à un mot du nom ou d'un mot-clé.
export function matchesFuzzy(node, query) {
    const typed = normalizeText(query).split(/[^a-z0-9]+/).filter(Boolean);
    if (typed.length === 0 || !node) return false;
    const words = [node.name, ...searchKeywords(node)]
        .flatMap(text => normalizeText(text).split(/[^a-z0-9]+/))
        .filter(Boolean);
    return typed.every(t => words.some(w => wordsClose(t, w)));
}

// Résultats d'une recherche : d'abord les correspondances exactes ; la tolérance aux fautes ne
// sert que si rien n'a été trouvé (sinon elle noierait de bons résultats sous du bruit).
export function searchPlaces(nodes, query, accept = () => true, limit = 50) {
    const pool = (Array.isArray(nodes) ? nodes : []).filter(node => node && accept(node));
    const exact = pool.filter(node => matchesSearch(node, query));
    if (exact.length > 0) return exact.slice(0, limit);
    return pool.filter(node => matchesFuzzy(node, query)).slice(0, limit);
}

// Types de nœuds que l'on peut chercher comme destination
const SEARCHABLE_TYPES = ['salle', 'wc', 'ascenseur', 'escalier'];

// Vrai pour une destination possible : salle, toilettes, ascenseur, escalier, sortie ou passerelle
// nommée, ou tout nœud marqué lieu courant. Les couloirs ordinaires restent exclus.
export function isSearchable(node) {
    if (!node) return false;
    return SEARCHABLE_TYPES.includes(node.type) || node.featured === true || landmarkGroup(node) !== null;
}

// ==========================================
// FILTRES DE RECHERCHE PAR TYPE
// ==========================================
// Chaque lieu cherchable appartient à une famille : salle, service (lieu courant de l'admin :
// cafétéria, bibliothèque, secrétariat...), toilettes, ou accès (ascenseur, escalier, sortie,
// passerelle). Un lieu courant compte comme service même si c'est une salle.

export const SEARCH_FILTERS = [
    { id: 'tout', label: 'Tout' },
    { id: 'salles', label: 'Salles' },
    { id: 'services', label: 'Services' },
    { id: 'toilettes', label: 'Toilettes' },
    { id: 'acces', label: 'Accès' }
];

// Famille d'un lieu ('salles', 'services', 'toilettes', 'acces'), ou null s'il n'est pas cherchable
export function placeKind(node) {
    if (!isSearchable(node)) return null;
    if (node.featured === true) return 'services';
    if (node.type === 'wc') return 'toilettes';
    if (node.type === 'salle') return 'salles';
    return 'acces';
}

// Vrai si le lieu passe le filtre choisi ('tout' ou un filtre inconnu laisse tout passer)
export function matchesFilter(node, filterId) {
    if (!filterId || filterId === 'tout' || !SEARCH_FILTERS.some(f => f.id === filterId)) return isSearchable(node);
    return placeKind(node) === filterId;
}

// Tous les lieux d'une famille, sans texte tapé : triés par nom, numéros dans l'ordre (P1-900 avant P1-1000)
export function listByFilter(nodes, filterId, limit = 50) {
    return (Array.isArray(nodes) ? nodes : [])
        .filter(node => node && typeof node.name === 'string' && node.name.trim() !== '' && matchesFilter(node, filterId))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base', numeric: true }))
        .slice(0, limit);
}

// ==========================================
// REPÈRES DOCUMENTÉS (sorties, passerelles, ascenseurs)
// ==========================================
// Quand aucun nœud n'est marqué "lieu courant" dans l'admin, la recherche vide
// propose quand même des lieux réels du graphe : les points d'entrée et de
// passage nommés. Rien n'est inventé : tout vient des nœuds de graph.json.

const LANDMARK_GROUPS = [
    { id: 'entrees', label: 'Entrées et sorties', test: node => /(^|[^a-z])(sortie|rue|entree)([^a-z]|$)/.test(normalizeText(node.name)) },
    { id: 'passerelles', label: 'Passerelles', test: node => /(^|[^a-z])passerelle([^a-z]|$)/.test(normalizeText(node.name)) },
    { id: 'ascenseurs', label: 'Ascenseurs', test: node => node.type === 'ascenseur' }
];

// Identifiant du groupe de repères d'un nœud nommé ("entrees", "passerelles", "ascenseurs"), sinon null
export function landmarkGroup(node) {
    if (!node || typeof node.name !== 'string' || node.name.trim() === '') return null;
    const group = LANDMARK_GROUPS.find(candidate => candidate.test(node));
    return group ? group.id : null;
}

export function landmarkGroupLabel(groupId) {
    const group = LANDMARK_GROUPS.find(candidate => candidate.id === groupId);
    return group ? group.label : '';
}

// Vrai pour un repère documenté (sortie, passerelle, ascenseur) : cherchable comme destination ou départ
export function isLandmark(node) {
    return landmarkGroup(node) !== null;
}

// Lieux proposés à l'ouverture d'une recherche vide :
// les lieux courants de l'admin s'il y en a, sinon les repères documentés du graphe
export function getSuggestedPlaces(nodes) {
    const featured = getCommonPlaces(nodes);
    if (featured.length > 0) return { source: 'featured', places: featured };
    const order = LANDMARK_GROUPS.map(group => group.id);
    const landmarks = (Array.isArray(nodes) ? nodes : [])
        .filter(node => isLandmark(node))
        .sort((a, b) => {
            const diff = order.indexOf(landmarkGroup(a)) - order.indexOf(landmarkGroup(b));
            return diff !== 0 ? diff : a.name.localeCompare(b.name, 'fr', { sensitivity: 'base', numeric: true });
        });
    return { source: 'landmarks', places: landmarks };
}

// ==========================================
// LIBELLÉS PUBLICS
// ==========================================
// Les nœuds portent parfois des identifiants techniques (P2-C2, V1-Ext-Sortie-1) que rien
// n'affiche sur place. On n'affiche à l'étudiant que ce qui est reconnaissable : un numéro
// de salle, ou un type de lieu fiable (sortie, passerelle, ascenseur, escalier).

// Libellé public d'un nœud, ou '' si son nom n'est qu'un identifiant technique (couloir, carrefour)
export function publicLabel(node) {
    if (!node || typeof node.name !== 'string' || node.name.trim() === '') return '';
    if (node.type === 'salle' || node.type === 'wc' || node.featured === true) return node.name.trim();
    const group = landmarkGroup(node);
    const n = normalizeText(node.name);
    if (group === 'entrees') {
        if (/(^|[^a-z])rue([^a-z]|$)/.test(n)) return 'Accès depuis la rue';
        if (/(^|[^a-z])ext([^a-z]|$)/.test(n)) return 'Sortie extérieure';
        return /sortie/.test(n) ? 'Sortie' : 'Entrée';
    }
    if (group === 'passerelles') return 'Passerelle';
    if (node.type === 'ascenseur') return 'Ascenseur';
    if (node.type === 'escalier') return 'Escalier';
    return '';
}

// Forme utilisable dans une phrase : "l'ascenseur", "la salle P2-1"... '' si rien de reconnaissable
export function publicPhrase(node) {
    const label = publicLabel(node);
    if (label === '') return '';
    if (node.type === 'salle') return `la salle ${label}`;
    if (node.type === 'wc') return 'les toilettes';
    if (label === 'Ascenseur') return 'l\'ascenseur';
    if (label === 'Escalier') return 'l\'escalier';
    if (label === 'Sortie' || label === 'Sortie extérieure') return label === 'Sortie' ? 'la sortie' : 'la sortie extérieure';
    if (label === 'Entrée') return 'l\'entrée';
    if (label === 'Passerelle') return 'la passerelle';
    if (label === 'Accès depuis la rue') return 'l\'accès depuis la rue';
    return label;
}

// "manger, café ,, repas" -> ["manger", "café", "repas"]
export function parseKeywords(text) {
    if (typeof text !== 'string') return [];
    return text.split(',').map(keyword => keyword.trim()).filter(keyword => keyword !== '');
}

// ["manger", "café"] -> "manger, café"
export function formatKeywords(keywords) {
    return Array.isArray(keywords) ? keywords.join(', ') : '';
}

// Champs de lieu à écrire dans graph.json : seulement ceux qui ont une valeur utile
export function getPlaceFields(data) {
    const fields = {};
    if (!data) return fields;
    if (data.featured === true) fields.featured = true;
    if (typeof data.category === 'string' && data.category !== '') fields.category = data.category;
    if (Array.isArray(data.keywords) && data.keywords.length > 0) fields.keywords = [...data.keywords];
    return fields;
}
