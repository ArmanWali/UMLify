/**
 * Command implementations. Every change to a diagram is one of these, so
 * undo/redo always covers it.
 */

import { Command } from '../core/CommandManager.js';
import { EventBus, Events } from '../core/EventBus.js';

export class AddShapeCommand extends Command {
    /** @param {number|null} index - z-order position; null = on top */
    constructor(diagram, shape, index = null) {
        super(`Add ${shape.constructor.label.toLowerCase()}`);
        Object.assign(this, { diagram, shape, index });
    }
    execute() { this.diagram.addShape(this.shape, this.index); }
    undo() { this.diagram.removeShape(this.shape.id); }
}

/** Removes a shape and the connections attached to it */
export class RemoveShapeCommand extends Command {
    constructor(diagram, shape) {
        super(`Delete ${shape.constructor.label.toLowerCase()}`);
        Object.assign(this, { diagram, shape, index: null, connections: [] });
    }
    execute() {
        this.index = this.diagram.indexOfShape(this.shape.id);
        this.connections = this.diagram.getConnectionsOf([this.shape]);
        this.connections.forEach(c => this.diagram.removeConnection(c.id));
        this.diagram.removeShape(this.shape.id);
    }
    undo() {
        this.diagram.addShape(this.shape, this.index);
        this.connections.forEach(c => this.diagram.addConnection(c));
    }
}

/** Moves shapes together; bend points of connections between them move too */
export class MoveShapesCommand extends Command {
    constructor(diagram, shapes, dx, dy) {
        super(shapes.length > 1 ? `Move ${shapes.length} shapes` : 'Move shape');
        Object.assign(this, { shapes, dx, dy, connections: diagram.getConnectionsWithin(shapes) });
    }
    #move(dx, dy) {
        this.shapes.forEach(s => { s.x += dx; s.y += dy; s.updateElement(); });
        this.connections.forEach(c => { c.waypoints.forEach(p => { p.x += dx; p.y += dy; }); });
        EventBus.getInstance().emit(Events.SHAPES_MOVED, { shapes: this.shapes });
    }
    execute() { this.#move(this.dx, this.dy); }
    undo() { this.#move(-this.dx, -this.dy); }
}

/** Moves each shape to its own place (align, distribute, arrange) */
export class SetPositionsCommand extends Command {
    /** @param {Array<{shape, x: number, y: number}>} targets */
    constructor(targets, description = 'Move shapes') {
        super(description);
        this.targets = targets;
        this.origins = targets.map(({ shape }) => ({ shape, x: shape.x, y: shape.y }));
    }
    #apply(places) {
        places.forEach(({ shape, x, y }) => { shape.x = x; shape.y = y; shape.updateElement(); });
        EventBus.getInstance().emit(Events.SHAPES_MOVED, { shapes: places.map(p => p.shape) });
    }
    execute() { this.#apply(this.targets); }
    undo() { this.#apply(this.origins); }
}

export class ResizeShapeCommand extends Command {
    constructor(shape, before, after) {
        super('Resize shape');
        Object.assign(this, { shape, before, after });
    }
    #apply({ x, y, width, height }) { this.shape.setBounds(x, y, width, height); }
    execute() { this.#apply(this.after); }
    undo() { this.#apply(this.before); }
}

export class AddConnectionCommand extends Command {
    constructor(diagram, connection) {
        super('Add connector');
        Object.assign(this, { diagram, connection });
    }
    execute() { this.diagram.addConnection(this.connection); }
    undo() { this.diagram.removeConnection(this.connection.id); }
}

export class RemoveConnectionCommand extends Command {
    constructor(diagram, connection) {
        super('Delete connector');
        Object.assign(this, { diagram, connection });
    }
    execute() { this.diagram.removeConnection(this.connection.id); }
    undo() { this.diagram.addConnection(this.connection); }
}

/** Changes one property of a shape or connection */
export class UpdatePropertyCommand extends Command {
    constructor(element, key, value) {
        super(`Change ${key}`);
        Object.assign(this, { element, key, before: element.properties[key], after: value });
    }
    execute() { this.element.setProperty(this.key, this.after); }
    undo() { this.element.setProperty(this.key, this.before); }
}

/** Changes style values of a shape or connection */
export class UpdateStyleCommand extends Command {
    constructor(element, changes) {
        super('Change style');
        this.element = element;
        this.after = changes;
        this.before = Object.fromEntries(Object.keys(changes).map(k => [k, element.style[k]]));
    }
    execute() { this.element.setStyle(this.after); }
    undo() { this.element.setStyle(this.before); }
}

/** Changes a saved field outside `properties`, such as a lifeline's length */
export class SetShapeFieldCommand extends Command {
    constructor(shape, field, before, after) {
        super('Change length');
        Object.assign(this, { shape, field, before, after });
    }
    execute() { this.shape.setField(this.field, this.after); }
    undo() { this.shape.setField(this.field, this.before); }
}

/** Attaches one end of a connection to another shape or height */
export class ReconnectCommand extends Command {
    constructor(diagram, connection, end, shape, offsetY = null) {
        super('Reconnect');
        Object.assign(this, { diagram, connection, end, shape, offsetY });
        this.oldShape = connection[`${end}Shape`];
        this.oldState = { ...connection[end] };
    }
    execute() { this.diagram.attach(this.connection, this.end, this.shape, { offsetY: this.offsetY }); }
    undo() { this.diagram.attach(this.connection, this.end, this.oldShape, this.oldState); }
}

export class UpdateWaypointsCommand extends Command {
    constructor(connection, before, after, description = 'Bend connector') {
        super(description);
        const copy = (points) => points.map(p => ({ x: p.x, y: p.y }));
        Object.assign(this, { connection, before: copy(before), after: copy(after) });
    }
    execute() { this.connection.setWaypoints(this.after); }
    undo() { this.connection.setWaypoints(this.before); }
}

/** Swaps source and target. The line ends stay where UML puts them. */
export class ReverseConnectionCommand extends Command {
    constructor(connection) {
        super('Reverse connector');
        this.connection = connection;
    }
    execute() {
        const c = this.connection;
        [c.source, c.target] = [c.target, c.source];
        [c.sourceShape, c.targetShape] = [c.targetShape, c.sourceShape];
        const { sourceLabel, targetLabel } = c.properties;
        Object.assign(c.properties, { sourceLabel: targetLabel, targetLabel: sourceLabel });
        c.setWaypoints([...c.waypoints].reverse());
    }
    undo() { this.execute(); }
}

export class ReorderShapeCommand extends Command {
    constructor(diagram, shape, index) {
        super('Change order');
        Object.assign(this, { diagram, shape, index, before: null });
    }
    execute() {
        this.before = this.diagram.indexOfShape(this.shape.id);
        this.diagram.moveShapeToIndex(this.shape.id, this.index);
    }
    undo() { this.diagram.moveShapeToIndex(this.shape.id, this.before); }
}

/** Moves a sequence message up or down its lifelines */
export class MoveMessageCommand extends Command {
    constructor(connection, dy) {
        super('Move message');
        Object.assign(this, { connection, dy });
    }
    #move(dy) {
        const c = this.connection;
        c.source.offsetY += dy;
        c.target.offsetY += dy;
        c.setWaypoints(c.waypoints.map(p => ({ x: p.x, y: p.y + dy })));
    }
    execute() { this.#move(this.dy); }
    undo() { this.#move(-this.dy); }
}
