/**
 * Toast - short, non-blocking notifications (Observer: listens for Events.NOTIFY)
 */

import { EventBus, Events } from '../core/EventBus.js';

export class Toast {
    constructor() {
        this.eventBus = EventBus.getInstance();
        this.container = document.createElement('div');
        this.container.className = 'toast-container';
        this.container.setAttribute('role', 'status');
        this.container.setAttribute('aria-live', 'polite');
        document.body.appendChild(this.container);

        this.eventBus.on(Events.NOTIFY, ({ message, type = 'info', duration = 2600 }) => {
            this.show(message, type, duration);
        });
    }

    show(message, type = 'info', duration = 2600) {
        const toast = document.createElement('div');
        toast.className = `toast toast--${type}`;
        toast.textContent = message;
        this.container.appendChild(toast);

        // Keep at most three on screen
        while (this.container.children.length > 3) {
            this.container.firstChild.remove();
        }

        requestAnimationFrame(() => toast.classList.add('toast--visible'));
        setTimeout(() => {
            toast.classList.remove('toast--visible');
            setTimeout(() => toast.remove(), 250);
        }, duration);
    }
}
