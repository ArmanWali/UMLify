/**
 * Shape - Base class for all diagram shapes.
 *
 * A subclass describes itself with static fields and one draw(pen, w, h)
 * method that paints its contents in local coordinates. The base class owns
 * everything else: position, size, redrawing, selection, serialization and
 * where connectors meet the outline.
 *
 * Static fields: type, label, shortcut, width, height, minWidth, minHeight,
 * properties (defaults), editors (extra property editors), outline
 * ('rect' | 'ellipse' | 'diamond'), container (drawn behind connectors and
 * moves the shapes inside it).
 */

import { Rectangle, Point, generateId } from '../utils/geometry.js';
import { EventBus, Events } from '../core/EventBus.js';
import { DEFAULT_FILL, DEFAULT_STROKE, Pen, svgEl, textWidth, wrapText, LINE_HEIGHT } from './draw.js';

const round = (n) => Math.round(n * 100) / 100;

export class Shape {
    static type = 'rectangle';
    static label = 'Rectangle';
    static width = 120;
    static height = 60;
    static minWidth = 20;
    static minHeight = 20;
    static properties = { name: '' };
    static editors = [{ key: 'name', label: 'Name', type: 'text' }];
    static outline = 'rect';
    static container = false;

    #min = null;
    #baseWidth = 0;
    #baseHeight = 0;

    constructor(options = {}) {
        const def = this.constructor;
        this.id = options.id || generateId('shape');
        this.type = def.type;
        this.diagramType = options.diagramType || 'generic';
        this.x = options.x ?? 0;
        this.y = options.y ?? 0;

        // Size chosen by the user; content may need more (see getMinSize)
        this.baseWidth = options.width ?? def.width;
        this.baseHeight = options.height ?? def.height;

        this.properties = { ...structuredClone(def.properties), ...structuredClone(options.properties || {}) };
        this.style = { fill: DEFAULT_FILL, stroke: DEFAULT_STROKE, strokeWidth: 1.5, ...options.style };

        this.selected = false;
        this.element = null;
        this.drawnSize = '';
        this.eventBus = EventBus.getInstance();
    }

    // ------------------------------------------------------------ geometry

    // Text can wrap differently at a new size, so the minimum is measured again
    get baseWidth() { return this.#baseWidth; }
    set baseWidth(value) { this.#baseWidth = value; this.#min = null; }
    get baseHeight() { return this.#baseHeight; }
    set baseHeight(value) { this.#baseHeight = value; this.#min = null; }

    get width() { return Math.max(this.baseWidth, this.getMinSize().width); }
    set width(value) { this.baseWidth = value; }
    get height() { return Math.max(this.baseHeight, this.getMinSize().height); }
    set height(value) { this.baseHeight = value; }
    get isContainer() { return this.constructor.container; }

    /** Smallest size that still fits the content (cached until content changes) */
    getMinSize() {
        if (!this.#min) {
            const def = this.constructor;
            const content = this.measureContent();
            this.#min = {
                width: Math.max(def.minWidth, Math.ceil(content.width)),
                height: Math.max(def.minHeight, Math.ceil(content.height))
            };
        }
        return this.#min;
    }

    /** Override when the content dictates a minimum size */
    measureContent() { return { width: 0, height: 0 }; }

    getBounds() { return new Rectangle(this.x, this.y, this.width, this.height); }

    /** Bounds including parts outside the box, such as a lifeline */
    getVisualBounds() { return this.getBounds(); }

    containsPoint(point) { return this.getBounds().contains(point); }

    containsShape(other) {
        const a = this.getBounds();
        const b = other.getBounds();
        return other !== this && b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom;
    }

    /** Whether moving this shape also moves the other one */
    carries(other) { return this.isContainer && this.containsShape(other); }

    /** The part of the shape connectors attach to, in canvas coordinates */
    getOutline() {
        return { kind: this.constructor.outline, box: this.getBounds() };
    }

    /**
     * Where a ray from `from` (inside the outline) in direction (dx, dy) leaves it
     * @returns {Point}
     */
    exitPoint(from, dx, dy) {
        const { kind, box } = this.getOutline();
        const length = Math.hypot(dx, dy) || 1;
        dx /= length;
        dy /= length;
        const rx = box.width / 2 || 1;
        const ry = box.height / 2 || 1;
        const px = from.x - box.centerX;
        const py = from.y - box.centerY;
        let t = Infinity;

        if (kind === 'ellipse') {
            const a = (dx / rx) ** 2 + (dy / ry) ** 2;
            const b = 2 * ((px * dx) / rx ** 2 + (py * dy) / ry ** 2);
            const c = (px / rx) ** 2 + (py / ry) ** 2 - 1;
            const disc = b * b - 4 * a * c;
            t = disc >= 0 ? (-b + Math.sqrt(disc)) / (2 * a) : 0;
        } else if (kind === 'diamond') {
            for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
                const speed = (sx * dx) / rx + (sy * dy) / ry;
                if (speed > 1e-9) t = Math.min(t, (1 - (sx * px) / rx - (sy * py) / ry) / speed);
            }
        } else {
            if (Math.abs(dx) > 1e-9) t = Math.min(t, ((dx > 0 ? rx : -rx) - px) / dx);
            if (Math.abs(dy) > 1e-9) t = Math.min(t, ((dy > 0 ? ry : -ry) - py) / dy);
        }
        if (!Number.isFinite(t) || t < 0) t = 0;
        return new Point(round(from.x + dx * t), round(from.y + dy * t));
    }

    /** Middle of a side of the outline: 'top' | 'right' | 'bottom' | 'left' */
    sidePoint(side) {
        return this.getOutline().box.getConnectionPoint(side);
    }

    // ------------------------------------------------------------ changes

    setPosition(x, y) {
        this.x = x;
        this.y = y;
        this.updateElement();
        this.eventBus.emit(Events.SHAPE_UPDATED, { shape: this, property: 'position' });
    }

    setBounds(x, y, width, height) {
        this.x = x;
        this.y = y;
        this.baseWidth = width;
        this.baseHeight = height;
        this.updateElement();
        this.eventBus.emit(Events.SHAPE_UPDATED, { shape: this, property: 'bounds' });
    }

    /** The user-chosen size and position (what undo must restore) */
    getBaseBounds() {
        return { x: this.x, y: this.y, width: this.baseWidth, height: this.baseHeight };
    }

    setProperty(key, value) {
        this.properties[key] = value;
        this.rerender();
        this.eventBus.emit(Events.SHAPE_UPDATED, { shape: this, property: key, value });
    }

    setStyle(style) {
        Object.assign(this.style, style);
        this.rerender();
        this.eventBus.emit(Events.SHAPE_UPDATED, { shape: this, property: 'style' });
    }

    setField(field, value) {
        this[field] = value;
        this.rerender();
        this.eventBus.emit(Events.SHAPE_UPDATED, { shape: this, property: field, value });
    }

    setSelected(selected) {
        this.selected = selected;
        this.element?.classList.toggle('shape--selected', selected);
    }

    // ------------------------------------------------------------ rendering

    /** Paint the contents. Override in subclasses. */
    draw(pen, w, h) {
        pen.rect(0, 0, w, h, { rx: 6, body: true });
        this.drawTitle(pen, w, h / 2);
    }

    /**
     * «stereotype» and wrapped name, centred on (w / 2, cy)
     */
    drawTitle(pen, w, cy, opts = {}) {
        const { stereotype, name } = this.properties;
        const weight = opts.weight ?? 600;
        const maxWidth = opts.maxWidth ?? w - 16;
        const cx = opts.cx ?? w / 2;
        if (stereotype) {
            const nameHeight = wrapText(name, maxWidth, 13, weight).length * 13 * LINE_HEIGHT;
            pen.text(`«${stereotype}»`, cx, cy - nameHeight / 2, { size: 11, muted: true, on: opts.on, maxWidth });
            cy += 7;
        }
        pen.textBlock(name, cx, cy, maxWidth, { weight, cls: 'shape__text--name', ...opts, maxWidth: null });
    }

    /** Height the title needs at a given width */
    titleHeight(maxWidth, weight = 600) {
        const { stereotype, name } = this.properties;
        return wrapText(name, maxWidth, 13, weight).length * 13 * LINE_HEIGHT + (stereotype ? 14 : 0);
    }

    /** Create the element and add it to a layer */
    render(container) {
        this.element = svgEl('g', { class: `shape shape-${this.type}`, 'data-id': this.id });
        container.appendChild(this.element);
        this.rerender();
        this.element.classList.toggle('shape--selected', this.selected);
        return this.element;
    }

    /** Redraw the contents after a property or style change */
    rerender() {
        this.#min = null;
        this.drawnSize = '';
        this.updateElement();
    }

    /** Match the element to the model. Contents are redrawn only if the size changed. */
    updateElement() {
        if (!this.element) return;
        this.element.setAttribute('transform', `translate(${this.x}, ${this.y})`);
        const w = this.width;
        const h = this.height;
        const size = `${w}x${h}`;
        if (size === this.drawnSize) return;
        this.drawnSize = size;
        this.element.replaceChildren();
        this.draw(new Pen(this.element, this.style), w, h);
    }

    remove() {
        this.element?.remove();
        this.element = null;
    }

    /**
     * What a double-click at a local point edits
     * @returns {{key: string, list?: boolean, box: {x,y,width,height}}|null} box in local coordinates
     */
    getTextTarget() {
        if (!('name' in this.properties)) return null;
        return { key: 'name', box: { x: 0, y: this.height / 2 - 16, width: this.width, height: 32 } };
    }

    // ------------------------------------------------------------ JSON

    /** Names of saved fields that live outside `properties` */
    static extraFields = [];

    toJSON() {
        const extra = {};
        this.constructor.extraFields.forEach(f => { extra[f] = this[f]; });
        return {
            id: this.id,
            type: this.type,
            diagramType: this.diagramType,
            x: this.x,
            y: this.y,
            width: this.baseWidth,
            height: this.baseHeight,
            properties: structuredClone(this.properties),
            style: { ...this.style },
            extra
        };
    }
}

export { textWidth, wrapText, LINE_HEIGHT };
