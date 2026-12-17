/**
 * InteractionController - Handles all canvas interactions
 * Implements a small state machine for the different tool modes:
 * idle, dragging, resizing, marquee, connecting, dragging-endpoint, dragging-waypoint.
 */

import { EventBus, Events } from '../core/EventBus.js';
import { CommandManager, CompositeCommand } from '../core/CommandManager.js';
import { PluginRegistry } from '../core/PluginRegistry.js';
import { Point, Rectangle, snapToGrid, generateId } from '../utils/geometry.js';
import { ShapeFactory } from '../shapes/ShapeFactory.js';
import { Connection } from '../shapes/Connection.js';
import { SVGCanvas } from './SVGCanvas.js';
import {
    AddShapeCommand,
    RemoveShapeCommand,
    MoveShapesCommand,
    AddConnectionCommand,
    RemoveConnectionCommand,
    ResizeShapeCommand,
    ReconnectCommand,
    UpdateWaypointsCommand,
    SetPositionsCommand,
    ReorderShapeCommand
} from '../commands/Commands.js';

const GRID = 20;

/** Shape types that usually contain other shapes; they are added behind existing shapes */
const CONTAINER_TYPES = new Set([
    'system', 'swimlane', 'fragment', 'composite', 'namespace',
    'package', 'subsystem', 'model', 'profile'
]);

/** Connector tools that connect a shape to itself with a single click */
const SELF_CONNECTORS = new Set(['selfMessage']);

export class InteractionController {
    constructor(canvas, diagram, selectionManager) {
        this.canvas = canvas;
        this.diagram = diagram;
        this.selectionManager = selectionManager;

        this.eventBus = EventBus.getInstance();
        this.commandManager = CommandManager.getInstance();
        this.pluginRegistry = PluginRegistry.getInstance();

        this.currentTool = 'select';
        this.state = 'idle';

        // Drag state
        this.dragStartPoint = null;
        this.dragStartPositions = null;
        this.dragAnchor = null;
        this.isDragging = false;

        // Resize state
        this.isResizing = false;
        this.resizeHandle = null;
        this.resizeStartBounds = null;
        this.resizingShape = null;

        // Marquee selection state
        this.marqueeStart = null;
        this.marqueeAdditive = false;

        // Connection state
        this.connectionSource = null;
        this.connectionPressPoint = null;

        // Connection endpoint / waypoint dragging state
        this.draggingConnection = null;
        this.draggingEndpointType = null; // 'source' or 'target'
        this.waypointIndex = null;
        this.waypointsBefore = null;

        // Clipboard (internal, JSON snapshots)
        this.clipboard = null;
        this.pasteCount = 0;

        // Text editor reference (set from main.js)
        this.textEditor = null;

        this.init();
    }

    /**
     * Set the text editor reference
     */
    setTextEditor(textEditor) {
        this.textEditor = textEditor;
    }

    /**
     * Point the controller at another diagram (tab switch / file open)
     * @param {Diagram} diagram
     */
    setDiagram(diagram) {
        this.resetState();
        this.diagram = diagram;
        this.pasteCount = 0;
    }

    init() {
        // Listen for tool changes
        this.eventBus.on(Events.TOOL_SELECTED, this.handleToolSelected.bind(this));

        // Listen for canvas events
        this.eventBus.on(Events.CANVAS_CLICKED, this.handleCanvasClicked.bind(this));
        this.eventBus.on(Events.CANVAS_MOUSE_MOVE, this.handleCanvasMouseMove.bind(this));
        this.eventBus.on('canvas:dblclick', this.handleCanvasDoubleClick.bind(this));
        this.eventBus.on(Events.CONTEXT_MENU, this.handleContextMenu.bind(this));

        // Listen for drag-drop from toolbar
        this.eventBus.on('tool:dropped', this.handleToolDropped.bind(this));

        // Listen for shape events
        this.eventBus.on(Events.SHAPE_ADDED, this.handleShapeAdded.bind(this));

        // Editing actions from menus / shortcuts
        this.eventBus.on(Events.APP_ACTION, this.handleAction.bind(this));

        // Keyboard events
        document.addEventListener('keydown', this.handleKeyDown.bind(this));

        // Mouse up on document (for finishing drags)
        document.addEventListener('mouseup', this.handleMouseUp.bind(this));
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    notify(message, type = 'info') {
        this.eventBus.emit(Events.NOTIFY, { message, type });
    }

    requestTool(toolId) {
        this.eventBus.emit(Events.TOOL_REQUESTED, { toolId });
    }

    shapeFromTarget(target) {
        const el = target?.closest?.('.shape');
        return el ? this.diagram.getShape(el.dataset.id) || null : null;
    }

    connectionFromTarget(target) {
        const el = target?.closest?.('.connector');
        return el ? this.diagram.getConnection(el.dataset.id) || null : null;
    }

    /**
     * Z-order index for a newly created shape: containers go to the back
     */
    insertIndexFor(type) {
        return CONTAINER_TYPES.has(type) ? 0 : null;
    }

    /**
     * Create a shape of the given tool type centred on a point
     */
    createShapeAt(toolId, x, y) {
        const plugin = this.pluginRegistry.getActive();
        if (!plugin) return null;

        const shapeDef = plugin.getShapeDefinitions()[toolId];
        const isShapeTool = plugin.getShapeTools().some(t => t.id === toolId);
        if (!shapeDef && !isShapeTool) return null;

        let width = shapeDef?.defaultWidth;
        let height = shapeDef?.defaultHeight;
        if (!width || !height) {
            const probe = ShapeFactory.create(toolId, { diagramType: plugin.id });
            width = probe.width || 100;
            height = probe.height || 60;
        }

        const shape = ShapeFactory.create(toolId, {
            x: snapToGrid(x - width / 2, GRID),
            y: snapToGrid(y - height / 2, GRID),
            width,
            height,
            diagramType: plugin.id
        });

        this.commandManager.execute(new AddShapeCommand(this.diagram, shape, this.insertIndexFor(toolId)));
        this.selectionManager.selectShape(shape);
        return shape;
    }

    // ------------------------------------------------------------------
    // Tools
    // ------------------------------------------------------------------

    /**
     * Handle tool dropped from toolbar via drag-drop
     */
    handleToolDropped({ toolId, x, y }) {
        const plugin = this.pluginRegistry.getActive();
        if (!plugin) return;
        // Connectors need click-based connection
        if (plugin.getConnectorTypes().some(c => c.type === toolId)) return;
        if (this.createShapeAt(toolId, x, y)) {
            this.requestTool('select');
        }
    }

    handleToolSelected({ toolId }) {
        this.currentTool = toolId;
        this.resetState();

        switch (toolId) {
            case 'select':
                this.canvas.setCursor('select');
                break;
            case 'pan':
                this.canvas.setCursor('pan');
                break;
            case 'delete':
                this.canvas.setCursor('not-allowed');
                break;
            default:
                this.canvas.setCursor('crosshair');
        }
    }

    isConnectorTool(toolId = this.currentTool) {
        const plugin = this.pluginRegistry.getActive();
        return !!plugin && plugin.getConnectorTypes().some(c => c.type === toolId);
    }

    handleCanvasClicked({ point, target, shiftKey, ctrlKey, originalEvent }) {
        // Any click on the canvas ends inline text editing
        if (this.textEditor?.isEditing()) this.textEditor.finishEditing();
        const metaKey = originalEvent?.metaKey;

        switch (this.currentTool) {
            case 'select':
                this.handleSelectClick(point, target, shiftKey, ctrlKey || metaKey, originalEvent);
                break;
            case 'pan':
                break;
            case 'delete':
                this.handleDeleteClick(point, target);
                break;
            default: {
                const plugin = this.pluginRegistry.getActive();
                if (!plugin) return;
                if (plugin.getShapeDefinitions()[this.currentTool]) {
                    this.createShapeAt(this.currentTool, point.x, point.y);
                    this.requestTool('select');
                } else if (this.isConnectorTool()) {
                    this.handleConnectorToolClick(point, target);
                }
            }
        }
    }

    handleSelectClick(point, target, shiftKey, ctrlKey, originalEvent) {
        // Resize handle?
        const resizeHandle = target.closest('.resize-handle');
        if (resizeHandle) {
            const handleId = resizeHandle.dataset.handle;
            const shapeId = resizeHandle.closest('.resize-handles')?.dataset.shapeId;
            const shape = shapeId ? this.diagram.getShape(shapeId) : null;
            if (shape && handleId) {
                this.startResize(shape, handleId, point);
                return;
            }
        }

        // Connector handles (only rendered for the selected connector)
        const connection = this.connectionFromTarget(target);
        if (connection) {
            if (target.closest('.connector__endpoint')) {
                const isSource = target.closest('.connector__endpoint').classList.contains('connector__endpoint--source');
                this.startEndpointDrag(connection, isSource ? 'source' : 'target', point);
                return;
            }
            if (target.closest('.connector__waypoint')) {
                const index = parseInt(target.closest('.connector__waypoint').dataset.waypointIndex, 10);
                this.startWaypointDrag(connection, index, false);
                return;
            }
            if (target.closest('.connector__add-waypoint')) {
                const index = parseInt(target.closest('.connector__add-waypoint').dataset.insertIndex, 10);
                this.startWaypointDrag(connection, index, true, point);
                return;
            }
        }

        const shape = this.shapeFromTarget(target);
        if (shape) {
            if (shiftKey || ctrlKey) {
                this.selectionManager.toggleShape(shape);
                if (!this.selectionManager.isSelected(shape)) return;
            } else if (!this.selectionManager.isSelected(shape)) {
                this.selectionManager.selectShape(shape);
            }
            // Keep the existing multi-selection when dragging one of its members
            this.startDrag(point, shape);
            return;
        }

        if (connection) {
            this.selectionManager.selectConnection(connection, shiftKey || ctrlKey);
            return;
        }

        // Empty canvas: start a rubber-band selection
        if (!shiftKey && !ctrlKey) {
            this.selectionManager.clearSelection();
        }
        this.startMarquee(point, shiftKey || ctrlKey);
    }

    // ------------------------------------------------------------------
    // Marquee selection
    // ------------------------------------------------------------------

    startMarquee(point, additive) {
        this.state = 'marquee';
        this.marqueeStart = new Point(point.x, point.y);
        this.marqueeAdditive = additive;
    }

    updateMarquee(point) {
        const layer = this.canvas.getInteractionLayer();
        let rect = layer.querySelector('.marquee');
        if (!rect) {
            rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            rect.setAttribute('class', 'marquee');
            layer.appendChild(rect);
        }
        const r = this.marqueeRect(point);
        rect.setAttribute('x', r.x);
        rect.setAttribute('y', r.y);
        rect.setAttribute('width', r.width);
        rect.setAttribute('height', r.height);
    }

    marqueeRect(point) {
        return new Rectangle(
            Math.min(this.marqueeStart.x, point.x),
            Math.min(this.marqueeStart.y, point.y),
            Math.abs(point.x - this.marqueeStart.x),
            Math.abs(point.y - this.marqueeStart.y)
        );
    }

    endMarquee(point) {
        const r = this.marqueeRect(point);
        this.canvas.getInteractionLayer().querySelector('.marquee')?.remove();
        this.state = 'idle';
        this.marqueeStart = null;
        if (r.width < 3 && r.height < 3) return;

        const inside = (b) => b.x >= r.x && b.y >= r.y && b.x + b.width <= r.right && b.y + b.height <= r.bottom;
        const shapes = this.diagram.getShapes().filter(s => inside(s.getBounds()));
        const connections = this.diagram.getConnections().filter(c => {
            const b = c.getPathBounds();
            return b && inside(b);
        });

        if (this.marqueeAdditive) {
            shapes.forEach(s => this.selectionManager.isSelected(s) || this.selectionManager.selectShape(s, true));
            connections.forEach(c => this.selectionManager.selectConnection(c, true));
        } else {
            this.selectionManager.select(shapes, connections);
        }
    }

    // ------------------------------------------------------------------
    // Resizing
    // ------------------------------------------------------------------

    startResize(shape, handleId, point) {
        this.isResizing = true;
        this.state = 'resizing';
        this.resizeHandle = handleId;
        this.resizeStartBounds = { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
        this.dragStartPoint = new Point(point.x, point.y);
        this.resizingShape = shape;

        const cursorMap = {
            nw: 'nwse-resize', ne: 'nesw-resize',
            sw: 'nesw-resize', se: 'nwse-resize',
            n: 'ns-resize', s: 'ns-resize',
            e: 'ew-resize', w: 'ew-resize'
        };
        this.canvas.setCursor(cursorMap[handleId] || 'move');
    }

    doResize(point) {
        if (!this.resizingShape || !this.dragStartPoint) return;

        const dx = point.x - this.dragStartPoint.x;
        const dy = point.y - this.dragStartPoint.y;
        const b = this.calculateNewBounds(this.resizeStartBounds, this.resizeHandle, dx, dy, this.resizingShape);

        const shape = this.resizingShape;
        shape.x = b.x;
        shape.y = b.y;
        shape.width = b.width;
        shape.height = b.height;
        shape.updateElement();

        // Connections and handles follow
        this.eventBus.emit(Events.SHAPE_UPDATED, { shape, property: 'bounds' });
    }

    endResize() {
        const shape = this.resizingShape;
        if (shape && this.resizeStartBounds) {
            const newBounds = { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
            const old = this.resizeStartBounds;
            if (newBounds.x !== old.x || newBounds.y !== old.y ||
                newBounds.width !== old.width || newBounds.height !== old.height) {
                // Already applied visually; record for undo and redraw content that
                // depends on size (e.g. class compartments)
                this.commandManager.addToHistory(new ResizeShapeCommand(shape, { ...old }, newBounds));
                shape.rerender();
                this.eventBus.emit(Events.SHAPE_UPDATED, { shape, property: 'bounds' });
            }
        }

        this.isResizing = false;
        this.state = 'idle';
        this.resizeHandle = null;
        this.resizeStartBounds = null;
        this.resizingShape = null;
        this.canvas.setCursor('select');
    }

    /**
     * Calculate new bounds based on handle drag
     */
    calculateNewBounds(original, handleId, dx, dy, shape = null) {
        let { x, y, width, height } = original;

        if (handleId.includes('w')) { x += dx; width -= dx; }
        if (handleId.includes('e')) { width += dx; }
        if (handleId.includes('n')) { y += dy; height -= dy; }
        if (handleId.includes('s')) { height += dy; }

        // Enforce the shape's own minimum size
        const minW = shape?.minWidth || 20;
        const minH = shape?.minHeight || 10;
        if (width < minW) { if (handleId.includes('w')) x -= (minW - width); width = minW; }
        if (height < minH) { if (handleId.includes('n')) y -= (minH - height); height = minH; }

        return { x, y, width, height };
    }

    // ------------------------------------------------------------------
    // Connector endpoint and bend-point dragging
    // ------------------------------------------------------------------

    startEndpointDrag(connection, endpointType, point) {
        this.state = 'dragging-endpoint';
        this.draggingConnection = connection;
        this.draggingEndpointType = endpointType;
        this.dragStartPoint = new Point(point.x, point.y);
        this.selectionManager.selectConnection(connection);
        this.canvas.setCursor('move');
    }

    doEndpointDrag(point, target) {
        if (!this.draggingConnection) return;

        // Preview line from the fixed end to the pointer
        const fixed = this.draggingEndpointType === 'source'
            ? this.draggingConnection.getEndPoint()
            : this.draggingConnection.getStartPoint();
        this.drawPreviewLine(fixed, point);

        document.querySelectorAll('.shape--connecting').forEach(el => el.classList.remove('shape--connecting'));
        const shape = this.shapeFromTarget(target);
        if (shape) shape.element?.classList.add('shape--connecting');
    }

    endEndpointDrag(point, target) {
        const connection = this.draggingConnection;
        const end = this.draggingEndpointType;
        const newShape = this.shapeFromTarget(target);
        const current = end === 'source' ? connection.sourceShape : connection.targetShape;

        if (newShape && newShape !== current) {
            const other = end === 'source' ? connection.targetShape : connection.sourceShape;
            const plugin = this.pluginRegistry.get(this.diagram.type) || this.pluginRegistry.getActive();
            const [src, tgt] = end === 'source' ? [newShape, other] : [other, newShape];
            const result = plugin ? plugin.validateConnection(src, tgt, connection.type) : true;
            const valid = result === true || (result && result.valid);

            if (valid) {
                // Lifeline messages keep the height where they were dropped
                const offsetY = this.hasLifelineAnchor(newShape) ? point.y - newShape.y : null;
                this.commandManager.execute(new ReconnectCommand(connection, end, newShape, offsetY));
            } else {
                this.notify(result?.message || 'That connection is not allowed', 'warning');
            }
        }

        this.removeConnectionPreview();
        this.state = 'idle';
        this.draggingConnection = null;
        this.draggingEndpointType = null;
        this.canvas.setCursor('select');
    }

    startWaypointDrag(connection, index, isNew, point = null) {
        this.state = 'dragging-waypoint';
        this.draggingConnection = connection;
        this.waypointsBefore = connection.waypoints.map(p => ({ x: p.x, y: p.y }));
        if (isNew) {
            connection.addWaypoint(new Point(point.x, point.y), index);
        }
        this.waypointIndex = index;
        this.selectionManager.selectConnection(connection);
        this.canvas.setCursor('move');
    }

    doWaypointDrag(point) {
        const p = new Point(snapToGrid(point.x, GRID / 2), snapToGrid(point.y, GRID / 2));
        this.draggingConnection.moveWaypoint(this.waypointIndex, p);
    }

    endWaypointDrag() {
        const connection = this.draggingConnection;
        const after = connection.waypoints.map(p => ({ x: p.x, y: p.y }));
        if (JSON.stringify(after) !== JSON.stringify(this.waypointsBefore)) {
            this.commandManager.addToHistory(new UpdateWaypointsCommand(connection, this.waypointsBefore, after));
        }
        this.state = 'idle';
        this.draggingConnection = null;
        this.waypointIndex = null;
        this.waypointsBefore = null;
        this.canvas.setCursor('select');
    }

    // ------------------------------------------------------------------
    // Delete tool
    // ------------------------------------------------------------------

    handleDeleteClick(point, target) {
        const shape = this.shapeFromTarget(target);
        if (shape) {
            this.deleteElements([shape], []);
            return;
        }
        const connection = this.connectionFromTarget(target);
        if (connection) {
            this.deleteElements([], [connection]);
        }
    }

    /**
     * Delete shapes and connections as a single undoable step
     */
    deleteElements(shapes, connections) {
        if (shapes.length === 0 && connections.length === 0) return;
        const shapeIds = new Set(shapes.map(s => s.id));
        // Connections attached to deleted shapes are removed by RemoveShapeCommand
        const looseConnections = connections.filter(c =>
            !shapeIds.has(c.source.shapeId) && !shapeIds.has(c.target.shapeId));

        const commands = [
            ...looseConnections.map(c => new RemoveConnectionCommand(this.diagram, c)),
            ...shapes.map(s => new RemoveShapeCommand(this.diagram, s))
        ];
        const count = shapes.length + looseConnections.length;
        this.selectionManager.clearSelection();
        this.commandManager.execute(commands.length === 1
            ? commands[0]
            : new CompositeCommand(commands, `Delete ${count} elements`));
    }

    // ------------------------------------------------------------------
    // Connector tool
    // ------------------------------------------------------------------

    hasLifelineAnchor(shape) {
        return typeof shape.getLifelineConnectionPoint === 'function' ||
            typeof shape.getConnectionPointAtY === 'function';
    }

    resolveConnectTarget(target) {
        const shape = this.shapeFromTarget(target);
        if (shape) return shape;
        // Sequence lifelines are part of their shape group
        const lifeline = target?.closest?.('.lifeline');
        return lifeline ? this.shapeFromTarget(lifeline) : null;
    }

    handleConnectorToolClick(point, target) {
        const shape = this.resolveConnectTarget(target);

        if (!shape) {
            // Clicked on empty space - cancel connection
            this.resetConnectionState();
            return;
        }

        // Self-call style connectors need only one click
        if (SELF_CONNECTORS.has(this.currentTool)) {
            this.createConnection(shape, shape, point);
            return;
        }

        if (!this.connectionSource) {
            this.connectionSource = shape;
            this.connectionPressPoint = new Point(point.x, point.y);
            this.state = 'connecting';
            shape.element?.classList.add('shape--connection-source');
            const preview = document.getElementById('connection-preview');
            if (preview) preview.style.display = 'block';
            return;
        }

        // Second click (clicking the source again makes a self-connection)
        this.createConnection(this.connectionSource, shape, point);
    }

    /**
     * Validate and create a connection of the current connector type
     */
    createConnection(source, target, point) {
        const plugin = this.pluginRegistry.getActive();
        const result = plugin.validateConnection(source, target, this.currentTool);
        const isValid = result === true || (result && result.valid);

        if (!isValid) {
            this.notify(result?.message || 'That connection is not allowed', 'warning');
            this.resetConnectionState();
            return;
        }

        const connectorDef = plugin.getConnectorTypes().find(c => c.type === this.currentTool);
        const options = {
            type: this.currentTool,
            sourceId: source.id,
            targetId: target.id,
            diagramType: plugin.id,
            style: {
                lineStyle: connectorDef?.lineStyle || 'solid',
                sourceArrow: connectorDef?.sourceArrow || 'none',
                targetArrow: connectorDef?.targetArrow || 'filled'
            }
        };

        // Lifeline messages are horizontal at the clicked height and stay
        // attached at that height when the lifeline moves
        if (this.hasLifelineAnchor(source)) options.sourceOffsetY = point.y - source.y;
        if (this.hasLifelineAnchor(target)) options.targetOffsetY = point.y - target.y;

        const connection = new Connection(options);
        connection.sourceShape = source;
        connection.targetShape = target;

        this.commandManager.execute(new AddConnectionCommand(this.diagram, connection));
        this.resetConnectionState();
    }

    // ------------------------------------------------------------------
    // Mouse move / up
    // ------------------------------------------------------------------

    handleCanvasMouseMove({ point, target }) {
        switch (this.state) {
            case 'dragging':
                this.doDrag(point);
                return;
            case 'resizing':
                this.doResize(point);
                return;
            case 'marquee':
                this.updateMarquee(point);
                return;
            case 'dragging-endpoint':
                this.doEndpointDrag(point, target);
                return;
            case 'dragging-waypoint':
                this.doWaypointDrag(point);
                return;
            case 'connecting':
                if (!this.connectionSource) return;
                this.updateConnectionPreview(point);
                document.querySelectorAll('.shape--connecting').forEach(el => el.classList.remove('shape--connecting'));
                const shape = this.resolveConnectTarget(target);
                if (shape) shape.element?.classList.add('shape--connecting');
                return;
            default:
        }
    }

    handleMouseUp(e) {
        const point = this.canvas.screenToSVG(e.clientX, e.clientY);
        switch (this.state) {
            case 'dragging':
                this.endDrag();
                break;
            case 'resizing':
                this.endResize();
                break;
            case 'marquee':
                this.endMarquee(point);
                break;
            case 'dragging-endpoint':
                this.endEndpointDrag(point, document.elementFromPoint(e.clientX, e.clientY));
                break;
            case 'dragging-waypoint':
                this.endWaypointDrag();
                break;
            case 'connecting': {
                // Press on the source and release on another shape also connects
                const target = this.resolveConnectTarget(document.elementFromPoint(e.clientX, e.clientY));
                const moved = this.connectionPressPoint && this.connectionPressPoint.distanceTo(point) > 8;
                if (moved && target && target !== this.connectionSource) {
                    this.createConnection(this.connectionSource, target, point);
                }
                break;
            }
            default:
        }
    }

    /**
     * Draw/update the dashed preview line in the interaction layer
     */
    drawPreviewLine(from, to) {
        const layer = this.canvas.getInteractionLayer();
        let line = layer.querySelector('.connection-preview-line');
        if (!line) {
            line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            line.setAttribute('class', 'connection-preview-line connection-line-preview');
            layer.appendChild(line);
        }
        line.setAttribute('x1', from.x);
        line.setAttribute('y1', from.y);
        line.setAttribute('x2', to.x);
        line.setAttribute('y2', to.y);
    }

    /**
     * Update the connection preview line during connector creation
     */
    updateConnectionPreview(mousePoint) {
        const source = this.connectionSource;
        const from = this.hasLifelineAnchor(source)
            ? new Point(source.x + source.width / 2, mousePoint.y)
            : source.getBounds().center;
        this.drawPreviewLine(from, mousePoint);
    }

    /**
     * Remove connection preview line and highlights
     */
    removeConnectionPreview() {
        this.canvas.getInteractionLayer().querySelector('.connection-preview-line')?.remove();
        document.querySelectorAll('.shape--connecting, .shape--connection-source').forEach(el => {
            el.classList.remove('shape--connecting', 'shape--connection-source');
        });
    }

    // ------------------------------------------------------------------
    // Double click: inline text editing
    // ------------------------------------------------------------------

    handleCanvasDoubleClick({ point, target }) {
        if (this.currentTool !== 'select' || !this.textEditor) return;

        // Double-click a bend point to remove it
        const waypointEl = target.closest('.connector__waypoint');
        const connection = this.connectionFromTarget(target);
        if (waypointEl && connection) {
            const before = connection.waypoints.map(p => ({ x: p.x, y: p.y }));
            const after = before.filter((_, i) => i !== parseInt(waypointEl.dataset.waypointIndex, 10));
            this.commandManager.execute(new UpdateWaypointsCommand(connection, before, after, 'Remove bend point'));
            return;
        }

        const shape = this.shapeFromTarget(target);
        if (shape) {
            this.textEditor.startEditing(shape, this.textKeyFor(shape));
            return;
        }
        if (connection) {
            this.textEditor.startEditing(connection, 'label');
        }
    }

    /**
     * Which text property a double-click edits
     */
    textKeyFor(shape) {
        if (shape.type === 'fragment') return 'guard';
        return 'name';
    }

    // ------------------------------------------------------------------
    // Moving shapes
    // ------------------------------------------------------------------

    startDrag(point, anchorShape) {
        const shapes = this.selectionManager.getSelectedShapes();
        if (shapes.length === 0) return;

        this.isDragging = true;
        this.state = 'dragging';
        this.dragStartPoint = new Point(point.x, point.y);
        this.dragAnchor = anchorShape;
        this.dragStartPositions = shapes.map(shape => ({ shape, x: shape.x, y: shape.y }));
        this.canvas.setCursor('move');
    }

    doDrag(point) {
        if (!this.dragStartPoint) return;

        // Snap the grabbed shape to the grid; move the rest of the selection with it
        const anchorStart = this.dragStartPositions.find(p => p.shape === this.dragAnchor) || this.dragStartPositions[0];
        const rawDx = point.x - this.dragStartPoint.x;
        const rawDy = point.y - this.dragStartPoint.y;
        const dx = snapToGrid(anchorStart.x + rawDx, GRID) - anchorStart.x;
        const dy = snapToGrid(anchorStart.y + rawDy, GRID) - anchorStart.y;

        this.dragStartPositions.forEach(({ shape, x, y }) => {
            shape.x = x + dx;
            shape.y = y + dy;
            shape.updateElement();
            // Connections and resize handles follow
            this.eventBus.emit(Events.SHAPE_UPDATED, { shape, property: 'position', dragging: true });
        });
    }

    endDrag() {
        if (this.dragStartPositions && this.dragStartPositions.length > 0) {
            const first = this.dragStartPositions[0];
            const totalDx = first.shape.x - first.x;
            const totalDy = first.shape.y - first.y;

            if (totalDx !== 0 || totalDy !== 0) {
                const shapes = this.dragStartPositions.map(p => p.shape);
                // Already moved visually - just add to history
                this.commandManager.addToHistory(new MoveShapesCommand(shapes, totalDx, totalDy));
                shapes.forEach(shape => this.eventBus.emit(Events.SHAPE_UPDATED, { shape, property: 'position' }));
            }
        }

        this.isDragging = false;
        this.state = 'idle';
        this.dragStartPoint = null;
        this.dragStartPositions = null;
        this.dragAnchor = null;

        if (this.currentTool === 'select') {
            this.canvas.setCursor('select');
        }
    }

    // ------------------------------------------------------------------
    // Keyboard
    // ------------------------------------------------------------------

    handleKeyDown(e) {
        // Never hijack keys while the user is typing in a field
        if (SVGCanvas.isTypingTarget(e.target) || this.textEditor?.isEditing()) return;

        const mod = e.ctrlKey || e.metaKey;
        const key = e.key.toLowerCase();

        if (mod) {
            const actions = {
                z: e.shiftKey ? 'redo' : 'undo',
                y: 'redo',
                a: 'selectAll',
                c: 'copy',
                x: 'cut',
                v: 'paste',
                d: 'duplicate',
                s: 'save',
                o: 'open',
                e: 'export'
            };
            const action = actions[key];
            if (action) {
                e.preventDefault();
                this.eventBus.emit(Events.APP_ACTION, { action });
            }
            return;
        }

        if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            this.handleAction({ action: 'delete' });
            return;
        }

        if (e.key === 'Escape') {
            this.resetState();
            this.selectionManager.clearSelection();
            if (this.currentTool !== 'select') this.requestTool('select');
            return;
        }

        if (e.key === 'Enter' || e.key === 'F2') {
            const primary = this.selectionManager.getPrimarySelection();
            if (primary && this.textEditor) {
                e.preventDefault();
                this.textEditor.startEditing(primary, primary instanceof Connection ? 'label' : this.textKeyFor(primary));
            }
            return;
        }

        // Arrow keys nudge the selection (Shift = one grid step)
        const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        if (arrows[e.key]) {
            const shapes = this.selectionManager.getSelectedShapes();
            if (shapes.length > 0) {
                e.preventDefault();
                const step = e.shiftKey ? GRID : 1;
                const [ux, uy] = arrows[e.key];
                this.commandManager.execute(new MoveShapesCommand(shapes, ux * step, uy * step));
            }
            return;
        }

        if (e.altKey || e.key.length !== 1) return;

        // Tool shortcuts
        if (key === 'v') return this.requestTool('select');
        if (key === 'h') return this.requestTool('pan');

        const plugin = this.pluginRegistry.getActive();
        if (!plugin) return;
        const tool = [...plugin.getShapeTools(), ...plugin.getConnectorTools()]
            .find(t => t.shortcut && t.shortcut.toLowerCase() === key);
        if (tool) this.requestTool(tool.id);
    }

    // ------------------------------------------------------------------
    // Editing actions (shortcuts, context menu, properties panel)
    // ------------------------------------------------------------------

    handleAction({ action }) {
        const shapes = this.selectionManager.getSelectedShapes();
        const connections = this.selectionManager.getSelectedConnections();

        switch (action) {
            case 'undo':
                this.commandManager.undo();
                break;
            case 'redo':
                this.commandManager.redo();
                break;
            case 'delete':
                this.deleteElements(shapes, connections);
                break;
            case 'selectAll':
                this.selectionManager.select(this.diagram.getShapes(), this.diagram.getConnections());
                break;
            case 'copy':
                this.copySelection();
                break;
            case 'cut':
                if (this.copySelection()) this.deleteElements(shapes, connections);
                break;
            case 'paste':
                this.paste();
                break;
            case 'duplicate':
                if (this.copySelection(false)) this.paste();
                break;
            case 'bringToFront':
                this.reorder(shapes, 'front');
                break;
            case 'sendToBack':
                this.reorder(shapes, 'back');
                break;
            case 'editText': {
                const primary = this.selectionManager.getPrimarySelection();
                if (primary) this.textEditor?.startEditing(primary, primary instanceof Connection ? 'label' : this.textKeyFor(primary));
                break;
            }
            case 'alignLeft':
            case 'alignCenter':
            case 'alignRight':
            case 'alignTop':
            case 'alignMiddle':
            case 'alignBottom':
                this.align(shapes, action);
                break;
            case 'distributeHorizontal':
            case 'distributeVertical':
                this.distribute(shapes, action === 'distributeHorizontal' ? 'x' : 'y');
                break;
            default:
        }
    }

    /**
     * Copy the selection (plus connections between selected shapes) to the clipboard
     * @param {boolean} announce - show a notification
     * @returns {boolean} whether anything was copied
     */
    copySelection(announce = true) {
        const shapes = this.selectionManager.getSelectedShapes();
        if (shapes.length === 0) return false;
        const ids = new Set(shapes.map(s => s.id));
        const connections = this.diagram.getConnections()
            .filter(c => ids.has(c.source.shapeId) && ids.has(c.target.shapeId));

        // Keep z-order when pasting
        const ordered = this.diagram.getShapes().filter(s => ids.has(s.id));
        this.clipboard = {
            diagramType: this.diagram.type,
            shapes: ordered.map(s => s.toJSON()),
            connections: connections.map(c => c.toJSON())
        };
        this.pasteCount = 0;
        if (announce) this.notify(`Copied ${shapes.length} element${shapes.length > 1 ? 's' : ''}`);
        return true;
    }

    paste() {
        if (!this.clipboard) return;
        if (this.clipboard.diagramType !== this.diagram.type) {
            this.notify('Elements can only be pasted into the same diagram type', 'warning');
            return;
        }

        this.pasteCount += 1;
        const offset = GRID * this.pasteCount;
        const idMap = new Map();
        const newShapes = this.clipboard.shapes.map(data => {
            const id = generateId('shape');
            idMap.set(data.id, id);
            return ShapeFactory.fromJSON(data, { id, x: data.x + offset, y: data.y + offset });
        });
        const newConnections = this.clipboard.connections.map(data => Connection.fromJSON(data, {
            id: generateId('conn'),
            sourceId: idMap.get(data.source.shapeId),
            targetId: idMap.get(data.target.shapeId),
            waypoints: (data.waypoints || []).map(p => ({ x: p.x + offset, y: p.y + offset }))
        }));

        const commands = [
            ...newShapes.map(s => new AddShapeCommand(this.diagram, s)),
            ...newConnections.map(c => new AddConnectionCommand(this.diagram, c))
        ];
        this.commandManager.execute(new CompositeCommand(commands, `Paste ${newShapes.length} elements`));
        this.selectionManager.select(newShapes, newConnections);
    }

    reorder(shapes, where) {
        if (shapes.length === 0) return;
        const ordered = this.diagram.getShapes().filter(s => shapes.includes(s));
        const last = this.diagram.shapes.size - 1;
        const commands = (where === 'front' ? ordered : [...ordered].reverse())
            .map(s => new ReorderShapeCommand(this.diagram, s, where === 'front' ? last : 0));
        this.commandManager.execute(new CompositeCommand(commands, where === 'front' ? 'Bring to front' : 'Send to back'));
    }

    align(shapes, mode) {
        if (shapes.length < 2) return;
        const left = Math.min(...shapes.map(s => s.x));
        const right = Math.max(...shapes.map(s => s.x + s.width));
        const top = Math.min(...shapes.map(s => s.y));
        const bottom = Math.max(...shapes.map(s => s.y + s.height));

        const target = (s) => {
            switch (mode) {
                case 'alignLeft': return { x: left, y: s.y };
                case 'alignCenter': return { x: Math.round((left + right) / 2 - s.width / 2), y: s.y };
                case 'alignRight': return { x: right - s.width, y: s.y };
                case 'alignTop': return { x: s.x, y: top };
                case 'alignMiddle': return { x: s.x, y: Math.round((top + bottom) / 2 - s.height / 2) };
                case 'alignBottom': return { x: s.x, y: bottom - s.height };
                default: return { x: s.x, y: s.y };
            }
        };
        const entries = shapes.map(s => ({ shape: s, from: { x: s.x, y: s.y }, to: target(s) }));
        this.commandManager.execute(new SetPositionsCommand(entries, 'Align'));
    }

    distribute(shapes, axis) {
        if (shapes.length < 3) return;
        const size = axis === 'x' ? 'width' : 'height';
        const sorted = [...shapes].sort((a, b) => a[axis] - b[axis]);
        const start = sorted[0][axis];
        const end = sorted[sorted.length - 1][axis] + sorted[sorted.length - 1][size];
        const totalSize = sorted.reduce((sum, s) => sum + s[size], 0);
        const gap = (end - start - totalSize) / (sorted.length - 1);

        let cursor = start;
        const entries = sorted.map(s => {
            const to = { x: s.x, y: s.y };
            to[axis] = Math.round(cursor);
            cursor += s[size] + gap;
            return { shape: s, from: { x: s.x, y: s.y }, to };
        });
        this.commandManager.execute(new SetPositionsCommand(entries, 'Distribute'));
    }

    // ------------------------------------------------------------------
    // Context menu
    // ------------------------------------------------------------------

    handleContextMenu({ target, clientX, clientY }) {
        if (this.state !== 'idle') this.resetState();

        const shape = this.shapeFromTarget(target);
        const connection = shape ? null : this.connectionFromTarget(target);
        if (shape && !this.selectionManager.isSelected(shape)) this.selectionManager.selectShape(shape);
        if (connection) this.selectionManager.selectConnection(connection);
        if (!shape && !connection) this.selectionManager.clearSelection();

        const shapes = this.selectionManager.getSelectedShapes();
        const hasSelection = this.selectionManager.hasSelection();
        const isMac = navigator.platform.toUpperCase().includes('MAC');
        const k = (c) => (isMac ? `⌘${c}` : `Ctrl+${c}`);

        const items = hasSelection ? [
            { action: 'editText', label: 'Edit text', shortcut: 'Enter' },
            { separator: true },
            { action: 'cut', label: 'Cut', shortcut: k('X'), disabled: shapes.length === 0 },
            { action: 'copy', label: 'Copy', shortcut: k('C'), disabled: shapes.length === 0 },
            { action: 'paste', label: 'Paste', shortcut: k('V'), disabled: !this.clipboard },
            { action: 'duplicate', label: 'Duplicate', shortcut: k('D'), disabled: shapes.length === 0 },
            { separator: true },
            { action: 'bringToFront', label: 'Bring to front', disabled: shapes.length === 0 },
            { action: 'sendToBack', label: 'Send to back', disabled: shapes.length === 0 },
            { separator: true },
            { action: 'delete', label: 'Delete', shortcut: 'Del', danger: true }
        ] : [
            { action: 'paste', label: 'Paste', shortcut: k('V'), disabled: !this.clipboard },
            { action: 'selectAll', label: 'Select all', shortcut: k('A') },
            { separator: true },
            { action: 'fit', label: 'Fit diagram to screen' }
        ];

        this.eventBus.emit('ui:showContextMenu', { items, x: clientX, y: clientY });
    }

    // ------------------------------------------------------------------
    // Rendering of added shapes
    // ------------------------------------------------------------------

    handleShapeAdded({ shape, diagram }) {
        if (diagram && diagram !== this.diagram) return;
        shape.mount(this.canvas.getShapeLayer());
        // Respect z-order (shape may have been inserted below others)
        const above = this.diagram.getShapeAbove(shape.id);
        if (above?.element) {
            shape.element.parentNode.insertBefore(shape.element, above.element);
        }
    }

    resetState() {
        if (this.state === 'marquee') {
            this.canvas.getInteractionLayer().querySelector('.marquee')?.remove();
        }
        if (this.state === 'dragging-endpoint') {
            this.removeConnectionPreview();
        }
        this.state = 'idle';
        this.isDragging = false;
        this.isResizing = false;
        this.dragStartPoint = null;
        this.marqueeStart = null;
        this.draggingConnection = null;
        this.resetConnectionState();
    }

    resetConnectionState() {
        this.connectionSource = null;
        this.connectionPressPoint = null;
        if (this.state === 'connecting') this.state = 'idle';

        this.removeConnectionPreview();

        const preview = document.getElementById('connection-preview');
        if (preview) preview.style.display = 'none';
    }
}
