/**
 * ====================================================================
 * APPLICATION : OuQAC - Tests
 * FICHIER : anchor.test.js
 * RÔLE : Position d'affichage du repère d'une salle
 * ====================================================================
 **/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insidePoint, DEFAULT_SHIFT_METERS, MAX_LINK_METERS } from '../communaute/js/anchor.js';
import { haversineMeters } from '../communaute/js/extras.js';

const room = { lat: 48.42, lng: -71.053 };

test('le repère est prolongé au-delà de la porte, dans le sens couloir -> porte', () => {
    const corridor = { lat: 48.42 - 1.5 / 111320, lng: room.lng }; // couloir 1,5 m au sud de la porte
    const p = insidePoint(room, corridor);
    assert.ok(p.lat > room.lat, 'décalé vers le nord, loin du couloir');
    assert.ok(Math.abs(p.lng - room.lng) < 1e-9);
    assert.ok(Math.abs(haversineMeters(room, p) - DEFAULT_SHIFT_METERS) < 0.05);
});

test('fonctionne aussi vers l\'est (corrige la longueur d\'un degré de longitude)', () => {
    const cos = Math.cos((room.lat * Math.PI) / 180);
    const corridor = { lat: room.lat, lng: room.lng - 1.5 / (111320 * cos) };
    const p = insidePoint(room, corridor, { shiftMeters: 2 });
    assert.ok(p.lng > room.lng);
    assert.ok(Math.abs(haversineMeters(room, p) - 2) < 0.05);
});

test('pas de décalage si le point du couloir est trop loin (direction peu fiable)', () => {
    const corridor = { lat: room.lat - (MAX_LINK_METERS + 1) / 111320, lng: room.lng };
    assert.deepEqual(insidePoint(room, corridor), { lat: room.lat, lng: room.lng });
});

test('pas de décalage si les deux points sont confondus ou si le couloir manque', () => {
    assert.deepEqual(insidePoint(room, { ...room }), { lat: room.lat, lng: room.lng });
    assert.equal(insidePoint(room, null), room);
});
