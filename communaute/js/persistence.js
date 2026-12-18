/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : persistence.js
 * RÔLE : Sauvegarde locale du trajet et des préférences
 * ====================================================================
 * DESCRIPTION :
 * Garde dans localStorage ce qu'il faut pour reprendre un trajet après
 * verrouillage, rechargement, ou fermeture puis réouverture. On stocke
 * uniquement des identifiants (noeuds) et des booléens, jamais les
 * objets Leaflet : à la reprise, main.js retrouve les noeuds par id.
 *
 * Structure stockée :
 * {
 *   version: 1,
 *   destinationId: "node_...",
 *   originId: "node_...",
 *   prefNoStairs: true|false,
 *   screen: "map|place|origin|preview|guide|arrived",
 *   stepIndex: 0,
 *   updatedAt: 1735000000000
 * }
 **/

const KEY = 'ouqac.session.v1';
const VERSION = 1;

function readStorage() {
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

export function loadSession() {
    const storage = readStorage();
    if (!storage) return null;
    try {
        const raw = storage.getItem(KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (!data || data.version !== VERSION) return null;
        return data;
    } catch {
        return null;
    }
}

export function saveSession(partial) {
    const storage = readStorage();
    if (!storage) return;
    try {
        const current = loadSession() || { version: VERSION };
        const next = { ...current, ...partial, version: VERSION, updatedAt: Date.now() };
        storage.setItem(KEY, JSON.stringify(next));
    } catch {
        // quota dépassé ou storage bloqué : on ignore, pas de régression visible
    }
}

export function clearSession() {
    const storage = readStorage();
    if (!storage) return;
    try {
        storage.removeItem(KEY);
    } catch {
        // ignore
    }
}

// ----------------------------------------------------------------
// Lieux récents et préférences d'aide (locaux à l'appareil, jamais envoyés)
// ----------------------------------------------------------------
const RECENTS_KEY = 'ouqac.recents.v1';
const PREFS_KEY = 'ouqac.prefs.v1';

export function loadRecents() {
    const storage = readStorage();
    if (!storage) return [];
    try {
        const data = JSON.parse(storage.getItem(RECENTS_KEY) || '[]');
        return Array.isArray(data) ? data.filter(x => typeof x === 'string') : [];
    } catch {
        return [];
    }
}

export function saveRecents(list) {
    const storage = readStorage();
    if (!storage) return;
    try {
        storage.setItem(RECENTS_KEY, JSON.stringify(list));
    } catch { /* ignoré */ }
}

export function loadPrefs() {
    const storage = readStorage();
    const defaults = { vibrate: true, environment: 'indoor' };
    if (!storage) return defaults;
    try {
        const data = JSON.parse(storage.getItem(PREFS_KEY) || '{}');
        return { ...defaults, ...(data && typeof data === 'object' ? data : {}) };
    } catch {
        return defaults;
    }
}

export function savePrefs(prefs) {
    const storage = readStorage();
    if (!storage) return;
    try {
        storage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch { /* ignoré */ }
}
