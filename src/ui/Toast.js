/**
 * Toast - short messages that don't interrupt (listens for Events.NOTIFY)
 */

import { EventBus, Events } from '../core/EventBus.js';

export class Toast {
    constructor() {
        this.container = document.createElement('div');
        this.container.className = 'toasts';
        this.container.setAttribute('role', 'status');
        document.body.appendChild(this.container);
        EventBus.getInstance().on(Events.NOTIFY, ({ message, type }) => this.show(message, type));
    }

    show(message, type = 'info') {
        const toast = document.createElement('div');
        toast.className = `toast toast--${type}`;
        toast.textContent = message;
        this.container.appendChild(toast);
        while (this.container.children.length > 2) this.container.firstChild.remove();
        setTimeout(() => toast.remove(), 2200 + message.length * 35);
    }
}
