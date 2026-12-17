/**
 * ContextMenu - right-click menu for the canvas.
 * Shows the items it is given ('ui:showContextMenu') and emits the chosen
 * action as Events.APP_ACTION, so it never calls other components directly.
 */

import { EventBus, Events } from '../core/EventBus.js';

export class ContextMenu {
    constructor() {
        this.eventBus = EventBus.getInstance();
        this.menu = document.createElement('div');
        this.menu.className = 'context-menu';
        this.menu.setAttribute('role', 'menu');
        this.menu.hidden = true;
        document.body.appendChild(this.menu);

        this.eventBus.on('ui:showContextMenu', ({ items, x, y }) => this.show(items, x, y));

        const hide = () => this.hide();
        window.addEventListener('mousedown', (e) => {
            if (!this.menu.contains(e.target)) hide();
        });
        window.addEventListener('blur', hide);
        window.addEventListener('resize', hide);
        window.addEventListener('keydown', (e) => {
            if (!this.menu.hidden && e.key === 'Escape') hide();
        });
    }

    show(items, x, y) {
        this.menu.replaceChildren();
        items.forEach(item => {
            if (item.separator) {
                this.menu.appendChild(Object.assign(document.createElement('div'), { className: 'context-menu__separator' }));
                return;
            }
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `context-menu__item${item.danger ? ' context-menu__item--danger' : ''}`;
            btn.setAttribute('role', 'menuitem');
            btn.disabled = !!item.disabled;
            const label = document.createElement('span');
            label.textContent = item.label;
            btn.appendChild(label);
            if (item.shortcut) {
                const sc = document.createElement('span');
                sc.className = 'context-menu__shortcut';
                sc.textContent = item.shortcut;
                btn.appendChild(sc);
            }
            btn.addEventListener('click', () => {
                this.hide();
                this.eventBus.emit(Events.APP_ACTION, { action: item.action });
            });
            this.menu.appendChild(btn);
        });

        this.menu.hidden = false;
        // Keep the menu inside the window
        const { innerWidth, innerHeight } = window;
        const rect = this.menu.getBoundingClientRect();
        this.menu.style.left = `${Math.min(x, innerWidth - rect.width - 8)}px`;
        this.menu.style.top = `${Math.min(y, innerHeight - rect.height - 8)}px`;
    }

    hide() {
        this.menu.hidden = true;
    }
}
