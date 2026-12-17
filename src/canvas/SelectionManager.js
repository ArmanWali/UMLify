/**
 * SelectionManager - which shapes and connections are selected
 */

import { EventBus, Events } from '../core/EventBus.js';

export class SelectionManager {
    constructor() {
        this.shapes = new Set();
        this.connections = new Set();
        this.eventBus = EventBus.getInstance();

        // Deleted elements, including through undo, leave the selection
        const drop = (set, element) => { if (set.delete(element)) this.#changed(); element.setSelected(false); };
        this.eventBus.on(Events.SHAPE_REMOVED, ({ shape }) => drop(this.shapes, shape));
        this.eventBus.on(Events.CONNECTION_REMOVED, ({ connection }) => drop(this.connections, connection));
    }

    /** Replace the selection */
    select(shapes = [], connections = []) {
        const next = new Set([...shapes, ...connections]);
        const now = [...this.shapes, ...this.connections];
        if (next.size === now.length && now.every(e => next.has(e))) return;
        now.forEach(e => { if (!next.has(e)) e.setSelected(false); });
        this.shapes = new Set(shapes);
        this.connections = new Set(connections);
        next.forEach(e => e.setSelected(true));
        this.#changed();
    }

    clear() { this.select(); }

    add(shapes = [], connections = []) {
        this.select([...new Set([...this.shapes, ...shapes])], [...new Set([...this.connections, ...connections])]);
    }

    toggle(element, isShape) {
        const without = (set) => [...set].filter(e => e !== element);
        if (this.has(element)) this.select(without(this.shapes), without(this.connections));
        else if (isShape) this.add([element]);
        else this.add([], [element]);
    }

    has(element) { return this.shapes.has(element) || this.connections.has(element); }
    get count() { return this.shapes.size + this.connections.size; }
    getShapes() { return Array.from(this.shapes); }
    getConnections() { return Array.from(this.connections); }

    /** The selected element when exactly one is selected */
    get only() { return this.count === 1 ? [...this.shapes, ...this.connections][0] : null; }

    #changed() {
        this.eventBus.emit(Events.SELECTION_CHANGED, {
            shapes: this.getShapes(),
            connections: this.getConnections(),
            count: this.count,
            primary: this.only
        });
    }
}
