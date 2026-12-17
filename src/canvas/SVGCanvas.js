/**
 * SVGCanvas - the view: layers, pan and zoom, and pointer input.
 *
 * Mouse, pen and touch all arrive as pointer events and leave as CANVAS_*
 * events in canvas coordinates. Moves are delivered at most once per frame.
 * Two fingers always pan and zoom.
 */

import { EventBus, Events } from '../core/EventBus.js';
import { Point, clamp } from '../utils/geometry.js';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;

export const isMac = /mac|iphone|ipad/i.test(navigator.platform);

/** Whether the user is typing, so single-key shortcuts must not fire */
export function isTyping(target) {
    return target instanceof Element && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

export class SVGCanvas {
    constructor(svg) {
        this.svg = svg;
        this.containerLayer = svg.querySelector('#container-layer');
        this.connectionLayer = svg.querySelector('#connection-layer');
        this.shapeLayer = svg.querySelector('#shape-layer');
        this.interactionLayer = svg.querySelector('#interaction-layer');
        this.grid = svg.querySelector('#grid');

        this.view = { x: 0, y: 0, zoom: 1 };
        this.rect = svg.getBoundingClientRect();
        this.eventBus = EventBus.getInstance();

        this.tool = 'select';
        this.spaceHeld = false;
        this.pointers = new Map(); // pointerId -> last client position
        this.mode = null; // 'press' | 'pan' | 'pinch'
        this.pendingMove = null;
        this.frame = 0;

        this.#listen();
        this.#applyView();
    }

    // ------------------------------------------------------------ input

    #listen() {
        this.svg.addEventListener('pointerdown', e => this.#down(e));
        // Another finger anywhere else (a panel, the toolbox) also interrupts a drag
        window.addEventListener('pointerdown', e => {
            if (!this.svg.contains(e.target) && this.pointers.size && !this.pointers.has(e.pointerId)) this.#abortPress();
        }, true);
        window.addEventListener('pointermove', e => this.#move(e));
        window.addEventListener('pointerup', e => this.#up(e));
        window.addEventListener('pointercancel', e => this.#cancel(e));
        this.svg.addEventListener('wheel', e => this.#wheel(e), { passive: false });
        this.svg.addEventListener('dblclick', e => this.#emit(Events.CANVAS_DOUBLE_CLICKED, e));
        this.svg.addEventListener('contextmenu', e => {
            e.preventDefault();
            this.#abortPress();
            this.#emit(Events.CANVAS_CONTEXT_MENU, e);
        });

        new ResizeObserver(() => {
            this.rect = this.svg.getBoundingClientRect();
            this.#applyView();
        }).observe(this.svg);

        this.eventBus.on(Events.TOOL_SELECTED, ({ toolId }) => { this.tool = toolId; });

        window.addEventListener('keydown', e => {
            if (e.code !== 'Space' || isTyping(e.target) || e.target.closest?.('button, dialog')) return;
            e.preventDefault();
            this.#setSpace(true);
        });
        window.addEventListener('keyup', e => { if (e.code === 'Space') this.#setSpace(false); });
        window.addEventListener('blur', () => this.#setSpace(false));
    }

    #setSpace(held) {
        this.spaceHeld = held;
        this.svg.classList.toggle('is-pannable', held);
    }

    #emit(type, e, extra = {}) {
        this.eventBus.emit(type, {
            point: this.toCanvas(e.clientX, e.clientY),
            target: document.elementFromPoint(e.clientX, e.clientY) || this.svg,
            clientX: e.clientX,
            clientY: e.clientY,
            ...extra
        });
    }

    #down(e) {
        this.rect = this.svg.getBoundingClientRect();
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.pointers.size === 2) {
            this.#abortPress();
            this.mode = 'pinch';
            return;
        }
        if (this.pointers.size > 2) return;

        if (e.button === 1 || (e.button === 0 && (e.altKey || this.spaceHeld || this.tool === 'pan'))) {
            e.preventDefault();
            this.beginPan();
            return;
        }
        if (e.button !== 0 || (isMac && e.ctrlKey)) return; // right click opens the menu

        this.mode = 'press';
        this.#emit(Events.CANVAS_PRESSED, e, {
            additive: e.shiftKey || e.ctrlKey || e.metaKey,
            touch: e.pointerType === 'touch'
        });
    }

    #move(e) {
        const last = this.pointers.get(e.pointerId);
        if (last && this.mode === 'pan') {
            this.#panBy(e.clientX - last.x, e.clientY - last.y);
        } else if (last && this.mode === 'pinch') {
            this.#pinch(e, last);
        } else {
            this.pendingMove = { clientX: e.clientX, clientY: e.clientY };
            this.frame ||= requestAnimationFrame(() => this.#flushMove());
        }
        if (last) {
            last.x = e.clientX;
            last.y = e.clientY;
        }
    }

    #flushMove() {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        if (!this.pendingMove) return;
        const e = this.pendingMove;
        this.pendingMove = null;
        this.#emit(Events.CANVAS_MOVED, e);
    }

    #up(e) {
        if (!this.pointers.delete(e.pointerId)) return;
        if (this.mode === 'press') {
            this.#flushMove();
            this.#emit(Events.CANVAS_RELEASED, e);
        }
        this.#endMode();
    }

    #cancel(e) {
        if (!this.pointers.delete(e.pointerId)) return;
        this.#abortPress();
        this.#endMode();
    }

    /** After a pinch, the finger still down must not start anything */
    #endMode() {
        this.svg.classList.remove('is-panning');
        this.mode = this.pointers.size ? 'pinch' : null;
    }

    #abortPress() {
        if (this.mode !== 'press') return;
        this.mode = null;
        this.pendingMove = null;
        this.eventBus.emit(Events.CANVAS_CANCELLED, {});
    }

    // ------------------------------------------------------------ view

    /** Pan with the pointer that is currently down */
    beginPan() {
        this.mode = 'pan';
        this.svg.classList.add('is-panning');
    }

    #panBy(dx, dy) {
        this.setViewport({ x: this.view.x - dx / this.view.zoom, y: this.view.y - dy / this.view.zoom });
    }

    #pinch(e, last) {
        if (this.pointers.size !== 2) return;
        const other = Array.from(this.pointers.entries()).find(([id]) => id !== e.pointerId)[1];
        const before = Math.hypot(last.x - other.x, last.y - other.y) || 1;
        const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        this.#panBy((e.clientX - last.x) / 2, (e.clientY - last.y) / 2);
        this.zoomAt(this.view.zoom * (after / before), (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
    }

    #wheel(e) {
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 16 : 1;
        if (e.ctrlKey || e.metaKey) {
            // Trackpad pinches arrive as small ctrl+wheel steps
            const step = clamp(e.deltaY * unit, -60, 60);
            this.zoomAt(this.view.zoom * Math.exp(-step * 0.008), e.clientX, e.clientY);
        } else if (e.shiftKey && !e.deltaX) {
            this.#panBy(-e.deltaY * unit, 0);
        } else {
            this.#panBy(-e.deltaX * unit, -e.deltaY * unit);
        }
    }

    /** Zoom keeping the canvas point under (clientX, clientY) in place */
    zoomAt(zoom, clientX = this.rect.left + this.rect.width / 2, clientY = this.rect.top + this.rect.height / 2) {
        const next = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
        const p = this.toCanvas(clientX, clientY);
        this.setViewport({
            zoom: next,
            x: p.x - (clientX - this.rect.left) / next,
            y: p.y - (clientY - this.rect.top) / next
        });
    }

    /** Show the given box, never larger than 100% */
    fit(box) {
        if (!box || !this.rect.width) {
            this.setViewport({ x: 0, y: 0, zoom: 1 });
            return;
        }
        const pad = Math.min(48, this.rect.width * 0.06);
        const zoom = clamp(Math.min(
            this.rect.width / (box.width + pad * 2),
            this.rect.height / (box.height + pad * 2)
        ), MIN_ZOOM, 1);
        this.setViewport({
            zoom,
            x: box.x + box.width / 2 - this.rect.width / zoom / 2,
            y: box.y + box.height / 2 - this.rect.height / zoom / 2
        });
    }

    getViewport() { return { ...this.view }; }

    setViewport(view) {
        Object.assign(this.view, view);
        this.view.zoom = clamp(this.view.zoom, MIN_ZOOM, MAX_ZOOM);
        this.#applyView();
        this.eventBus.emit(Events.CANVAS_VIEW_CHANGED, this.getViewport());
    }

    #applyView() {
        const { x, y, zoom } = this.view;
        const width = Math.max(1, this.rect.width / zoom);
        const height = Math.max(1, this.rect.height / zoom);
        this.svg.setAttribute('viewBox', `${x} ${y} ${width} ${height}`);
        // The grid only ever covers what is visible, and is hidden when too dense
        this.grid.style.display = zoom < 0.45 ? 'none' : '';
        for (const [k, v] of Object.entries({ x, y, width, height })) this.grid.setAttribute(k, v);
    }

    toCanvas(clientX, clientY) {
        return new Point((clientX - this.rect.left) / this.view.zoom + this.view.x, (clientY - this.rect.top) / this.view.zoom + this.view.y);
    }

    toClient(x, y) {
        return new Point((x - this.view.x) * this.view.zoom + this.rect.left, (y - this.view.y) * this.view.zoom + this.rect.top);
    }

    // ------------------------------------------------------------ layers

    /** Containers sit behind connectors; other shapes in front */
    layerFor(shape) { return shape.isContainer ? this.containerLayer : this.shapeLayer; }

    setCursor(cursor) { this.svg.style.cursor = cursor || ''; }

    clear() {
        [this.containerLayer, this.connectionLayer, this.shapeLayer, this.interactionLayer].forEach(l => l.replaceChildren());
    }
}
