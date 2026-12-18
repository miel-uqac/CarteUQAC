/**
 * ====================================================================
 * APPLICATION : OùQAC - Tests
 * FICHIER : buildings.test.js
 * RÔLE : Niveaux par pavillon et disponibilité plan / guidage
 * ====================================================================
 * LANCEMENT : node --test tests/buildings.test.js
 **/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHARED_CONFIG } from '../shared/js/config.js';
import {
    getBuildings, getBuildingFloors, buildingAtPoint, buildingOfNode, getFloorAvailability
} from '../shared/js/buildings.js';

const { PLANS, BUILDINGS } = SHARED_CONFIG;

test('le pavillon Alphonse-Desjardins expose ses 8 niveaux (0 à 7)', () => {
    assert.deepEqual(getBuildingFloors(PLANS, 'ph'), ['0', '1', '2', '3', '4', '5', '6', '7']);
});

test('chaque pavillon ne liste que ses propres niveaux', () => {
    const buildings = getBuildings(PLANS, BUILDINGS);
    const ph = buildings.find(b => b.id === 'ph');
    const pp = buildings.find(b => b.id === 'pp');
    assert.equal(ph.name, 'Pavillon Alphonse-Desjardins');
    assert.equal(ph.floors.length, 8);
    pp.floors.forEach(floor => assert.ok(PLANS.some(p => p.building === 'pp' && String(p.floor) === floor)));
    assert.notDeepEqual(pp.floors, ph.floors);
});

test('les identifiants des plans existants sont conservés', () => {
    ['ph_nv0', 'ph_nv1', 'ph_nv2', 'ph_nv3', 'ph_nv7'].forEach(id => assert.ok(PLANS.some(p => p.id === id), id));
});

test('plan disponible et guidage disponible sont distincts', () => {
    const center = plan => ({
        lat: (plan.coords.topLeft[0] + plan.coords.bottomLeft[0]) / 2 + (plan.coords.topRight[0] - plan.coords.topLeft[0]) / 2,
        lng: (plan.coords.topLeft[1] + plan.coords.topRight[1]) / 2 + (plan.coords.bottomLeft[1] - plan.coords.topLeft[1]) / 2
    });
    const plan2 = PLANS.find(p => p.id === 'ph_nv2');
    const c = center(plan2);
    const nodes = [{ id: 'a', name: 'X', floor: '2', lat: c.lat, lng: c.lng }];
    const availability = getFloorAvailability(PLANS, nodes, 'ph');
    assert.equal(availability.length, 8);
    assert.ok(availability.every(item => item.plan === true));
    assert.equal(availability.find(i => i.floor === '2').guidance, true);
    assert.equal(availability.find(i => i.floor === '6').guidance, false);
});

test('un nœud est rattaché au pavillon dont l\'emprise le contient', () => {
    const plan = PLANS.find(p => p.id === 'ph_nv3');
    const lat = (plan.coords.topLeft[0] + plan.coords.bottomLeft[0]) / 2 + (plan.coords.topRight[0] - plan.coords.topLeft[0]) / 2;
    const lng = (plan.coords.topLeft[1] + plan.coords.topRight[1]) / 2 + (plan.coords.bottomLeft[1] - plan.coords.topLeft[1]) / 2;
    assert.equal(buildingOfNode(PLANS, { lat, lng, floor: '3' }), 'ph');
    assert.equal(buildingAtPoint(PLANS, { lat, lng }), 'ph');
    assert.equal(buildingAtPoint(PLANS, { lat: 0, lng: 0 }), null);
});
