/**
 * Connection - Base class for all diagram connections/arrows
 *
 * Geometry:
 *  - Each end is attached to a shape. An end either picks the nearest side
 *    automatically ('auto'), uses a fixed side anchor, or (for sequence
 *    lifelines / activation bars) sits at a vertical offset from the shape's
 *    top so the message moves together with its lifeline.
 *  - Optional waypoints bend the line; routing can be 'straight' or 'orthogonal'.
 *  - A connection whose source and target are the same shape is drawn as a loop.
 */

import { Point, generateId } from '../utils/geometry.js';
import { EventBus, Events } from '../core/EventBus.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
}

function toPoint(p) {
    return p instanceof Point ? p : new Point(p.x, p.y);
}

export class Connection {
    constructor(options = {}) {
        this.id = options.id || generateId('conn');
        this.type = options.type || 'association';
        this.diagramType = options.diagramType || 'generic';

        // Source and target
        this.source = {
            shapeId: options.sourceId || null,
            anchor: options.sourceAnchor || 'auto',
            // Vertical offset from the shape's top edge (lifeline messages)
            offsetY: options.sourceOffsetY ?? null,
            // Legacy absolute Y (files saved before offsets existed)
            y: options.sourceY ?? null
        };
        this.target = {
            shapeId: options.targetId || null,
            anchor: options.targetAnchor || 'auto',
            offsetY: options.targetOffsetY ?? null,
            y: options.targetY ?? null
        };

        // Waypoints for custom routing
        this.waypoints = (options.waypoints || []).map(toPoint);

        // Properties
        this.properties = {
            label: options.label || '',
            sourceLabel: '',
            targetLabel: '',
            ...options.properties
        };

        // Style
        this.style = {
            stroke: '#333333',
            strokeWidth: 1.5,
            lineStyle: 'solid', // 'solid', 'dashed', 'dotted'
            routing: 'straight', // 'straight', 'orthogonal'
            sourceArrow: 'none',
            targetArrow: 'filled', // 'none', 'filled', 'open', 'diamond', 'diamond-filled', 'triangle'
            ...options.style
        };

        // State
        this.selected = false;
        this.hovered = false;

        // DOM element reference
        this.element = null;

        // Shape references (set by diagram)
        this.sourceShape = null;
        this.targetShape = null;

        this.eventBus = EventBus.getInstance();
    }

    /**
     * Set source shape
     * @param {Shape} shape - Source shape
     * @param {string} anchor - Anchor point
     */
    setSource(shape, anchor = 'auto') {
        this.sourceShape = shape;
        this.source.shapeId = shape ? shape.id : null;
        this.source.anchor = anchor;
        this.updateElement();
    }

    /**
     * Set target shape
     * @param {Shape} shape - Target shape
     * @param {string} anchor - Anchor point
     */
    setTarget(shape, anchor = 'auto') {
        this.targetShape = shape;
        this.target.shapeId = shape ? shape.id : null;
        this.target.anchor = anchor;
        this.updateElement();
    }

    /**
     * Convert legacy absolute Y positions into offsets once shapes are linked.
     */
    normalizeEnds() {
        for (const [end, shape] of [[this.source, this.sourceShape], [this.target, this.targetShape]]) {
            if (shape && end.y !== null && end.y !== undefined && (end.offsetY === null || end.offsetY === undefined)) {
                end.offsetY = end.y - shape.y;
            }
            end.y = null;
        }
    }

    isSelfLoop() {
        return !!this.sourceShape && this.sourceShape === this.targetShape;
    }

    /**
     * Point where an end of the connection meets its shape
     * @param {Shape} shape - Attached shape
     * @param {Object} end - this.source or this.target
     * @param {Point} towards - Point the line heads to (used for auto anchors)
     * @returns {Point}
     */
    getEndpointOn(shape, end, towards) {
        if (end.offsetY !== null && end.offsetY !== undefined) {
            const y = shape.y + end.offsetY;
            if (typeof shape.getLifelineConnectionPoint === 'function') {
                return toPoint(shape.getLifelineConnectionPoint(y));
            }
            if (typeof shape.getConnectionPointAtY === 'function') {
                const side = towards && towards.x < shape.x + shape.width / 2 ? 'left' : 'right';
                return toPoint(shape.getConnectionPointAtY(y, side));
            }
        }

        if (end.anchor && end.anchor !== 'auto') {
            const p = shape.getConnectionPoints()[end.anchor];
            if (p) return toPoint(p);
        }

        return toPoint(shape.getNearestConnectionPoint(toPoint(towards || shape.getBounds().center)).point);
    }

    /**
     * Get the start point of the connection
     * @returns {Point}
     */
    getStartPoint() {
        if (!this.sourceShape) return new Point(0, 0);
        const towards = this.waypoints[0] || (this.targetShape ? this.targetShape.getBounds().center : null);
        return this.getEndpointOn(this.sourceShape, this.source, towards);
    }

    /**
     * Get the end point of the connection
     * @returns {Point}
     */
    getEndPoint() {
        if (!this.targetShape) return new Point(0, 0);
        const towards = this.waypoints[this.waypoints.length - 1] ||
            (this.sourceShape ? this.sourceShape.getBounds().center : null);
        return this.getEndpointOn(this.targetShape, this.target, towards);
    }

    /**
     * Loop drawn when a shape connects to itself
     * @returns {Point[]}
     */
    getSelfLoopPath() {
        const shape = this.sourceShape;
        if (this.source.offsetY !== null && this.source.offsetY !== undefined) {
            // Sequence self-call: out to the right of the lifeline and back down
            const start = this.getEndpointOn(shape, this.source, new Point(shape.x + shape.width, 0));
            const out = 40;
            const drop = 30;
            return [
                start,
                new Point(start.x + out, start.y),
                new Point(start.x + out, start.y + drop),
                new Point(start.x, start.y + drop)
            ];
        }
        const b = shape.getBounds();
        const inset = Math.min(20, b.width / 3, b.height / 3);
        const reach = 30;
        return [
            new Point(b.right - inset, b.top),
            new Point(b.right - inset, b.top - reach),
            new Point(b.right + reach, b.top - reach),
            new Point(b.right + reach, b.top + inset),
            new Point(b.right, b.top + inset)
        ];
    }

    /**
     * Points before routing is applied: ends plus user waypoints
     * @returns {Point[]}
     */
    getBasePath() {
        if (!this.sourceShape || !this.targetShape) return [];
        if (this.isSelfLoop() && this.waypoints.length === 0) {
            return this.getSelfLoopPath();
        }
        return [this.getStartPoint(), ...this.waypoints, this.getEndPoint()];
    }

    /**
     * All points of the rendered connection path
     * @returns {Point[]}
     */
    getPath() {
        const base = this.getBasePath();
        if (this.style.routing !== 'orthogonal' || base.length < 2 || this.isSelfLoop()) {
            return base;
        }
        return Connection.orthogonalize(base);
    }

    /**
     * Turn a polyline into horizontal/vertical segments with elbow bends
     * @param {Point[]} points
     * @returns {Point[]}
     */
    static orthogonalize(points) {
        const out = [points[0]];
        for (let i = 0; i < points.length - 1; i++) {
            const a = points[i];
            const b = points[i + 1];
            if (a.x !== b.x && a.y !== b.y) {
                if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
                    const mx = (a.x + b.x) / 2;
                    out.push(new Point(mx, a.y), new Point(mx, b.y));
                } else {
                    const my = (a.y + b.y) / 2;
                    out.push(new Point(a.x, my), new Point(b.x, my));
                }
            }
            out.push(b);
        }
        return out;
    }

    /**
     * Set selection state
     * @param {boolean} selected - Selection state
     */
    setSelected(selected) {
        this.selected = selected;
        if (this.element) {
            this.element.classList.toggle('connector--selected', selected);
            const handles = this.element.querySelector('.connector__handles');
            if (handles) handles.style.display = selected ? '' : 'none';
        }
    }

    /**
     * Update a property
     * @param {string} key - Property key
     * @param {*} value - Property value
     */
    setProperty(key, value) {
        this.properties[key] = value;
        this.updateElement();
        this.eventBus.emit(Events.CONNECTION_UPDATED, { connection: this, property: key, value });
    }

    /**
     * Update style (line style, arrows, routing, colour)
     * @param {Object} style - Style properties to update
     */
    setStyle(style) {
        Object.assign(this.style, style);
        this.updateElement();
        this.eventBus.emit(Events.CONNECTION_UPDATED, { connection: this, property: 'style' });
    }

    /**
     * Replace all waypoints (used by commands)
     * @param {Point[]} waypoints
     */
    setWaypoints(waypoints) {
        this.waypoints = waypoints.map(toPoint);
        this.updateElement();
        this.eventBus.emit(Events.CONNECTION_UPDATED, { connection: this, property: 'waypoints' });
    }

    /**
     * Render the connection to SVG
     * @param {SVGElement} container - Parent SVG container
     * @returns {SVGElement} The connection element
     */
    render(container) {
        this.element = svgEl('g', {
            class: `connector connector-${this.type}`,
            'data-id': this.id
        });

        // Invisible wide hit area for easier clicking
        this.element.appendChild(svgEl('path', {
            class: 'connector__hitarea',
            fill: 'none',
            stroke: 'transparent',
            'stroke-width': '12'
        }));

        // Visible line
        this.element.appendChild(svgEl('path', { class: 'connector__line', fill: 'none' }));

        this.element.appendChild(svgEl('g', { class: 'connector__labels' }));
        this.element.appendChild(svgEl('g', { class: 'connector__handles' }));

        container.appendChild(this.element);
        this.updateElement();
        this.setSelected(this.selected);
        return this.element;
    }

    /**
     * Apply stroke, dash pattern and arrow markers to the visible line
     * @param {SVGPathElement} line
     */
    applyLineStyle(line) {
        // The stylesheet strokes lines with var(--shape-stroke); pass our colour down
        this.element?.style.setProperty('--shape-stroke', this.style.stroke);
        line.setAttribute('stroke', this.style.stroke);
        line.setAttribute('stroke-width', this.style.strokeWidth);

        if (this.style.lineStyle === 'dashed') {
            line.setAttribute('stroke-dasharray', '8 4');
        } else if (this.style.lineStyle === 'dotted') {
            line.setAttribute('stroke-dasharray', '3 3');
        } else {
            line.removeAttribute('stroke-dasharray');
        }

        if (this.style.targetArrow && this.style.targetArrow !== 'none') {
            line.setAttribute('marker-end', `url(#arrow-${this.style.targetArrow})`);
        } else {
            line.removeAttribute('marker-end');
        }
        if (this.style.sourceArrow && this.style.sourceArrow !== 'none') {
            line.setAttribute('marker-start', `url(#arrow-${this.style.sourceArrow})`);
        } else {
            line.removeAttribute('marker-start');
        }
    }

    /**
     * Build SVG path data from points
     * @param {Point[]} points - Path points
     * @returns {string} SVG path data
     */
    buildPathData(points) {
        if (points.length < 2) return '';

        let d = `M ${points[0].x} ${points[0].y}`;
        for (let i = 1; i < points.length; i++) {
            d += ` L ${points[i].x} ${points[i].y}`;
        }
        return d;
    }

    /**
     * Text shown at the middle of the line
     * @returns {string}
     */
    getLabelText() {
        const { label, sequenceNumber } = this.properties;
        if (sequenceNumber && label) return `${sequenceNumber}: ${label}`;
        return label || (sequenceNumber ? String(sequenceNumber) : '');
    }

    /**
     * Midpoint of the path measured along its length
     * @param {Point[]} path
     * @returns {{point: Point, horizontal: boolean}}
     */
    static midpointOf(path) {
        const lengths = [];
        let total = 0;
        for (let i = 0; i < path.length - 1; i++) {
            const len = path[i].distanceTo(path[i + 1]);
            lengths.push(len);
            total += len;
        }
        let remaining = total / 2;
        for (let i = 0; i < lengths.length; i++) {
            if (remaining <= lengths[i] || i === lengths.length - 1) {
                const t = lengths[i] === 0 ? 0 : remaining / lengths[i];
                const a = path[i];
                const b = path[i + 1];
                return {
                    point: new Point(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t),
                    horizontal: Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
                };
            }
            remaining -= lengths[i];
        }
        return { point: path[0], horizontal: true };
    }

    /**
     * Draw a text label with a white backing rectangle
     */
    drawLabel(group, text, x, y, className, anchor = 'middle') {
        const bg = svgEl('rect', { class: 'connector__label-bg', rx: '3' });
        group.appendChild(bg);
        const label = svgEl('text', {
            class: className,
            x, y,
            'text-anchor': anchor,
            'dominant-baseline': 'middle'
        });
        label.textContent = text;
        group.appendChild(label);

        let width = text.length * 7;
        try {
            if (label.isConnected) width = label.getComputedTextLength() || width;
        } catch (e) { /* not rendered yet */ }
        const left = anchor === 'middle' ? x - width / 2 : (anchor === 'end' ? x - width : x);
        bg.setAttribute('x', left - 4);
        bg.setAttribute('y', y - 9);
        bg.setAttribute('width', width + 8);
        bg.setAttribute('height', 18);
    }

    /**
     * Render all labels (middle label and end labels such as multiplicities)
     * @param {SVGGElement} group
     * @param {Point[]} path
     */
    renderLabels(group, path) {
        while (group.firstChild) group.removeChild(group.firstChild);
        if (path.length < 2) return;

        const text = this.getLabelText();
        if (text) {
            const { point, horizontal } = Connection.midpointOf(path);
            // Messages and horizontal lines read better with the label above the line
            const dy = horizontal ? -12 : 0;
            const dx = horizontal ? 0 : 8;
            this.drawLabel(group, text, point.x + dx, point.y + dy, 'connector__label', horizontal ? 'middle' : 'start');
        }

        const endLabel = (value, from, to, cls) => {
            if (!value) return;
            const len = from.distanceTo(to) || 1;
            const ux = (to.x - from.x) / len;
            const uy = (to.y - from.y) / len;
            // 16px along the line, 12px to its side
            const x = from.x + ux * 16 - uy * 12;
            const y = from.y + uy * 16 + ux * 12;
            this.drawLabel(group, value, x, y, `connector__label connector__label--end ${cls}`);
        };
        endLabel(this.properties.sourceLabel, path[0], path[1], 'connector__label--source');
        endLabel(this.properties.targetLabel, path[path.length - 1], path[path.length - 2], 'connector__label--target');
    }

    /**
     * Render selection handles: endpoints, waypoints and "add bend" points
     * @param {SVGGElement} group
     */
    renderHandles(group) {
        while (group.firstChild) group.removeChild(group.firstChild);
        group.style.display = this.selected ? '' : 'none';

        const base = this.getBasePath();
        if (base.length < 2) return;
        const start = base[0];
        const end = base[base.length - 1];

        group.appendChild(svgEl('circle', {
            class: 'connector__endpoint connector__endpoint--source',
            cx: start.x, cy: start.y, r: 6
        }));
        group.appendChild(svgEl('circle', {
            class: 'connector__endpoint connector__endpoint--target',
            cx: end.x, cy: end.y, r: 6
        }));

        if (this.isSelfLoop() && this.waypoints.length === 0) return;

        // One "add bend" handle in the middle of every base segment
        for (let i = 0; i < base.length - 1; i++) {
            const a = base[i];
            const b = base[i + 1];
            group.appendChild(svgEl('circle', {
                class: 'connector__add-waypoint',
                cx: (a.x + b.x) / 2,
                cy: (a.y + b.y) / 2,
                r: 5,
                'data-insert-index': i
            }));
        }

        this.waypoints.forEach((wp, i) => {
            group.appendChild(svgEl('rect', {
                class: 'connector__waypoint',
                x: wp.x - 5, y: wp.y - 5, width: 10, height: 10,
                'data-waypoint-index': i
            }));
        });
    }

    /**
     * Update element to match current state
     */
    updateElement() {
        if (!this.element) return;

        const path = this.getPath();
        const pathData = this.buildPathData(path);

        const hitArea = this.element.querySelector('.connector__hitarea');
        if (hitArea) hitArea.setAttribute('d', pathData);

        const line = this.element.querySelector('.connector__line');
        if (line) {
            line.setAttribute('d', pathData);
            this.applyLineStyle(line);
        }

        const labels = this.element.querySelector('.connector__labels');
        if (labels) this.renderLabels(labels, path);

        const handles = this.element.querySelector('.connector__handles');
        if (handles) this.renderHandles(handles);
    }

    /**
     * Add a waypoint at the given position
     * @param {Point} point - Position for new waypoint
     * @param {number} index - Index to insert at (default: end)
     */
    addWaypoint(point, index = -1) {
        if (index < 0 || index > this.waypoints.length) {
            index = this.waypoints.length;
        }
        this.waypoints.splice(index, 0, toPoint(point));
        this.updateElement();
    }

    /**
     * Move a waypoint
     * @param {number} index - Waypoint index
     * @param {Point} point - New position
     */
    moveWaypoint(index, point) {
        if (index >= 0 && index < this.waypoints.length) {
            this.waypoints[index] = toPoint(point);
            this.updateElement();
        }
    }

    /**
     * Remove a waypoint
     * @param {number} index - Waypoint index
     */
    removeWaypoint(index) {
        if (index >= 0 && index < this.waypoints.length) {
            this.waypoints.splice(index, 1);
            this.updateElement();
        }
    }

    /**
     * Remove the connection from DOM
     */
    remove() {
        if (this.element && this.element.parentNode) {
            this.element.parentNode.removeChild(this.element);
        }
        this.element = null;
    }

    /**
     * Check if a point is near the connection line
     * @param {Point} point - Point to check
     * @param {number} threshold - Distance threshold
     * @returns {boolean}
     */
    isPointNear(point, threshold = 10) {
        const path = this.getPath();
        for (let i = 0; i < path.length - 1; i++) {
            const dist = this.pointToLineDistance(point, path[i], path[i + 1]);
            if (dist <= threshold) return true;
        }
        return false;
    }

    /**
     * Bounding box of the drawn path
     * @returns {{x:number,y:number,width:number,height:number}|null}
     */
    getPathBounds() {
        const path = this.getPath();
        if (path.length === 0) return null;
        const xs = path.map(p => p.x);
        const ys = path.map(p => p.y);
        const x = Math.min(...xs);
        const y = Math.min(...ys);
        return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
    }

    /**
     * Calculate distance from point to line segment
     * @param {Point} point - Point
     * @param {Point} lineStart - Line start
     * @param {Point} lineEnd - Line end
     * @returns {number} Distance
     */
    pointToLineDistance(point, lineStart, lineEnd) {
        const A = point.x - lineStart.x;
        const B = point.y - lineStart.y;
        const C = lineEnd.x - lineStart.x;
        const D = lineEnd.y - lineStart.y;

        const dot = A * C + B * D;
        const lenSq = C * C + D * D;
        const param = lenSq !== 0 ? dot / lenSq : -1;

        let xx, yy;

        if (param < 0) {
            xx = lineStart.x;
            yy = lineStart.y;
        } else if (param > 1) {
            xx = lineEnd.x;
            yy = lineEnd.y;
        } else {
            xx = lineStart.x + param * C;
            yy = lineStart.y + param * D;
        }

        const dx = point.x - xx;
        const dy = point.y - yy;
        return Math.sqrt(dx * dx + dy * dy);
    }

    /**
     * Serialize to JSON
     * @returns {Object}
     */
    toJSON() {
        return {
            id: this.id,
            type: this.type,
            diagramType: this.diagramType,
            source: { shapeId: this.source.shapeId, anchor: this.source.anchor, offsetY: this.source.offsetY },
            target: { shapeId: this.target.shapeId, anchor: this.target.anchor, offsetY: this.target.offsetY },
            waypoints: this.waypoints.map(p => ({ x: p.x, y: p.y })),
            properties: structuredClone(this.properties),
            style: { ...this.style }
        };
    }

    /**
     * Create connection from JSON
     * @param {Object} data - JSON data
     * @param {Object} [overrides] - e.g. new id / remapped shape ids when pasting
     * @returns {Connection}
     */
    static fromJSON(data, overrides = {}) {
        const source = data.source || {};
        const target = data.target || {};
        return new Connection({
            id: data.id,
            type: data.type,
            diagramType: data.diagramType,
            sourceId: source.shapeId,
            sourceAnchor: source.anchor,
            sourceOffsetY: source.offsetY,
            sourceY: source.y,
            targetId: target.shapeId,
            targetAnchor: target.anchor,
            targetOffsetY: target.offsetY,
            targetY: target.y,
            waypoints: data.waypoints || [],
            properties: structuredClone(data.properties || {}),
            style: { ...(data.style || {}) },
            ...overrides
        });
    }
}
