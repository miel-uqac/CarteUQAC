/**
 * ====================================================================
 * APPLICATION : OuQAC - Panel Communauté
 * FICHIER : main.js
 * RÔLE : Orchestration de l'expérience publique mobile (feat/PWA)
 * ====================================================================
 * ÉCRANS (state.screen, règles dans flow.js) :
 *   home    : recherche ; lieux courants quand le champ est vide
 *   place   : fiche d'un lieu (même fiche depuis la recherche ou le plan)
 *   origin  : "D'où pars-tu ?" (recherche ou toucher sur le plan)
 *   preview : aperçu du trajet, niveaux consultables, sans escalier (PMR)
 *   guide   : guidage étape par étape, progression visible sur la carte
 *   lost    : "Je me suis perdu" : dernier repère confirmé, trajet conservé
 *   arrived : arrivée
 *
 * Règles de cadrage : on attend toujours la hauteur définitive de la fiche
 * (Sheet.settled) puis on mesure la zone libre de la carte (map.getFreeRect).
 * Persistance : destination, départ, préférence et étape sont écrits à chaque
 * transition ; l'étape suffit à retrouver les mêmes segments après rechargement.
 **/

import { map, setFloor, focusOn, fitLatLngs, nodeNear, getRotation, setRotation } from './map.js';
import { loadGraphData } from './controllers/dataController.js';
import * as RouteCtrl from './controllers/routeController.js';
import * as UI from './views/ui.js';
import * as Layer from './routeLayer.js';
import { CONFIG } from './config.js';
import { state } from './state.js';
import { Sheet } from './sheet.js';
import { bindViewport } from './viewport.js';
import { groupSteps } from './stepGrouper.js';
import { getConfirmedNodeIndex, getStepRange } from './progress.js';
import { getMapTapAction, describeLostState, applyNewOrigin, shouldAutoResume, shouldResumeOverLink, getPersistedScreen, getPopAction } from './flow.js';
import { getSuggestedPlaces, searchPlaces, isSearchable, isLandmark, landmarkGroup, SEARCH_FILTERS, matchesFilter, listByFilter } from '../../shared/js/places.js';
import { getBuildings, getBuildingFloors, getFloorAvailability, buildingOfNode, buildingAtPoint, nearestBuilding, planPolygon } from '../../shared/js/buildings.js';
import { parseDestinationParams, parseActionParam, findNodeByName } from '../../shared/js/links.js';
import { detectEnv, installMode, bannerDue, gateDue, snoozeUntilFrom, INSTALL_STEPS } from './install.js';
import { loadSession, saveSession, clearSession, loadRecents, saveRecents, loadPrefs, savePrefs } from './persistence.js';
import { APP_VERSION } from '../../shared/js/version.js';
import { mountRoomLabels, refreshRoomLabels } from './roomLabels.js';
import { buildReport, rankNearest, pathLengthMeters, estimateSeconds, formatDuration, addRecent, filterRecents, isOnCampus } from './extras.js';

const LEVEL_BY_SCREEN = { home: 'peek', place: 'peek', origin: 'full', preview: 'full', guide: 'peek', lost: 'mid', arrived: 'peek' };
const TAB_FLAG = 'ouqac.tab';

function nodeById(id) {
    if (!id) return null;
    return state.nodes.find(n => n.userData.id === id) || null;
}

function dataOf(node) {
    return node && node.userData ? node.userData : null;
}

function nodesData() {
    return state.nodes.map(dataOf);
}

const isOriginCandidate = data => isSearchable(data) || isLandmark(data);

document.addEventListener('DOMContentLoaded', () => {
    const sheet = new Sheet(document.getElementById('sheet'));
    let bootDone = false;
    // Préférences d'aide et d'affichage, gardées sur l'appareil seulement
    const prefs = loadPrefs();
    Layer.mountLayers();
    // Numéros de salle sur le plan : les toucher revient à toucher la salle (voir tapNode)
    // Seulement là où toucher une salle a un effet (accueil, fiche, choix du départ)
    mountRoomLabels({
        select: node => tapNode(node),
        show: () => getMapTapAction(state.screen) !== 'ignore',
        exclude: () => [state.targetNode, state.startNode]
    });
    loadAndBoot();

    // Lien d'évitement : à l'accueil on va au champ de recherche, ailleurs au titre de la fiche ouverte.
    // Pas de navigation vers l'ancre : un changement d'adresse déclencherait l'historique de l'appli (popstate).
    document.getElementById('skip-to-search').addEventListener('click', event => {
        event.preventDefault();
        if (state.screen === 'home') document.getElementById('search-input').focus();
        else UI.focusScreenTitle(state.screen);
    });

    // ----------------------------------------------------------------
    // CADRAGE (toujours après la hauteur définitive de la fiche)
    // ----------------------------------------------------------------
    let frameToken = 0;

    function stepFloor(step) {
        const floor = step && (step.fromFloor || (dataOf(step.node) || {}).floor);
        return floor === undefined || floor === null ? null : String(floor);
    }

    // Points du trajet sur un niveau, ou sur tous
    function routePoints(floor = null) {
        return state.activeRoute ? Layer.routeLatLngs(state.activeRoute, floor) : [];
    }

    function activeStepPoints() {
        const step = state.groupedSteps[state.stepIndex];
        if (!step || !state.activeRoute) return [];
        const [start, end] = getStepRange(state.groupedSteps, state.stepIndex);
        const ids = state.activeRoute.nodes.slice(start, Math.min(end, state.activeRoute.nodes.length - 1) + 1);
        return ids.map(nodeById).filter(n => n && String(n.userData.floor) === state.currentFloor).map(n => n.getLatLng());
    }

    // Carte orientée selon l'itinéraire pendant le guidage (désactivable avec la boussole)
    let followHeading = true;

    // Angle (degrés, sens horaire depuis le haut, carte non tournée) du prochain tronçon de marche
    function activeHeading() {
        if (!state.activeRoute) return null;
        for (let i = state.stepIndex; i < state.groupedSteps.length; i++) {
            const [start, end] = getStepRange(state.groupedSteps, i);
            if (end <= start) continue;
            const a = nodeById(state.activeRoute.nodes[start]);
            const b = nodeById(state.activeRoute.nodes[start + 1]);
            if (!a || !b || String(a.userData.floor) !== String(b.userData.floor)) return null;
            const pa = map.project(a.getLatLng(), 20);
            const pb = map.project(b.getLatLng(), 20);
            return (Math.atan2(pb.x - pa.x, -(pb.y - pa.y)) * 180) / Math.PI;
        }
        return null;
    }

    async function frame(kind) {
        const token = ++frameToken;
        await sheet.settled();
        if (token !== frameToken) return;
        if (kind === 'step' && followHeading) {
            const heading = activeHeading();
            if (heading !== null) {
                // Plus court chemin depuis l'angle actuel (pas de tour complet à l'écran)
                const current = getRotation();
                let target = -heading;
                while (target - current > 180) target -= 360;
                while (target - current < -180) target += 360;
                setRotation(target);
            }
        } else {
            setRotation(0);
        }
        if (kind === 'place' && state.targetNode) {
            focusOn(state.targetNode.getLatLng(), { zoom: 20 });
        } else if (kind === 'route-all') {
            fitLatLngs(routePoints());
        } else if (kind === 'route-floor') {
            const points = routePoints(state.currentFloor);
            fitLatLngs(points.length ? points : routePoints());
        } else if (kind === 'step') {
            const points = activeStepPoints();
            if (points.length >= 2 && getRotation() !== 0) {
                // Carte tournée : le cadrage par bornes suppose le nord en haut, on centre le tronçon
                const box = L.latLngBounds(points);
                const meters = box.getSouthWest().distanceTo(box.getNorthEast());
                focusOn(box.getCenter(), { zoom: meters > 35 ? 19 : 20 });
            } else if (points.length >= 2) fitLatLngs(points, { maxZoom: 20 });
            else if (points.length === 1) focusOn(points[0], { zoom: 20 });
            else fitLatLngs(routePoints(state.currentFloor));
            redraw(); // la flèche de l'étape suit la rotation définitive
        } else if (kind === 'lost' && lostNode) {
            focusOn(lostNode.getLatLng(), { zoom: 20 });
        } else if (kind === 'campus') {
            // Fin de trajet : vue d'ensemble de l'UQAC (emprise de tous les plans)
            fitLatLngs(CONFIG.PLANS.flatMap(plan => planPolygon(plan)), { maxZoom: 18 });
        } else if (kind === 'building') {
            const plan = CONFIG.PLANS.find(p => p.building === state.currentBuilding && String(p.floor) === state.currentFloor);
            if (plan) fitLatLngs(planPolygon(plan), { maxZoom: 19 });
        }
    }

    function currentFrameKind() {
        if (state.screen === 'place') return 'place';
        if (state.screen === 'preview') return state.activeRoute ? 'route-all' : null;
        if (state.screen === 'guide') return 'step';
        if (state.screen === 'lost') return 'lost';
        return null;
    }

    let reframeTimer = null;
    // Affichage de contrôle du calibrage des plans (développement seulement, chargé à la demande)
    if (new URLSearchParams(location.search).has('debug')) import('./debug.js').then(m => m.showCalibration());

    bindViewport(() => {
        map.invalidateSize({ pan: false });
        clearTimeout(reframeTimer);
        if (getRotation() !== 0) setRotation(getRotation(), true);
        reframeTimer = setTimeout(() => {
            const kind = currentFrameKind();
            if (kind) frame(kind);
        }, 160);
    });

    // ----------------------------------------------------------------
    // PAVILLON ET NIVEAUX (sélecteur propre au pavillon courant)
    // ----------------------------------------------------------------
    function refreshBuildingUi() {
        const availability = getFloorAvailability(CONFIG.PLANS, nodesData(), state.currentBuilding);
        UI.renderFloorMenu(availability, state.currentFloor, floor => showFloor(floor, { refit: true }));
        UI.renderBuildingMenu(getBuildings(CONFIG.PLANS, CONFIG.BUILDINGS), state.currentBuilding, chooseBuilding);
    }

    function setBuilding(id) {
        if (!id || id === state.currentBuilding) return;
        state.currentBuilding = id;
        refreshBuildingUi();
    }

    // Un lieu sélectionné prime sur le centre de la carte pour désigner le pavillon
    function contextNode() {
        if (state.screen === 'guide') return state.groupedSteps[state.stepIndex] ? state.groupedSteps[state.stepIndex].node : null;
        if (state.screen === 'lost') return lostNode;
        return state.targetNode || state.endNode || state.startNode;
    }

    function syncBuilding() {
        const ref = contextNode();
        const id = ref
            ? buildingOfNode(CONFIG.PLANS, ref.userData)
            : buildingAtPoint(CONFIG.PLANS, map.getCenter());
        if (id) setBuilding(id);
    }

    function showFloor(floor, { refit = false } = {}) {
        const next = String(floor);
        const changed = next !== state.currentFloor;
        setFloor(next);
        UI.updateFloorChip(next);
        redraw();
        updateViewingNote();
        if (changed && refit && state.activeRoute) frame('route-floor');
    }

    function chooseBuilding(id) {
        state.currentBuilding = id;
        const floors = getBuildingFloors(CONFIG.PLANS, id);
        const floor = floors.includes(state.currentFloor) ? state.currentFloor : floors.includes('0') ? '0' : floors[0];
        setFloor(floor);
        refreshBuildingUi();
        redraw();
        frame('building');
    }

    const followBtn = document.getElementById('btn-follow');
    followBtn.addEventListener('click', () => {
        followHeading = !followHeading;
        followBtn.setAttribute('aria-pressed', String(followHeading));
        frame('step');
    });

    // Ma position : recentrage seulement, jamais une source de guidage (position approximative, rien n'est envoyé)
    let locateLayer = null;
    let locateTimer = 0;
    // `auto` : demande faite à l'ouverture (silencieuse en cas d'échec). Elle retient la position (pour
    // « le plus proche ») et dessine le point, mais ne déplace JAMAIS la carte : seul le bouton « Ma position »
    // recentre. Elle ne déclenche JAMAIS la fenêtre d'autorisation du navigateur : sans autorisation déjà accordée, on ne
    // demande rien (c'était réclamé à chaque ouverture). L'autorisation se donne en touchant "Ma position", ou
    // par un raccourci "le plus proche" (`ask`), où la position est justement ce que la personne attend.
    async function geolocationState() {
        try { return (await navigator.permissions.query({ name: 'geolocation' })).state; } catch { return 'unknown'; }
    }
    async function locate({ auto = false, then = null, ask = false } = {}) {
        if (auto && !ask && navigator.geolocation && await geolocationState() !== 'granted') {
            if (then) then();
            return;
        }
        readPosition({ auto, then });
    }
    function readPosition({ auto, then }) {
        if (!navigator.geolocation) {
            if (!auto) UI.showToast('La position n\'est pas disponible sur cet appareil.', 'warning');
            if (then) then();
            return;
        }
        if (!auto) UI.showToast('Recherche de ta position…');
        navigator.geolocation.getCurrentPosition(pos => {
            const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            const campus = { lat: CONFIG.UQAC_COORDS[0], lng: CONFIG.UQAC_COORDS[1] };
            if (!isOnCampus(here, campus)) {
                if (!auto) UI.showToast('Tu sembles hors du campus : la carte reste en place.', 'warning');
                if (then) then();
                return;
            }
            userPos = here;
            if (locateLayer) map.removeLayer(locateLayer);
            locateLayer = L.layerGroup([
                L.circle([here.lat, here.lng], { radius: Math.min(pos.coords.accuracy || 20, 80), color: '#1b5fd1', weight: 1, fillOpacity: 0.12, interactive: false }),
                L.marker([here.lat, here.lng], { icon: L.divIcon({ className: 'locate-dot', iconSize: [16, 16] }), interactive: false, keyboard: false })
            ]).addTo(map);
            clearTimeout(locateTimer);
            locateTimer = setTimeout(() => { if (locateLayer) { map.removeLayer(locateLayer); locateLayer = null; } }, 60000);
            // À l'ouverture, la carte ne bouge pas : seul un appui sur « Ma position » recentre
            if (auto) {
                if (then) then();
                return;
            }
            const near = nearestBuilding(CONFIG.PLANS, here);
            if (near) setBuilding(near);
            focusOn(L.latLng(here.lat, here.lng), { zoom: 19 });
            UI.announce('Carte centrée sur ta position approximative.');
            if (!auto) UI.showToast('Position approximative, à utiliser comme repère visuel.');
            if (then) then();
        }, error => {
            if (!auto) UI.showToast(error && error.code === 1 ? 'Position refusée : autorise-la dans les réglages du navigateur.' : 'Position introuvable pour le moment.', 'warning');
            if (then) then();
        }, { enableHighAccuracy: true, timeout: 9000, maximumAge: 2000 });
    }
    document.getElementById('btn-locate').addEventListener('click', () => locate());
    document.getElementById('btn-zoom-in').addEventListener('click', () => map.zoomIn());
    document.getElementById('btn-zoom-out').addEventListener('click', () => map.zoomOut());
    // iOS Safari : le pincement sur l'interface (hors carte) zoomerait la page entière ; la carte garde son propre zoom
    // iOS fait parfois défiler la page elle-même quand le clavier s'ouvre : on la remet en place pour ne pas
    // laisser apparaître de bande vide (la fiche et la carte suivent visualViewport, voir viewport.js)
    window.addEventListener('scroll', () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); }, { passive: true });
    document.getElementById('btn-stop-guide').addEventListener('click', stopGuidance);
    document.addEventListener('gesturestart', event => event.preventDefault());

    // Réglages d'affichage : taille du texte, thème, contraste (gardés sur l'appareil)
    function applyDisplayPrefs() {
        const root = document.documentElement;
        root.dataset.text = prefs.textSize || 'normal';
        root.dataset.theme = prefs.theme || 'auto';
        root.dataset.contrast = prefs.contrast || 'auto';
    }
    applyDisplayPrefs();
    [['set-text', 'textSize'], ['set-theme', 'theme'], ['set-contrast', 'contrast']].forEach(([id, key]) => {
        const select = document.getElementById(id);
        select.value = prefs[key] || (key === 'textSize' ? 'normal' : 'auto');
        select.addEventListener('change', () => {
            prefs[key] = select.value;
            savePrefs(prefs);
            applyDisplayPrefs();
            frame('step');
        });
    });

    const setVibrate = document.getElementById('set-vibrate');
    setVibrate.checked = prefs.vibrate !== false;
    setVibrate.addEventListener('change', () => {
        prefs.vibrate = setVibrate.checked;
        savePrefs(prefs);
        if (setVibrate.checked) buzz(20);
    });
    document.getElementById('btn-help').addEventListener('click', () => { setVibrate.checked = prefs.vibrate !== false; });

    // Signalement : message prêt à coller, copié dans le presse-papiers
    document.getElementById('btn-report').addEventListener('click', async () => {
        const step = state.groupedSteps[state.stepIndex];
        const text = buildReport({
            version: APP_VERSION,
            origin: state.startNode ? state.startNode.userData.name : '',
            destination: state.endNode ? state.endNode.userData.name : '',
            stepIndex: step ? state.stepIndex : null,
            stepCount: state.groupedSteps.length,
            stepTitle: step ? step.title : '',
            noStairs: state.noStairs,
            floor: state.currentFloor
        });
        let copied;
        try {
            await navigator.clipboard.writeText(text);
            copied = true;
        } catch {
            const area = document.createElement('textarea');
            area.value = text;
            area.setAttribute('readonly', '');
            area.style.cssText = 'position:fixed;left:-999px;top:0';
            document.body.appendChild(area);
            area.select();
            try { copied = document.execCommand('copy'); } catch { copied = false; }
            area.remove();
        }
        const note = document.getElementById('report-note');
        note.textContent = copied
            ? 'Message copié. Colle-le dans un message à l\'équipe en décrivant le problème.'
            : 'Copie impossible ici. Note le départ, la destination et l\'étape, et décris le problème à l\'équipe.';
        UI.announce(note.textContent);
    });

    // Étape en grand : même contenu et mêmes actions que la fiche, en plein écran
    const stepBig = document.getElementById('step-big');
    function syncStepBig() {
        if (!stepBig.open) return;
        const step = state.groupedSteps[state.stepIndex];
        if (!step || state.screen !== 'guide') { stepBig.close(); return; }
        document.getElementById('step-big-progress').textContent = document.getElementById('guide-progress').textContent;
        document.getElementById('step-big-title').textContent = step.title;
        const detail = document.getElementById('step-big-detail');
        detail.textContent = step.detail || '';
        detail.hidden = !step.detail;
        document.getElementById('step-big-icon').innerHTML = document.getElementById('guide-icon').innerHTML;
        const arrival = !document.getElementById('btn-arrived').hidden;
        document.getElementById('step-big-next').textContent = arrival ? 'Je suis arrivé(e)' : document.getElementById('next-label').textContent;
        document.getElementById('step-big-prev').hidden = state.stepIndex <= 0;
    }
    document.getElementById('btn-step-big').addEventListener('click', () => {
        stepBig.showModal();
        syncStepBig();
        document.getElementById('step-big-title').focus({ preventScroll: true });
    });
    document.getElementById('step-big-close').addEventListener('click', () => stepBig.close());
    document.getElementById('step-big-next').addEventListener('click', () => {
        const arrival = !document.getElementById('btn-arrived').hidden;
        if (arrival) {
            stepBig.close();
            document.getElementById('btn-arrived').click();
        } else {
            document.getElementById('btn-next').click();
            syncStepBig();
        }
    });
    document.getElementById('step-big-prev').addEventListener('click', () => {
        document.getElementById('btn-prev').click();
        syncStepBig();
    });
    stepBig.addEventListener('close', () => document.getElementById('btn-step-big').focus());
    window.addEventListener('ouqac:step-rendered', syncStepBig);

    const helpDialog = document.getElementById('help-dialog');
    document.getElementById('btn-help').addEventListener('click', () => {
        // « sur ce trajet » seulement quand un trajet est identifiable (aperçu, guidage, arrivée)
        const hasTrip = Boolean(state.startNode && state.endNode && state.activeRoute);
        document.getElementById('report-label').textContent = hasTrip ? 'Signaler un problème sur ce trajet' : 'Signaler un problème';
        document.getElementById('report-note').textContent = hasTrip
            ? "Copie un message avec le départ, la destination et l'étape. Aucune position ni donnée personnelle n'y figure."
            : "Copie un message avec la version de l'application. Aucune position ni donnée personnelle n'y figure.";
        if (typeof helpDialog.showModal === 'function') helpDialog.showModal();
        else helpDialog.setAttribute('open', '');
    });
    helpDialog.addEventListener('close', () => document.getElementById('btn-help').focus());

    // ----------------------------------------------------------------
    // INSTALLATION (ajout à l'écran d'accueil)
    // ----------------------------------------------------------------
    // Chrome et Android : invite native retenue jusqu'au geste de l'utilisateur ; iPhone : étapes écrites
    let installPrompt = null;
    const installBanner = document.getElementById('install-banner');
    const installSection = document.getElementById('install-section');
    const installBtn = document.getElementById('btn-install');
    const installSteps = document.getElementById('install-steps');

    function currentInstallMode() {
        return installMode(detectEnv(navigator, window), Boolean(installPrompt));
    }

    function refreshInstallUi() {
        const mode = currentInstallMode();
        installSection.hidden = mode === 'none';
        installBtn.hidden = mode !== 'prompt';
        installSteps.hidden = mode !== 'ios' && mode !== 'menu';
        installSteps.replaceChildren(...(INSTALL_STEPS[mode] || []).map(text => {
            const li = document.createElement('li');
            li.textContent = text;
            return li;
        }));
        const due = bannerDue({ mode, visits: prefs.visits || 0, snoozeUntil: prefs.installSnoozeUntil || 0 });
        // Le bandeau n'apparaît que sur l'accueil, sans bandeau de reprise de trajet
        const resumeShown = !document.getElementById('resume-banner').hidden;
        installBanner.hidden = !(due && state.screen === 'home' && !resumeShown && !installDismissed);
        refreshInstallGate(mode);
    }
    let installDismissed = false;

    // Écran d'installation obligatoire (voir gateDue dans install.js). ?nosw=1 (développement, tests) le désactive.
    const installGate = document.getElementById('install-gate');
    const gateSteps = document.getElementById('gate-steps');
    const gateInstallBtn = document.getElementById('btn-gate-install');
    const GATE_SKIP_KEY = 'ouqac.gate.skipped';
    let gateWasShown = false;
    function gateSkipped() {
        try { return sessionStorage.getItem(GATE_SKIP_KEY) === '1'; } catch { return false; }
    }
    function refreshInstallGate(mode) {
        const show = gateDue({ env: detectEnv(navigator, window), skipped: gateSkipped(), disabled: new URLSearchParams(location.search).has('nosw') });
        installGate.hidden = !show;
        // Pendant l'écran d'installation, le reste de l'application n'est ni atteignable au clavier ni lu par les lecteurs d'écran
        ['map', 'sheet', 'top-bar'].forEach(id => { const el = document.getElementById(id); if (el) el.inert = show; });
        if (!show) { gateWasShown = false; return; }
        gateSteps.hidden = mode !== 'ios' && mode !== 'menu';
        gateSteps.replaceChildren(...(INSTALL_STEPS[mode] || []).map(text => {
            const li = document.createElement('li');
            li.textContent = text;
            return li;
        }));
        // Sans invite native, le bouton explique plutôt qu'il n'installe : les étapes sont déjà à l'écran
        gateInstallBtn.hidden = mode !== 'prompt';
        if (!gateWasShown) {
            gateWasShown = true;
            document.getElementById('gate-title').focus();
        }
    }
    document.getElementById('btn-gate-skip').addEventListener('click', () => {
        try { sessionStorage.setItem(GATE_SKIP_KEY, '1'); } catch { /* stockage indisponible : l'écran reviendra au prochain chargement */ }
        refreshInstallUi();
    });
    gateInstallBtn.addEventListener('click', () => startInstall());

    async function startInstall() {
        const mode = currentInstallMode();
        if (mode === 'prompt' && installPrompt) {
            const event = installPrompt;
            installPrompt = null; // l'invite native ne sert qu'une fois
            event.prompt();
            try { await event.userChoice; } catch { /* refus ou fermeture : rien à faire */ }
            refreshInstallUi();
            return;
        }
        // Pas d'invite native : on ouvre l'aide, sur les étapes d'installation
        document.getElementById('btn-help').click();
        installSection.scrollIntoView({ block: 'start' });
    }

    window.addEventListener('beforeinstallprompt', event => {
        event.preventDefault();
        installPrompt = event;
        refreshInstallUi();
    });
    window.addEventListener('appinstalled', () => {
        installPrompt = null;
        refreshInstallUi();
        UI.showToast('OùQAC est installée.');
    });
    installBtn.addEventListener('click', startInstall);
    document.getElementById('btn-install-banner').addEventListener('click', startInstall);
    document.getElementById('btn-install-later').addEventListener('click', () => {
        installDismissed = true;
        prefs.installSnoozeUntil = snoozeUntilFrom();
        savePrefs(prefs);
        refreshInstallUi();
    });

    UI.bindMenuKeys();
    document.getElementById('btn-building-picker').addEventListener('click', () => UI.toggleMenu('building'));
    document.getElementById('btn-floor-picker').addEventListener('click', () => UI.toggleMenu('floor'));
    document.addEventListener('click', event => {
        if (!event.target.closest('.top-item')) UI.toggleMenu(null, false);
    });

    // ----------------------------------------------------------------
    // ÉCRAN COURANT, SÉLECTION ET TRAJET SUR LA CARTE
    // ----------------------------------------------------------------
    let lostNode = null;

    function goTo(screen, { level } = {}) {
        const changed = state.screen !== screen;
        state.screen = screen;
        if (screen !== 'guide') setRotation(0);
        document.getElementById('btn-follow').hidden = screen !== 'guide';
        // Pendant le guidage, la carte reste dégagée : l'aide revient dès la fin du trajet
        document.getElementById('btn-help').hidden = screen === 'guide';
        if (screen !== 'home' && screen !== 'origin') hideSearchPins();
        UI.showScreen(screen);
        // Avec un arrêt, l'aperçu a plus de contenu (3 points, boutons en plus) : il prend toute la hauteur
        sheet.setLevel(level || (screen === 'preview' && state.finalNode ? 'full' : LEVEL_BY_SCREEN[screen]));
        if (bootDone) refreshInstallUi();
        redraw();
        persistCurrent();
        if (screen === 'home') dropHistoryEntry();
        else pushHistoryEntry();
        if (bootDone && changed) UI.focusScreenTitle(screen);
    }

    function persistCurrent() {
        // Pendant la recherche d'un nouveau départ, c'est le trajet précédent qui reste enregistré :
        // un rechargement reprend donc à la même étape
        const prev = state.previousTrip;
        saveSession({
            destinationId: state.endNode ? state.endNode.userData.id : null,
            finalId: state.finalNode ? state.finalNode.userData.id : null,
            originId: prev ? prev.startNode.userData.id : (state.startNode ? state.startNode.userData.id : null),
            noStairs: prev ? prev.noStairs : state.noStairs,
            screen: getPersistedScreen(state.screen, state.originMode, Boolean(prev)),
            stepIndex: prev ? prev.stepIndex : state.stepIndex
        });
    }

    // ----------------------------------------------------------------
    // HISTORIQUE DU NAVIGATEUR : une entrée tant qu'un écran autre que l'accueil est ouvert
    // ----------------------------------------------------------------
    let historyEntry = false;
    let skipPops = 0;

    function pushHistoryEntry() {
        if (historyEntry) return;
        window.history.pushState({ ouqac: 1 }, '');
        historyEntry = true;
    }

    function dropHistoryEntry() {
        if (!historyEntry) return;
        historyEntry = false;
        skipPops++;
        window.history.back();
    }

    window.addEventListener('popstate', () => {
        if (skipPops > 0) {
            skipPops--;
            return;
        }
        historyEntry = false;
        if (state.screen === 'home') return;
        goBack();
        if (state.screen !== 'home') pushHistoryEntry();
    });

    // Retour de la fiche : même chemin que le bouton Précédent du navigateur
    function uiBack() {
        if (historyEntry) window.history.back();
        else goBack();
    }

    function redraw() {
        const floor = state.currentFloor;
        const routeShown = state.activeRoute && ['preview', 'guide', 'lost', 'arrived'].includes(state.screen);
        if (routeShown) {
            Layer.clearSelection();
            Layer.drawRoute({
                route: state.activeRoute,
                steps: state.groupedSteps,
                stepIndex: ['preview', 'arrived'].includes(state.screen) ? null : state.stepIndex,
                floor,
                finished: state.screen === 'arrived',
                arrowDeg: state.screen === 'guide' ? (activeHeading() ?? 0) + getRotation() : 0
            });
            if (state.screen === 'lost') Layer.drawLandmark(lostNode && String(lostNode.userData.floor) === floor ? lostNode : null);
        } else {
            Layer.clearRoute();
            if (state.screen === 'arrived') Layer.clearSelection();
            else Layer.drawSelection({ target: state.targetNode, origin: ['origin', 'preview'].includes(state.screen) ? state.startNode : null, floor });
        }
        refreshRoomLabels();
    }

    function blurActive() {
        if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
    }

    // ----------------------------------------------------------------
    // ACCUEIL : RECHERCHE
    // ----------------------------------------------------------------
    const searchInput = document.getElementById('search-input');
    const searchClear = document.getElementById('search-clear');
    const resultsBox = document.getElementById('results');
    const resultsScroll = document.getElementById('results-scroll');

    // Lieux récents et préférences d'aide, gardés sur l'appareil seulement
    let recentIds = loadRecents();

    function recentsData() {
        return filterRecents(recentIds, id => Boolean(nodeById(id))).map(id => dataOf(nodeById(id)));
    }

    function rememberDestination(node) {
        if (!node) return;
        recentIds = addRecent(recentIds, node.userData.id);
        saveRecents(recentIds);
    }

    // Vibration brève (là où le navigateur la permet) ; jamais une condition pour comprendre l'étape
    function buzz(pattern) {
        if (prefs.vibrate && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
    }

    // Le plus proche : référence = ta position (si sur le campus et dans ce pavillon), sinon le centre de la carte.
    // L'étage n'est pas détectable : on part du niveau affiché, que tu règles avec le sélecteur de niveau.
    let userPos = null;

    function nearbyPlaces() {
        const c = map.getCenter();
        const posHere = userPos && nearestBuilding(CONFIG.PLANS, userPos) === state.currentBuilding;
        const ref = { lat: posHere ? userPos.lat : c.lat, lng: posHere ? userPos.lng : c.lng, floor: state.currentFloor };
        const inBuilding = nodesData().filter(d => d && Number.isFinite(d.lat) && buildingOfNode(CONFIG.PLANS, d) === state.currentBuilding);
        const kinds = [
            { label: 'Toilettes les plus proches', test: d => d.type === 'wc' },
            { label: 'Ascenseur le plus proche', test: d => d.type === 'ascenseur' },
            { label: 'Sortie la plus proche', test: d => landmarkGroup(d) === 'entrees' }
        ];
        const out = [];
        kinds.forEach(kind => {
            const best = rankNearest(inBuilding.filter(kind.test), ref)[0];
            if (!best) return;
            const where = best.gap === 0 ? 'ce niveau' : `niveau ${best.data.floor}`;
            out.push({ label: kind.label, data: best.data, meta: `${where} · à ${Math.round(best.distance / 5) * 5 || 5} m` });
        });
        return out;
    }

    // Filtre par type choisi sous la recherche ('tout', 'salles', 'services', 'toilettes', 'acces')
    let searchFilter = 'tout';
    const filtersBox = document.getElementById('search-filters');
    SEARCH_FILTERS.forEach(filter => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'filter-chip';
        chip.dataset.filter = filter.id;
        chip.textContent = filter.label;
        chip.setAttribute('aria-pressed', String(filter.id === searchFilter));
        chip.addEventListener('click', () => {
            // Retoucher le filtre actif revient à « Tout »
            searchFilter = searchFilter === filter.id ? 'tout' : filter.id;
            filtersBox.querySelectorAll('.filter-chip').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.filter === searchFilter)));
            renderHomeResults(searchInput.value);
            resultsScroll.scrollTop = 0;
        });
        filtersBox.appendChild(chip);
    });

    function renderHomeResults(query) {
        const q = (query || '').trim();
        searchClear.hidden = q === '';
        if (q === '' && searchFilter !== 'tout') {
            // Un filtre sans texte : tous les lieux de cette famille (ex. toutes les toilettes)
            const listed = listByFilter(nodesData(), searchFilter);
            const label = SEARCH_FILTERS.find(f => f.id === searchFilter).label.toLowerCase();
            UI.renderResults(resultsBox, listed, { emptyHint: `Aucun lieu de type « ${label} » dans le plan pour l'instant.`, onPick: pickFromSearch });
            showSearchPins(listed);
            return;
        }
        if (q === '') {
            // Champ vide ou vidé : on retrouve toujours les lieux courants
            hideSearchPins();
            UI.renderSuggestions(resultsBox, getSuggestedPlaces(nodesData()), pickFromSearch, {
                recents: recentsData(),
                nearby: nearbyPlaces(),
                onClearRecents: () => {
                    recentIds = [];
                    saveRecents(recentIds);
                    renderHomeResults(searchInput.value);
                }
            });
            return;
        }
        const matches = searchPlaces(nodesData(), q, node => matchesFilter(node, searchFilter));
        const hint = searchFilter === 'tout'
            ? 'Essaie un autre mot, un numéro de salle ou un mot-clé.'
            : 'Essaie un autre mot, ou le filtre « Tout ».';
        UI.renderResults(resultsBox, matches, { emptyHint: hint, onPick: pickFromSearch });
        showSearchPins(matches);
    }

    // Pendant une recherche, le plan reste utile : les résultats du niveau affiché y sont numérotés et la carte
    // se cadre dessus, au-dessus de la fiche (getFreeRect tient compte de sa hauteur réelle)
    let searchPinTimer = 0;
    function hideSearchPins() {
        clearTimeout(searchPinTimer);
        Layer.clearSearchPins();
    }
    function showSearchPins(matches) {
        clearTimeout(searchPinTimer);
        const best = matches[0] ? nodeById(matches[0].id) : null;
        if (best) {
            // Le meilleur résultat peut être dans un autre pavillon ou à un autre niveau : on affiche ce plan-là
            const bestBuilding = buildingOfNode(CONFIG.PLANS, best.userData);
            const bestFloor = String(best.userData.floor);
            if (bestBuilding && bestBuilding !== state.currentBuilding) chooseBuilding(bestBuilding);
            if (bestFloor !== state.currentFloor && getBuildingFloors(CONFIG.PLANS, state.currentBuilding).includes(bestFloor)) showFloor(bestFloor);
        }
        const nodes = matches.slice(0, 9)
            .map(match => nodeById(match.id))
            .filter(node => node && String(node.userData.floor) === String(state.currentFloor) && buildingOfNode(CONFIG.PLANS, node.userData) === state.currentBuilding);
        Layer.drawSearchPins(nodes);
        if (nodes.length === 0) return;
        searchPinTimer = setTimeout(() => fitLatLngs(nodes.map(node => node.getLatLng()), { maxZoom: 20 }), 420);
    }

    function pickFromSearch(data) {
        const node = nodeById(data.id);
        if (node) openPlace(node);
    }

    searchInput.addEventListener('focus', () => {
        // Fiche à sa grande taille, une fois pour toutes : le clavier se superpose dessus sans la redimensionner
        sheet.setLevel('full');
        // Niveau ou pavillon ont pu changer depuis le dernier affichage : on recalcule le plus proche
        if (searchInput.value.trim() === '') renderHomeResults('');
    });
    searchInput.addEventListener('input', () => renderHomeResults(searchInput.value));
    searchClear.addEventListener('click', () => {
        searchInput.value = '';
        renderHomeResults('');
        resultsScroll.scrollTop = 0;
        searchInput.focus();
    });

    // Retour à l'accueil : la recherche est restituée telle qu'elle était (texte, résultats, défilement)
    function showHome({ restore = true } = {}) {
        state.previousTrip = null;
        state.finalNode = null;
        state.targetNode = null;
        state.endNode = null;
        state.startNode = null;
        clearRoute();
        const snap = restore ? state.searchSnapshot : { query: '', scrollTop: 0, expanded: false };
        searchInput.value = snap.query;
        renderHomeResults(snap.query);
        goTo('home', { level: snap.expanded ? 'full' : 'peek' });
        requestAnimationFrame(() => requestAnimationFrame(() => { resultsScroll.scrollTop = snap.scrollTop; }));
        syncBuilding();
    }

    // ----------------------------------------------------------------
    // TOUCHER SUR LE PLAN
    // ----------------------------------------------------------------
    map.on('click', event => {
        blurActive();
        UI.toggleMenu(null, false);
        const action = getMapTapAction(state.screen);
        if (action === 'ignore') return; // guidage, aperçu, arrivée : un toucher accidentel ne change rien
        const node = nodeNear(event.latlng, state.currentFloor, action === 'choose-origin' ? isOriginCandidate : isSearchable);
        if (node) {
            tapNode(node);
            return;
        }
        if (state.screen === 'home' || state.screen === 'place') sheet.collapseAtMost('peek');
    });

    // Une salle touchée (sur le plan ou par son numéro) : fiche du lieu, ou départ pendant le choix du départ
    function tapNode(node) {
        const action = getMapTapAction(state.screen);
        if (action === 'open-place') {
            blurActive();
            UI.toggleMenu(null, false);
            openPlace(node);
        } else if (action === 'choose-origin' && isOriginCandidate(node.userData)) {
            chooseOrigin(node);
        }
    }

    map.on('moveend', () => {
        if (!contextNode()) syncBuilding();
    });

    // ----------------------------------------------------------------
    // FICHE D'UN LIEU
    // ----------------------------------------------------------------
    function clearRoute() {
        state.activeRoute = null;
        state.activeRouteNodes = [];
        state.activeRoutePaths = [];
        state.groupedSteps = [];
        state.stepIndex = 0;
        lostNode = null;
    }

    function openPlace(node) {
        if (!node) return;
        if (state.screen === 'home') {
            state.searchSnapshot = { query: searchInput.value, scrollTop: resultsScroll.scrollTop, expanded: sheet.level !== 'peek' };
        }
        blurActive();
        state.startNode = null;
        state.finalNode = null;
        clearRoute();
        showPlace(node);
    }

    function showPlace(node) {
        state.targetNode = node;
        state.endNode = node;
        const data = node.userData;
        setBuilding(buildingOfNode(CONFIG.PLANS, data));
        setFloor(data.floor);
        UI.updateFloorChip(String(data.floor));
        UI.renderPlaceCard(data, { onClose: uiBack, onGo: () => openOrigin('new') });
        goTo('place');
        frame('place');
    }

    // ----------------------------------------------------------------
    // "D'OÙ PARS-TU ?"
    // ----------------------------------------------------------------
    const originInput = document.getElementById('origin-input');
    const originClear = document.getElementById('origin-clear');
    const originResultsBox = document.getElementById('origin-results');

    function renderOriginResults(query) {
        const q = (query || '').trim();
        originClear.hidden = q === '';
        if (q === '') {
            hideSearchPins();
            // Champ vide ou vidé : suggestions de départ (repères documentés compris)
            UI.renderSuggestions(originResultsBox, getSuggestedPlaces(nodesData()), pickOrigin);
            return;
        }
        const matches = searchPlaces(nodesData(), q, isOriginCandidate);
        UI.renderResults(originResultsBox, matches, { emptyHint: 'Essaie un numéro de salle proche.', onPick: pickOrigin });
        showSearchPins(matches);
    }

    function pickOrigin(data) {
        const node = nodeById(data.id);
        if (node) chooseOrigin(node);
    }

    function openOrigin(mode) {
        state.originMode = mode;
        const stop = mode === 'stop';
        document.getElementById('origin-title').textContent = stop ? 'Où veux-tu t\'arrêter ?' : 'D\'où pars-tu ?';
        document.querySelector('.origin-hint').textContent = stop
            ? 'Choisis une salle ou un repère, ou touche-le sur le plan. Tu continueras ensuite vers ta destination.'
            : 'Choisis une salle ou un repère, ou touche-le sur le plan. Pas de GPS à l\'intérieur des pavillons.';
        originInput.placeholder = stop ? 'Salle, repère ou lieu d\'arrêt' : 'Salle, repère ou lieu de départ';
        originInput.setAttribute('aria-label', stop ? 'Chercher l\'arrêt' : 'Chercher le départ');
        originInput.value = '';
        renderOriginResults('');
        originResultsBox.parentElement.scrollTop = 0;
        document.getElementById('origin-back').onclick = uiBack;
        goTo('origin');
    }

    originInput.addEventListener('focus', () => sheet.setLevel('full'));
    originInput.addEventListener('input', () => renderOriginResults(originInput.value));
    originClear.addEventListener('click', () => {
        originInput.value = '';
        renderOriginResults('');
        originResultsBox.parentElement.scrollTop = 0;
        originInput.focus();
    });

    // Le départ change ; la destination, la préférence "sans escalier" restent
    function chooseOrigin(node) {
        if (!node) return;
        if (state.originMode === 'stop') {
            chooseStop(node);
            return;
        }
        if (!state.endNode) {
            UI.showToast('Choisis d\'abord une destination.', 'warning');
            showHome();
            return;
        }
        blurActive();
        // Nouveau départ pendant le guidage : le trajet en cours est mis de côté jusqu'au choix confirmé
        if (state.originMode === 'lost' && state.activeRoute && state.startNode && !state.previousTrip) {
            state.previousTrip = { startNode: state.startNode, stepIndex: state.stepIndex, noStairs: state.noStairs };
        }
        const next = applyNewOrigin(
            { originId: null, destinationId: state.endNode.userData.id, noStairs: state.noStairs, stepIndex: state.stepIndex },
            node.userData.id
        );
        state.startNode = node;
        state.stepIndex = next.stepIndex;
        state.originMode = state.previousTrip ? 'change' : 'new';
        openPreview();
    }

    // ----------------------------------------------------------------
    // APERÇU DU TRAJET
    // ----------------------------------------------------------------
    function computeRoute() {
        state.routePrefPmr = state.noStairs; // le routeController lit ce champ
        state.routePrefEnvironment = prefs.environment; // 'indoor' | 'any' | 'outdoor' : pénalise l'autre type de chemin
        return RouteCtrl.calculateRoute(state.startNode, state.endNode);
    }

    function setRoute(route) {
        state.activeRoute = route;
        state.activeRouteNodes = route.nodes;
        state.activeRoutePaths = route.paths;
        state.groupedSteps = groupSteps(RouteCtrl.generateItinerarySteps(route), route.paths.length);
    }

    // Durée de marche estimée : longueur réelle des segments + temps par changement de niveau
    // fromStep : durée restante à partir d'une étape (0 = trajet entier)
    function estimateTripText(fromStep = 0) {
        if (!state.activeRoute) return '';
        const startNodeIndex = fromStep > 0 ? getStepRange(state.groupedSteps, fromStep)[0] : 0;
        const points = state.activeRoute.nodes.slice(startNodeIndex).map(nodeById).filter(Boolean).map(n => ({ lat: n.getLatLng().lat, lng: n.getLatLng().lng, floor: n.userData.floor }));
        const transports = state.groupedSteps
            .filter((step, i) => i >= fromStep && (step.kind === 'elevator' || step.kind === 'stairs'))
            .map(step => ({ kind: step.kind, levels: Math.abs(Number(step.toFloor) - Number(step.fromFloor)) || 1 }));
        return formatDuration(estimateSeconds({ distanceM: pathLengthMeters(points), transports, noStairs: state.noStairs }));
    }

    function openPreview() {
        const startData = dataOf(state.startNode);
        const endData = dataOf(state.endNode);
        const handlers = {
            onBack: uiBack,
            onStart: startGuide,
            onSameEnd: endTrip,
            onToggleVibrate: value => {
                prefs.vibrate = !!value;
                savePrefs(prefs);
                if (value) buzz(20);
            },
            onSetEnvironment: value => {
                prefs.environment = value;
                savePrefs(prefs);
                openPreview();
            },
            onResumePrevious: state.previousTrip ? resumePreviousTrip : null,
            onToggleNoStairs: value => {
                state.noStairs = !!value;
                persistCurrent();
                openPreview();
            },
            onChangeOrigin: () => openOrigin('change'),
            onAddStop: () => openOrigin('stop'),
            onRemoveStop: state.finalNode ? removeStop : null,
            onChangeDestination: () => {
                state.startNode = null;
                clearRoute();
                showHome();
            }
        };
        const base = { origin: startData, destination: endData, finalDestination: state.finalNode ? dataOf(state.finalNode) : null, noStairs: state.noStairs, environment: prefs.environment };

        if (startData && endData && startData.id === endData.id) {
            clearRoute();
            UI.renderPreview({ ...base, groupedSteps: null, mode: 'same', warning: '<strong>Tu es déjà à destination.</strong> Termine le trajet, ou choisis un autre départ.' }, handlers);
            renderPreviewFloors();
            goTo('preview');
            return;
        }

        const route = computeRoute();
        if (!route) {
            // Plus de trajet : on retire l'ancien tracé, l'option reste proposée
            clearRoute();
            UI.renderPreview({
                ...base, groupedSteps: null, mode: 'noroute',
                warning: state.noStairs
                    ? '<strong>Aucun chemin sans escalier</strong> n\'est documenté entre ces deux points. Change le départ ou la destination, ou décoche « Sans escalier (PMR) ».'
                    : '<strong>Aucun chemin trouvé</strong> entre ces deux points. Change le départ ou la destination.'
            }, handlers);
            renderPreviewFloors();
            goTo('preview');
            return;
        }

        setRoute(route);
        state.stepIndex = 0;
        setBuilding(buildingOfNode(CONFIG.PLANS, startData));
        setFloor(startData.floor);
        UI.updateFloorChip(String(startData.floor));
        UI.renderPreview({ ...base, groupedSteps: state.groupedSteps, mode: 'ok', warning: null, durationText: estimateTripText(), vibrate: prefs.vibrate, environment: prefs.environment }, handlers);
        renderPreviewFloors();
        goTo('preview');
        frame('route-all');
    }

    function renderPreviewFloors() {
        const floors = state.activeRoute ? Layer.routeFloors(state.activeRoute) : [];
        UI.renderFloorStrip(document.getElementById('preview-floors'), floors, state.currentFloor, null, floor => {
            showFloor(floor);
            renderPreviewFloors();
            frame('route-floor');
        });
    }

    // ----------------------------------------------------------------
    // GUIDAGE
    // ----------------------------------------------------------------
    function startGuide() {
        if (!state.groupedSteps || state.groupedSteps.length === 0) return;
        state.previousTrip = null;
        rememberDestination(state.finalNode || state.endNode);
        state.stepIndex = 0;
        goTo('guide');
        renderCurrentStep();
    }

    function updateViewingNote() {
        const step = state.groupedSteps[state.stepIndex];
        const floor = stepFloor(step);
        if (state.screen === 'guide' && floor && floor !== state.currentFloor) {
            UI.setViewingNote(`Tu consultes le niveau ${state.currentFloor}. L'étape en cours est au niveau ${floor}.`);
        } else {
            UI.setViewingNote(null);
        }
    }

    function renderGuideFloors() {
        const floors = state.activeRoute ? Layer.routeFloors(state.activeRoute) : [];
        const floor = stepFloor(state.groupedSteps[state.stepIndex]);
        UI.renderFloorStrip(document.getElementById('guide-floors'), floors, state.currentFloor, floor, picked => {
            showFloor(picked);
            renderGuideFloors();
            frame('route-floor');
        });
    }

    function renderCurrentStep() {
        const step = state.groupedSteps[state.stepIndex];
        if (!step) return;
        const floor = stepFloor(step);
        if (floor !== null) {
            setFloor(floor);
            UI.updateFloorChip(floor);
        }
        setBuilding(buildingOfNode(CONFIG.PLANS, step.node ? step.node.userData : null));

        const isLast = state.stepIndex >= state.groupedSteps.length - 1;
        UI.renderGuide(step, state.stepIndex, state.groupedSteps.length, {
            timeText: isLast ? '' : 'reste ' + estimateTripText(state.stepIndex),
            onPrev: prevStep,
            onNext: nextStep,
            onOverview: () => {
                sheet.setLevel('peek');
                frame('route-all');
            },
            onLost: openLost,
            onArrived: openArrived,
            onFloorAck: () => {
                if (step.toFloor !== undefined && step.toFloor !== null) {
                    setFloor(step.toFloor);
                    UI.updateFloorChip(String(step.toFloor));
                }
                nextStep();
            },
            floorAckLabel: step.toFloor !== undefined && step.toFloor !== null ? `Je suis au niveau ${step.toFloor}` : null
        });
        renderGuideFloors();
        redraw();
        updateViewingNote();
        persistCurrent();
        frame('step');
        window.dispatchEvent(new Event('ouqac:step-rendered'));
        UI.announce(`Étape ${state.stepIndex + 1} sur ${state.groupedSteps.length} : ${step.title}${step.detail ? '. ' + step.detail : ''}`);
    }

    function nextStep() {
        if (state.stepIndex < state.groupedSteps.length - 1) {
            state.stepIndex++;
            buzz(20);
            renderCurrentStep();
        }
    }

    // Reculer fait reculer la progression visible : les segments redeviennent "restants"
    function prevStep() {
        if (state.stepIndex > 0) {
            state.stepIndex--;
            renderCurrentStep();
        }
    }

    // ----------------------------------------------------------------
    // "JE ME SUIS PERDU" : recentrage sur le dernier repère confirmé, rien n'est perdu
    // ----------------------------------------------------------------
    function openLost() {
        if (!state.activeRoute) return;
        const info = describeLostState({
            routeNodeIds: state.activeRoute.nodes,
            confirmedNodeIndex: getConfirmedNodeIndex(state.groupedSteps, state.stepIndex),
            stepIndex: state.stepIndex,
            destinationId: state.endNode.userData.id,
            noStairs: state.noStairs
        });
        lostNode = nodeById(info.landmarkNodeId);
        const data = dataOf(lostNode);
        setFloor(data.floor);
        UI.updateFloorChip(String(data.floor));
        setBuilding(buildingOfNode(CONFIG.PLANS, data));
        UI.renderLost(
            { name: data.name || 'Point du trajet sans nom', floor: data.floor, isStart: info.isStart },
            { onResume: resumeGuide, onChangeOrigin: () => openOrigin('lost') }
        );
        goTo('lost');
        frame('lost');
    }

    function resumeGuide() {
        lostNode = null;
        goTo('guide');
        renderCurrentStep();
    }

    // ----------------------------------------------------------------
    // ARRIVÉE ET FIN DE TRAJET
    // ----------------------------------------------------------------
    function openArrived() {
        buzz([60, 40, 60]);
        UI.renderArrived(dataOf(state.endNode), {
            onEnd: endTrip,
            next: state.finalNode ? { name: dataOf(state.finalNode).name, onContinue: continueToFinal } : null
        });
        goTo('arrived');
        // Tout le tracé parcouru (en vert) sur le niveau d'arrivée ; sans trajet connu, vue d'ensemble du campus
        frame(state.activeRoute ? 'route-floor' : 'campus');
    }

    // Arrêt intermédiaire : le trajet vers l'arrêt est un trajet normal ; à l'arrivée on enchaîne
    // avec un second trajet, de l'arrêt vers la destination finale (même préférence « sans escalier »)
    function chooseStop(node) {
        blurActive();
        const final = state.finalNode || state.endNode;
        if (state.startNode && node.userData.id === state.startNode.userData.id) {
            UI.showToast('L\'arrêt est ton point de départ.', 'warning');
            return;
        }
        if (node.userData.id === final.userData.id) {
            UI.showToast('L\'arrêt est déjà ta destination.', 'warning');
            return;
        }
        state.finalNode = final;
        state.endNode = node;
        state.targetNode = node;
        state.originMode = 'new';
        openPreview();
    }

    function removeStop() {
        if (!state.finalNode) return;
        state.endNode = state.finalNode;
        state.targetNode = state.finalNode;
        state.finalNode = null;
        openPreview();
    }

    function continueToFinal() {
        const final = state.finalNode;
        if (!final) return;
        state.startNode = state.endNode;
        state.endNode = final;
        state.targetNode = final;
        state.finalNode = null;
        state.originMode = 'new';
        state.previousTrip = null;
        openPreview();
    }

    // Abandon volontaire du guidage en cours : on demande confirmation (un clic par erreur ferait perdre le trajet)
    async function stopGuidance() {
        const confirmed = await UI.confirmDialog({
            title: 'Arrêter le guidage ?',
            text: 'Le trajet en cours sera abandonné et tu reviendras à l\'accueil.',
            confirmLabel: 'Arrêter',
            cancelLabel: 'Continuer',
            danger: true,
            icon: 'fa-hand'
        });
        if (confirmed) endTrip();
    }

    function endTrip() {
        state.previousTrip = null;
        clearSession();
        UI.clearAnnouncement(); // le lecteur d'écran ne doit plus annoncer « Étape 8 sur 8 » d'un trajet terminé
        showHome({ restore: false });
        frame('campus');
        if (window.ouqacPwa && window.ouqacPwa.pendingUpdate) window.ouqacPwa.applyUpdate();
    }

    // ----------------------------------------------------------------
    // RETOUR
    // ----------------------------------------------------------------
    function goBack() {
        const action = getPopAction(state.screen, state.originMode, Boolean(state.previousTrip));
        if (action.type === 'resume-previous') {
            resumePreviousTrip();
            return;
        }
        if (action.type !== 'go') return;
        const target = action.target;
        if (target === 'home') {
            showHome();
        } else if (target === 'place') {
            // On quitte l'aperçu ou le choix du départ : le trajet calculé est abandonné
            // Avec un arrêt, la fiche est celle de la destination finale : l'arrêt est abandonné
            const back = state.finalNode || state.targetNode || state.endNode;
            state.startNode = null;
            state.finalNode = null;
            clearRoute();
            showPlace(back);
        } else if (target === 'preview') {
            openPreview();
        } else if (target === 'lost') {
            openLost();
        } else if (target === 'guide') {
            resumeGuide();
        }
    }

    // Reprend le trajet mis de côté (même départ, même préférence, même étape)
    function resumePreviousTrip() {
        const prev = state.previousTrip;
        state.previousTrip = null;
        if (!prev) return;
        state.originMode = 'new';
        state.startNode = prev.startNode;
        state.noStairs = prev.noStairs;
        const route = computeRoute();
        if (!route) {
            UI.showMessage('Le trajet précédent ne peut pas être recalculé.');
            state.startNode = null;
            clearRoute();
            showPlace(state.endNode);
            return;
        }
        setRoute(route);
        state.stepIndex = Math.min(Math.max(prev.stepIndex, 0), state.groupedSteps.length - 1);
        goTo('guide');
        renderCurrentStep();
        UI.announce('Trajet précédent repris.');
    }

    // ----------------------------------------------------------------
    // REPRISE
    // ----------------------------------------------------------------
    function restoreSession(session) {
        const end = nodeById(session.destinationId);
        if (!end) return false;
        state.endNode = end;
        state.targetNode = end;
        state.finalNode = session.finalId ? nodeById(session.finalId) : null;
        state.noStairs = !!session.noStairs;
        // Arrêt atteint puis rechargement : on enchaîne vers la destination finale
        if (session.screen === 'arrived' && state.finalNode) {
            continueToFinal();
            return true;
        }
        const start = nodeById(session.originId);
        state.startNode = start;
        if (start && session.screen === 'guide') {
            const route = computeRoute();
            if (route) {
                setRoute(route);
                state.stepIndex = Math.min(Math.max(session.stepIndex || 0, 0), state.groupedSteps.length - 1);
                goTo('guide');
                renderCurrentStep();
                return true;
            }
        }
        if (start && session.screen === 'preview') {
            openPreview();
            return true;
        }
        state.startNode = null;
        showPlace(end);
        return true;
    }

    function offerResume(session) {
        const end = nodeById(session.destinationId);
        if (!end) return false;
        UI.showResumeBanner({
            text: `Vers ${end.userData.name}`,
            onResume: () => {
                UI.hideResumeBanner();
                restoreSession(session);
            },
            onEnd: () => {
                UI.hideResumeBanner();
                endTrip();
            }
        });
        return true;
    }

    // ----------------------------------------------------------------
    // CHARGEMENT INITIAL
    // ----------------------------------------------------------------
    function boot() {
        const initial = buildingAtPoint(CONFIG.PLANS, map.getCenter()) || nearestBuilding(CONFIG.PLANS, map.getCenter()) || CONFIG.BUILDINGS[0].id;
        state.currentBuilding = initial;
        refreshBuildingUi();
        renderHomeResults('');

        const link = parseDestinationParams(window.location.search);
        const data = nodesData();
        const missing = [];
        let from = null;
        let to = null;
        if (link.depuis) {
            const d = findNodeByName(data, link.depuis);
            from = d && nodeById(d.id);
            if (!from) missing.push(link.depuis);
        }
        if (link.vers) {
            const d = findNodeByName(data, link.vers);
            to = d && nodeById(d.id);
            if (!to) missing.push(link.vers);
        }
        if (missing.length > 0) UI.showMessage(`Lieu introuvable : ${missing.join(', ')}`);
        // Raccourci de l'icône (appui long) : seulement sans lien de trajet explicite
        const action = link.depuis || link.vers ? null : parseActionParam(window.location.search);

        // Rechargement d'un lien direct pendant un guidage de la même session : on reprend le trajet en cours
        const saved = loadSession();
        let sameTabNow = false;
        try {
            sameTabNow = window.sessionStorage.getItem(TAB_FLAG) === '1';
        } catch { /* stockage de session indisponible */ }
        const resumeOverLink = shouldResumeOverLink({
            saved, sameTab: sameTabNow, fromId: from ? from.userData.id : null, toId: to ? to.userData.id : null
        });

        if (resumeOverLink && restoreSession(saved)) {
            // trajet repris
        } else if (from && to) {
            state.startNode = from;
            state.endNode = to;
            state.targetNode = to;
            openPreview();
        } else if (to) {
            showPlace(to);
        } else if (action === 'reprendre') {
            const session = loadSession();
            if (!session || !session.destinationId || !restoreSession(session)) {
                clearSession();
                UI.showToast('Aucun trajet à reprendre.');
            }
        } else {
            const session = loadSession();
            let sameTab = false;
            try {
                sameTab = window.sessionStorage.getItem(TAB_FLAG) === '1';
            } catch { /* stockage de session indisponible : on propose la reprise */ }
            if (session && session.destinationId) {
                const auto = shouldAutoResume({ hasSavedTrip: true, sameBrowserSession: sameTab });
                if (auto) {
                    if (!restoreSession(session)) clearSession();
                } else if (!offerResume(session)) {
                    clearSession();
                }
            }
        }
        try {
            window.sessionStorage.setItem(TAB_FLAG, '1');
        } catch { /* ignoré */ }
        syncBuilding();
        bootDone = true;
        // Compte des ouvertures (une par chargement) : le bandeau d'installation attend la deuxième
        prefs.visits = (prefs.visits || 0) + 1;
        savePrefs(prefs);
        refreshInstallUi();
        // Position à l'ouverture : seulement si l'autorisation est déjà accordée (voir locate)
        const nearestKind = { toilettes: 'Toilettes', ascenseur: 'Ascenseur', sortie: 'Sortie' }[action];
        if (nearestKind && state.screen === 'home') {
            // Raccourci "le plus proche" : on attend la position (ou son refus) puis on ouvre la fiche du lieu
            locate({
                auto: true,
                ask: true,
                then: () => {
                    if (state.screen !== 'home') return;
                    const hit = nearbyPlaces().find(item => item.label.startsWith(nearestKind));
                    if (hit) openPlace(nodeById(hit.data.id));
                    else UI.showToast('Aucun lieu de ce type dans ce pavillon.', 'warning');
                }
            });
        } else {
            locate({ auto: true });
        }
    }

    // Premier chargement ou nouvelle tentative : le lien direct et le trajet enregistré sont traités une fois les données prêtes
    async function loadAndBoot() {
        const ok = await loadGraphData(loadAndBoot);
        if (ok) boot();
    }

    // ----------------------------------------------------------------
    // SERVICE WORKER : PRÉPARATION HORS LIGNE ET MISES À JOUR
    // ----------------------------------------------------------------
    if ('serviceWorker' in navigator) UI.setOfflineStatus({ mode: 'loading', text: 'Préparation hors ligne…' });

    window.addEventListener('ouqac:sw-unavailable', () => UI.setOfflineStatus({ mode: 'hidden' }));
    window.addEventListener('ouqac:cache-progress', event => {
        const d = event.detail || {};
        if (!d.total) return;
        UI.setOfflineStatus({ mode: 'loading', text: `Préparation hors ligne… ${Math.round((d.loaded / d.total) * 100)} %` });
    });
    window.addEventListener('ouqac:cache-ready', () => {
        UI.setOfflineStatus({ mode: 'ready', text: 'Disponible hors ligne' });
        setTimeout(() => {
            if (!window.ouqacPwa || !window.ouqacPwa.pendingUpdate) UI.setOfflineStatus({ mode: 'hidden' });
        }, 4000);
    });
    window.addEventListener('ouqac:cache-error', event => {
        const missing = event.detail && event.detail.missing ? event.detail.missing.length : 0;
        UI.setOfflineStatus({
            mode: 'error',
            text: missing ? `Préparation hors ligne incomplète (${missing} fichier${missing > 1 ? 's' : ''})` : 'Préparation hors ligne incomplète',
            actionLabel: 'Réessayer',
            onAction: () => {
                UI.setOfflineStatus({ mode: 'loading', text: 'Nouvelle tentative…' });
                if (window.ouqacPwa) window.ouqacPwa.retry();
            }
        });
    });
    window.addEventListener('ouqac:update-ready', () => {
        const guiding = state.screen === 'guide' || state.screen === 'lost';
        // Pas de rechargement en plein guidage : la mise à jour attend la fin du trajet
        UI.setOfflineStatus({
            mode: 'ready',
            text: guiding ? 'Mise à jour prête, appliquée à la fin du trajet' : 'Mise à jour disponible',
            actionLabel: guiding ? '' : 'Mettre à jour',
            onAction: guiding ? null : () => window.ouqacPwa.applyUpdate()
        });
    });
});
