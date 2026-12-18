import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeViewport } from '../communaute/js/viewport.js';

// iPhone 390 x 844, clavier de 336 px : la fiche garde la hauteur de la fenêtre, le clavier se superpose
test('clavier ouvert : la hauteur reste celle de la fenêtre et la hauteur du clavier est publiée', () => {
    const r = computeViewport({ layoutHeight: 844, visualHeight: 508, offsetTop: 0, scale: 1 });
    assert.deepEqual(r, { height: 844, top: 0, keyboard: 336 });
});

test('clavier ouvert, page défilée par iOS : le décalage est conservé, le clavier compte sans lui', () => {
    const r = computeViewport({ layoutHeight: 844, visualHeight: 508, offsetTop: 40, scale: 1 });
    assert.deepEqual(r, { height: 844, top: 40, keyboard: 296 });
});

test('pas de clavier : la hauteur visible est reprise', () => {
    assert.deepEqual(computeViewport({ layoutHeight: 844, visualHeight: 844 }), { height: 844, top: 0, keyboard: 0 });
});

test('barre d\'accueil iOS : la hauteur plein écran remplace une zone visible un peu courte, sans clavier', () => {
    assert.deepEqual(computeViewport({ layoutHeight: 800, visualHeight: 800, fullHeight: 844 }), { height: 844, top: 0, keyboard: 0 });
});

test('zoom au pincement : la zone visible rétrécie n\'est pas un clavier', () => {
    const r = computeViewport({ layoutHeight: 844, visualHeight: 422, offsetTop: 0, scale: 2 });
    assert.equal(r.keyboard, 0);
    assert.equal(r.height, 422);
});

test('petite perte de hauteur (barre d\'adresse) : pas un clavier', () => {
    assert.equal(computeViewport({ layoutHeight: 844, visualHeight: 790 }).keyboard, 0);
});
