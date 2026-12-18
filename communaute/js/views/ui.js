/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : ui.js (Views)
 * RÔLE : Composants de rendu (recherche, fiche, aperçu, guidage, arrivée)
 * ====================================================================
 **/

import { CONFIG } from '../config.js';
import { iconForStep } from '../stepGrouper.js';
import { SCREENS } from '../flow.js';
import { buildingOfNode } from '../../../shared/js/buildings.js';
import { landmarkGroup, landmarkGroupLabel, publicLabel } from '../../../shared/js/places.js';

// ===================================
// INDICATEURS ET MESSAGES
// ===================================

export function showLoadingIndicator() {
    document.getElementById('loading-overlay').hidden = false;
}

export function hideLoadingIndicator() {
    document.getElementById('loading-overlay').hidden = true;
}

export function showDataError(message, onRetry) {
    const banner = document.getElementById('data-error');
    document.getElementById('data-error-text').textContent = message;
    document.getElementById('btn-retry-load').onclick = () => onRetry();
    banner.hidden = false;
}

export function hideDataError() {
    document.getElementById('data-error').hidden = true;
}

let messageTimer = null;
export function showMessage(text) {
    const box = document.getElementById('app-message');
    box.textContent = text;
    box.hidden = false;
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => (box.hidden = true), 6000);
}

const TOAST_ICONS = {
    info: 'fa-circle-info',
    success: 'fa-circle-check',
    warning: 'fa-triangle-exclamation',
    error: 'fa-circle-exclamation'
};

export function showToast(text, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    // Les avertissements et erreurs sont annoncés tout de suite par les lecteurs d'écran
    toast.setAttribute('role', type === 'warning' || type === 'error' ? 'alert' : 'status');
    const icon = document.createElement('i');
    icon.className = `fa-solid ${TOAST_ICONS[type] || TOAST_ICONS.info}`;
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = text;
    toast.append(icon, label);
    container.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('visible'));
    setTimeout(() => {
        toast.classList.remove('visible');
        setTimeout(() => toast.remove(), 300);
    }, type === 'info' || type === 'success' ? 3200 : 5000);
}

/**
 * Confirmation dans le style de l'application (remplace window.confirm).
 * Retourne une promesse : true si on confirme, false si on annule (bouton, Échap ou clic hors de la carte).
 * Le focus va d'abord sur "Annuler" : une confirmation destructive ne doit pas partir par erreur.
 */
export function confirmDialog({ title, text, confirmLabel = 'Confirmer', cancelLabel = 'Annuler', danger = false, icon = 'fa-circle-question' }) {
    const dialog = document.getElementById('confirm-dialog');
    if (!dialog || typeof dialog.showModal !== 'function') return Promise.resolve(window.confirm(`${title}\n${text || ''}`));
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-text').textContent = text || '';
    document.getElementById('confirm-icon').innerHTML = `<i class="fa-solid ${icon}"></i>`;
    document.getElementById('confirm-icon').classList.toggle('alert-icon-danger', danger);
    const ok = document.getElementById('confirm-ok');
    const cancel = document.getElementById('confirm-cancel');
    ok.textContent = confirmLabel;
    ok.classList.toggle('btn-danger', danger);
    ok.classList.toggle('btn-primary', !danger);
    cancel.textContent = cancelLabel;
    return new Promise(resolve => {
        let result = false;
        const done = value => { result = value; dialog.close(); };
        const onOk = () => done(true);
        const onCancel = () => done(false);
        const onBackdrop = event => { if (event.target === dialog) done(false); };
        const onClose = () => {
            ok.removeEventListener('click', onOk);
            cancel.removeEventListener('click', onCancel);
            dialog.removeEventListener('click', onBackdrop);
            dialog.removeEventListener('close', onClose);
            resolve(result);
        };
        ok.addEventListener('click', onOk);
        cancel.addEventListener('click', onCancel);
        dialog.addEventListener('click', onBackdrop);
        dialog.addEventListener('close', onClose);
        dialog.showModal();
        cancel.focus();
    });
}

// ===================================
// ÉCRANS (bascule entre les .screen)
// ===================================

export function showScreen(name) {
    if (!SCREENS.includes(name)) return;
    if (name !== 'guide') lastGuideIndex = null; // le premier affichage d'une étape ne glisse pas
    document.querySelectorAll('.screen[data-screen]').forEach(el => {
        el.hidden = el.getAttribute('data-screen') !== name;
    });
    const sheet = document.getElementById('sheet');
    if (sheet) sheet.dataset.screen = name;
}

// ===================================
// STATUT HORS LIGNE
// ===================================

export function setOfflineStatus({ mode, text, actionLabel = '', onAction = null }) {
    const banner = document.getElementById('offline-status');
    const icon = document.getElementById('offline-status-icon');
    const textEl = document.getElementById('offline-status-text');
    const actionBtn = document.getElementById('offline-status-action');

    banner.classList.remove('is-loading', 'is-ready', 'is-error');
    if (mode === 'hidden') {
        banner.hidden = true;
        return;
    }
    banner.hidden = false;
    banner.classList.add(`is-${mode}`);
    textEl.textContent = text;
    void icon;
    if (actionLabel && onAction) {
        actionBtn.hidden = false;
        actionBtn.textContent = actionLabel;
        actionBtn.onclick = onAction;
    } else {
        actionBtn.hidden = true;
        actionBtn.onclick = null;
    }
}

// ===================================
// SÉLECTEURS DE PAVILLON ET DE NIVEAU
// ===================================

function menuItem(label, { active, badge, badgeClass = '', onClick }) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'menu-item' + (active ? ' is-active' : '');
    btn.setAttribute('role', 'menuitemradio');
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
    const text = document.createElement('span');
    text.textContent = label;
    btn.appendChild(text);
    if (badge) {
        const tag = document.createElement('span');
        tag.className = `menu-badge ${badgeClass}`;
        tag.textContent = badge;
        btn.appendChild(tag);
    }
    btn.addEventListener('click', onClick);
    return btn;
}

// Niveaux du pavillon courant : [{ floor, plan, guidance }]. "Guidage" = le graphe contient des nœuds à ce niveau.
export function renderFloorMenu(availability, current, onPick) {
    const menu = document.getElementById('floor-menu');
    menu.innerHTML = '';
    document.getElementById('floor-current').textContent = current;
    [...availability].sort((a, b) => Number(b.floor) - Number(a.floor)).forEach(item => {
        menu.appendChild(menuItem(`Niveau ${item.floor}`, {
            active: String(item.floor) === String(current),
            badge: item.guidance ? 'Guidage' : 'Plan seul',
            badgeClass: item.guidance ? 'is-guided' : '',
            onClick: () => { toggleMenu('floor', false); onPick(item.floor); }
        }));
    });
}

export function renderBuildingMenu(buildings, currentId, onPick) {
    const menu = document.getElementById('building-menu');
    menu.innerHTML = '';
    const current = buildings.find(b => b.id === currentId);
    // Pastille compacte : la partie distinctive du nom d'abord ; le nom complet reste dans le menu et le nom accessible
    const shortName = current ? current.name.replace(/^Pavillon\s+/i, '') : 'Pavillon';
    document.getElementById('building-name').textContent = shortName;
    document.getElementById('btn-building-picker').setAttribute('aria-label', current ? `Pavillon : ${current.name}. Changer de pavillon` : 'Changer de pavillon');
    buildings.forEach(building => {
        menu.appendChild(menuItem(building.name, {
            active: building.id === currentId,
            badge: `${building.floors.length} niv.`,
            onClick: () => { toggleMenu('building', false); onPick(building.id); }
        }));
    });
}

export function toggleMenu(which, visible) {
    ['building', 'floor'].forEach(name => {
        const menu = document.getElementById(`${name}-menu`);
        const button = document.getElementById(`btn-${name}-picker`);
        const show = name === which ? (visible === undefined ? menu.hidden : visible) : false;
        const wasHidden = menu.hidden;
        menu.hidden = !show;
        button.setAttribute('aria-expanded', show ? 'true' : 'false');
        // Ouverture au clavier : le focus passe sur l'élément choisi ; il revient sur le bouton à la fermeture
        if (show && wasHidden) {
            const target = menu.querySelector('.menu-item.is-active') || menu.querySelector('.menu-item');
            if (target) target.focus({ preventScroll: true });
        } else if (!show && !wasHidden && menu.contains(document.activeElement)) {
            button.focus({ preventScroll: true });
        }
    });
}

// Clavier des menus : flèches, Début/Fin, Échap (ferme et rend le focus au bouton)
export function bindMenuKeys() {
    ['building', 'floor'].forEach(name => {
        const menu = document.getElementById(`${name}-menu`);
        const button = document.getElementById(`btn-${name}-picker`);
        menu.addEventListener('keydown', event => {
            const items = [...menu.querySelectorAll('.menu-item')];
            const i = items.indexOf(document.activeElement);
            let next = null;
            if (event.key === 'ArrowDown') next = items[(i + 1) % items.length];
            else if (event.key === 'ArrowUp') next = items[(i - 1 + items.length) % items.length];
            else if (event.key === 'Home') next = items[0];
            else if (event.key === 'End') next = items[items.length - 1];
            else if (event.key === 'Escape') {
                event.preventDefault();
                toggleMenu(null, false);
                button.focus({ preventScroll: true });
                return;
            }
            if (next) {
                event.preventDefault();
                next.focus({ preventScroll: true });
            }
        });
    });
}

export function updateFloorChip(floor) {
    document.getElementById('floor-current').textContent = floor;
    document.querySelectorAll('#floor-menu .menu-item').forEach(el => {
        const active = el.firstChild.textContent === `Niveau ${floor}`;
        el.classList.toggle('is-active', active);
        el.setAttribute('aria-checked', active ? 'true' : 'false');
    });
}

// Niveaux d'un trajet : consulter un niveau ne fait pas avancer le guidage
export function renderFloorStrip(container, floors, viewedFloor, stepFloor, onPick) {
    container.innerHTML = '';
    container.hidden = floors.length < 2;
    floors.forEach(floor => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'floor-btn' + (stepFloor !== null && String(floor) === String(stepFloor) ? ' is-step' : '');
        btn.setAttribute('aria-pressed', String(floor) === String(viewedFloor) ? 'true' : 'false');
        btn.textContent = `Niveau ${floor}`;
        btn.addEventListener('click', () => onPick(floor));
        container.appendChild(btn);
    });
}

// ===================================
// RÉSULTATS DE RECHERCHE
// ===================================

export function renderResults(container, nodesData, { onPick, emptyHint = null } = {}) {
    container.innerHTML = '';
    if (nodesData.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'results-empty';
        empty.innerHTML = `
            <i class="fa-regular fa-face-frown" aria-hidden="true"></i>
            <strong>Aucun résultat</strong>
            ${emptyHint ? `<small>${emptyHint}</small>` : ''}
        `;
        container.appendChild(empty);
        return;
    }
    nodesData.forEach(data => {
        container.appendChild(renderResultItem(data, onPick));
    });
}

// Recherche vide : lieux courants (ou, à défaut, repères nommés du graphe). Jamais "Aucun résultat".
export function renderSuggestions(container, suggestion, onPick, { recents = [], onClearRecents = null, nearby = [] } = {}) {
    container.innerHTML = '';
    const { source, places } = suggestion;
    if (places.length === 0) {
        const note = document.createElement('p');
        note.className = 'results-empty';
        note.textContent = 'Tape un numéro de salle (par exemple V2-1450) ou un mot-clé.';
        container.appendChild(note);
        return;
    }
    if (nearby.length > 0) {
        const nt = document.createElement('h3');
        nt.className = 'results-title';
        nt.textContent = 'Le plus proche';
        container.appendChild(nt);
        nearby.forEach(item => container.appendChild(renderResultItem(item.data, onPick, { name: item.label, meta: item.meta })));
    }
    if (recents.length > 0) {
        const head = document.createElement('div');
        head.className = 'recents-head';
        const rt = document.createElement('h3');
        rt.className = 'results-title';
        rt.textContent = 'Récents';
        head.appendChild(rt);
        if (onClearRecents) {
            const clear = document.createElement('button');
            clear.type = 'button';
            clear.className = 'recents-clear';
            clear.textContent = 'Effacer';
            clear.setAttribute('aria-label', 'Effacer les lieux récents');
            clear.addEventListener('click', onClearRecents);
            head.appendChild(clear);
        }
        container.appendChild(head);
        recents.forEach(data => container.appendChild(renderResultItem(data, onPick)));
    }
    const title = document.createElement('h3');
    title.className = 'results-title';
    title.textContent = 'Lieux courants';
    container.appendChild(title);
    let lastGroup = null;
    places.forEach(data => {
        if (source === 'landmarks') {
            const group = landmarkGroup(data);
            if (group !== lastGroup) {
                const sub = document.createElement('h4');
                sub.className = 'results-title is-sub';
                sub.textContent = landmarkGroupLabel(group);
                container.appendChild(sub);
                lastGroup = group;
            }
        }
        container.appendChild(renderResultItem(data, onPick));
    });
}

function renderResultItem(data, onPick, override = {}) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'result-item';
    btn.setAttribute('role', 'option');

    const iconWrap = document.createElement('span');
    iconWrap.className = 'result-icon';
    let iconClass = 'fa-door-closed';
    if (data.type === 'wc') { iconClass = 'fa-restroom'; iconWrap.classList.add('is-wc'); }
    else if (data.featured) { iconClass = 'fa-star'; iconWrap.classList.add('is-featured'); }
    else if (data.type === 'ascenseur') iconClass = 'fa-elevator';
    else if (data.type === 'escalier') iconClass = 'fa-stairs';
    else if (landmarkGroup(data) === 'entrees') { iconClass = 'fa-door-open'; iconWrap.classList.add('is-entrance'); }
    else if (landmarkGroup(data) === 'passerelles') { iconClass = 'fa-bridge'; iconWrap.classList.add('is-entrance'); }
    iconWrap.innerHTML = `<i class="fa-solid ${iconClass}" aria-hidden="true"></i>`;

    const body = document.createElement('span');
    body.className = 'result-body';
    body.innerHTML = `
        <span class="result-name"></span>
        <span class="result-meta"></span>
    `;
    body.querySelector('.result-name').textContent = override.name || publicLabel(data) || data.name || '(sans nom)';
    body.querySelector('.result-meta').textContent = override.meta || describeNode(data);

    const chev = document.createElement('span');
    chev.className = 'result-chev';
    chev.innerHTML = '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>';

    btn.appendChild(iconWrap);
    btn.appendChild(body);
    btn.appendChild(chev);

    btn.addEventListener('click', () => onPick(data));
    return btn;
}

function describeNode(data) {
    const parts = [];
    if (data.pavilion) return `Pavillon ${data.pavilion} · plan intérieur non disponible`;
    if (data.type === 'wc') parts.push('Toilettes');
    else if (data.type === 'salle') parts.push('Salle');
    else if (data.type === 'ascenseur') parts.push('Ascenseur');
    else if (data.type === 'escalier') parts.push('Escalier');
    if (data.floor !== undefined && data.floor !== '') parts.push(`Niveau ${data.floor}`);
    // Repères sans nom propre (sorties, passerelles...) : le pavillon les distingue
    if (data.type !== 'salle' && data.type !== 'wc' && publicLabel(data) && publicLabel(data) !== data.name) {
        const id = buildingOfNode(CONFIG.PLANS, data);
        const b = (CONFIG.BUILDINGS || []).find(x => x.id === id);
        if (b) parts.push(b.name.replace(/^Pavillon\s+/i, ''));
    }
    if (data.featured) {
        const cat = CONFIG.PLACE_CATEGORIES.find(c => c.id === data.category);
        if (cat) parts.push(cat.label);
    }
    return parts.join(' · ');
}

// ===================================
// FICHE D'UN LIEU
// ===================================

export function renderPlaceCard(node, { onClose, onGo }) {
    const name = document.getElementById('place-name');
    const sub = document.getElementById('place-sub');
    const meta = document.getElementById('place-meta');
    const btnGo = document.getElementById('btn-go');
    const btnClose = document.getElementById('place-close');

    name.textContent = node.name || '(sans nom)';

    const typeLabel = ({
        salle: 'Salle',
        wc: 'Toilettes',
        ascenseur: 'Ascenseur',
        escalier: 'Escalier',
        couloir: 'Repère'
    })[node.type] || 'Lieu';
    sub.textContent = node.pavilion ? `Pavillon ${node.pavilion} · plan intérieur non disponible` : `${typeLabel} · Niveau ${node.floor}`;

    const items = [];
    if (node.featured) {
        const cat = CONFIG.PLACE_CATEGORIES.find(c => c.id === node.category);
        if (cat) items.push(['Catégorie', cat.label]);
    }
    if (Array.isArray(node.keywords) && node.keywords.length) {
        items.push(['Mots-clés', node.keywords.join(', ')]);
    }

    meta.innerHTML = '';
    items.forEach(([k, v]) => {
        const dt = document.createElement('dt');
        dt.textContent = k;
        const dd = document.createElement('dd');
        dd.textContent = v;
        meta.appendChild(dt);
        meta.appendChild(dd);
    });

    btnClose.onclick = onClose;
    btnGo.onclick = onGo;
}

// ===================================
// APERÇU DE L'ITINÉRAIRE
// ===================================

/**
 * mode : 'ok' (trajet calculé), 'noroute' (aucun chemin), 'same' (départ = destination).
 * Les actions de pied de fiche suivent le mode : démarrer seulement si le trajet existe.
 */
const ENV_NOTES = {
    indoor: 'Passe par l\'intérieur des pavillons quand c\'est possible, et ne sort que si c\'est nécessaire.',
    any: 'Prend le trajet le plus court, qu\'il passe par l\'intérieur ou par l\'extérieur.',
    outdoor: 'Préfère les chemins extérieurs (cours, trottoirs) quand ils existent.'
};

export function renderPreview({ origin, destination, finalDestination, groupedSteps, warning, noStairs, mode, durationText, vibrate, environment }, handlers) {
    document.getElementById('preview-from').textContent = origin ? origin.name : '—';
    document.getElementById('preview-to').textContent = destination ? destination.name : '—';
    // Avec un arrêt, la destination affichée est l'arrêt ; la destination finale suit
    document.getElementById('preview-final-row').hidden = !finalDestination;
    document.getElementById('preview-final-sep').hidden = !finalDestination;
    document.getElementById('preview-final').textContent = finalDestination ? finalDestination.name : '';
    document.getElementById('preview-title').textContent = finalDestination ? 'Aperçu : première partie' : 'Aperçu du trajet';

    const timeEl = document.getElementById('preview-time');
    timeEl.hidden = !durationText;
    document.getElementById('preview-time-text').textContent = durationText ? `${durationText} à pied` : '';
    const stats = document.getElementById('preview-stats');
    stats.innerHTML = '';
    if (groupedSteps && groupedSteps.length) {
        const floors = new Set(groupedSteps.map(s => s.toFloor || (s.node && s.node.userData ? s.node.userData.floor : null)).filter(Boolean));
        stats.appendChild(chip('fa-shoe-prints', `${groupedSteps.length} étapes`));
        // « 2 niveaux » prêtait à confusion avec les boutons de niveau (2, 3, 4) : on dit d'où et jusqu'où l'on va
        const fromFloor = origin && origin.floor !== undefined ? String(origin.floor) : null;
        const toFloor = destination && destination.floor !== undefined ? String(destination.floor) : null;
        if (floors.size > 1) {
            stats.appendChild(chip('fa-layer-group', fromFloor && toFloor && fromFloor !== toFloor
                ? `Du niveau ${fromFloor} au niveau ${toFloor}`
                : `${floors.size} niveaux visités`));
        }
        if (groupedSteps.some(s => s.kind === 'stairs')) stats.appendChild(chip('fa-stairs', 'Escaliers'));
        else if (groupedSteps.some(s => s.kind === 'elevator')) stats.appendChild(chip('fa-elevator', 'Ascenseur'));
    }

    const toggle = document.getElementById('pref-no-stairs');
    toggle.checked = !!noStairs;
    toggle.onchange = () => handlers.onToggleNoStairs(toggle.checked);
    const env = ENV_NOTES[environment] ? environment : 'indoor';
    document.querySelectorAll('#pref-environment .seg-btn').forEach(btn => {
        btn.setAttribute('aria-checked', String(btn.dataset.env === env));
        btn.onclick = () => { if (btn.dataset.env !== env && handlers.onSetEnvironment) handlers.onSetEnvironment(btn.dataset.env); };
    });
    document.getElementById('env-note').textContent = ENV_NOTES[env];
    const vib = document.getElementById('pref-vibrate');
    vib.checked = vibrate !== false;
    vib.onchange = () => handlers.onToggleVibrate && handlers.onToggleVibrate(vib.checked);

    const stepsBox = document.getElementById('preview-steps');
    stepsBox.innerHTML = '';
    (groupedSteps || []).forEach((step, i) => {
        const row = document.createElement('div');
        row.className = 'preview-step';
        const num = document.createElement('span');
        num.className = 'step-num';
        num.textContent = String(i + 1);
        const text = document.createElement('span');
        const main = document.createElement('strong');
        main.textContent = step.title;
        text.appendChild(main);
        if (step.detail) {
            const sub = document.createElement('span');
            sub.className = 'preview-step-detail';
            sub.textContent = step.detail;
            text.appendChild(sub);
        }
        row.appendChild(num);
        row.appendChild(text);
        stepsBox.appendChild(row);
    });

    const err = document.getElementById('preview-error');
    err.hidden = !warning;
    err.innerHTML = warning || '';

    const btnStart = document.getElementById('btn-start');
    const btnOrigin = document.getElementById('btn-change-origin');
    const btnDest = document.getElementById('btn-change-destination');
    const btnSameEnd = document.getElementById('btn-same-end');
    const btnResumePrev = document.getElementById('btn-resume-previous');
    btnStart.hidden = mode !== 'ok';
    btnSameEnd.hidden = mode !== 'same';
    btnResumePrev.hidden = !handlers.onResumePrevious;
    btnDest.hidden = mode === 'ok' || mode === 'same';
    // Départ impossible ou identique : changer le départ devient l'action principale
    btnOrigin.classList.toggle('btn-primary', mode === 'noroute' && !handlers.onResumePrevious);
    btnOrigin.classList.toggle('btn-ghost', mode !== 'noroute' || Boolean(handlers.onResumePrevious));

    document.getElementById('preview-back').onclick = handlers.onBack;
    btnStart.onclick = handlers.onStart;
    btnSameEnd.onclick = handlers.onSameEnd;
    btnResumePrev.onclick = handlers.onResumePrevious || null;
    btnOrigin.onclick = handlers.onChangeOrigin;
    btnDest.onclick = handlers.onChangeDestination;

    // Chaque point du trajet se touche pour être changé : départ, destination (ou arrêt), puis destination finale
    const withStop = Boolean(finalDestination);
    const pointFrom = document.getElementById('point-from');
    const pointTo = document.getElementById('point-to');
    const pointFinal = document.getElementById('preview-final-row');
    pointFrom.onclick = handlers.onChangeOrigin;
    pointFrom.setAttribute('aria-label', `Départ : ${origin ? origin.name : 'non choisi'}. Changer le départ`);
    pointTo.onclick = withStop ? (handlers.onAddStop || null) : handlers.onChangeDestination;
    pointTo.setAttribute('aria-label', `${withStop ? 'Arrêt' : 'Destination'} : ${destination ? destination.name : 'non choisie'}. ${withStop ? 'Changer l\'arrêt' : 'Changer la destination'}`);
    pointFinal.onclick = handlers.onChangeDestination;
    pointFinal.setAttribute('aria-label', `Destination finale : ${finalDestination ? finalDestination.name : ''}. Changer la destination`);

    // Arrêt intermédiaire : proposé seulement sur un trajet valide, hors reprise d'un trajet précédent
    const btnAddStop = document.getElementById('btn-add-stop');
    const btnRemoveStop = document.getElementById('btn-remove-stop');
    btnAddStop.hidden = mode !== 'ok' || Boolean(handlers.onResumePrevious) || !handlers.onAddStop;
    document.getElementById('btn-add-stop-label').textContent = finalDestination ? 'Changer l\'arrêt' : 'Ajouter un arrêt';
    btnRemoveStop.hidden = !finalDestination || !handlers.onRemoveStop;
    btnAddStop.onclick = handlers.onAddStop || null;
    btnRemoveStop.onclick = handlers.onRemoveStop || null;
}

function chip(iconClass, label) {
    const el = document.createElement('span');
    el.className = 'stat-chip';
    el.innerHTML = `<i class="fa-solid ${iconClass}" aria-hidden="true"></i><span></span>`;
    el.querySelector('span').textContent = label;
    return el;
}

// ===================================
// GUIDAGE
// ===================================

// Le contenu de l'étape glisse et se fond à chaque changement (vers l'avant ou l'arrière), au lieu d'être remplacé d'un coup
let lastGuideIndex = null;
function animateGuideCard(index) {
    const card = document.getElementById('guide-card');
    const direction = lastGuideIndex === null || index === lastGuideIndex ? 0 : index > lastGuideIndex ? 1 : -1;
    lastGuideIndex = index;
    if (!direction) return;
    card.style.setProperty('--swap-x', `${direction * 14}px`);
    card.classList.remove('is-swapping');
    void card.offsetWidth; // relance l'animation
    card.classList.add('is-swapping');
}

export function resetGuideAnimation() {
    lastGuideIndex = null;
}

export function renderGuide(step, index, total, { timeText, onPrev, onNext, onOverview, onLost, onArrived, onFloorAck, floorAckLabel }) {
    animateGuideCard(index);
    document.getElementById('guide-progress').textContent = `Étape ${index + 1} sur ${total}${timeText ? ` · ${timeText}` : ''}`;
    document.getElementById('guide-title').textContent = step.title;
    const detailEl = document.getElementById('guide-detail');
    detailEl.textContent = step.detail || '';
    detailEl.hidden = !step.detail;
    document.getElementById('guide-icon').innerHTML = `<i class="fa-solid ${iconForStep(step)}" aria-hidden="true"></i>`;

    const btnPrev = document.getElementById('btn-prev');
    const btnNext = document.getElementById('btn-next');
    const btnArrived = document.getElementById('btn-arrived');
    btnPrev.disabled = index <= 0;
    btnPrev.onclick = onPrev;
    btnArrived.onclick = onArrived;

    const isArrival = step.kind === 'arrive' || index === total - 1;
    const isLevelChange = (step.kind === 'elevator' || step.kind === 'stairs') && Boolean(step.toFloor);
    btnNext.hidden = isArrival;
    btnArrived.hidden = !isArrival;

    // Changement d'étage : l'action principale du pied fixe devient la confirmation du niveau
    document.getElementById('next-label').textContent = isLevelChange
        ? (floorAckLabel || `Je suis au niveau ${step.toFloor}`)
        : 'Étape suivante';
    document.getElementById('next-icon').className = `fa-solid ${isLevelChange ? 'fa-check' : 'fa-arrow-right'}`;
    btnNext.classList.toggle('is-level-ack', isLevelChange);
    btnNext.onclick = isLevelChange && onFloorAck ? onFloorAck : onNext;

    document.getElementById('btn-overview').onclick = onOverview;
    document.getElementById('btn-lost').onclick = onLost;
}

// Note affichée quand on consulte un autre niveau que celui de l'étape
export function setViewingNote(text) {
    const note = document.getElementById('viewing-note');
    note.hidden = !text;
    note.textContent = text || '';
}

// ===================================
// "JE ME SUIS PERDU"
// ===================================

export function renderLost({ name, floor, isStart }, { onResume, onChangeOrigin }) {
    document.getElementById('lost-name').textContent = name || '—';
    document.getElementById('lost-floor').textContent = `Niveau ${floor}${isStart ? ' · ton point de départ' : ''}`;
    document.getElementById('btn-lost-resume').onclick = onResume;
    document.getElementById('btn-lost-origin').onclick = onChangeOrigin;
}

// ===================================
// ARRIVÉE
// ===================================

// next : { name, onContinue } quand un arrêt est atteint et que la destination finale reste à rejoindre
export function renderArrived(node, { onEnd, next = null }) {
    document.getElementById('arrived-name').textContent = node ? node.name : '—';
    document.getElementById('arrived-title').textContent = next ? 'Arrêt atteint' : 'Tu es arrivé(e)';
    const btnContinue = document.getElementById('btn-continue');
    btnContinue.hidden = !next;
    if (next) {
        document.getElementById('btn-continue-label').textContent = `Continuer vers ${next.name}`;
        btnContinue.onclick = next.onContinue;
    } else {
        btnContinue.onclick = null;
    }
    const btnEnd = document.getElementById('btn-end');
    btnEnd.onclick = onEnd;
    btnEnd.textContent = next ? 'Terminer ici' : 'Terminer';
    btnEnd.classList.toggle('btn-primary', !next);
    btnEnd.classList.toggle('btn-ghost', Boolean(next));
}

// ===================================
// BANNIÈRE DE REPRISE
// ===================================

export function showResumeBanner({ text, onResume, onEnd }) {
    const banner = document.getElementById('resume-banner');
    document.getElementById('resume-text').textContent = text;
    document.getElementById('btn-resume').onclick = onResume;
    document.getElementById('btn-end-resume').onclick = onEnd;
    banner.hidden = false;
}

export function hideResumeBanner() {
    document.getElementById('resume-banner').hidden = true;
}

// ===================================
// ACCESSIBILITÉ : ANNONCES ET FOCUS
// ===================================

const TITLE_IDS = { place: 'place-name', origin: 'origin-title', preview: 'preview-title', guide: 'guide-title', lost: 'lost-name', arrived: 'arrived-title' };

// Zone d'annonce (lecteur d'écran) : le texte est réécrit pour être relu même s'il est identique
export function clearAnnouncement() {
    const el = document.getElementById('sr-status');
    if (el) el.textContent = '';
}

export function announce(text) {
    const el = document.getElementById('sr-status');
    if (!el) return;
    el.textContent = '';
    setTimeout(() => { el.textContent = text; }, 30);
}

// Le titre du nouvel écran prend le focus : le lecteur d'écran annonce où l'on est
export function focusScreenTitle(screen) {
    const el = document.getElementById(TITLE_IDS[screen]);
    if (el) el.focus({ preventScroll: true });
}
