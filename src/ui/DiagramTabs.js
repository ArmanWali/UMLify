/**
 * DiagramTabs - one tab per diagram type; a dot marks tabs with content
 */

import { EventBus, Events } from '../core/EventBus.js';
import { PluginRegistry } from '../core/PluginRegistry.js';

export class DiagramTabs {
    constructor() {
        this.container = document.getElementById('diagram-tabs');
        this.registry = PluginRegistry.getInstance();
        this.container.replaceChildren(...this.registry.getAll().map(plugin => {
            const tab = document.createElement('button');
            tab.type = 'button';
            tab.className = 'tab';
            tab.dataset.diagram = plugin.id;
            tab.setAttribute('role', 'tab');
            tab.textContent = plugin.id === 'erd' ? 'ERD' : plugin.name.replace(/ Diagram$/, '');
            tab.addEventListener('click', e => {
                if (e.detail) tab.blur();
                this.registry.activate(plugin.id);
            });
            return tab;
        }));
        EventBus.getInstance().on(Events.DIAGRAM_TYPE_CHANGED, ({ pluginId }) => {
            this.#tabs.forEach(tab => {
                const active = tab.dataset.diagram === pluginId;
                tab.classList.toggle('tab--active', active);
                tab.setAttribute('aria-selected', String(active));
                if (active) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            });
        });
    }

    get #tabs() { return Array.from(this.container.children); }

    /** @param {(type: string) => boolean} hasContent */
    markContent(hasContent) {
        this.#tabs.forEach(tab => tab.classList.toggle('tab--filled', hasContent(tab.dataset.diagram)));
    }
}
