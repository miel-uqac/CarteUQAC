/**
 * ====================================================================
 * APPLICATION : OùQAC - Tests
 * FICHIER : places.test.js
 * RÔLE : Tests unitaires de la logique des lieux courants
 * ====================================================================
 * * DESCRIPTION :
 * Vérifie shared/js/places.js : normalisation du texte, liste des lieux
 * courants, recherche par nom et par mot-clé, conversion des mots-clés et
 * champs écrits à l'export.
 * * LANCEMENT (depuis la racine du dépôt, Node 18 ou plus) :
 *   node --test tests/places.test.js
 **/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    normalizeText, normalizeCode, getCommonPlaces, matchesSearch, isSearchable,
    parseKeywords, formatKeywords, getPlaceFields, editDistance, matchesFuzzy, searchPlaces
} from '../shared/js/places.js';

// Crée un nœud au format graph.json ; "extra" écrase les champs par défaut
function node(name, extra = {}) {
    return { id: `node_${name}`, name, type: 'salle', floor: '1', lat: 48.42, lng: -71.05, ...extra };
}

test('normalizeText retire accents, majuscules et espaces superflus', () => {
    assert.equal(normalizeText('  Bibliothèque  '), 'bibliotheque');
    assert.equal(normalizeText('Cafétéria   du  Pavillon'), 'cafeteria du pavillon');
    assert.equal(normalizeText(undefined), '');
});

test('getCommonPlaces garde les nœuds featured nommés, triés par nom', () => {
    const nodes = [
        node('Sécurité', { featured: true }),
        node('P1-4'),                                  // pas featured
        node('Bibliothèque', { featured: true }),
        node('   ', { featured: true }),                // sans nom
        node('Cafétéria', { featured: 'oui' }),         // featured mal formé
        node('cafétéria basse', { featured: true })
    ];
    assert.deepEqual(getCommonPlaces(nodes).map(n => n.name), ['Bibliothèque', 'cafétéria basse', 'Sécurité']);
});

test('getCommonPlaces ne modifie pas le tableau reçu et tolère une entrée invalide', () => {
    const nodes = [node('B', { featured: true }), node('A', { featured: true })];
    getCommonPlaces(nodes);
    assert.deepEqual(nodes.map(n => n.name), ['B', 'A']);
    assert.deepEqual(getCommonPlaces(null), []);
});

test('matchesSearch trouve par nom, sans tenir compte des accents ni de la casse', () => {
    const cafeteria = node('Cafétéria');
    assert.equal(matchesSearch(cafeteria, 'cafet'), true);
    assert.equal(matchesSearch(cafeteria, 'CAFÉ'), true);
    assert.equal(matchesSearch(cafeteria, 'biblio'), false);
});

test('matchesSearch trouve par mot-clé', () => {
    const cafeteria = node('Cafétéria', { keywords: ['manger', 'Repas'] });
    assert.equal(matchesSearch(cafeteria, 'repas'), true);
    assert.equal(matchesSearch(cafeteria, 'mang'), true);
    assert.equal(matchesSearch(node('Cafétéria'), 'repas'), false);
});

test('matchesSearch refuse une requête vide', () => {
    assert.equal(matchesSearch(node('Cafétéria'), '   '), false);
    assert.equal(matchesSearch(null, 'caf'), false);
});

test('normalizeCode ne garde que les lettres et chiffres', () => {
    assert.equal(normalizeCode('V2-1450'), 'v21450');
    assert.equal(normalizeCode('v2 1450'), 'v21450');
    assert.equal(normalizeCode('  V2 - 1450 '), 'v21450');
    assert.equal(normalizeCode(''), '');
});

test('matchesSearch retrouve un code de salle même sans tiret ni espace', () => {
    const v = node('V2-1450');
    assert.equal(matchesSearch(v, 'V2-1450'), true);
    assert.equal(matchesSearch(v, 'v2 1450'), true);
    assert.equal(matchesSearch(v, 'v21450'), true);
    assert.equal(matchesSearch(v, '1450'), true);
    assert.equal(matchesSearch(v, 'V3-1450'), false);
});

test('parseKeywords découpe sur les virgules et ignore les vides', () => {
    assert.deepEqual(parseKeywords('manger, café ,, repas '), ['manger', 'café', 'repas']);
    assert.deepEqual(parseKeywords(''), []);
    assert.deepEqual(parseKeywords(undefined), []);
});

test('formatKeywords est l\'inverse de parseKeywords', () => {
    assert.equal(formatKeywords(['manger', 'café']), 'manger, café');
    assert.equal(formatKeywords(undefined), '');
    assert.deepEqual(parseKeywords(formatKeywords(['a', 'b c'])), ['a', 'b c']);
});

test('getPlaceFields ne garde que les champs utiles', () => {
    assert.deepEqual(getPlaceFields({ featured: false, category: '', keywords: [] }), {});
    assert.deepEqual(getPlaceFields(undefined), {});
    assert.deepEqual(
        getPlaceFields({ featured: true, category: 'restauration', keywords: ['manger'], name: 'X' }),
        { featured: true, category: 'restauration', keywords: ['manger'] }
    );
});

test('getPlaceFields copie les mots-clés au lieu de partager le tableau', () => {
    const keywords = ['manger'];
    const fields = getPlaceFields({ keywords });
    keywords.push('café');
    assert.deepEqual(fields.keywords, ['manger']);
});

test('isSearchable accepte les salles, les toilettes et les lieux courants', () => {
    assert.equal(isSearchable(node('P1-4')), true);
    assert.equal(isSearchable(node('WC P1', { type: 'wc' })), true);
    assert.equal(isSearchable(node('Entrée Est', { type: 'couloir', featured: true })), true);
});

test('isSearchable accepte les ascenseurs, escaliers, sorties et passerelles (W4)', () => {
    assert.equal(isSearchable(node('P1-Ascenseur', { type: 'ascenseur' })), true);
    assert.equal(isSearchable(node('P1-Escalier-2', { type: 'escalier' })), true);
    assert.equal(isSearchable(node('P1-Sortie-1', { type: 'couloir' })), true);
    assert.equal(isSearchable(node('V1-Rue-1', { type: 'couloir' })), true);
    assert.equal(isSearchable(node('P2-Passerelle-PSS', { type: 'couloir' })), true);
});

test('isSearchable refuse les couloirs ordinaires', () => {
    assert.equal(isSearchable(node('P2-C1', { type: 'couloir' })), false);
    assert.equal(isSearchable(node('', { type: 'couloir' })), false);
    assert.equal(isSearchable(null), false);
});

test('la recherche trouve un type de lieu par son mot courant, même absent du nom (W4)', () => {
    const nodes = [
        node('P1-4000'),
        node('P1-WC-H', { type: 'wc' }),
        node('P1-Ascenseur', { type: 'ascenseur' }),
        node('P2-Escalier-1', { type: 'escalier', floor: '2' }),
        node('V1-Rue-1', { type: 'couloir' }),
        node('P2-C1', { type: 'couloir' })
    ];
    const names = query => searchPlaces(nodes, query, isSearchable).map(n => n.name);
    assert.deepEqual(names('toilettes'), ['P1-WC-H']);
    assert.deepEqual(names('élévateur'), ['P1-Ascenseur']);
    assert.deepEqual(names('escaliers'), ['P2-Escalier-1']);
    assert.deepEqual(names('marches'), ['P2-Escalier-1']);
    assert.deepEqual(names('sortie'), ['V1-Rue-1']);
    assert.deepEqual(names('porte'), ['V1-Rue-1']);
    // Un mot de type ne fait pas remonter de salle ni de couloir
    assert.deepEqual(names('ascenseur'), ['P1-Ascenseur']);
});

test('la recherche tolère une faute sur un mot de type (escalir, asenceur)', () => {
    const nodes = [node('P1-Ascenseur', { type: 'ascenseur' }), node('P1-Escalier-2', { type: 'escalier' })];
    assert.deepEqual(searchPlaces(nodes, 'asenceur', isSearchable).map(n => n.name), ['P1-Ascenseur']);
    assert.deepEqual(searchPlaces(nodes, 'escalir', isSearchable).map(n => n.name), ['P1-Escalier-2']);
});

import { SEARCH_FILTERS, placeKind, matchesFilter, listByFilter } from '../shared/js/places.js';

test('placeKind range chaque lieu cherchable dans une famille', () => {
    assert.equal(placeKind(node('P1-4000')), 'salles');
    assert.equal(placeKind(node('Cafétéria', { featured: true })), 'services');
    assert.equal(placeKind(node('Biblio', { type: 'salle', featured: true })), 'services');
    assert.equal(placeKind(node('P1-WC', { type: 'wc' })), 'toilettes');
    assert.equal(placeKind(node('P1-Ascenseur', { type: 'ascenseur' })), 'acces');
    assert.equal(placeKind(node('P1-Escalier-1', { type: 'escalier' })), 'acces');
    assert.equal(placeKind(node('P1-Sortie-1', { type: 'couloir' })), 'acces');
    assert.equal(placeKind(node('P2-C1', { type: 'couloir' })), null);
    assert.equal(placeKind(null), null);
});

test('matchesFilter : « tout » et un filtre inconnu acceptent tout lieu cherchable', () => {
    const salle = node('P1-4000');
    const couloir = node('P2-C1', { type: 'couloir' });
    assert.equal(matchesFilter(salle, 'tout'), true);
    assert.equal(matchesFilter(salle, 'nimporte'), true);
    assert.equal(matchesFilter(couloir, 'tout'), false);
    assert.equal(matchesFilter(salle, 'toilettes'), false);
    assert.ok(SEARCH_FILTERS.every(f => typeof f.label === 'string' && f.label !== ''));
});

test('la recherche filtrée ne garde que la famille choisie', () => {
    const nodes = [node('P1-4000'), node('P1-WC', { type: 'wc' }), node('P1-Ascenseur', { type: 'ascenseur' })];
    const found = searchPlaces(nodes, 'p1', n => matchesFilter(n, 'toilettes')).map(n => n.name);
    assert.deepEqual(found, ['P1-WC']);
});

test('listByFilter liste une famille sans texte tapé, numéros dans l\'ordre', () => {
    const nodes = [node('P1-1000'), node('P1-900'), node('P1-WC', { type: 'wc' }), node('', { type: 'salle' })];
    assert.deepEqual(listByFilter(nodes, 'salles').map(n => n.name), ['P1-900', 'P1-1000']);
    assert.deepEqual(listByFilter(nodes, 'toilettes').map(n => n.name), ['P1-WC']);
    assert.deepEqual(listByFilter(null, 'salles'), []);
});

test('taper « salle » ne fait pas remonter les toilettes', () => {
    const nodes = [node('P1-4000'), node('P1-WC', { type: 'wc' })];
    assert.equal(matchesSearch(nodes[1], 'salle'), false);
});

// ==========================================
// Lieux courants : repli sur les repères documentés
// ==========================================
import { getSuggestedPlaces, landmarkGroup } from '../shared/js/places.js';

test('getSuggestedPlaces utilise les lieux courants s\'il y en a', () => {
    const nodes = [node('Cafétéria', { featured: true }), node('Sortie rue Racine', { type: 'entree' })];
    const result = getSuggestedPlaces(nodes);
    assert.equal(result.source, 'featured');
    assert.deepEqual(result.places.map(n => n.name), ['Cafétéria']);
});

test('sans lieu courant, repli sur entrées, passerelles et ascenseurs nommés du graphe', () => {
    const nodes = [
        node('P2-1'),
        node('Passerelle PP-PH', { type: 'couloir' }),
        node('Sortie rue Racine', { type: 'couloir' }),
        node('P2-Ascenseur', { type: 'ascenseur' })
    ];
    const result = getSuggestedPlaces(nodes);
    assert.equal(result.source, 'landmarks');
    assert.deepEqual(result.places.map(n => landmarkGroup(n)), ['entrees', 'passerelles', 'ascenseurs']);
    assert.equal(getSuggestedPlaces([node('P2-1')]).places.length, 0);
});

test('editDistance compte les fautes de frappe', () => {
    assert.equal(editDistance('cafeteria', 'cafetaria'), 1);
    assert.equal(editDistance('abc', 'abc'), 0);
    assert.equal(editDistance('boulte', 'boulet'), 1, 'inversion = une faute');
    assert.equal(editDistance('', 'abc'), 3);
});

test('matchesFuzzy tolère une faute sur un mot, pas sur un code de salle', () => {
    const cafe = node('Cafétéria', { keywords: ['manger'] });
    assert.equal(matchesFuzzy(cafe, 'cafetaria'), true);
    assert.equal(matchesFuzzy(cafe, 'cafeteira'), true, 'inversion de deux lettres voisines : une seule faute');
    assert.equal(matchesFuzzy(cafe, 'cafeteqqq'), false);
    assert.equal(matchesFuzzy(cafe, 'mnager'), true);
    assert.equal(matchesFuzzy(cafe, 'cxf'), false, 'sous 4 lettres : aucune faute tolérée');
    assert.equal(matchesFuzzy(node('V2-1450'), 'v2-1451'), false);
    assert.equal(matchesFuzzy(node('Bibliothèque Paul-Émile Boulet'), 'bibliotheque boulte'), true);
});

test('searchPlaces préfère l\'exact et ne tolère les fautes que sans résultat', () => {
    const nodes = [node('Cafétéria'), node('Café étudiant'), node('Toilettes', { type: 'wc' })];
    assert.deepEqual(searchPlaces(nodes, 'cafe').map(n => n.name), ['Cafétéria', 'Café étudiant']);
    assert.deepEqual(searchPlaces(nodes, 'cafetaria').map(n => n.name), ['Cafétéria']);
    assert.deepEqual(searchPlaces(nodes, 'zzzz'), []);
    assert.deepEqual(searchPlaces(nodes, 'cafe', n => n.type === 'wc'), []);
    assert.equal(searchPlaces(nodes, 'cafe', () => true, 1).length, 1);
});

// ----- Recherche insensible à la casse, aux accents et à la typographie -----

test('searchPlaces : un code de salle se trouve quelle que soit la façon de le taper', () => {
    const nodes = [
        { id: '1', name: 'P3-3', type: 'salle' },
        { id: '2', name: 'V2-1450', type: 'salle' },
        { id: '3', name: 'L\'Escale', type: 'salle' }
    ];
    const variantes = [
        'p3-3', 'P3-3', 'p3 3', 'P 3 - 3', 'p33', 'P3_3', 'P3.3', '  p3-3  ',
        'P3‑3', 'P3–3', 'P3—3', 'P3−3',   // tirets insécable, demi-cadratin, cadratin, moins
        'P3 3',                                          // espace insécable
        'P​3-3',                                         // espace de largeur nulle
        'Ｐ３－３'                            // « Ｐ３－３ » en caractères pleine largeur
    ];
    for (const q of variantes) {
        assert.deepEqual(searchPlaces(nodes, q).map(n => n.id), ['1'], `requête ${JSON.stringify(q)}`);
    }
    for (const q of ['v2 1450', 'V2-1450', 'v21450', 'V2‑1450']) {
        assert.deepEqual(searchPlaces(nodes, q).map(n => n.id), ['2'], `requête ${JSON.stringify(q)}`);
    }
});

test('searchPlaces : accents, apostrophes courbes et majuscules ne changent rien', () => {
    const nodes = [{ id: '1', name: 'Cafétéria', type: 'salle' }, { id: '2', name: 'L\'Escale', type: 'salle' }];
    for (const q of ['cafeteria', 'CAFÉTÉRIA', 'Cafeteria', 'cafétéria']) {
        assert.deepEqual(searchPlaces(nodes, q).map(n => n.id), ['1'], q);
    }
    for (const q of ['l\'escale', 'L’ESCALE', 'l’Escale', 'lescale', 'l escale']) {
        assert.deepEqual(searchPlaces(nodes, q).map(n => n.id), ['2'], q);
    }
});

test('normalizeText : formes typographiques ramenées à leur équivalent usuel', () => {
    assert.equal(normalizeText('Straße'), 'strasse');
    assert.equal(normalizeText('Œuvre'), 'oeuvre');
    assert.equal(normalizeText('ﬁn'), 'fin');
    assert.equal(normalizeText('Ｐ３'), 'p3');
    assert.equal(normalizeText('a  b'), 'a b');
});

test('searchPlaces : une requête vide, des espaces ou des symboles seuls ne renvoient rien et ne plantent pas', () => {
    const nodes = [{ id: '1', name: 'P3-3', type: 'salle' }];
    for (const q of ['', '   ', '---', '%%', null, undefined, 42]) {
        assert.deepEqual(searchPlaces(nodes, q), [], String(q));
    }
});
