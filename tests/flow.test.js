/**
 * ====================================================================
 * APPLICATION : OùQAC - Tests
 * FICHIER : flow.test.js
 * RÔLE : Toucher sur la carte, Retour, "Je me suis perdu"
 * ====================================================================
 * LANCEMENT : node --test tests/flow.test.js
 **/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    getMapTapAction, getBackTarget, describeLostState, applyNewOrigin, shouldAutoResume,
    getPersistedScreen, getPopAction, shouldResumeOverLink
} from '../communaute/js/flow.js';

test('toucher une salle : fiche en exploration, départ à l\'étape d\'origine, ignoré en guidage', () => {
    assert.equal(getMapTapAction('home'), 'open-place');
    assert.equal(getMapTapAction('place'), 'open-place');
    assert.equal(getMapTapAction('origin'), 'choose-origin');
    ['preview', 'guide', 'lost', 'arrived'].forEach(s => assert.equal(getMapTapAction(s), 'ignore'));
});

test('choisir le départ sur la carte ne remplace pas la destination', () => {
    const session = { originId: null, destinationId: 'V2-1450', noStairs: true, stepIndex: 3 };
    const next = applyNewOrigin(session, 'P2-1');
    assert.equal(next.originId, 'P2-1');
    assert.equal(next.destinationId, 'V2-1450');
    assert.equal(next.noStairs, true);
    assert.equal(next.stepIndex, 0);
});

test('Retour : aperçu vers fiche, changement de départ vers aperçu, perdu vers guidage', () => {
    assert.equal(getBackTarget('preview'), 'place');
    assert.equal(getBackTarget('origin', 'change'), 'preview');
    assert.equal(getBackTarget('origin', 'stop'), 'preview');
    assert.equal(getBackTarget('origin', 'new'), 'place');
    assert.equal(getBackTarget('origin', 'lost'), 'lost');
    assert.equal(getBackTarget('lost'), 'guide');
    assert.equal(getBackTarget('place'), 'home');
});

test('"Je me suis perdu" garde le trajet et pointe le dernier repère confirmé', () => {
    const state = describeLostState({
        routeNodeIds: ['a', 'b', 'c', 'd'], confirmedNodeIndex: 2, stepIndex: 4, destinationId: 'd', noStairs: true
    });
    assert.equal(state.landmarkNodeId, 'c');
    assert.equal(state.isStart, false);
    assert.deepEqual(state.keep, { routeNodeIds: ['a', 'b', 'c', 'd'], stepIndex: 4, destinationId: 'd', noStairs: true });
    const start = describeLostState({ routeNodeIds: ['a', 'b'], confirmedNodeIndex: 0, stepIndex: 0, destinationId: 'b', noStairs: false });
    assert.equal(start.isStart, true);
    assert.equal(start.landmarkNodeId, 'a');
});

test('reprise automatique seulement dans la même session du navigateur', () => {
    assert.equal(shouldAutoResume({ hasSavedTrip: true, sameBrowserSession: true }), true);
    assert.equal(shouldAutoResume({ hasSavedTrip: true, sameBrowserSession: false }), false);
    assert.equal(shouldAutoResume({ hasSavedTrip: false, sameBrowserSession: true }), false);
});

test('recherche d\'un nouveau départ pendant le guidage : le rechargement reprend sur le guidage', () => {
    assert.equal(getPersistedScreen('origin', 'lost'), 'guide');
    assert.equal(getPersistedScreen('lost', 'new'), 'guide');
    assert.equal(getPersistedScreen('preview', 'change', true), 'guide');
    assert.equal(getPersistedScreen('origin', 'change'), 'preview');
    assert.equal(getPersistedScreen('origin', 'stop'), 'preview');
    assert.equal(getPersistedScreen('preview', 'new', false), 'preview');
});

test('Retour : accueil quitte, guidage reste, aperçu d\'un nouveau départ reprend le trajet précédent', () => {
    assert.deepEqual(getPopAction('home'), { type: 'leave' });
    assert.deepEqual(getPopAction('guide'), { type: 'stay' });
    assert.deepEqual(getPopAction('arrived'), { type: 'stay' });
    assert.deepEqual(getPopAction('preview', 'change', true), { type: 'resume-previous' });
    assert.deepEqual(getPopAction('origin', 'lost', true), { type: 'resume-previous' });
    assert.deepEqual(getPopAction('preview', 'new', false), { type: 'go', target: 'place' });
    assert.deepEqual(getPopAction('origin', 'lost', false), { type: 'go', target: 'lost' });
    assert.deepEqual(getPopAction('place'), { type: 'go', target: 'home' });
});

test('lien direct pendant un guidage : reprise seulement pour le même trajet', () => {
    const saved = { screen: 'guide', originId: 'A', destinationId: 'Z', stepIndex: 5 };
    const base = { saved, sameTab: true, toId: 'Z' };
    assert.equal(shouldResumeOverLink({ ...base, fromId: 'A' }), true, 'même départ et même destination');
    assert.equal(shouldResumeOverLink({ ...base, fromId: null }), true, 'lien sans départ : on reprend');
    assert.equal(shouldResumeOverLink({ ...base, fromId: 'B' }), false, 'autre départ : nouveau trajet, pas de reprise');
    assert.equal(shouldResumeOverLink({ ...base, toId: 'Y', fromId: 'A' }), false, 'autre destination');
    assert.equal(shouldResumeOverLink({ ...base, sameTab: false, fromId: 'A' }), false, 'autre session du navigateur');
    assert.equal(shouldResumeOverLink({ ...base, saved: { ...saved, screen: 'preview' }, fromId: 'A' }), false, 'pas en guidage');
    assert.equal(shouldResumeOverLink({ saved: null, sameTab: true, toId: 'Z' }), false, 'rien de sauvegardé');
});
