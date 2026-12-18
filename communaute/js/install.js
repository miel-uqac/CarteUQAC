/**
 * ====================================================================
 * APPLICATION : OuQAC - Panel Communauté
 * FICHIER : install.js
 * RÔLE : Règles de l'invite « Ajouter à l'écran d'accueil » (sans DOM)
 * ====================================================================
 * DESCRIPTION :
 * Une PWA installée s'ouvre en plein écran et garde son cache hors ligne :
 * c'est le mode qui compte pour les personnes sur le campus. Ce fichier
 * décide quoi proposer selon l'appareil, sans toucher à la page, pour
 * rester testable avec Node (tests/install.test.js).
 *
 * FONCTIONS :
 *  - detectEnv(nav, win)  appareil : ios, android ou autre, et déjà installée ou non
 *  - installMode(env, hasPrompt)  'prompt' (invite native), 'ios' (étapes
 *    manuelles), 'menu' (menu du navigateur) ou 'none' (déjà installée)
 *  - INSTALL_STEPS  les étapes affichées pour 'ios' et 'menu'
 *  - bannerDue(...)  le bandeau doit-il s'afficher maintenant ?
 *  - gateDue(...)  l'écran d'installation obligatoire doit-il s'afficher ?
 *
 * iOS n'a pas d'invite automatique (pas de beforeinstallprompt) : seul le
 * menu Partager permet d'ajouter l'application, d'où les étapes écrites.
 **/

// Nombre minimal d'ouvertures avant le bandeau, et durée du « Plus tard » (jours)
export const MIN_VISITS = 2;
export const SNOOZE_DAYS = 14;

export const INSTALL_STEPS = {
    ios: [
        'Touche le bouton Partager du navigateur (le carré avec une flèche vers le haut).',
        'Choisis « Sur l\'écran d\'accueil ».',
        'Valide avec « Ajouter ». OùQAC apparaît comme une application.'
    ],
    menu: [
        'Ouvre le menu du navigateur (les trois points).',
        'Choisis « Installer l\'application » ou « Ajouter à l\'écran d\'accueil ».'
    ]
};

// nav : navigator ; win : window (matchMedia). Valeurs absentes tolérées.
export function detectEnv(nav = {}, win = {}) {
    const ua = String(nav.userAgent || '');
    // iPadOS se présente comme un Mac : on le reconnaît à l'écran tactile
    const ios = /iPhone|iPad|iPod/.test(ua) || (nav.platform === 'MacIntel' && Number(nav.maxTouchPoints) > 1);
    const android = /Android/.test(ua);
    const displayStandalone = typeof win.matchMedia === 'function' && Boolean(win.matchMedia('(display-mode: standalone)').matches);
    const installed = displayStandalone || nav.standalone === true;
    return { ios, android, installed, kind: ios ? 'ios' : (android ? 'android' : 'other') };
}

export function installMode(env, hasPrompt) {
    if (!env || env.installed) return 'none';
    if (hasPrompt) return 'prompt';
    return env.ios ? 'ios' : 'menu';
}

// Bandeau : jamais si installée, ni avant MIN_VISITS ouvertures, ni pendant un « Plus tard » en cours.
// Pas de bandeau non plus pour le mode 'menu' (aucune action directe à proposer) : l'aide suffit.
export function bannerDue({ mode, visits = 0, snoozeUntil = 0, now = Date.now() }) {
    if (mode !== 'prompt' && mode !== 'ios') return false;
    if (visits < MIN_VISITS) return false;
    return !(Number(snoozeUntil) > now);
}

export function snoozeUntilFrom(now = Date.now()) {
    return now + SNOOZE_DAYS * 24 * 60 * 60 * 1000;
}

// Écran d'installation obligatoire. Aucun navigateur ne permet d'installer une PWA sans un geste de
// l'utilisateur : le plus qu'on puisse faire est de lui barrer la route jusqu'à ce qu'il installe (ou
// choisisse explicitement de continuer dans le navigateur). Il ne concerne que les téléphones et
// tablettes (iOS, Android) ouverts dans un onglet : sur PC et en application installée, jamais.
// GATE_SKIPPABLE = false retirerait l'échappatoire ; on la garde, car sur un navigateur sans installation
// possible (Firefox, navigation privée) l'écran bloquerait toute l'application, y compris pour une
// personne qui cherche son chemin vers un cours.
export const GATE_SKIPPABLE = true;

export function gateDue({ env, skipped = false, disabled = false }) {
    if (disabled || !env || env.installed) return false;
    if (env.kind !== 'ios' && env.kind !== 'android') return false;
    return !(GATE_SKIPPABLE && skipped);
}
