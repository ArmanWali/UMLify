/**
 * Sequence Diagram Plugin
 */

import { DiagramPlugin } from '../../core/PluginRegistry.js';
import { Shape } from '../../shapes/Shape.js';
import { textWidth } from '../../shapes/draw.js';
import { Point, Rectangle } from '../../utils/geometry.js';

/** A participant with a dashed lifeline below its head */
class LifelineShape extends Shape {
    static extraFields = ['lifelineLength'];

    constructor(options = {}) {
        super(options);
        this.lifelineLength = options.lifelineLength ?? 300;
    }

    drawLifeline(pen, w, h) {
        if (pen.icon) return;
        pen.line(w / 2, h, w / 2, h + this.lifelineLength, { dash: '6 5', width: 1.2 })
            .classList.add('lifeline');
        // Wide invisible line, so the thin lifeline is easy to hit
        const hit = pen.line(w / 2, h, w / 2, h + this.lifelineLength, { width: 22 });
        hit.setAttribute('class', 'lifeline-hit');
        hit.setAttribute('stroke', 'transparent');
        hit.removeAttribute('stroke-dasharray');
    }

    getVisualBounds() {
        return new Rectangle(this.x, this.y, this.width, this.height + this.lifelineLength);
    }

    /** Activation bars and destroy marks placed on the lifeline move with it */
    carries(other) {
        if (other.type !== 'activation' && other.type !== 'destroy') return false;
        const line = this.getBounds().centerX;
        const top = this.y + this.height;
        return Math.abs(other.getBounds().centerX - line) <= 12 && other.y < top + this.lifelineLength + 20 && other.y + other.height > top;
    }

    /** Messages attach at a height on the lifeline */
    getPointAtY(y) {
        const top = this.y + this.height;
        return new Point(this.x + this.width / 2, Math.max(top, Math.min(y, top + this.lifelineLength)));
    }
}

export class SequenceObject extends LifelineShape {
    static type = 'object';
    static label = 'Lifeline';
    static shortcut = 'L';
    static width = 120;
    static height = 50;
    static minWidth = 60;
    static minHeight = 30;
    static properties = { name: 'Object', stereotype: '' };
    static editors = [{ key: 'name', label: 'Name', type: 'text' }, { key: 'stereotype', label: 'Stereotype', type: 'text' }];

    measureContent() { return { width: 0, height: this.titleHeight(this.baseWidth - 16) + 12 }; }

    draw(pen, w, h) {
        this.drawLifeline(pen, w, h);
        pen.rect(0, 0, w, h, { rx: 4, body: true });
        this.drawTitle(pen, w, h / 2, { underline: true });
    }
}

const NAME_HEIGHT = 18;

/** Width of the stick figure in a w x h box */
export function actorWidth(w, h) {
    return Math.min((h - NAME_HEIGHT) / 5, w / 3.2) * 2.6;
}

/** Stick figure with its name below, filling a w x h box */
export function drawActor(shape, pen, w, h) {
    const nameHeight = pen.icon ? 0 : NAME_HEIGHT;
    const body = h - nameHeight;
    const unit = Math.min(body / 5, w / 3.2);
    const cx = w / 2;
    const r = unit * 0.85;
    const neck = r * 2;
    const hip = neck + unit * 1.6;
    pen.ellipse(cx, r, r, r, { body: true });
    pen.path(`M ${cx} ${neck} V ${hip} M ${cx - unit * 1.3} ${neck + unit * 0.55} H ${cx + unit * 1.3}
        M ${cx - unit * 1.1} ${body - 2} L ${cx} ${hip} L ${cx + unit * 1.1} ${body - 2}`, { fill: 'none' });
    pen.text(shape.properties.name, cx, h - 8, { weight: 600, on: 'canvas', cls: 'shape__text--name' });
    // Make the gaps between the limbs clickable too
    pen.rect(0, 0, w, h, { fill: 'none', stroke: false }).setAttribute('pointer-events', 'all');
}

export class SequenceActor extends LifelineShape {
    static type = 'actor';
    static label = 'Actor';
    static shortcut = 'A';
    static width = 60;
    static height = 80;
    static minWidth = 40;
    static minHeight = 60;
    static properties = { name: 'Actor' };

    draw(pen, w, h) {
        this.drawLifeline(pen, w, h);
        drawActor(this, pen, w, h);
    }

    getTextTarget() {
        return { key: 'name', box: { x: 0, y: this.height - 22, width: this.width, height: 26 } };
    }
}

export class BoundaryObject extends LifelineShape {
    static type = 'boundary';
    static label = 'Boundary';
    static shortcut = 'D';
    static width = 100;
    static height = 60;
    static minWidth = 50;
    static minHeight = 50;
    static properties = { name: 'Boundary' };

    draw(pen, w, h) {
        this.drawLifeline(pen, w, h);
        const r = Math.min((h - (pen.icon ? 4 : 20)) / 2, w / 3);
        const cx = w / 2;
        pen.ellipse(cx, r + 1, r, r, { body: true });
        pen.path(`M ${cx - r - 12} 1 V ${r * 2 + 1} M ${cx - r - 12} ${r + 1} H ${cx - r}`, { fill: 'none' });
        pen.text(this.properties.name, cx, h - 8, { weight: 600, on: 'canvas', cls: 'shape__text--name' });
        pen.rect(0, 0, w, h, { fill: 'none', stroke: false }).setAttribute('pointer-events', 'all');
    }

    getTextTarget() {
        return { key: 'name', box: { x: 0, y: this.height - 22, width: this.width, height: 26 } };
    }
}

export class ActivationBar extends Shape {
    static type = 'activation';
    static label = 'Activation';
    static shortcut = 'B';
    static width = 16;
    static height = 80;
    static minWidth = 10;
    static minHeight = 20;
    static properties = {};
    static editors = [];

    draw(pen, w, h) {
        pen.rect(0, 0, w, h, { body: true });
        pen.rect(0, 0, w, h, { fill: 'tint', stroke: false });
    }

    /** Messages attach at a height on the side facing the other end */
    getPointAtY(y, towards) {
        const left = towards && towards.x < this.x + this.width / 2;
        return new Point(left ? this.x : this.x + this.width, Math.max(this.y, Math.min(y, this.y + this.height)));
    }
}

export class CombinedFragment extends Shape {
    static type = 'fragment';
    static label = 'Fragment';
    static shortcut = 'F';
    static width = 320;
    static height = 160;
    static minWidth = 100;
    static minHeight = 60;
    static container = true;
    static properties = { operator: 'alt', guard: '[condition]', elseGuard: '[else]' };
    static editors = [
        {
            key: 'operator', label: 'Operator', type: 'select',
            options: ['alt', 'opt', 'loop', 'par', 'break', 'critical', 'neg', 'ref', 'seq', 'strict', 'assert', 'ignore', 'consider']
        },
        { key: 'guard', label: 'Guard', type: 'text' },
        { key: 'elseGuard', label: 'Second guard (alt, par)', type: 'text' }
    ];

    draw(pen, w, h) {
        const { operator, guard, elseGuard } = this.properties;
        const tab = pen.icon ? w * 0.35 : textWidth(operator, 12, 700) + 26;
        const tabHeight = pen.icon ? h * 0.3 : 22;
        pen.rect(0, 0, w, h, { body: true });
        pen.path(`M 0 0 H ${tab} V ${tabHeight - 8} L ${tab - 8} ${tabHeight} H 0 Z`);
        pen.text(operator, 10, 11, { size: 12, weight: 700, anchor: 'start' });
        pen.text(guard, tab + 10, 11, { size: 12, anchor: 'start', maxWidth: w - tab - 16 });
        if (operator === 'alt' || operator === 'par') {
            pen.line(0, h / 2, w, h / 2, { dash: '7 5', width: 1.2 });
            pen.text(elseGuard, 10, h / 2 + 13, { size: 12, anchor: 'start', maxWidth: w - 20 });
        }
    }

    getTextTarget(point) {
        const lower = point && point.y > this.height / 2 && ['alt', 'par'].includes(this.properties.operator);
        return { key: lower ? 'elseGuard' : 'guard', box: { x: 0, y: lower ? this.height / 2 : 0, width: this.width, height: 26 } };
    }
}

export class DestroyMarker extends Shape {
    static type = 'destroy';
    static label = 'Destroy';
    static shortcut = 'X';
    static width = 24;
    static height = 24;
    static minWidth = 12;
    static minHeight = 12;
    static properties = {};
    static editors = [];

    draw(pen, w, h) {
        pen.path(`M 2 2 L ${w - 2} ${h - 2} M ${w - 2} 2 L 2 ${h - 2}`, { fill: 'none', width: 2.5, body: true });
        pen.rect(0, 0, w, h, { fill: 'none', stroke: false }).setAttribute('pointer-events', 'all');
    }
}

export class MessageEndpoint extends Shape {
    static type = 'endpoint';
    static label = 'Found/Lost';
    static shortcut = 'E';
    static width = 16;
    static height = 16;
    static minWidth = 10;
    static minHeight = 10;
    static outline = 'ellipse';
    static properties = {};
    static editors = [];

    draw(pen, w, h) { pen.ellipse(w / 2, h / 2, w / 2, h / 2, { fill: 'ink', body: true }); }
}

export class SequencePlugin extends DiagramPlugin {
    get id() { return 'sequence'; }
    get name() { return 'Sequence Diagram'; }

    get shapes() {
        return [SequenceObject, SequenceActor, ActivationBar, CombinedFragment, DestroyMarker, MessageEndpoint, BoundaryObject];
    }

    get connectors() {
        return [
            { type: 'syncMessage', label: 'Sync Message', shortcut: 'M', targetArrow: 'filled' },
            { type: 'asyncMessage', label: 'Async Message', shortcut: 'N', targetArrow: 'open' },
            { type: 'returnMessage', label: 'Return', shortcut: 'R', lineStyle: 'dashed', targetArrow: 'open' },
            { type: 'selfMessage', label: 'Self Call', shortcut: 'S', targetArrow: 'filled', self: true }
        ];
    }

    checkRules(source, target, type) {
        if ([source, target].some(s => s.type === 'fragment' || s.type === 'destroy')) {
            return 'Messages go between lifelines, activations or found/lost points.';
        }
        if (type === 'selfMessage') {
            return typeof source.getPointAtY === 'function' ? null : 'A self call starts on a lifeline.';
        }
        return source === target ? 'Use Self Call for a message to the same lifeline.' : null;
    }
}
