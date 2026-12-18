/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : sheet.js
 * RÔLE : Fiche basse à trois hauteurs utiles (peek / mid / full)
 * ====================================================================
 * * DESCRIPTION :
 * La fiche se manipule au doigt par sa poignée UNIQUEMENT (glisser vers le
 * haut ou le bas) et avec des commandes accessibles : la poignée est un vrai
 * bouton (clic ou Entrée = palier suivant), et les flèches du clavier la
 * montent ou la descendent. Le contenu de la fiche défile seul : un geste sur
 * une liste de résultats ne déplace jamais la fiche.
 * Les hauteurs sont calculées en CSS à partir de --vvh (viewport.js), pas de 100vh.
 *
 *  - peek : la barre de recherche ou la consigne en cours ;
 *  - mid  : fiche, aperçu ou guidage complets ;
 *  - full : recherche avec clavier ouvert, longues listes.
 * * FONCTIONS PRINCIPALES :
 * - setLevel(level) / expandAtLeast(level) / collapseAtMost(level)
 * - settled() : promesse résolue quand la hauteur a fini de changer, pour
 *   mesurer la zone libre de la carte avec la mise en page définitive.
 **/

const LEVELS = ['peek', 'mid', 'full'];
const LEVEL_LABELS = { peek: 'réduite', mid: 'moyenne', full: 'agrandie' };

export class Sheet {
    constructor(element) {
        this.el = element;
        this.handle = element.querySelector('.sheet-handle');
        this.grab = element.querySelector('.sheet-grab');
        this.level = 'peek';
        this.listeners = new Set();
        this._bind();
        this._label();
    }

    onChange(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
    }

    setLevel(level) {
        if (!LEVELS.includes(level) || this.level === level) return;
        this.el.classList.remove('sheet-peek', 'sheet-mid', 'sheet-full');
        this.el.classList.add(`sheet-${level}`);
        this.level = level;
        this._label();
        this._pending = this._wait();
        this.listeners.forEach(fn => fn(level));
    }

    expandAtLeast(level) {
        if (LEVELS.indexOf(level) > LEVELS.indexOf(this.level)) this.setLevel(level);
    }

    collapseAtMost(level) {
        if (LEVELS.indexOf(level) < LEVELS.indexOf(this.level)) this.setLevel(level);
    }

    step(direction) {
        const next = LEVELS[LEVELS.indexOf(this.level) + direction];
        if (next) this.setLevel(next);
    }

    // Hauteur définitive : attend la fin de la transition en cours (ou deux images si rien ne bouge)
    settled() {
        return this._pending || new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }

    _wait() {
        const promise = new Promise(resolve => {
            const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            let done = false;
            const finish = () => {
                if (done) return;
                done = true;
                this.el.removeEventListener('transitionend', onEnd);
                // Page en arrière-plan : la transition peut ne jamais avancer, on force l'état final avant de mesurer
                if (this.el.getAnimations) this.el.getAnimations().forEach(animation => animation.finish());
                setTimeout(resolve, 0);
            };
            const onEnd = event => {
                if (event.target === this.el && event.propertyName === 'height') finish();
            };
            this.el.addEventListener('transitionend', onEnd);
            setTimeout(finish, reduced ? 30 : 420);
        });
        promise.then(() => { if (this._pending === promise) this._pending = null; });
        return promise;
    }

    _label() {
        this.handle.setAttribute('aria-label', `Fiche ${LEVEL_LABELS[this.level]}. Activer pour changer sa hauteur.`);
        this.handle.setAttribute('aria-expanded', this.level === 'peek' ? 'false' : 'true');
    }

    _bind() {
        // Commande accessible : un appui fait monter la fiche d'un palier, puis la ramène en bas
        this.handle.addEventListener('click', () => {
            if (this._dragged) {
                this._dragged = false;
                return;
            }
            if (this.level === 'full') this.setLevel('peek');
            else this.step(1);
        });
        this.handle.addEventListener('keydown', event => {
            if (event.key === 'ArrowUp') { event.preventDefault(); this.step(1); }
            else if (event.key === 'ArrowDown') { event.preventDefault(); this.step(-1); }
        });

        // Glisser : uniquement depuis la zone de la poignée
        let startY = 0;
        let lastY = 0;
        let active = false;
        const THRESHOLD = 40;

        this.grab.addEventListener('pointerdown', event => {
            active = true;
            startY = lastY = event.clientY;
            this._dragged = false;
            this.grab.setPointerCapture(event.pointerId);
        });
        this.grab.addEventListener('pointermove', event => {
            if (!active) return;
            lastY = event.clientY;
            if (Math.abs(lastY - startY) > 6) this._dragged = true;
        });
        const end = () => {
            if (!active) return;
            active = false;
            const delta = lastY - startY;
            if (delta <= -THRESHOLD) this.step(1);
            else if (delta >= THRESHOLD) this.step(-1);
        };
        this.grab.addEventListener('pointerup', end);
        this.grab.addEventListener('pointercancel', () => { active = false; });
    }
}
