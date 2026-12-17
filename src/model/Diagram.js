/**
 * Diagram Model - Central data structure for a diagram
 */

import { EventBus, Events } from '../core/EventBus.js';
import { generateId } from '../utils/geometry.js';
import { ShapeFactory } from '../shapes/ShapeFactory.js';
import { Connection } from '../shapes/Connection.js';

export class Diagram {
    constructor(options = {}) {
        this.id = options.id || generateId('diagram');
        this.type = options.type || 'sequence';
        this.name = options.name || 'Untitled Diagram';
        this.created = options.created || new Date().toISOString();
        this.modified = options.modified || new Date().toISOString();

        // Collections
        this.shapes = new Map();
        this.connections = new Map();

        // Viewport state
        this.viewport = {
            x: options.viewport?.x || 0,
            y: options.viewport?.y || 0,
            zoom: options.viewport?.zoom || 1
        };

        // Metadata
        this.metadata = {
            author: '',
            version: '1.0',
            ...options.metadata
        };

        this.eventBus = EventBus.getInstance();
    }

    /**
     * Add a shape to the diagram
     * @param {Shape} shape - Shape to add
     */
    addShape(shape, index = null) {
        shape.diagramType = this.type;
        if (index === null || index >= this.shapes.size) {
            this.shapes.set(shape.id, shape);
        } else {
            // Re-insert at a given z-order position (used when undoing a delete)
            const entries = Array.from(this.shapes.entries()).filter(([id]) => id !== shape.id);
            entries.splice(Math.max(0, index), 0, [shape.id, shape]);
            this.shapes = new Map(entries);
        }
        this.modified = new Date().toISOString();
        this.eventBus.emit(Events.SHAPE_ADDED, { shape, diagram: this });
    }

    /**
     * Z-order index of a shape (0 = back)
     * @param {string} shapeId
     * @returns {number}
     */
    indexOfShape(shapeId) {
        return Array.from(this.shapes.keys()).indexOf(shapeId);
    }

    /**
     * The shape drawn directly above the given one, if any
     * @param {string} shapeId
     * @returns {Shape|null}
     */
    getShapeAbove(shapeId) {
        const ids = Array.from(this.shapes.keys());
        const i = ids.indexOf(shapeId);
        return i >= 0 && i < ids.length - 1 ? this.shapes.get(ids[i + 1]) : null;
    }

    /**
     * Move a shape to a new z-order index and reorder its DOM element to match
     * @param {string} shapeId
     * @param {number} index
     */
    moveShapeToIndex(shapeId, index) {
        const shape = this.shapes.get(shapeId);
        if (!shape) return;
        const entries = Array.from(this.shapes.entries()).filter(([id]) => id !== shapeId);
        const clamped = Math.max(0, Math.min(index, entries.length));
        entries.splice(clamped, 0, [shapeId, shape]);
        this.shapes = new Map(entries);

        if (shape.element && shape.element.parentNode) {
            const above = this.getShapeAbove(shapeId);
            shape.element.parentNode.insertBefore(shape.element, above?.element || null);
        }
        this.modified = new Date().toISOString();
    }

    /**
     * Remove a shape from the diagram
     * @param {string} shapeId - Shape ID
     * @returns {Shape|null} Removed shape
     */
    removeShape(shapeId) {
        const shape = this.shapes.get(shapeId);
        if (shape) {
            shape.remove();
            this.shapes.delete(shapeId);
            this.modified = new Date().toISOString();
            this.eventBus.emit(Events.SHAPE_REMOVED, { shape, diagram: this });
        }
        return shape;
    }

    /**
     * Get a shape by ID
     * @param {string} shapeId - Shape ID
     * @returns {Shape|undefined}
     */
    getShape(shapeId) {
        return this.shapes.get(shapeId);
    }

    /**
     * Get all shapes
     * @returns {Shape[]}
     */
    getShapes() {
        return Array.from(this.shapes.values());
    }

    /**
     * Add a connection to the diagram
     * @param {Connection} connection - Connection to add
     */
    addConnection(connection) {
        connection.diagramType = this.type;

        // Link to shapes
        if (connection.source.shapeId) {
            connection.sourceShape = this.shapes.get(connection.source.shapeId);
        }
        if (connection.target.shapeId) {
            connection.targetShape = this.shapes.get(connection.target.shapeId);
        }
        connection.normalizeEnds();

        this.connections.set(connection.id, connection);
        this.modified = new Date().toISOString();
        this.eventBus.emit(Events.CONNECTION_ADDED, { connection, diagram: this });
    }

    /**
     * Remove a connection from the diagram
     * @param {string} connectionId - Connection ID
     * @returns {Connection|null} Removed connection
     */
    removeConnection(connectionId) {
        const connection = this.connections.get(connectionId);
        if (connection) {
            connection.remove();
            this.connections.delete(connectionId);
            this.modified = new Date().toISOString();
            this.eventBus.emit(Events.CONNECTION_REMOVED, { connection, diagram: this });
        }
        return connection;
    }

    /**
     * Get a connection by ID
     * @param {string} connectionId - Connection ID
     * @returns {Connection|undefined}
     */
    getConnection(connectionId) {
        return this.connections.get(connectionId);
    }

    /**
     * Get all connections
     * @returns {Connection[]}
     */
    getConnections() {
        return Array.from(this.connections.values());
    }

    /**
     * Get connections for a shape
     * @param {string} shapeId - Shape ID
     * @returns {Connection[]}
     */
    getConnectionsForShape(shapeId) {
        return this.getConnections().filter(conn =>
            conn.source.shapeId === shapeId || conn.target.shapeId === shapeId
        );
    }

    /**
     * Find shape at point
     * @param {Point} point - Point to check
     * @returns {Shape|null}
     */
    findShapeAtPoint(point) {
        // Search in reverse order (top-most first)
        const shapes = this.getShapes().reverse();
        for (const shape of shapes) {
            if (shape.containsPoint(point)) {
                return shape;
            }
        }
        return null;
    }

    /**
     * Find connection at point
     * @param {Point} point - Point to check
     * @param {number} threshold - Distance threshold
     * @returns {Connection|null}
     */
    findConnectionAtPoint(point, threshold = 10) {
        for (const conn of this.getConnections()) {
            if (conn.isPointNear(point, threshold)) {
                return conn;
            }
        }
        return null;
    }

    /**
     * Find element (shape or connection) at point
     * @param {Point} point - Point to check
     * @returns {Shape|Connection|null}
     */
    findElementAtPoint(point) {
        // Shapes have priority
        const shape = this.findShapeAtPoint(point);
        if (shape) return shape;

        return this.findConnectionAtPoint(point);
    }

    /**
     * Clear the diagram
     */
    clear() {
        this.connections.forEach(conn => conn.remove());
        this.shapes.forEach(shape => shape.remove());
        this.connections.clear();
        this.shapes.clear();
        this.modified = new Date().toISOString();
    }

    /**
     * Bounding box of all shapes and connection paths
     * @returns {{x:number,y:number,width:number,height:number}|null}
     */
    getContentBounds() {
        const boxes = [
            ...this.getShapes().map(s => ({ x: s.x, y: s.y, width: s.width, height: s.height })),
            ...this.getConnections().map(c => c.getPathBounds()).filter(Boolean)
        ];
        // Sequence lifelines extend below the shape box
        this.getShapes().forEach(s => {
            if (typeof s.lifelineLength === 'number') {
                boxes.push({ x: s.x, y: s.y, width: s.width, height: s.height + s.lifelineLength });
            }
        });
        if (boxes.length === 0) return null;
        const x = Math.min(...boxes.map(b => b.x));
        const y = Math.min(...boxes.map(b => b.y));
        const right = Math.max(...boxes.map(b => b.x + b.width));
        const bottom = Math.max(...boxes.map(b => b.y + b.height));
        return { x, y, width: right - x, height: bottom - y };
    }

    /**
     * Whether the diagram has any content
     * @returns {boolean}
     */
    isEmpty() {
        return this.shapes.size === 0 && this.connections.size === 0;
    }

    /**
     * Serialize to JSON
     * @returns {Object}
     */
    toJSON() {
        return {
            id: this.id,
            type: this.type,
            name: this.name,
            created: this.created,
            modified: this.modified,
            viewport: { ...this.viewport },
            metadata: { ...this.metadata },
            shapes: this.getShapes().map(s => s.toJSON()),
            connections: this.getConnections().map(c => c.toJSON())
        };
    }

    /**
     * Create diagram from JSON. Shapes and connections are created through
     * ShapeFactory / Connection.fromJSON unless custom factories are given.
     * Nothing is rendered; the caller mounts the elements.
     * @param {Object} data - JSON data
     * @param {Function} [shapeFactory] - Shape creation function
     * @param {Function} [connectionFactory] - Connection creation function
     * @returns {Diagram}
     */
    static fromJSON(data, shapeFactory = null, connectionFactory = null) {
        const diagram = new Diagram({
            id: data.id,
            type: data.type,
            name: data.name,
            created: data.created,
            modified: data.modified,
            viewport: data.viewport,
            metadata: data.metadata
        });

        const makeShape = shapeFactory || (d => ShapeFactory.fromJSON({ ...d, diagramType: d.diagramType || data.type }));
        const makeConnection = connectionFactory || (d => Connection.fromJSON(d));

        (data.shapes || []).forEach(shapeData => {
            const shape = makeShape(shapeData);
            shape.diagramType = diagram.type;
            diagram.shapes.set(shape.id, shape);
        });

        (data.connections || []).forEach(connData => {
            const conn = makeConnection(connData);
            conn.sourceShape = diagram.shapes.get(conn.source.shapeId) || null;
            conn.targetShape = diagram.shapes.get(conn.target.shapeId) || null;
            // Drop dangling connections rather than drawing them to (0, 0)
            if (!conn.sourceShape || !conn.targetShape) return;
            conn.diagramType = diagram.type;
            conn.normalizeEnds();
            diagram.connections.set(conn.id, conn);
        });

        return diagram;
    }
}
