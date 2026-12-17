/**
 * InteractionController - turns canvas input into commands.
 *
 * A press starts a gesture (drag, resize, marquee, connect...). Each gesture is
 * an object with move(), end() and cancel(); cancel restores the starting state,
 * so Escape or a second finger can interrupt anything safely.
 */

import { EventBus, Events } from '../core/EventBus.js';
import { CommandManager, CompositeCommand } from '../core/CommandManager.js';
import { PluginRegistry } from '../core/PluginRegistry.js';
import { Rectangle, snapToGrid, generateId } from '../utils/geometry.js';
import { ShapeFactory } from '../shapes/ShapeFactory.js';
import { Connection } from '../shapes/Connection.js';
import { svgEl } from '../shapes/draw.js';
import { arrange } from '../model/layout.js';
import { findGuides, drawGuides, clearGuides } from './guides.js';
import { isMac, isTyping } from './SVGCanvas.js';
import {
    AddShapeCommand, RemoveShapeCommand, MoveShapesCommand, SetPositionsCommand, ResizeShapeCommand, ReorderShapeCommand,
    AddConnectionCommand, RemoveConnectionCommand, ReconnectCommand, UpdateWaypointsCommand, MoveMessageCommand, SetShapeFieldCommand
} from '../commands/Commands.js';

const GRID = 20;
const DRAG_START = 4; // px on screen before a press becomes a drag

export class InteractionController {
    constructor({ canvas, diagram, selection, textEditor }) {
        Object.assign(this, { canvas, diagram, selection, textEditor });
        this.eventBus = EventBus.getInstance();
        this.commandManager = CommandManager.getInstance();
        this.pluginRegistry = PluginRegistry.getInstance();

        this.tool = 'select';
        this.gesture = null;
        this.connecting = null; // { shape, point } once a connector's source is chosen
        this.clipboard = null;
        this.pasteCount = 0;

        const on = (event, fn) => this.eventBus.on(event, fn.bind(this));
        on(Events.CANVAS_PRESSED, this.press);
        on(Events.CANVAS_MOVED, this.move);
        on(Events.CANVAS_RELEASED, this.release);
        on(Events.CANVAS_CANCELLED, this.cancel);
        on(Events.CANVAS_DOUBLE_CLICKED, this.doubleClick);
        on(Events.CANVAS_CONTEXT_MENU, this.contextMenu);
        on(Events.TOOL_SELECTED, this.toolSelected);
        on(Events.TOOL_DROPPED, ({ toolId, x, y }) => this.createShape(toolId, x, y));
        on(Events.APP_ACTION, ({ action }) => this.act(action));
        document.addEventListener('keydown', e => this.keyDown(e));
    }

    setDiagram(diagram) {
        this.cancel();
        this.diagram = diagram;
    }

    // ------------------------------------------------------------ helpers

    get plugin() { return this.pluginRegistry.getActive(); }

    notify(message, type = 'info') { this.eventBus.emit(Events.NOTIFY, { message, type }); }

    requestTool(toolId) { this.eventBus.emit(Events.TOOL_REQUESTED, { toolId }); }

    shapeAt(target) {
        const el = target?.closest?.('.shape');
        return (el && this.diagram.getShape(el.dataset.id)) || null;
    }

    connectionAt(target) {
        const el = target?.closest?.('.connector, [data-connection-id]');
        return (el && this.diagram.getConnection(el.dataset.id || el.dataset.connectionId)) || null;
    }

    toolSelected({ toolId }) {
        this.cancel();
        this.tool = toolId;
        this.canvas.setCursor({ select: '', pan: 'grab', delete: 'not-allowed' }[toolId] ?? 'crosshair');
    }

    // ------------------------------------------------------------ input

    press(e) {
        this.textEditor.finish();
        if (this.tool === 'select') this.pressSelect(e);
        else if (this.tool === 'delete') this.pressDelete(e);
        else if (this.plugin.getShape(this.tool)) this.createShape(this.tool, e.point.x, e.point.y);
        else if (this.plugin.getConnector(this.tool)) this.pressConnect(e);
    }

    move(e) {
        if (this.gesture) this.gesture.move(e);
        else if (this.connecting) this.previewConnection(e);
    }

    release(e) {
        const gesture = this.gesture;
        this.gesture = null;
        gesture?.end(e);
    }

    /** Abandon whatever is in progress and restore the previous state */
    cancel() {
        const gesture = this.gesture;
        this.gesture = null;
        gesture?.cancel?.();
        this.connecting = null;
        this.clearPreview();
        this.eventBus.emit('canvas:hint', { text: null });
    }

    pressSelect(e) {
        const { point, target, additive, touch } = e;
        const handle = target.closest('.resize-handle');
        if (handle) {
            const shape = this.diagram.getShape(handle.closest('.resize-handles').dataset.shapeId);
            if (shape) this.gesture = handle.dataset.handle === 'lifeline' ? this.stretchLifeline(shape, point) : this.resize(shape, handle.dataset.handle, point);
            return;
        }

        const connection = this.connectionAt(target);
        if (connection) {
            const endpoint = target.closest('.connector__endpoint');
            const bend = target.closest('.connector__waypoint');
            const add = target.closest('.connector__add-waypoint');
            if (endpoint) this.gesture = this.reconnect(connection, endpoint.classList.contains('connector__endpoint--source') ? 'source' : 'target');
            else if (bend) this.gesture = this.bend(connection, Number(bend.dataset.waypointIndex), false);
            else if (add) this.gesture = this.bend(connection, Number(add.dataset.insertIndex), true);
            else if (additive) this.selection.toggle(connection, false);
            else {
                this.selection.select([], [connection]);
                if (connection.isPinned('source') && connection.isPinned('target')) this.gesture = this.dragMessage(connection, point);
            }
            return;
        }

        const shape = this.shapeAt(target);
        if (shape) {
            if (additive) {
                this.selection.toggle(shape, true);
                if (!this.selection.has(shape)) return;
            }
            const wasSelected = this.selection.has(shape);
            if (!wasSelected) this.selection.select([shape]);
            this.gesture = this.drag(shape, point, () => { if (wasSelected && !additive) this.selection.select([shape]); });
            return;
        }

        if (!additive) this.selection.clear();
        if (touch) this.canvas.beginPan();
        else this.gesture = this.marquee(point);
    }

    pressDelete({ target }) {
        const shape = this.shapeAt(target);
        const connection = shape ? null : this.connectionAt(target);
        if (shape || connection) this.deleteElements(shape ? [shape] : [], connection ? [connection] : []);
    }

    doubleClick({ point, target }) {
        if (this.tool !== 'select') return;
        const connection = this.connectionAt(target);
        const bend = target.closest('.connector__waypoint');
        if (connection && bend) {
            const after = connection.waypoints.filter((_, i) => i !== Number(bend.dataset.waypointIndex));
            this.commandManager.execute(new UpdateWaypointsCommand(connection, connection.waypoints, after, 'Remove bend'));
            return;
        }
        const element = this.shapeAt(target) || connection;
        if (element) this.textEditor.start(element, point);
    }

    // ------------------------------------------------------------ gestures

    /** True once the pointer has moved far enough to mean a drag */
    startedMoving(from, to) { return from.distanceTo(to) * this.canvas.view.zoom >= DRAG_START; }

    drag(grabbed, start, onClick) {
        const shapes = this.diagram.withContents(this.selection.getShapes());
        const origins = shapes.map(shape => ({ shape, x: shape.x, y: shape.y }));
        const within = this.diagram.getConnectionsWithin(shapes);
        const moving = new Set(shapes);
        const others = this.diagram.getShapes().filter(s => !moving.has(s)).map(s => s.getBounds());
        const box = shapes.map(s => s.getBounds()).reduce((a, b) => a.union(b));
        const grabbedAt = { x: grabbed.x, y: grabbed.y };
        const layer = this.canvas.interactionLayer;
        let active = false;
        let dx = 0;
        let dy = 0;

        const place = (nx, ny, dragging) => {
            dx = nx;
            dy = ny;
            origins.forEach(o => { o.shape.x = o.x + dx; o.shape.y = o.y + dy; o.shape.updateElement(); });
            this.eventBus.emit(Events.SHAPES_MOVED, { shapes, dragging: dragging && { within, dx, dy } });
        };

        return {
            move: ({ point }) => {
                active ||= this.startedMoving(start, point);
                if (!active) return;
                const raw = { x: point.x - start.x, y: point.y - start.y };
                const guides = findGuides({ x: box.x + raw.x, y: box.y + raw.y, width: box.width, height: box.height }, others, 5 / this.canvas.view.zoom);
                const snap = (axis) => (guides[axis] ? raw[axis] + guides[axis].delta : snapToGrid(grabbedAt[axis] + raw[axis], GRID) - grabbedAt[axis]);
                const [nx, ny] = [snap('x'), snap('y')];
                if (nx !== dx || ny !== dy) place(nx, ny, true);
                drawGuides(layer, guides);
            },
            end: () => {
                clearGuides(layer);
                if (!active) return onClick();
                const [mx, my] = [dx, dy];
                place(0, 0, false);
                if (mx || my) this.commandManager.execute(new MoveShapesCommand(this.diagram, shapes, mx, my));
            },
            cancel: () => {
                clearGuides(layer);
                if (active) place(0, 0, false);
            }
        };
    }

    resize(shape, handle, start) {
        const before = shape.getBaseBounds();
        const b = shape.getBounds();
        const snap = (v) => snapToGrid(v, GRID / 2);
        return {
            move: ({ point }) => {
                let { left, right, top, bottom } = b;
                const dx = point.x - start.x;
                const dy = point.y - start.y;
                if (handle.includes('w')) left = snap(left + dx);
                if (handle.includes('e')) right = snap(right + dx);
                if (handle.includes('n')) top = snap(top + dy);
                if (handle.includes('s')) bottom = snap(bottom + dy);
                // Width first: text may need more height once it is narrower
                shape.baseWidth = Math.max(0, right - left);
                shape.baseHeight = Math.max(0, bottom - top);
                const { width, height } = shape;
                shape.setBounds(handle.includes('w') ? right - width : left, handle.includes('n') ? bottom - height : top, width, height);
            },
            end: () => {
                const after = shape.getBaseBounds();
                if (JSON.stringify(after) !== JSON.stringify(before)) this.commandManager.execute(new ResizeShapeCommand(shape, before, after));
            },
            cancel: () => shape.setBounds(before.x, before.y, before.width, before.height)
        };
    }

    stretchLifeline(shape, start) {
        const before = shape.lifelineLength;
        return {
            move: ({ point }) => shape.setField('lifelineLength', Math.max(40, snapToGrid(before + point.y - start.y, GRID / 2))),
            end: () => {
                const after = shape.lifelineLength;
                if (after !== before) this.commandManager.execute(new SetShapeFieldCommand(shape, 'lifelineLength', before, after));
            },
            cancel: () => shape.setField('lifelineLength', before)
        };
    }

    dragMessage(connection, start) {
        const before = [connection.source.offsetY, connection.target.offsetY];
        let dy = 0;
        const place = (value) => {
            dy = value;
            connection.source.offsetY = before[0] + dy;
            connection.target.offsetY = before[1] + dy;
            connection.updateElement();
        };
        return {
            move: ({ point }) => { if (dy || this.startedMoving(start, point)) place(snapToGrid(point.y - start.y, GRID / 2)); },
            end: () => {
                const moved = dy;
                place(0);
                if (moved) this.commandManager.execute(new MoveMessageCommand(connection, moved));
            },
            cancel: () => place(0)
        };
    }

    bend(connection, index, isNew) {
        const before = connection.waypoints.map(p => ({ x: p.x, y: p.y }));
        let moved = false;
        return {
            move: ({ point }) => {
                const p = { x: snapToGrid(point.x, GRID / 2), y: snapToGrid(point.y, GRID / 2) };
                const points = [...before];
                points.splice(index, isNew ? 0 : 1, p);
                moved = true;
                connection.setWaypoints(points);
            },
            end: () => {
                if (moved) this.commandManager.execute(new UpdateWaypointsCommand(connection, before, connection.waypoints));
            },
            cancel: () => connection.setWaypoints(before)
        };
    }

    reconnect(connection, end) {
        const fixed = connection.getBasePath().at(end === 'source' ? -1 : 0);
        return {
            move: ({ point, target }) => this.drawPreview(fixed, point, this.shapeAt(target)),
            end: ({ point, target }) => {
                this.clearPreview();
                const shape = this.shapeAt(target);
                const current = connection[`${end}Shape`];
                if (!shape) return;
                const pinned = typeof shape.getPointAtY === 'function' && connection.diagramType === 'sequence';
                if (shape === current && !pinned) return;
                const other = connection[end === 'source' ? 'targetShape' : 'sourceShape'];
                const [source, target2] = end === 'source' ? [shape, other] : [other, shape];
                const problem = this.plugin.checkConnection(source, target2, connection.type);
                if (problem) return this.notify(problem, 'warning');
                this.commandManager.execute(new ReconnectCommand(this.diagram, connection, end, shape, pinned ? Math.round(point.y - shape.y) : null));
            },
            cancel: () => this.clearPreview()
        };
    }

    marquee(start) {
        const rect = svgEl('rect', { class: 'marquee' });
        const area = (p) => new Rectangle(Math.min(start.x, p.x), Math.min(start.y, p.y), Math.abs(p.x - start.x), Math.abs(p.y - start.y));
        let active = false;
        return {
            move: ({ point }) => {
                active ||= this.startedMoving(start, point);
                if (!active) return;
                const r = area(point);
                for (const k of ['x', 'y', 'width', 'height']) rect.setAttribute(k, r[k]);
                if (!rect.parentNode) this.canvas.interactionLayer.appendChild(rect);
            },
            end: ({ point }) => {
                rect.remove();
                if (!active) return;
                const r = area(point);
                const inside = (b) => b && b.x >= r.left && b.y >= r.top && b.x + b.width <= r.right && b.y + b.height <= r.bottom;
                this.selection.add(
                    this.diagram.getShapes().filter(s => inside(s.getBounds())),
                    this.diagram.getConnections().filter(c => inside(c.getPathBounds()))
                );
            },
            cancel: () => rect.remove()
        };
    }

    // ------------------------------------------------------------ connecting

    /** Click source then target, or drag from one to the other */
    pressConnect({ point, target }) {
        const shape = this.shapeAt(target);
        const connector = this.plugin.getConnector(this.tool);
        if (!shape) {
            this.cancel();
            return;
        }
        if (connector.self) {
            this.createConnection(shape, shape, point);
            return;
        }
        if (this.connecting) {
            this.createConnection(this.connecting.shape, shape, point);
            return;
        }
        this.connecting = { shape, point };
        shape.element.classList.add('shape--connecting');
        this.eventBus.emit('canvas:hint', { text: 'Now choose the element to connect to' });
        this.gesture = {
            move: (e) => this.previewConnection(e),
            end: (e) => {
                const other = this.shapeAt(e.target);
                if (other && other !== shape && this.startedMoving(point, e.point)) this.createConnection(shape, other, e.point);
            },
            cancel: () => { }
        };
    }

    previewConnection({ point, target }) {
        const { shape } = this.connecting;
        const from = typeof shape.getPointAtY === 'function' ? shape.getPointAtY(point.y, point) : shape.getOutline().box.center;
        this.drawPreview(from, point, this.shapeAt(target));
        shape.element?.classList.add('shape--connecting');
    }

    drawPreview(from, to, over) {
        this.clearPreview();
        over?.element?.classList.add('shape--connecting');
        this.canvas.interactionLayer.appendChild(svgEl('line', { class: 'connection-preview', x1: from.x, y1: from.y, x2: to.x, y2: to.y }));
    }

    clearPreview() {
        this.canvas.interactionLayer.querySelector('.connection-preview')?.remove();
        this.canvas.svg.querySelectorAll('.shape--connecting').forEach(el => el.classList.remove('shape--connecting'));
    }

    createConnection(source, target, point) {
        const connector = this.plugin.getConnector(this.tool);
        const problem = this.plugin.checkConnection(source, target, connector.type);
        this.cancel();
        if (problem) {
            this.notify(problem, 'warning');
            return null;
        }

        // A message is horizontal: at the clicked height, or level with a found/lost point
        const pinnable = (s) => typeof s.getPointAtY === 'function';
        const level = pinnable(target) ? (pinnable(source) ? point.y : source.getBounds().centerY) : target.getBounds().centerY;
        const end = (shape) => ({ shapeId: shape.id, offsetY: pinnable(shape) ? Math.round(level - shape.y) : null });

        const { lineStyle = 'solid', sourceArrow = 'none', targetArrow = 'none', middle, text = '' } = connector;
        const connection = new Connection({
            type: connector.type,
            diagramType: this.plugin.id,
            source: end(source),
            target: end(target),
            properties: { label: text },
            style: { lineStyle, sourceArrow, targetArrow, ...(middle && { middle }) }
        });
        this.commandManager.execute(new AddConnectionCommand(this.diagram, connection));
        this.requestTool('select');
        this.selection.select([], [connection]);
        return connection;
    }

    /** Create a shape centred on a point */
    createShape(toolId, x, y) {
        const ShapeClass = this.plugin.getShape(toolId);
        if (!ShapeClass) return null;
        const shape = ShapeFactory.create(toolId, { diagramType: this.plugin.id });
        shape.x = snapToGrid(x - shape.width / 2, GRID);
        shape.y = snapToGrid(y - shape.height / 2, GRID);
        if (toolId === 'activation') this.centreOnLifeline(shape);
        this.commandManager.execute(new AddShapeCommand(this.diagram, shape, shape.isContainer ? 0 : null));
        this.requestTool('select');
        this.selection.select([shape]);
        return shape;
    }

    /** An activation bar dropped near a lifeline lands on it */
    centreOnLifeline(bar) {
        const centre = bar.getBounds().centerX;
        const near = this.diagram.getShapes()
            .filter(s => typeof s.lifelineLength === 'number' && Math.abs(s.getBounds().centerX - centre) < 40)
            .sort((a, b) => Math.abs(a.getBounds().centerX - centre) - Math.abs(b.getBounds().centerX - centre))[0];
        if (near) bar.x = near.getBounds().centerX - bar.width / 2;
    }

    // ------------------------------------------------------------ keyboard

    keyDown(e) {
        if (isTyping(e.target) || document.querySelector('dialog[open]')) return;
        const key = e.key.toLowerCase();

        if (e.ctrlKey || e.metaKey) {
            const action = {
                z: e.shiftKey ? 'redo' : 'undo', y: 'redo', a: 'selectAll', c: 'copy', x: 'cut', v: 'paste',
                d: 'duplicate', s: 'save', o: 'open', e: 'export'
            }[key];
            // Leave copying of selected page text to the browser
            if (!action || (key === 'c' && String(getSelection()))) return;
            e.preventDefault();
            this.eventBus.emit(Events.APP_ACTION, { action });
            return;
        }
        if (e.altKey) return;

        const onButton = e.target.closest?.('button');
        const actions = {
            Delete: 'delete', Backspace: 'delete', F2: 'editText', Enter: onButton ? null : 'editText',
            '+': 'zoomIn', '=': 'zoomIn', '-': 'zoomOut', 0: 'zoomReset', 1: 'fit', '?': 'help'
        };
        if (actions[e.key]) {
            e.preventDefault();
            this.eventBus.emit(Events.APP_ACTION, { action: actions[e.key] });
            return;
        }
        if (e.key === 'Escape') {
            if (this.gesture || this.connecting) this.cancel();
            else this.selection.clear();
            if (this.tool !== 'select') this.requestTool('select');
            return;
        }
        const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (arrow) {
            const shapes = this.diagram.withContents(this.selection.getShapes());
            if (!shapes.length) return;
            e.preventDefault();
            const step = e.shiftKey ? GRID : 1;
            this.commandManager.execute(new MoveShapesCommand(this.diagram, shapes, arrow[0] * step, arrow[1] * step));
            return;
        }
        const tool = { v: 'select', h: 'pan' }[key]
            || [...this.plugin.getShapeTools(), ...this.plugin.getConnectorTools()].find(t => t.shortcut?.toLowerCase() === key)?.type;
        if (tool) this.requestTool(tool);
    }

    // ------------------------------------------------------------ actions

    act(action) {
        const shapes = this.selection.getShapes();
        const connections = this.selection.getConnections();
        switch (action) {
            case 'undo': this.cancel(); this.commandManager.undo(); break;
            case 'redo': this.cancel(); this.commandManager.redo(); break;
            case 'delete': this.deleteElements(shapes, connections); break;
            case 'selectAll': this.selection.select(this.diagram.getShapes(), this.diagram.getConnections()); break;
            case 'copy': this.copy(); break;
            case 'cut': if (this.copy()) this.deleteElements(shapes, connections); break;
            case 'paste': this.paste(); break;
            case 'duplicate': if (this.copy()) this.paste(); break;
            case 'editText': if (this.selection.only) this.textEditor.start(this.selection.only); break;
            case 'bringToFront': this.reorder(shapes, true); break;
            case 'sendToBack': this.reorder(shapes, false); break;
            case 'arrange': this.arrange(); break;
            case 'distributeX': this.distribute(shapes, 'x', 'width'); break;
            case 'distributeY': this.distribute(shapes, 'y', 'height'); break;
            default: if (action.startsWith('align')) this.align(shapes, action);
        }
    }

    deleteElements(shapes, connections) {
        this.cancel();
        const ids = new Set(shapes.map(s => s.id));
        const loose = connections.filter(c => !ids.has(c.source.shapeId) && !ids.has(c.target.shapeId));
        const commands = [
            ...loose.map(c => new RemoveConnectionCommand(this.diagram, c)),
            ...shapes.map(s => new RemoveShapeCommand(this.diagram, s))
        ];
        if (!commands.length) return;
        this.commandManager.execute(commands.length === 1 ? commands[0] : new CompositeCommand(commands, `Delete ${commands.length} elements`));
    }

    /** Copies the selected shapes, what they contain, and connectors between them */
    copy() {
        const picked = new Set(this.diagram.withContents(this.selection.getShapes()));
        if (!picked.size) return false;
        const shapes = this.diagram.getShapes().filter(s => picked.has(s));
        this.clipboard = {
            type: this.diagram.type,
            shapes: shapes.map(s => s.toJSON()),
            connections: this.diagram.getConnectionsWithin(shapes).map(c => c.toJSON())
        };
        this.pasteCount = 0;
        return true;
    }

    paste() {
        if (!this.clipboard) return;
        if (this.clipboard.type !== this.diagram.type) {
            this.notify('Copied elements can only be pasted into the same type of diagram.', 'warning');
            return;
        }
        const offset = GRID * ++this.pasteCount;
        const ids = new Map(this.clipboard.shapes.map(s => [s.id, generateId('shape')]));
        const shapes = this.clipboard.shapes.map(s => ShapeFactory.fromJSON(s, { id: ids.get(s.id), x: s.x + offset, y: s.y + offset }));
        const connections = this.clipboard.connections.map(c => Connection.fromJSON(c, {
            id: generateId('conn'),
            source: { ...c.source, shapeId: ids.get(c.source.shapeId) },
            target: { ...c.target, shapeId: ids.get(c.target.shapeId) },
            waypoints: c.waypoints.map(p => ({ x: p.x + offset, y: p.y + offset }))
        }));
        this.insert(shapes, connections, 'Paste');
        this.selection.select(shapes, connections);
    }

    /** Add ready-made elements as one undoable step */
    insert(shapes, connections, description) {
        this.commandManager.execute(new CompositeCommand([
            ...shapes.map(s => new AddShapeCommand(this.diagram, s)),
            ...connections.map(c => new AddConnectionCommand(this.diagram, c))
        ], description));
    }

    reorder(shapes, toFront) {
        if (!shapes.length) return;
        const ordered = this.diagram.getShapes().filter(s => shapes.includes(s));
        const top = this.diagram.shapes.size - 1;
        const commands = (toFront ? ordered : ordered.reverse()).map(s => new ReorderShapeCommand(this.diagram, s, toFront ? top : 0));
        this.commandManager.execute(new CompositeCommand(commands, toFront ? 'Bring to front' : 'Send to back'));
    }

    /** New place for a shape, taking what it carries along */
    #targets(shape, x, y) {
        const dx = x - shape.x;
        const dy = y - shape.y;
        return this.diagram.withContents([shape]).map(s => ({ shape: s, x: s.x + dx, y: s.y + dy }));
    }

    /** Selected shapes that don't already move with another selected shape */
    #independent(shapes) { return shapes.filter(s => !shapes.some(o => o !== s && o.carries(s))); }

    align(selected, mode) {
        const shapes = this.#independent(selected);
        if (shapes.length < 2) return;
        const all = shapes.map(s => s.getBounds()).reduce((a, b) => a.union(b));
        const place = {
            alignLeft: () => [all.left, null],
            alignCenter: (s) => [Math.round(all.centerX - s.width / 2), null],
            alignRight: (s) => [all.right - s.width, null],
            alignTop: () => [null, all.top],
            alignMiddle: (s) => [null, Math.round(all.centerY - s.height / 2)],
            alignBottom: (s) => [null, all.bottom - s.height]
        }[mode];
        this.commandManager.execute(new SetPositionsCommand(shapes.flatMap(s => {
            const [x, y] = place(s);
            return this.#targets(s, x ?? s.x, y ?? s.y);
        }), 'Align'));
    }

    distribute(selected, axis, size) {
        const shapes = this.#independent(selected).sort((a, b) => a[axis] - b[axis]);
        if (shapes.length < 3) return;
        const last = shapes.at(-1);
        const used = shapes.reduce((sum, s) => sum + s[size], 0);
        const gap = (last[axis] + last[size] - shapes[0][axis] - used) / (shapes.length - 1);
        let at = shapes[0][axis];
        this.commandManager.execute(new SetPositionsCommand(shapes.flatMap(s => {
            const to = Math.round(at);
            at += s[size] + gap;
            return axis === 'x' ? this.#targets(s, to, s.y) : this.#targets(s, s.x, to);
        }), 'Distribute'));
    }

    arrange() {
        const targets = arrange(this.diagram);
        if (!targets.length) {
            this.notify('Add at least two elements to arrange them.');
            return;
        }
        // Old bend points make no sense in the new layout
        const bent = this.diagram.getConnections().filter(c => c.waypoints.length);
        this.commandManager.execute(new CompositeCommand([
            ...bent.map(c => new UpdateWaypointsCommand(c, c.waypoints, [])),
            new SetPositionsCommand(targets)
        ], 'Arrange'));
        this.eventBus.emit(Events.APP_ACTION, { action: 'fit' });
    }

    // ------------------------------------------------------------ context menu

    contextMenu({ target, clientX, clientY }) {
        this.cancel();
        const shape = this.shapeAt(target);
        const connection = shape ? null : this.connectionAt(target);
        const element = shape || connection;
        if (!element) this.selection.clear();
        else if (!this.selection.has(element)) this.selection.select(shape ? [shape] : [], connection ? [connection] : []);

        const key = (c) => (isMac ? `⌘${c}` : `Ctrl+${c}`);
        const noShapes = this.selection.shapes.size === 0;
        const paste = { action: 'paste', label: 'Paste', shortcut: key('V'), disabled: !this.clipboard };
        const items = element ? [
            { action: 'editText', label: 'Edit text', shortcut: 'Enter', disabled: !this.selection.only },
            null,
            { action: 'cut', label: 'Cut', shortcut: key('X'), disabled: noShapes },
            { action: 'copy', label: 'Copy', shortcut: key('C'), disabled: noShapes },
            paste,
            { action: 'duplicate', label: 'Duplicate', shortcut: key('D'), disabled: noShapes },
            null,
            { action: 'bringToFront', label: 'Bring to front', disabled: noShapes },
            { action: 'sendToBack', label: 'Send to back', disabled: noShapes },
            null,
            { action: 'delete', label: 'Delete', shortcut: isMac ? '⌫' : 'Del', danger: true }
        ] : [
            paste,
            { action: 'selectAll', label: 'Select all', shortcut: key('A'), disabled: this.diagram.isEmpty() },
            null,
            { action: 'arrange', label: 'Arrange automatically', disabled: this.diagram.isEmpty() },
            { action: 'fit', label: 'Fit to screen', shortcut: '1' }
        ];
        this.eventBus.emit(Events.SHOW_CONTEXT_MENU, { items, x: clientX, y: clientY });
    }
}

