/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : viewport.js
 * RÔLE : Hauteur réellement visible (clavier, barres du navigateur, zones sûres)
 * ====================================================================
 * * DESCRIPTION :
 * 100vh désigne souvent la plus grande hauteur possible (barre d'adresse
 * repliée) et ne tient pas compte du clavier : une fiche dimensionnée en vh
 * déborde alors sous le clavier. On publie donc la vraie zone visible dans
 * deux variables CSS, tenues à jour par window.visualViewport :
 *   --vvh     hauteur de la fenêtre SANS le clavier, en pixels : le clavier se superpose à la fiche au lieu de la
 *             réduire (la fiche garde la même taille, qu'il soit ouvert ou non)
 *   --vv-top  décalage du haut de la zone visible (iOS fait défiler la page)
 *   --kb      hauteur du clavier (0 quand il est fermé), pour que les listes puissent défiler au-dessus de lui
 * et l'attribut data-compact quand la fenêtre (hors clavier) fait moins de 440 px.
 * Les zones sûres (encoche, barre système) restent gérées en CSS par env().
 * * FONCTIONS PRINCIPALES :
 * - bindViewport(onChange) : applique les variables et prévient à chaque changement.
 **/

// Clavier ouvert si la zone visible a perdu plus de 120 px alors que la mise en page n'a pas bougé et que la page
// n'est pas zoomée (un zoom au pincement réduit aussi la zone visible). Pur : testé dans tests/viewport.test.js.
export function computeViewport({ layoutHeight, visualHeight, offsetTop = 0, scale = 1, fullHeight = 0 }) {
    const base = Math.max(layoutHeight, fullHeight);
    const lost = layoutHeight - visualHeight - offsetTop;
    if (scale <= 1.01 && lost > 120) return { height: Math.round(base), top: Math.round(offsetTop), keyboard: Math.round(lost) };
    let height = Math.round(visualHeight);
    // Barre d'accueil iOS : la zone visible omet parfois quelques pixels, la hauteur plein écran les rend (si pas de clavier)
    if (fullHeight > height && fullHeight - height < 120) height = Math.round(fullHeight);
    return { height, top: Math.round(offsetTop), keyboard: 0 };
}

export function bindViewport(onChange = () => {}) {
    const root = document.documentElement;
    const vv = window.visualViewport;
    let frame = 0;

    // PWA installée (iOS) : visualViewport.height omet parfois la zone sous la barre d'accueil, d'où
    // une bande blanche en bas. 100lvh donne la hauteur plein écran ; on la prend tant qu'aucun
    // clavier n'est ouvert (écart faible avec la zone visible).
    const standalone = window.navigator.standalone === true ||
        (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    let probe = null;
    if (standalone) {
        probe = document.createElement('div');
        probe.setAttribute('aria-hidden', 'true');
        probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:100lvh;visibility:hidden;pointer-events:none';
        document.body.appendChild(probe);
    }

    const apply = () => {
        frame = 0;
        const { height, top, keyboard } = computeViewport({
            layoutHeight: window.innerHeight,
            visualHeight: vv ? vv.height : window.innerHeight,
            offsetTop: vv ? vv.offsetTop : 0,
            scale: vv ? vv.scale : 1,
            fullHeight: probe ? probe.offsetHeight : 0
        });
        root.style.setProperty('--vvh', `${height}px`);
        root.style.setProperty('--vv-top', `${top}px`);
        root.style.setProperty('--kb', `${keyboard}px`);
        root.toggleAttribute('data-keyboard', keyboard > 0);
        // Zone très basse (clavier ouvert, paysage) : la fiche prend toute la hauteur
        root.toggleAttribute('data-compact', height < 440);
        onChange({ height, top, keyboard });
    };
    const schedule = () => {
        if (!frame) frame = requestAnimationFrame(apply);
    };

    if (vv) {
        vv.addEventListener('resize', schedule);
        vv.addEventListener('scroll', schedule);
    }
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    apply();
    // Les changements suivants (clavier, rotation) sont animés par le CSS ; pas le premier calcul
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('vv-animate')));
}
