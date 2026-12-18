/**
 * ====================================================================
 * APPLICATION : OùQAC - Tests
 * FICHIER : install.test.js
 * RÔLE : Tests de l'invite d'installation (communaute/js/install.js)
 * ====================================================================
 * LANCEMENT : node --test tests/install.test.js
 **/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectEnv, installMode, bannerDue, gateDue, GATE_SKIPPABLE, snoozeUntilFrom, MIN_VISITS, SNOOZE_DAYS, INSTALL_STEPS } from '../communaute/js/install.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const win = standalone => ({ matchMedia: () => ({ matches: standalone }) });

test('detectEnv reconnaît iPhone, iPad récent, Android et installation', () => {
    assert.equal(detectEnv({ userAgent: IPHONE }, win(false)).kind, 'ios');
    assert.equal(detectEnv({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 }, win(false)).kind, 'ios');
    assert.equal(detectEnv({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 }, win(false)).kind, 'other');
    assert.equal(detectEnv({ userAgent: ANDROID }, win(false)).kind, 'android');
    assert.equal(detectEnv({ userAgent: IPHONE, standalone: true }, win(false)).installed, true);
    assert.equal(detectEnv({ userAgent: ANDROID }, win(true)).installed, true);
    assert.equal(detectEnv({}, {}).installed, false);
});

test('installMode choisit l\'invite native, les étapes iOS, le menu, ou rien', () => {
    const ios = detectEnv({ userAgent: IPHONE }, win(false));
    const android = detectEnv({ userAgent: ANDROID }, win(false));
    const installed = detectEnv({ userAgent: ANDROID }, win(true));
    assert.equal(installMode(android, true), 'prompt');
    assert.equal(installMode(android, false), 'menu');
    assert.equal(installMode(ios, false), 'ios');
    assert.equal(installMode(installed, true), 'none');
    assert.ok(INSTALL_STEPS.ios.length >= 3 && INSTALL_STEPS.menu.length >= 2);
});

test('bannerDue respecte les ouvertures minimales et le « Plus tard »', () => {
    const now = 1_000_000;
    assert.equal(bannerDue({ mode: 'ios', visits: MIN_VISITS, now }), true);
    assert.equal(bannerDue({ mode: 'prompt', visits: MIN_VISITS - 1, now }), false);
    assert.equal(bannerDue({ mode: 'ios', visits: 5, snoozeUntil: now + 1, now }), false);
    assert.equal(bannerDue({ mode: 'ios', visits: 5, snoozeUntil: now - 1, now }), true);
    assert.equal(bannerDue({ mode: 'menu', visits: 9, now }), false);
    assert.equal(bannerDue({ mode: 'none', visits: 9, now }), false);
});

test('snoozeUntilFrom ajoute SNOOZE_DAYS jours', () => {
    assert.equal(snoozeUntilFrom(0), SNOOZE_DAYS * 86_400_000);
});

test('gateDue : seulement sur téléphone ou tablette dans un navigateur', () => {
    const phone = detectEnv({ userAgent: IPHONE }, win(false));
    const android = detectEnv({ userAgent: ANDROID }, win(false));
    const desktop = detectEnv({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 }, win(false));
    const installed = detectEnv({ userAgent: IPHONE, standalone: true }, win(true));
    assert.equal(gateDue({ env: phone }), true);
    assert.equal(gateDue({ env: android }), true);
    assert.equal(gateDue({ env: desktop }), false);
    assert.equal(gateDue({ env: installed }), false);
});

test('gateDue : désactivé en développement, et levé quand on choisit de continuer', () => {
    const phone = detectEnv({ userAgent: IPHONE }, win(false));
    assert.equal(gateDue({ env: phone, disabled: true }), false);
    assert.equal(GATE_SKIPPABLE, true);
    assert.equal(gateDue({ env: phone, skipped: true }), false);
    assert.equal(gateDue({ env: null }), false);
});
