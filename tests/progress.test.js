/**
 * ====================================================================
 * APPLICATION : OùQAC - Tests
 * FICHIER : progress.test.js
 * RÔLE : Progression du guidage sur les segments réels (étapes groupées)
 * ====================================================================
 * LANCEMENT : node --test tests/progress.test.js
 **/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupSteps } from '../communaute/js/stepGrouper.js';
import { getSegmentStates, getConfirmedNodeIndex, getActiveAnchorIndex } from '../communaute/js/progress.js';

// Itinéraire de 6 segments : départ, 2 avancées, virage, 1 avancée, escaliers (2 niveaux), arrivée
const floorNode = floor => ({ userData: { floor } });
const raw = [
    { text: 'Départ : A', node: floorNode('2'), pathIndex: 0 },
    { text: 'Avancer jusqu\'à B', node: floorNode('2'), pathIndex: 0 },
    { text: 'Avancer jusqu\'à C', node: floorNode('2'), pathIndex: 1 },
    { text: 'Tourner à gauche', node: floorNode('2'), pathIndex: 2 },
    { text: 'Avancer jusqu\'à D', node: floorNode('2'), pathIndex: 2 },
    { text: 'Prendre les escaliers jusqu\'au niveau 3', node: floorNode('2'), pathIndex: 3 },
    { text: 'Prendre les escaliers jusqu\'au niveau 4', node: floorNode('3'), pathIndex: 4 },
    { text: 'Arrivée : E', node: floorNode('4'), pathIndex: 5 }
];
const steps = groupSteps(raw, 6);

test('les escaliers consécutifs sont fusionnés et couvrent leurs segments réels', () => {
    const stairs = steps.filter(s => s.kind === 'stairs');
    assert.equal(stairs.length, 1);
    assert.equal(stairs[0].toFloor, '4');
    assert.equal(stairs[0].pathStart, 3);
    assert.equal(stairs[0].pathEnd, 6);
});

test('l\'arrivée est placée après le dernier segment', () => {
    const arrive = steps[steps.length - 1];
    assert.equal(arrive.kind, 'arrive');
    assert.equal(arrive.pathStart, 6);
});

test('aperçu : aucun segment confirmé', () => {
    assert.deepEqual(getSegmentStates(steps, null, 6), Array(6).fill('todo'));
});

test('étape 1 : rien de confirmé, le premier couloir est actif', () => {
    const states = getSegmentStates(steps, 1, 6);
    assert.equal(states[0], 'active');
    assert.ok(!states.includes('done'));
});

test('avancer d\'une étape confirme les segments précédents, reculer les annule', () => {
    const forward = getSegmentStates(steps, 3, 6);
    const back = getSegmentStates(steps, 1, 6);
    assert.ok(forward.filter(s => s === 'done').length > back.filter(s => s === 'done').length);
    assert.equal(getConfirmedNodeIndex(steps, 1), 0);
    assert.ok(getConfirmedNodeIndex(steps, 3) > 0);
});

test('à l\'arrivée tout est confirmé', () => {
    const states = getSegmentStates(steps, steps.length - 1, 6);
    assert.ok(states.every(s => s === 'done'));
});

test('le même indice d\'étape redonne le même état (rechargement)', () => {
    assert.deepEqual(getSegmentStates(steps, 2, 6), getSegmentStates(steps, 2, 6));
    assert.equal(getActiveAnchorIndex(steps, 2), getActiveAnchorIndex(steps, 2));
});
