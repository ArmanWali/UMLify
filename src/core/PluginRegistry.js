/**
 * PluginRegistry - Strategy Pattern Implementation
 * Each diagram type is a DiagramPlugin; the active one decides which shapes and
 * connectors are offered and which connections are allowed.
 */

import { EventBus, Events } from './EventBus.js';
import { ShapeFactory } from '../shapes/ShapeFactory.js';
import { NoteShape } from '../shapes/NoteShape.js';

/**
 * Connector definition
 * @typedef {Object} ConnectorDefinition
 * @property {string} type
 * @property {string} label - name in the toolbox
 * @property {string} [shortcut]
 * @property {string} [lineStyle] - 'solid' | 'dashed' | 'dotted'
 * @property {string} [sourceArrow] - see LINE_ENDS in shapes/draw.js
 * @property {string} [targetArrow]
 * @property {string} [text] - label given to new connectors, e.g. «include»
 * @property {boolean} [self] - always connects a shape to itself, with one click
 */

/** Available in every diagram type */
const NOTE_ANCHOR = { type: 'noteAnchor', label: 'Note Anchor', lineStyle: 'dashed' };

export class DiagramPlugin {
    get id() { throw new Error('Must implement id'); }
    get name() { throw new Error('Must implement name'); }

    /** @returns {Array<typeof Shape>} shape classes in toolbox order */
    get shapes() { return []; }

    /** @returns {ConnectorDefinition[]} */
    get connectors() { return []; }

    getShapeTools() { return [...this.shapes, NoteShape]; }
    getConnectorTools() { return [...this.connectors, NOTE_ANCHOR]; }
    getShape(type) { return this.getShapeTools().find(s => s.type === type) || null; }
    getConnector(type) { return this.getConnectorTools().find(c => c.type === type) || null; }

    /**
     * Check a connection before it is created
     * @returns {string|null} a message for the user, or null if it is allowed
     */
    checkConnection(source, target, type) {
        const notes = [source, target].filter(s => s.type === NoteShape.type).length;
        if (type === NOTE_ANCHOR.type) {
            return notes === 1 ? null : 'A note anchor joins a note to another element.';
        }
        if (notes) return 'Use a Note Anchor to connect a note.';
        return this.checkRules(source, target, type);
    }

    /** Diagram-specific rules; same return value as checkConnection */
    checkRules(source, target, type) { return null; }
}

/**
 * PluginRegistry - Singleton
 */
export class PluginRegistry {
    static #instance = null;

    static getInstance() {
        PluginRegistry.#instance ??= new PluginRegistry();
        return PluginRegistry.#instance;
    }

    constructor() {
        if (PluginRegistry.#instance) return PluginRegistry.#instance;
        this.plugins = new Map();
        this.activePlugin = null;
        this.eventBus = EventBus.getInstance();
        PluginRegistry.#instance = this;
    }

    /** Add a diagram type and register its shapes with the factory */
    register(plugin) {
        if (!(plugin instanceof DiagramPlugin)) throw new Error('Plugin must extend DiagramPlugin');
        this.plugins.set(plugin.id, plugin);
        plugin.getShapeTools().forEach(ShapeClass => ShapeFactory.register(plugin.id, ShapeClass));
    }

    get(id) { return this.plugins.get(id); }
    has(id) { return this.plugins.has(id); }
    getAll() { return Array.from(this.plugins.values()); }
    getActive() { return this.activePlugin; }

    /** Switch to a diagram type */
    activate(id) {
        const plugin = this.plugins.get(id);
        if (!plugin) throw new Error(`Plugin not found: ${id}`);
        this.activePlugin = plugin;
        this.eventBus.emit(Events.DIAGRAM_TYPE_CHANGED, { pluginId: id, plugin });
    }
}
