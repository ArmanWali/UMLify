/**
 * Specific Command implementations for diagram operations
 */

import { Command } from '../core/CommandManager.js';
import { EventBus, Events } from '../core/EventBus.js';

/**
 * Command to add a shape to the diagram
 */
export class AddShapeCommand extends Command {
    /**
     * @param {Diagram} diagram
     * @param {Shape} shape
     * @param {number|null} [index] - z-order position (null = on top)
     */
    constructor(diagram, shape, index = null) {
        super(`Add ${shape.type}`);
        this.diagram = diagram;
        this.shape = shape;
        this.index = index;
    }

    execute() {
        this.diagram.addShape(this.shape, this.index);
    }

    undo() {
        this.diagram.removeShape(this.shape.id);
    }
}

/**
 * Command to remove a shape from the diagram
 */
export class RemoveShapeCommand extends Command {
    constructor(diagram, shape) {
        super(`Delete ${shape.type}`);
        this.diagram = diagram;
        this.shape = shape;
        this.relatedConnections = [];
        this.index = null;
    }

    execute() {
        // Remember z-order and the connections that will be removed
        this.index = this.diagram.indexOfShape(this.shape.id);
        this.relatedConnections = this.diagram.getConnectionsForShape(this.shape.id);

        // Remove connections first
        this.relatedConnections.forEach(conn => {
            this.diagram.removeConnection(conn.id);
        });

        // Remove shape
        this.diagram.removeShape(this.shape.id);
    }

    undo() {
        // Restore shape at its previous z-order position
        this.diagram.addShape(this.shape, this.index);

        // Restore connections
        this.relatedConnections.forEach(conn => {
            this.diagram.addConnection(conn);
        });
    }
}

/**
 * Command to move one or more shapes
 */
export class MoveShapesCommand extends Command {
    constructor(shapes, dx, dy) {
        super(shapes.length > 1 ? `Move ${shapes.length} shapes` : `Move ${shapes[0].type}`);
        this.shapes = shapes;
        this.dx = dx;
        this.dy = dy;
    }

    execute() {
        // setPosition emits SHAPE_UPDATED so connections and handles follow
        this.shapes.forEach(shape => {
            shape.setPosition(shape.x + this.dx, shape.y + this.dy);
        });
    }

    undo() {
        this.shapes.forEach(shape => {
            shape.setPosition(shape.x - this.dx, shape.y - this.dy);
        });
    }
}

/**
 * Command to resize a shape
 */
export class ResizeShapeCommand extends Command {
    constructor(shape, oldBounds, newBounds) {
        super(`Resize ${shape.type}`);
        this.shape = shape;
        this.oldBounds = oldBounds;
        this.newBounds = newBounds;
    }

    execute() {
        // Use setBounds to emit only one event
        this.shape.setBounds(
            this.newBounds.x,
            this.newBounds.y,
            this.newBounds.width,
            this.newBounds.height
        );
    }

    undo() {
        // Use setBounds to emit only one event
        this.shape.setBounds(
            this.oldBounds.x,
            this.oldBounds.y,
            this.oldBounds.width,
            this.oldBounds.height
        );
    }
}

/**
 * Command to add a connection
 */
export class AddConnectionCommand extends Command {
    constructor(diagram, connection) {
        super(`Connect with ${connection.type}`);
        this.diagram = diagram;
        this.connection = connection;
    }

    execute() {
        this.diagram.addConnection(this.connection);
    }

    undo() {
        this.diagram.removeConnection(this.connection.id);
    }
}

/**
 * Command to remove a connection
 */
export class RemoveConnectionCommand extends Command {
    constructor(diagram, connection) {
        super(`Delete connection`);
        this.diagram = diagram;
        this.connection = connection;
    }

    execute() {
        this.diagram.removeConnection(this.connection.id);
    }

    undo() {
        this.diagram.addConnection(this.connection);
    }
}

/**
 * Command to update a property
 */
export class UpdatePropertyCommand extends Command {
    constructor(element, property, oldValue, newValue) {
        super(`Update ${property}`);
        this.element = element;
        this.property = property;
        this.oldValue = oldValue;
        this.newValue = newValue;
    }

    execute() {
        this.element.setProperty(this.property, this.newValue);
    }

    undo() {
        this.element.setProperty(this.property, this.oldValue);
    }
}

/**
 * Command to update style
 */
export class UpdateStyleCommand extends Command {
    constructor(element, oldStyle, newStyle) {
        super(`Update style`);
        this.element = element;
        this.oldStyle = { ...oldStyle };
        this.newStyle = { ...newStyle };
    }

    execute() {
        this.element.setStyle(this.newStyle);
    }

    undo() {
        this.element.setStyle(this.oldStyle);
    }
}

/**
 * Command to set absolute positions of several shapes at once
 * (property panel X/Y edits, alignment, distribution)
 */
export class SetPositionsCommand extends Command {
    /**
     * @param {Array<{shape: Shape, from: {x:number,y:number}, to: {x:number,y:number}}>} entries
     * @param {string} description
     */
    constructor(entries, description = 'Move') {
        super(description);
        this.entries = entries;
    }

    execute() {
        this.entries.forEach(({ shape, to }) => shape.setPosition(to.x, to.y));
    }

    undo() {
        this.entries.forEach(({ shape, from }) => shape.setPosition(from.x, from.y));
    }
}

/**
 * Command to attach one end of a connection to a different shape
 */
export class ReconnectCommand extends Command {
    /**
     * @param {Connection} connection
     * @param {'source'|'target'} end
     * @param {Shape} newShape
     * @param {number|null} [newOffsetY] - lifeline offset on the new shape
     */
    constructor(connection, end, newShape, newOffsetY = null) {
        super('Reconnect');
        this.connection = connection;
        this.end = end;
        this.newShape = newShape;
        this.newOffsetY = newOffsetY;
        this.oldShape = end === 'source' ? connection.sourceShape : connection.targetShape;
        this.oldState = { ...connection[end] };
    }

    execute() {
        const endState = this.connection[this.end];
        endState.offsetY = this.newOffsetY;
        if (this.end === 'source') {
            this.connection.setSource(this.newShape, 'auto');
        } else {
            this.connection.setTarget(this.newShape, 'auto');
        }
    }

    undo() {
        if (this.end === 'source') {
            this.connection.setSource(this.oldShape, this.oldState.anchor);
        } else {
            this.connection.setTarget(this.oldShape, this.oldState.anchor);
        }
        Object.assign(this.connection[this.end], this.oldState);
        this.connection.updateElement();
    }
}

/**
 * Command to change a connection's bend points
 */
export class UpdateWaypointsCommand extends Command {
    constructor(connection, oldWaypoints, newWaypoints, description = 'Edit bend points') {
        super(description);
        this.connection = connection;
        this.oldWaypoints = oldWaypoints.map(p => ({ x: p.x, y: p.y }));
        this.newWaypoints = newWaypoints.map(p => ({ x: p.x, y: p.y }));
    }

    execute() {
        this.connection.setWaypoints(this.newWaypoints);
    }

    undo() {
        this.connection.setWaypoints(this.oldWaypoints);
    }
}

/**
 * Command to change a shape's z-order (bring to front / send to back)
 */
export class ReorderShapeCommand extends Command {
    constructor(diagram, shape, newIndex, description = 'Change order') {
        super(description);
        this.diagram = diagram;
        this.shape = shape;
        this.newIndex = newIndex;
        this.oldIndex = null;
    }

    execute() {
        this.oldIndex = this.diagram.indexOfShape(this.shape.id);
        this.diagram.moveShapeToIndex(this.shape.id, this.newIndex);
    }

    undo() {
        this.diagram.moveShapeToIndex(this.shape.id, this.oldIndex);
    }
}

/**
 * Command to set a plain field on a shape that lives outside `properties`
 * (for example a sequence lifeline's length)
 */
export class SetShapeFieldCommand extends Command {
    constructor(shape, field, oldValue, newValue) {
        super(`Update ${field}`);
        this.shape = shape;
        this.field = field;
        this.oldValue = oldValue;
        this.newValue = newValue;
    }

    #apply(value) {
        this.shape[this.field] = value;
        this.shape.rerender();
        this.shape.eventBus.emit(Events.SHAPE_UPDATED, { shape: this.shape, property: this.field, value });
    }

    execute() {
        this.#apply(this.newValue);
    }

    undo() {
        this.#apply(this.oldValue);
    }
}

/**
 * Command to reverse a connection's direction (swap source and target)
 */
export class ReverseConnectionCommand extends Command {
    constructor(connection) {
        super('Reverse direction');
        this.connection = connection;
    }

    execute() {
        const c = this.connection;
        [c.source, c.target] = [c.target, c.source];
        [c.sourceShape, c.targetShape] = [c.targetShape, c.sourceShape];
        [c.properties.sourceLabel, c.properties.targetLabel] = [c.properties.targetLabel, c.properties.sourceLabel];
        c.setWaypoints([...c.waypoints].reverse());
    }

    undo() {
        // Reversing twice restores the original
        this.execute();
    }
}
