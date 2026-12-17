/**
 * SVGCanvas - Canvas component for rendering and interaction
 */

import { EventBus, Events } from '../core/EventBus.js';
import { Point, clamp } from '../utils/geometry.js';

export class SVGCanvas {
    constructor(containerSelector, svgSelector) {
        this.container = document.querySelector(containerSelector);
        this.svg = document.querySelector(svgSelector);

        if (!this.container || !this.svg) {
            throw new Error('Canvas container or SVG not found');
        }

        // Layers
        this.gridLayer = this.svg.querySelector('#grid-layer');
        this.connectionLayer = this.svg.querySelector('#connection-layer');
        this.shapeLayer = this.svg.querySelector('#shape-layer');
        this.interactionLayer = this.svg.querySelector('#interaction-layer');

        // Viewport state
        this.viewBox = { x: 0, y: 0, width: 2000, height: 2000 };
        this.zoom = 1;
        this.minZoom = 0.1;
        this.maxZoom = 3;

        // Interaction state
        this.isPanning = false;
        this.panStart = null;
        this.lastMousePosition = new Point(0, 0);
        this.currentTool = 'select';
        this.spaceHeld = false;
        this.cursor = 'select';

        this.eventBus = EventBus.getInstance();

        this.init();
    }

    init() {
        this.updateViewBox();
        this.setupEventListeners();
        this.updateZoomDisplay();
    }

    setupEventListeners() {
        // Mouse down/dblclick/wheel on the SVG; move/up on the window so drags
        // keep working when the pointer leaves the canvas
        this.svg.addEventListener('mousedown', this.handleMouseDown.bind(this));
        window.addEventListener('mousemove', this.handleMouseMove.bind(this));
        window.addEventListener('mouseup', this.handleMouseUp.bind(this));
        this.svg.addEventListener('wheel', this.handleWheel.bind(this), { passive: false });
        this.svg.addEventListener('dblclick', this.handleDoubleClick.bind(this));

        // Context menu
        this.svg.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            this.eventBus.emit(Events.CONTEXT_MENU, {
                point: this.screenToSVG(e.clientX, e.clientY),
                target: e.target,
                clientX: e.clientX,
                clientY: e.clientY
            });
        });

        // Track the active tool (the Pan tool pans with the left button)
        this.eventBus.on(Events.TOOL_SELECTED, ({ toolId }) => {
            this.currentTool = toolId;
        });

        // Hold Space to pan temporarily
        window.addEventListener('keydown', (e) => {
            if (e.code === 'Space' && !e.repeat && !SVGCanvas.isTypingTarget(e.target)) {
                this.spaceHeld = true;
                this.svg.classList.add('cursor-pan');
                e.preventDefault();
            }
        });
        window.addEventListener('keyup', (e) => {
            if (e.code === 'Space') {
                this.spaceHeld = false;
                this.svg.classList.remove('cursor-pan');
                this.setCursor(this.cursor);
            }
        });

        // Zoom buttons
        document.getElementById('zoom-in')?.addEventListener('click', () => this.zoomBy(0.1));
        document.getElementById('zoom-out')?.addEventListener('click', () => this.zoomBy(-0.1));
        document.getElementById('zoom-fit')?.addEventListener('click', () => this.fitToContent());

        // Window resize
        window.addEventListener('resize', this.handleResize.bind(this));
    }

    /**
     * Convert screen coordinates to SVG coordinates
     * @param {number} screenX - Screen X
     * @param {number} screenY - Screen Y
     * @returns {Point} SVG coordinates
     */
    screenToSVG(screenX, screenY) {
        const rect = this.svg.getBoundingClientRect();
        const x = (screenX - rect.left) / this.zoom + this.viewBox.x;
        const y = (screenY - rect.top) / this.zoom + this.viewBox.y;
        return new Point(x, y);
    }

    /**
     * Convert SVG coordinates to screen coordinates
     * @param {number} svgX - SVG X
     * @param {number} svgY - SVG Y
     * @returns {Point} Screen coordinates
     */
    svgToScreen(svgX, svgY) {
        const rect = this.svg.getBoundingClientRect();
        const x = (svgX - this.viewBox.x) * this.zoom + rect.left;
        const y = (svgY - this.viewBox.y) * this.zoom + rect.top;
        return new Point(x, y);
    }

    handleMouseDown(e) {
        const point = this.screenToSVG(e.clientX, e.clientY);

        // Middle button, Alt+drag, Space+drag or the Pan tool pan the view
        if (e.button === 1 || (e.button === 0 && (e.altKey || this.spaceHeld || this.currentTool === 'pan'))) {
            e.preventDefault();
            this.startPan(e);
            return;
        }

        // Left click
        if (e.button === 0) {
            this.eventBus.emit(Events.CANVAS_CLICKED, {
                point,
                target: e.target,
                shiftKey: e.shiftKey,
                ctrlKey: e.ctrlKey,
                originalEvent: e
            });
        }
    }

    handleMouseMove(e) {
        const point = this.screenToSVG(e.clientX, e.clientY);
        this.lastMousePosition = point;

        // Update status bar position
        if (this.svg.contains(e.target)) {
            this.updatePositionDisplay(point);
        }

        if (this.isPanning) {
            this.doPan(e);
            return;
        }

        this.eventBus.emit(Events.CANVAS_MOUSE_MOVE, {
            point,
            target: e.target,
            originalEvent: e
        });
    }

    handleMouseUp(e) {
        if (this.isPanning) {
            this.endPan();
        }
    }

    /**
     * Whether a keyboard event target is a text field (shortcuts must not fire)
     * @param {EventTarget} target
     * @returns {boolean}
     */
    static isTypingTarget(target) {
        if (!target || !(target instanceof Element)) return false;
        return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
    }

    handleDoubleClick(e) {
        const point = this.screenToSVG(e.clientX, e.clientY);
        this.eventBus.emit('canvas:dblclick', {
            point,
            target: e.target,
            originalEvent: e
        });
    }

    handleWheel(e) {
        e.preventDefault();

        // Proportional zoom feels the same at every zoom level
        const factor = Math.exp(-e.deltaY * 0.0015);
        const point = this.screenToSVG(e.clientX, e.clientY);

        this.zoomAtPoint(this.zoom * factor - this.zoom, point);
    }

    handleResize() {
        this.updateViewBox();
    }

    // Panning
    startPan(e) {
        this.isPanning = true;
        this.panStart = { x: e.clientX, y: e.clientY };
        this.svg.classList.add('cursor-panning');
    }

    doPan(e) {
        if (!this.panStart) return;

        const dx = (e.clientX - this.panStart.x) / this.zoom;
        const dy = (e.clientY - this.panStart.y) / this.zoom;

        this.viewBox.x -= dx;
        this.viewBox.y -= dy;

        this.panStart = { x: e.clientX, y: e.clientY };
        this.updateViewBox();

        this.eventBus.emit(Events.CANVAS_PANNED, { x: this.viewBox.x, y: this.viewBox.y });
    }

    endPan() {
        this.isPanning = false;
        this.panStart = null;
        this.svg.classList.remove('cursor-panning');
        this.eventBus.emit(Events.CANVAS_PANNED, { x: this.viewBox.x, y: this.viewBox.y, done: true });
    }

    // Zooming
    zoomBy(delta) {
        const center = new Point(
            this.viewBox.x + this.viewBox.width / 2,
            this.viewBox.y + this.viewBox.height / 2
        );
        this.zoomAtPoint(delta, center);
    }

    zoomAtPoint(delta, point) {
        const oldZoom = this.zoom;
        this.zoom = clamp(this.zoom + delta, this.minZoom, this.maxZoom);

        if (this.zoom === oldZoom) return;

        // Adjust viewbox to zoom towards point
        const scale = oldZoom / this.zoom;
        this.viewBox.x = point.x - (point.x - this.viewBox.x) * scale;
        this.viewBox.y = point.y - (point.y - this.viewBox.y) * scale;

        this.updateViewBox();
        this.updateZoomDisplay();

        this.eventBus.emit(Events.CANVAS_ZOOMED, { zoom: this.zoom });
    }

    setZoom(zoom) {
        this.zoom = clamp(zoom, this.minZoom, this.maxZoom);
        this.updateViewBox();
        this.updateZoomDisplay();
    }

    /**
     * Bounding box of everything drawn in the connection and shape layers
     * @returns {{x:number,y:number,width:number,height:number}|null}
     */
    getContentBBox() {
        const boxes = [this.shapeLayer, this.connectionLayer]
            .filter(layer => layer.childNodes.length > 0)
            .map(layer => layer.getBBox())
            .filter(b => b.width > 0 || b.height > 0);
        if (boxes.length === 0) return null;
        const x = Math.min(...boxes.map(b => b.x));
        const y = Math.min(...boxes.map(b => b.y));
        const right = Math.max(...boxes.map(b => b.x + b.width));
        const bottom = Math.max(...boxes.map(b => b.y + b.height));
        return { x, y, width: right - x, height: bottom - y };
    }

    /**
     * Zoom and pan so the whole diagram is visible (never zooms past 100%)
     */
    fitToContent() {
        const bbox = this.getContentBBox();
        const rect = this.container.getBoundingClientRect();
        if (!bbox || rect.width === 0 || rect.height === 0) {
            this.setViewport({ x: 0, y: 0, zoom: 1 });
            return;
        }
        const padding = 40;
        const zoom = clamp(
            Math.min(rect.width / (bbox.width + padding * 2), rect.height / (bbox.height + padding * 2)),
            this.minZoom,
            1
        );
        this.zoom = zoom;
        this.viewBox.x = bbox.x + bbox.width / 2 - rect.width / zoom / 2;
        this.viewBox.y = bbox.y + bbox.height / 2 - rect.height / zoom / 2;
        this.updateViewBox();
        this.updateZoomDisplay();
        this.eventBus.emit(Events.CANVAS_ZOOMED, { zoom: this.zoom });
    }

    /**
     * Current view position and zoom
     * @returns {{x:number,y:number,zoom:number}}
     */
    getViewport() {
        return { x: this.viewBox.x, y: this.viewBox.y, zoom: this.zoom };
    }

    /**
     * Restore a view position and zoom
     * @param {{x:number,y:number,zoom:number}} viewport
     */
    setViewport({ x = 0, y = 0, zoom = 1 } = {}) {
        this.viewBox.x = x;
        this.viewBox.y = y;
        this.zoom = clamp(zoom, this.minZoom, this.maxZoom);
        this.updateViewBox();
        this.updateZoomDisplay();
    }

    updateViewBox() {
        const rect = this.container.getBoundingClientRect();
        this.viewBox.width = rect.width / this.zoom;
        this.viewBox.height = rect.height / this.zoom;

        this.svg.setAttribute('viewBox',
            `${this.viewBox.x} ${this.viewBox.y} ${this.viewBox.width} ${this.viewBox.height}`
        );
    }

    updateZoomDisplay() {
        const zoomLevel = document.getElementById('zoom-level');
        if (zoomLevel) {
            zoomLevel.textContent = `${Math.round(this.zoom * 100)}%`;
        }
    }

    updatePositionDisplay(point) {
        const positionDisplay = document.getElementById('status-position');
        if (positionDisplay) {
            positionDisplay.textContent = `X: ${Math.round(point.x)}, Y: ${Math.round(point.y)}`;
        }
    }

    /**
     * Set cursor style
     * @param {string} cursor - Cursor type
     */
    setCursor(cursor) {
        // SVGElement.className is read-only, so swap the cursor-* classes instead
        this.cursor = cursor;
        Array.from(this.svg.classList)
            .filter(c => c.startsWith('cursor-'))
            .forEach(c => this.svg.classList.remove(c));
        if (cursor) {
            this.svg.classList.add(`cursor-${cursor}`);
        }
        if (this.spaceHeld) this.svg.classList.add('cursor-pan');
    }

    /**
     * Get the shape layer for rendering shapes
     * @returns {SVGElement}
     */
    getShapeLayer() {
        return this.shapeLayer;
    }

    /**
     * Get the connection layer for rendering connections
     * @returns {SVGElement}
     */
    getConnectionLayer() {
        return this.connectionLayer;
    }

    /**
     * Get the interaction layer for temporary elements
     * @returns {SVGElement}
     */
    getInteractionLayer() {
        return this.interactionLayer;
    }

    /**
     * Clear a layer
     * @param {SVGElement} layer - Layer to clear
     */
    clearLayer(layer) {
        while (layer.firstChild) {
            layer.removeChild(layer.firstChild);
        }
    }

    /**
     * Clear all content
     */
    clearAll() {
        this.clearLayer(this.shapeLayer);
        this.clearLayer(this.connectionLayer);
        this.clearLayer(this.interactionLayer);
    }
}
