/**
 * ====================================================================
 * APPLICATION : OuQAC - Tests
 * FICHIER : extras.test.js
 * RÔLE : Durée estimée, lieux récents et position sur le campus
 * ====================================================================
 **/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    haversineMeters, pathLengthMeters, estimateSeconds, formatDuration,
    addRecent, filterRecents, isOnCampus, MAX_RECENTS, rankNearest, floorGap, buildReport,
    clampZoom, zoomFromWheel, zoomFromGestureScale
} from '../communaute/js/extras.js';

test('haversine : 0,001 degré de latitude vaut environ 111 m', () => {
    const d = haversineMeters({ lat: 48.42, lng: -71.05 }, { lat: 48.421, lng: -71.05 });
    assert.ok(d > 105 && d < 117);
});

test('longueur de marche : le vertical entre deux niveaux ne compte pas', () => {
    const points = [
        { lat: 48.42, lng: -71.05, floor: '2' },
        { lat: 48.421, lng: -71.05, floor: '2' },
        { lat: 48.421, lng: -71.05, floor: '3' },
        { lat: 48.422, lng: -71.05, floor: '3' }
    ];
    const total = pathLengthMeters(points);
    assert.ok(total > 205 && total < 235);
});

test('durée : le trajet sans escalier compte une marche plus lente et un ascenseur', () => {
    const normal = estimateSeconds({ distanceM: 120, transports: [] });
    const pmr = estimateSeconds({ distanceM: 120, transports: [], noStairs: true });
    assert.equal(normal, 100);
    assert.equal(pmr, 120);
    const withLift = estimateSeconds({ distanceM: 120, transports: [{ kind: 'elevator', levels: 2 }] });
    assert.equal(withLift, 100 + 40 + 20);
    const withStairs = estimateSeconds({ distanceM: 0, transports: [{ kind: 'stairs', levels: 1 }] });
    assert.equal(withStairs, 25);
});

test('durée affichée : minute supérieure, une minute minimum, heures au-delà de 60', () => {
    assert.equal(formatDuration(10), 'environ 1 min');
    assert.equal(formatDuration(61), 'environ 2 min');
    assert.equal(formatDuration(240), 'environ 4 min');
    assert.equal(formatDuration(3600), 'environ 1 h');
    assert.equal(formatDuration(3900), 'environ 1 h 5 min');
});

test('récents : plus récent en tête, sans doublon, borné', () => {
    let list = [];
    ['a', 'b', 'c'].forEach(id => { list = addRecent(list, id); });
    assert.deepEqual(list, ['c', 'b', 'a']);
    list = addRecent(list, 'a');
    assert.deepEqual(list, ['a', 'c', 'b']);
    for (let i = 0; i < 10; i++) list = addRecent(list, `x${i}`);
    assert.equal(list.length, MAX_RECENTS);
    assert.equal(list[0], 'x9');
    assert.deepEqual(addRecent(['a'], ''), ['a']);
});

test('récents : un lieu disparu du graphe est retiré', () => {
    assert.deepEqual(filterRecents(['a', 'b', 3, 'c'], id => id !== 'b'), ['a', 'c']);
    assert.deepEqual(filterRecents(null, () => true), []);
});

test('position : sur le campus dans un rayon de 1,2 km, sinon hors campus', () => {
    const campus = { lat: 48.4204, lng: -71.0526 };
    assert.equal(isOnCampus({ lat: 48.4210, lng: -71.0520 }, campus), true);
    assert.equal(isOnCampus({ lat: 48.5, lng: -71.0 }, campus), false);
    assert.equal(isOnCampus(null, campus), false);
});

test('plus proche : même niveau d\'abord, puis niveaux voisins, puis distance', () => {
    const ref = { lat: 48.42, lng: -71.05, floor: '2' };
    const list = [
        { id: 'far2', lat: 48.4210, lng: -71.05, floor: '2' },
        { id: 'near3', lat: 48.4201, lng: -71.05, floor: '3' },
        { id: 'near2', lat: 48.4205, lng: -71.05, floor: '2' },
        { id: 'near4', lat: 48.4200, lng: -71.05, floor: '4' }
    ];
    const ids = rankNearest(list, ref).map(r => r.data.id);
    assert.deepEqual(ids, ['near2', 'far2', 'near3', 'near4']);
});

test('plus proche : candidats sans coordonnées ignorés, liste vide sûre', () => {
    const ref = { lat: 48.42, lng: -71.05, floor: '1' };
    assert.deepEqual(rankNearest([{ id: 'x' }, null], ref), []);
    assert.deepEqual(rankNearest(null, ref), []);
    assert.equal(floorGap('R', '2'), 1);
});

test('signalement : contexte du trajet sans donnée personnelle', () => {
    const text = buildReport({ version: '1.1.0', origin: 'P2-2', destination: 'P4-4', stepIndex: 5, stepCount: 8, stepTitle: 'Continue tout droit', noStairs: true, floor: '4' });
    assert.match(text, /Départ : P2-2/);
    assert.match(text, /Destination : P4-4/);
    assert.match(text, /Option sans escalier : oui/);
    assert.match(text, /Étape : 6 sur 8 \(Continue tout droit\)/);
    assert.match(text, /Niveau affiché : 4/);
    const empty = buildReport({});
    assert.match(empty, /Problème signalé sur OùQAC/);
    assert.doesNotMatch(empty, /Départ :|Destination :|Étape :/, 'sans trajet : aucune ligne de trajet');
    assert.match(buildReport({ destination: 'P4-4' }), /Départ : non choisi/);
});

test('zoomFromWheel : pincer (deltaY négatif) zoome, écarter dézoome, borné', () => {
    assert.ok(zoomFromWheel(18, -10, 16, 22) > 18);
    assert.ok(zoomFromWheel(18, 10, 16, 22) < 18);
    assert.equal(zoomFromWheel(21.9, -100, 16, 22), 22);
    assert.equal(zoomFromWheel(16.1, 100, 16, 22), 16);
    assert.equal(zoomFromWheel(18, 0, 16, 22), 18);
});

test('zoomFromGestureScale : échelle 2 = un niveau de plus, échelle invalide = inchangé', () => {
    assert.equal(zoomFromGestureScale(18, 2, 16, 22), 19);
    assert.equal(zoomFromGestureScale(18, 0.5, 16, 22), 17);
    assert.equal(zoomFromGestureScale(18, 0, 16, 22), 18);
    assert.equal(clampZoom(30, 16, 22), 22);
});
