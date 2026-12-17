/**
 * Diagram Model - the shapes and connections of one diagram.
 * Map order is z-order: first is at the back.
 */

import { EventBus, Events } from '../core/EventBus.js';
import { generateId } from '../utils/geometry.js';
import { ShapeFactory } from '../shapes/ShapeFactory.js';
import { Connection } from '../shapes/Connection.js';

export class Diagram {
    constructor(options = {}) {
        this.id = options.id || generateId('diagram');
        this.type = options.type || 'sequence';
        this.name = options.name || 'Untitled';
        this.created = options.created || new Date().toISOString();
        this.modified = options.modified || this.created;
        this.shapes = new Map();
        this.connections = new Map();
        this.viewport = { x: 0, y: 0, zoom: 1, ...options.viewport };
        this.eventBus = EventBus.getInstance();
    }

    #touch() { this.modified = new Date().toISOString(); }

    // ------------------------------------------------------------ shapes

    /** @param {number|null} index - z-order position; null = on top */
    addShape(shape, index = null) {
        shape.diagramType = this.type;
        this.shapes.set(shape.id, shape);
        if (index !== null) this.moveShapeToIndex(shape.id, index);
        this.#touch();
        this.eventBus.emit(Events.SHAPE_ADDED, { shape, diagram: this });
    }

    removeShape(shapeId) {
        const shape = this.shapes.get(shapeId);
        if (!shape) return;
        shape.remove();
        this.shapes.delete(shapeId);
        this.#touch();
        this.eventBus.emit(Events.SHAPE_REMOVED, { shape, diagram: this });
    }

    getShape(shapeId) { return this.shapes.get(shapeId); }
    getShapes() { return Array.from(this.shapes.values()); }
    indexOfShape(shapeId) { return Array.from(this.shapes.keys()).indexOf(shapeId); }

    moveShapeToIndex(shapeId, index) {
        const entries = Array.from(this.shapes.entries());
        const from = entries.findIndex(([id]) => id === shapeId);
        if (from < 0) return;
        const [entry] = entries.splice(from, 1);
        entries.splice(Math.max(0, Math.min(index, entries.length)), 0, entry);
        this.shapes = new Map(entries);
        this.placeElement(entry[1]);
        this.#touch();
    }

    /** Put a shape's element at its z-order position within its layer */
    placeElement(shape) {
        const layer = shape.element?.parentNode;
        if (!layer) return;
        const shapes = this.getShapes();
        const above = shapes.slice(shapes.indexOf(shape) + 1).find(s => s.element?.parentNode === layer);
        layer.insertBefore(shape.element, above ? above.element : null);
    }

    /** The given shapes plus everything they carry: container contents, bars on a lifeline */
    withContents(shapes) {
        const all = new Set(shapes);
        for (const s of all) {
            this.shapes.forEach(other => { if (s.carries(other)) all.add(other); });
        }
        return Array.from(all);
    }

    // ------------------------------------------------------------ connections

    addConnection(connection) {
        connection.diagramType = this.type;
        connection.sourceShape = this.shapes.get(connection.source.shapeId) || null;
        connection.targetShape = this.shapes.get(connection.target.shapeId) || null;
        this.connections.set(connection.id, connection);
        this.updateParallels();
        this.#touch();
        this.eventBus.emit(Events.CONNECTION_ADDED, { connection, diagram: this });
    }

    removeConnection(connectionId) {
        const connection = this.connections.get(connectionId);
        if (!connection) return;
        connection.remove();
        this.connections.delete(connectionId);
        this.updateParallels();
        this.#touch();
        this.eventBus.emit(Events.CONNECTION_REMOVED, { connection, diagram: this });
    }

    /** Attach one end of a connection to a shape */
    attach(connection, end, shape, state = {}) {
        connection[end] = { shapeId: shape.id, anchor: 'auto', offsetY: null, ...state };
        connection[`${end}Shape`] = shape;
        this.updateParallels();
        connection.updateElement();
        this.eventBus.emit(Events.CONNECTION_UPDATED, { connection, property: end });
    }

    /** Number the connections that join the same two shapes, so they are drawn apart */
    updateParallels() {
        const groups = new Map();
        this.connections.forEach(c => {
            if (c.isPinned('source') && c.isPinned('target')) return;
            const key = [c.source.shapeId, c.target.shapeId].sort().join('|');
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(c);
        });
        groups.forEach(group => group.forEach((c, index) => {
            if (c.parallel.index === index && c.parallel.count === group.length) return;
            c.parallel = { index, count: group.length };
            c.updateElement();
        }));
    }

    getConnection(connectionId) { return this.connections.get(connectionId); }
    getConnections() { return Array.from(this.connections.values()); }

    /** Connections touching any of the shapes */
    getConnectionsOf(shapes) {
        const ids = new Set(shapes.map(s => s.id));
        return this.getConnections().filter(c => ids.has(c.source.shapeId) || ids.has(c.target.shapeId));
    }

    /** Connections with both ends on the given shapes */
    getConnectionsWithin(shapes) {
        const ids = new Set(shapes.map(s => s.id));
        return this.getConnections().filter(c => ids.has(c.source.shapeId) && ids.has(c.target.shapeId));
    }

    // ------------------------------------------------------------ whole diagram

    isEmpty() { return this.shapes.size === 0; }

    /** Box around everything, or null when empty */
    getContentBounds() {
        const boxes = [
            ...this.getShapes().map(s => s.getVisualBounds()),
            ...this.getConnections().map(c => c.getPathBounds()).filter(Boolean)
        ];
        if (!boxes.length) return null;
        const x = Math.min(...boxes.map(b => b.x));
        const y = Math.min(...boxes.map(b => b.y));
        return {
            x,
            y,
            width: Math.max(...boxes.map(b => b.x + b.width)) - x,
            height: Math.max(...boxes.map(b => b.y + b.height)) - y
        };
    }

    toJSON() {
        return {
            id: this.id,
            type: this.type,
            name: this.name,
            created: this.created,
            modified: this.modified,
            viewport: { ...this.viewport },
            shapes: this.getShapes().map(s => s.toJSON()),
            connections: this.getConnections().map(c => c.toJSON())
        };
    }

    /** Build a diagram from JSON. Nothing is rendered. */
    static fromJSON(data) {
        const diagram = new Diagram(data);
        for (const s of data.shapes || []) {
            // Skip anything this version doesn't know instead of refusing the file
            if (!ShapeFactory.has(diagram.type, s.type)) continue;
            const shape = ShapeFactory.fromJSON({ ...s, diagramType: diagram.type });
            diagram.shapes.set(shape.id, shape);
        }
        for (const c of data.connections || []) {
            const conn = Connection.fromJSON({ ...c, diagramType: diagram.type });
            conn.sourceShape = diagram.shapes.get(conn.source.shapeId) || null;
            conn.targetShape = diagram.shapes.get(conn.target.shapeId) || null;
            if (conn.sourceShape && conn.targetShape) diagram.connections.set(conn.id, conn);
        }
        diagram.updateParallels();
        return diagram;
    }
}
