/**
 * Connection - a line between two shapes.
 *
 * Ends attach where the line meets the shape's real outline. Where two shapes
 * line up, the connector is drawn straight; several connectors between the
 * same shapes are spread apart (see Diagram#updateParallels). Sequence
 * messages are pinned to a height on their lifeline instead (offsetY).
 */

import { Point, generateId } from '../utils/geometry.js';
import { EventBus, Events } from '../core/EventBus.js';
import { DEFAULT_FILL, DEFAULT_STROKE, TEXT_COLOR, Pen, drawLineEnd, svgEl, textWidth } from './draw.js';

const PARALLEL_GAP = 18;
const DASH = { dashed: '7 5', dotted: '2 4' };
/** How far the line stops short of its tip, so it doesn't show through the line end */
const TRIM = { filled: 8, triangle: 14, diamond: 19, 'diamond-filled': 12, 'circle-plus': 15, 'circle-filled': 15 };

const toPoint = (p) => (p instanceof Point ? p : new Point(p.x, p.y));

export class Connection {
    constructor(options = {}) {
        this.id = options.id || generateId('conn');
        this.type = options.type || 'association';
        this.diagramType = options.diagramType || 'generic';

        // offsetY: pinned height below the shape's top edge (sequence messages)
        this.source = { shapeId: null, anchor: 'auto', offsetY: null, ...options.source };
        this.target = { shapeId: null, anchor: 'auto', offsetY: null, ...options.target };
        this.waypoints = (options.waypoints || []).map(toPoint);

        this.properties = { label: '', sourceLabel: '', targetLabel: '', ...options.properties };
        this.style = {
            stroke: DEFAULT_STROKE,
            strokeWidth: 1.5,
            lineStyle: 'solid',
            routing: 'straight',
            sourceArrow: 'none',
            targetArrow: 'none',
            ...options.style
        };

        this.sourceShape = null;
        this.targetShape = null;
        this.parallel = { index: 0, count: 1 };
        this.selected = false;
        this.element = null;
        this.eventBus = EventBus.getInstance();
    }

    isSelfLoop() { return !!this.sourceShape && this.sourceShape === this.targetShape; }

    isPinned(end) { return this[end].offsetY !== null && typeof this[`${end}Shape`]?.getPointAtY === 'function'; }

    // ------------------------------------------------------------ geometry

    get #parallelOffset() {
        const offset = (this.parallel.index - (this.parallel.count - 1) / 2) * PARALLEL_GAP;
        return this.source.shapeId > this.target.shapeId ? -offset : offset;
    }

    /** Where a free or fixed end meets its shape when the line heads to `towards` */
    #attach(end, towards) {
        const shape = this[`${end}Shape`];
        if (this.isPinned(end)) return shape.getPointAtY(shape.y + this[end].offsetY, towards);
        if (this[end].anchor && this[end].anchor !== 'auto') return shape.sidePoint(this[end].anchor);
        const { box } = shape.getOutline();
        // Leave at a right angle when the target is straight above, below or beside
        if (towards.x > box.left + 2 && towards.x < box.right - 2) {
            return shape.exitPoint(new Point(towards.x, box.centerY), 0, towards.y - box.centerY || 1);
        }
        if (towards.y > box.top + 2 && towards.y < box.bottom - 2) {
            return shape.exitPoint(new Point(box.centerX, towards.y), towards.x - box.centerX || 1, 0);
        }
        return shape.exitPoint(box.center, towards.x - box.centerX, towards.y - box.centerY);
    }

    #isFree(end) { return !this.isPinned(end) && (!this[end].anchor || this[end].anchor === 'auto'); }

    /** Direct connection between two free ends: [start, end, axis] */
    #directEnds() {
        const [a, b] = [this.sourceShape, this.targetShape];
        const A = a.getOutline().box;
        const B = b.getOutline().box;
        const offset = this.#parallelOffset;

        if (a.containsShape(b) || b.containsShape(a)) {
            // One inside the other: go to the nearest side of the outer shape
            const inner = a.containsShape(b) ? B : A;
            const outer = inner === A ? B : A;
            const [dx, dy] = [
                [inner.left - outer.left, -1, 0], [outer.right - inner.right, 1, 0],
                [inner.top - outer.top, 0, -1], [outer.bottom - inner.bottom, 0, 1]
            ].reduce((m, c) => (c[0] < m[0] ? c : m)).slice(1);
            const from = inner.center;
            return [a.exitPoint(from, dx, dy), b.exitPoint(from, dx, dy), dx ? 'x' : 'y'];
        }

        const [small, big] = A.width * A.height <= B.width * B.height ? [A, B] : [B, A];
        const lane = (min, max, centre) => {
            const lo = Math.max(small[min], big[min]);
            const hi = Math.min(small[max], big[max]);
            if (hi - lo < 12) return null;
            const mid = small[centre] > lo && small[centre] < hi ? small[centre] : (lo + hi) / 2;
            return Math.max(lo + 2, Math.min(hi - 2, mid + offset));
        };
        const apartX = A.right <= B.left || B.right <= A.left;
        const apartY = A.bottom <= B.top || B.bottom <= A.top;

        const y = apartX ? lane('top', 'bottom', 'centerY') : null;
        if (y !== null) {
            const d = B.centerX - A.centerX;
            return [a.exitPoint(new Point(A.centerX, y), d, 0), b.exitPoint(new Point(B.centerX, y), -d, 0), 'x'];
        }
        const x = apartY ? lane('left', 'right', 'centerX') : null;
        if (x !== null) {
            const d = B.centerY - A.centerY;
            return [a.exitPoint(new Point(x, A.centerY), 0, d), b.exitPoint(new Point(x, B.centerY), 0, -d), 'y'];
        }

        const dx = B.centerX - A.centerX;
        const dy = B.centerY - A.centerY;
        const len = Math.hypot(dx, dy) || 1;
        const shift = { x: (-dy / len) * offset, y: (dx / len) * offset };
        return [
            a.exitPoint(new Point(A.centerX + shift.x, A.centerY + shift.y), dx, dy),
            b.exitPoint(new Point(B.centerX + shift.x, B.centerY + shift.y), -dx, -dy),
            null
        ];
    }

    #selfLoop() {
        const shape = this.sourceShape;
        const step = this.parallel.index * 14;
        if (this.isPinned('source')) {
            const start = shape.getPointAtY(shape.y + this.source.offsetY);
            return [start, new Point(start.x + 40, start.y), new Point(start.x + 40, start.y + 30), new Point(start.x, start.y + 30)];
        }
        const { box } = shape.getOutline();
        const inset = Math.min(24, box.width / 3);
        const drop = Math.min(24, box.height / 3);
        const reach = 28 + step;
        const start = shape.exitPoint(new Point(box.right - inset, box.centerY), 0, -1);
        const end = shape.exitPoint(new Point(box.centerX, box.top + drop), 1, 0);
        return [
            start, new Point(start.x, box.top - reach), new Point(box.right + reach, box.top - reach),
            new Point(box.right + reach, end.y), end
        ];
    }

    /** Ends plus the user's bend points, before routing */
    getBasePath() {
        const { sourceShape: a, targetShape: b, waypoints } = this;
        if (!a || !b) return [];
        if (this.isSelfLoop() && waypoints.length === 0) return this.#selfLoop();
        if (waypoints.length === 0 && this.#isFree('source') && this.#isFree('target')) {
            return this.#directEnds().slice(0, 2);
        }
        let start = this.#attach('source', waypoints[0] || b.getOutline().box.center);
        const end = this.#attach('target', waypoints.at(-1) || start);
        if (!waypoints.length && this.#isFree('source')) start = this.#attach('source', end);
        return [start, ...waypoints, end];
    }

    /** All points of the drawn line */
    getPath() {
        const base = this.getBasePath();
        if (this.style.routing !== 'orthogonal' || base.length < 2 || (this.isSelfLoop() && !this.waypoints.length)) return base;
        if (this.waypoints.length === 0 && this.#isFree('source') && this.#isFree('target')) return this.#elbow(base);

        // With bend points: turn once on the way to each of them
        const out = [base[0]];
        let horizontal = Math.abs(base[1].x - base[0].x) >= Math.abs(base[1].y - base[0].y);
        for (let i = 1; i < base.length; i++) {
            const p = out.at(-1);
            const q = base[i];
            if (p.x !== q.x && p.y !== q.y) {
                out.push(horizontal ? new Point(q.x, p.y) : new Point(p.x, q.y));
                horizontal = !horizontal;
            } else {
                horizontal = p.y === q.y;
            }
            out.push(q);
        }
        return out;
    }

    #elbow(direct) {
        if (this.#directEnds()[2]) return direct; // already horizontal or vertical
        const [a, b] = [this.sourceShape, this.targetShape];
        const A = a.getOutline().box;
        const B = b.getOutline().box;
        const offset = this.#parallelOffset;
        const gapX = Math.max(B.left - A.right, A.left - B.right);
        const gapY = Math.max(B.top - A.bottom, A.top - B.bottom);
        if (gapX >= gapY) {
            const d = B.centerX > A.centerX ? 1 : -1;
            const s = a.exitPoint(new Point(A.centerX, A.centerY + offset), d, 0);
            const e = b.exitPoint(new Point(B.centerX, B.centerY + offset), -d, 0);
            const mid = (s.x + e.x) / 2 + offset;
            return [s, new Point(mid, s.y), new Point(mid, e.y), e];
        }
        const d = B.centerY > A.centerY ? 1 : -1;
        const s = a.exitPoint(new Point(A.centerX + offset, A.centerY), 0, d);
        const e = b.exitPoint(new Point(B.centerX + offset, B.centerY), 0, -d);
        const mid = (s.y + e.y) / 2 + offset;
        return [s, new Point(s.x, mid), new Point(e.x, mid), e];
    }

    /** Midpoint measured along the path */
    static midpointOf(path) {
        const lengths = path.slice(1).map((p, i) => path[i].distanceTo(p));
        let rest = lengths.reduce((a, b) => a + b, 0) / 2;
        for (let i = 0; i < lengths.length; i++) {
            if (rest <= lengths[i] || i === lengths.length - 1) {
                const t = lengths[i] ? rest / lengths[i] : 0;
                const [a, b] = [path[i], path[i + 1]];
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                return {
                    point: new Point(a.x + dx * t, a.y + dy * t),
                    ux: dx / (lengths[i] || 1),
                    uy: dy / (lengths[i] || 1)
                };
            }
            rest -= lengths[i];
        }
        return { point: path[0], ux: 1, uy: 0 };
    }

    /** Box around the line and its labels */
    getPathBounds() {
        const path = this.getPath();
        if (path.length < 2) return null;
        const xs = path.map(p => p.x);
        const ys = path.map(p => p.y);
        for (const l of this.#labels(path)) {
            const left = l.anchor === 'middle' ? l.x - l.width / 2 : l.anchor === 'end' ? l.x - l.width : l.x;
            xs.push(left, left + l.width);
            ys.push(l.y - 9, l.y + 9);
        }
        const x = Math.min(...xs);
        const y = Math.min(...ys);
        return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
    }

    // ------------------------------------------------------------ labels

    getLabelText() {
        const { label, sequenceNumber } = this.properties;
        return sequenceNumber ? `${sequenceNumber}${label ? `: ${label}` : ''}` : label;
    }

    #labels(path) {
        const labels = [];
        const add = (text, x, y, anchor, kind, backed) => {
            labels.push({ text, x, y, anchor, kind, backed, width: textWidth(text, 12) });
        };
        const text = this.getLabelText();
        if (text) {
            const { point, ux } = Connection.midpointOf(path);
            if (this.isSelfLoop() && this.isPinned('source')) add(text, path[1].x + 8, path[1].y + 15, 'start', 'middle');
            else if (Math.abs(ux) > 0.97) add(text, point.x, point.y - (this.style.middle ? 22 : 11), 'middle', 'middle');
            else add(text, point.x, point.y, 'middle', 'middle', true);
        }
        const end = (value, tip, next, kind) => {
            if (!value) return;
            const len = tip.distanceTo(next) || 1;
            const ux = (next.x - tip.x) / len;
            const uy = (next.y - tip.y) / len;
            if (Math.abs(ux) >= Math.abs(uy)) add(value, tip.x + Math.sign(ux) * 8, tip.y + uy * 16 - 12, ux > 0 ? 'start' : 'end', kind);
            else add(value, tip.x + ux * 22 + 12, tip.y + Math.sign(uy) * 14, 'start', kind);
        };
        end(this.properties.sourceLabel, path[0], path[1], 'source');
        end(this.properties.targetLabel, path.at(-1), path.at(-2), 'target');
        return labels;
    }

    // ------------------------------------------------------------ changes

    setSelected(selected) {
        if (this.selected === selected) return;
        this.selected = selected;
        this.element?.classList.toggle('connector--selected', selected);
        this.#drawHandles();
    }

    #changed(property) {
        this.updateElement();
        this.eventBus.emit(Events.CONNECTION_UPDATED, { connection: this, property });
    }

    setProperty(key, value) {
        this.properties[key] = value;
        this.#changed(key);
    }

    setStyle(style) {
        Object.assign(this.style, style);
        this.#changed('style');
    }

    setWaypoints(waypoints) {
        this.waypoints = waypoints.map(toPoint);
        this.#changed('waypoints');
    }

    // ------------------------------------------------------------ rendering

    render(container) {
        this.element = svgEl('g', { class: `connector connector-${this.type}`, 'data-id': this.id });
        this.handles = null;
        this.element.append(
            svgEl('path', { class: 'connector__hitarea', fill: 'none', stroke: 'transparent', 'stroke-width': 16 }),
            svgEl('path', { class: 'connector__line', fill: 'none' }),
            svgEl('g', { class: 'connector__ends' }),
            svgEl('g', { class: 'connector__labels' })
        );
        this.element.classList.toggle('connector--selected', this.selected);
        container.appendChild(this.element);
        this.updateElement();
        return this.element;
    }

    updateElement() {
        if (!this.element) return;
        const [hit, line, ends, labels] = this.element.children;
        const path = this.getPath();
        this.element.removeAttribute('transform');
        ends.replaceChildren();
        labels.replaceChildren();
        if (path.length < 2) return;

        const data = (points) => points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');
        hit.setAttribute('d', data(path));

        const { stroke, strokeWidth, lineStyle, sourceArrow, targetArrow, middle } = this.style;
        const auto = stroke.toUpperCase() === DEFAULT_STROKE;
        const visible = [...path];
        this.#trim(visible, 0, 1, TRIM[sourceArrow]);
        this.#trim(visible, visible.length - 1, visible.length - 2, TRIM[targetArrow]);
        line.setAttribute('d', data(visible));
        line.setAttribute('stroke', stroke);
        line.setAttribute('stroke-width', strokeWidth);
        line.setAttribute('stroke-linejoin', 'round');
        line.classList.toggle('auto-stroke', auto);
        if (DASH[lineStyle]) line.setAttribute('stroke-dasharray', DASH[lineStyle]);
        else line.removeAttribute('stroke-dasharray');

        const pen = new Pen(ends, { fill: DEFAULT_FILL, stroke, strokeWidth });
        const endAt = (kind, tip, from) => {
            const len = tip.distanceTo(from) || 1;
            drawLineEnd(pen, kind, tip, (tip.x - from.x) / len, (tip.y - from.y) / len);
        };
        endAt(sourceArrow, path[0], path[1]);
        endAt(targetArrow, path.at(-1), path.at(-2));
        if (middle === 'assembly') this.#drawAssembly(pen, path);

        for (const l of this.#labels(path)) {
            if (l.backed) {
                labels.appendChild(svgEl('rect', {
                    class: 'paper', fill: '#FFFFFF', x: l.x - l.width / 2 - 4, y: l.y - 9, width: l.width + 8, height: 18, rx: 3
                }));
            }
            const text = svgEl('text', {
                class: `connector__label connector__label--${l.kind} auto-text`,
                x: l.x, y: l.y, 'text-anchor': l.anchor, 'dominant-baseline': 'central', 'font-size': 12, fill: TEXT_COLOR
            });
            text.textContent = l.text;
            labels.appendChild(text);
        }
        this.#drawHandles();
    }

    #trim(points, i, j, amount) {
        if (!amount) return;
        const len = points[i].distanceTo(points[j]);
        if (len <= amount) return;
        const t = amount / len;
        points[i] = new Point(points[i].x + (points[j].x - points[i].x) * t, points[i].y + (points[j].y - points[i].y) * t);
    }

    /** Ball and socket: the source requires what the target provides */
    #drawAssembly(pen, path) {
        const { point: p, ux, uy } = Connection.midpointOf(path);
        pen.ellipse(p.x, p.y, 12, 12, { stroke: false }).setAttribute('class', 'paper');
        pen.line(p.x + ux * 6, p.y + uy * 6, p.x + ux * 12, p.y + uy * 12);
        pen.ellipse(p.x, p.y, 6, 6);
        const a = { x: p.x - uy * 11, y: p.y + ux * 11 };
        const b = { x: p.x + uy * 11, y: p.y - ux * 11 };
        pen.path(`M ${a.x} ${a.y} A 11 11 0 0 1 ${b.x} ${b.y}`, { fill: 'none' });
    }

    /**
     * Handles for editing, present only while selected. They live in the top
     * layer so an end handle on a shape's edge isn't covered by the shape.
     */
    #drawHandles() {
        this.handles?.remove();
        this.handles = null;
        if (!this.selected || !this.element?.isConnected) return;
        const group = svgEl('g', { class: 'connector__handles', 'data-connection-id': this.id });
        this.element.ownerSVGElement.querySelector('#interaction-layer').appendChild(group);
        this.handles = group;
        const base = this.getBasePath();
        if (base.length < 2) return;

        if (!this.isSelfLoop() || this.waypoints.length) {
            const bends = this.style.routing === 'orthogonal' && !this.waypoints.length
                ? [[Connection.midpointOf(this.getPath()).point, 0]]
                : base.slice(1).map((p, i) => [new Point((p.x + base[i].x) / 2, (p.y + base[i].y) / 2), i]);
            for (const [p, i] of bends) {
                group.appendChild(svgEl('circle', { class: 'connector__add-waypoint', cx: p.x, cy: p.y, r: 5, 'data-insert-index': i }));
            }
        }
        this.waypoints.forEach((p, i) => {
            group.appendChild(svgEl('rect', { class: 'connector__waypoint', x: p.x - 5, y: p.y - 5, width: 10, height: 10, rx: 2, 'data-waypoint-index': i }));
        });
        for (const [end, p] of [['source', base[0]], ['target', base.at(-1)]]) {
            group.appendChild(svgEl('circle', { class: `connector__endpoint connector__endpoint--${end}`, cx: p.x, cy: p.y, r: 6 }));
        }
    }

    remove() {
        this.handles?.remove();
        this.handles = null;
        this.element?.remove();
        this.element = null;
    }

    // ------------------------------------------------------------ JSON

    toJSON() {
        return {
            id: this.id,
            type: this.type,
            diagramType: this.diagramType,
            source: { ...this.source },
            target: { ...this.target },
            waypoints: this.waypoints.map(p => ({ x: p.x, y: p.y })),
            properties: structuredClone(this.properties),
            style: { ...this.style }
        };
    }

    static fromJSON(data, overrides = {}) {
        return new Connection({ ...structuredClone(data), ...overrides });
    }
}
