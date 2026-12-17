/**
 * ContextMenu - shows the items it is given and emits the chosen action, so it
 * never calls other components directly.
 */

import { EventBus, Events } from '../core/EventBus.js';

export class ContextMenu {
    constructor() {
        this.eventBus = EventBus.getInstance();
        this.menu = document.createElement('div');
        this.menu.className = 'menu menu--context';
        this.menu.setAttribute('role', 'menu');
        this.menu.hidden = true;
        document.body.appendChild(this.menu);

        this.eventBus.on(Events.SHOW_CONTEXT_MENU, ({ items, x, y }) => this.show(items, x, y));
        const hide = () => { this.menu.hidden = true; };
        window.addEventListener('pointerdown', e => { if (!this.menu.contains(e.target)) hide(); }, true);
        window.addEventListener('blur', hide);
        window.addEventListener('resize', hide);
        window.addEventListener('wheel', hide, { passive: true });
        window.addEventListener('keydown', e => this.#key(e), true);
    }

    #key(e) {
        if (this.menu.hidden) return;
        const items = Array.from(this.menu.querySelectorAll('button:not(:disabled)'));
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (e.key === 'Escape') this.menu.hidden = true;
        else if (step) items.at((items.indexOf(document.activeElement) + step + items.length) % items.length)?.focus();
        else return;
        e.preventDefault();
        e.stopPropagation();
    }

    /** @param {Array<Object|null>} items - null is a separator */
    show(items, x, y) {
        this.menu.replaceChildren(...items.map(item => {
            if (!item) {
                const line = document.createElement('div');
                line.className = 'menu__separator';
                return line;
            }
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `menu__item${item.danger ? ' menu__item--danger' : ''}`;
            button.setAttribute('role', 'menuitem');
            button.disabled = !!item.disabled;
            const label = document.createElement('span');
            label.textContent = item.label;
            const shortcut = document.createElement('kbd');
            shortcut.textContent = item.shortcut || '';
            button.append(label, shortcut);
            button.addEventListener('click', () => {
                this.menu.hidden = true;
                this.eventBus.emit(Events.APP_ACTION, { action: item.action });
            });
            return button;
        }));
        this.menu.hidden = false;
        const { width, height } = this.menu.getBoundingClientRect();
        this.menu.style.left = `${Math.max(4, Math.min(x, innerWidth - width - 8))}px`;
        this.menu.style.top = `${Math.max(4, Math.min(y, innerHeight - height - 8))}px`;
    }
}
