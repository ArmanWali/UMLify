/**
 * Component Diagram Plugin
 */

import { DiagramPlugin } from '../../core/PluginRegistry.js';
import { Shape } from '../../shapes/Shape.js';
import { Rectangle } from '../../utils/geometry.js';

const NAME = { key: 'name', label: 'Name', type: 'text' };
const STEREOTYPE = { key: 'stereotype', label: 'Stereotype', type: 'text' };

export class ComponentShape extends Shape {
    static type = 'component';
    static label = 'Component';
    static shortcut = 'C';
    static width = 140;
    static height = 80;
    static minWidth = 80;
    static minHeight = 44;
    static properties = { name: 'Component', stereotype: '' };
    static editors = [NAME, STEREOTYPE];

    measureContent() { return { width: 0, height: this.titleHeight(this.baseWidth - 44) + 14 }; }

    draw(pen, w, h) {
        pen.rect(0, 0, w, h, { body: true });
        const s = pen.icon ? 2.2 : 1;
        const x = w - 22 * s;
        pen.rect(x, 7 * s, 14 * s, 16 * s, { width: 1 });
        pen.rect(x - 4 * s, 10 * s, 8 * s, 4 * s, { width: 1 });
        pen.rect(x - 4 * s, 16 * s, 8 * s, 4 * s, { width: 1 });
        this.drawTitle(pen, w, h / 2, { maxWidth: w - 44 });
    }
}

/** Interface symbols: a small drawing with the name underneath */
class InterfaceSymbol extends Shape {
    static width = 60;
    static height = 48;
    static minWidth = 30;
    static minHeight = 40;

    /** The circle, in local coordinates */
    circle(w, h) {
        const r = Math.min(10, w / 5);
        return { cx: w / 2, cy: r + 2, r };
    }

    getOutline() {
        const { cx, cy, r } = this.circle(this.width, this.height);
        return { kind: 'ellipse', box: new Rectangle(this.x + cx - r, this.y + cy - r, r * 2, r * 2) };
    }

    drawName(pen, w, h) {
        pen.text(this.properties.name, w / 2, h - 8, { size: 12, on: 'canvas', cls: 'shape__text--name' });
        pen.rect(0, 0, w, h, { fill: 'none', stroke: false }).setAttribute('pointer-events', 'all');
    }

    getTextTarget() { return { key: 'name', box: { x: 0, y: this.height - 20, width: this.width, height: 24 } }; }
}

export class InterfaceLollipop extends InterfaceSymbol {
    static type = 'interface';
    static label = 'Interface';
    static shortcut = 'I';
    static properties = { name: 'IInterface' };

    draw(pen, w, h) {
        const { cx, cy, r } = this.circle(w, h);
        pen.ellipse(cx, cy, r, r, { body: true });
        pen.line(cx, cy + r, cx, cy + r + 10);
        this.drawName(pen, w, h);
    }
}

/** Ball on a stick */
export class ProvidedInterface extends InterfaceSymbol {
    static type = 'provided';
    static label = 'Provided';
    static shortcut = 'P';
    static properties = { name: '' };

    draw(pen, w, h) {
        const { cx, cy, r } = this.circle(w, h);
        pen.line(0, cy, cx - r, cy);
        pen.ellipse(cx, cy, r, r, { body: true });
        this.drawName(pen, w, h);
    }
}

/** Socket on a stick */
export class RequiredInterface extends InterfaceSymbol {
    static type = 'required';
    static label = 'Required';
    static shortcut = 'Q';
    static properties = { name: '' };

    draw(pen, w, h) {
        const { cx, cy, r } = this.circle(w, h);
        pen.line(0, cy, cx - r, cy);
        pen.path(`M ${cx} ${cy - r} A ${r} ${r} 0 0 0 ${cx} ${cy + r}`, { fill: 'none', body: true });
        this.drawName(pen, w, h);
    }
}

export class PortShape extends Shape {
    static type = 'port';
    static label = 'Port';
    static shortcut = 'O';
    static width = 16;
    static height = 16;
    static minWidth = 10;
    static minHeight = 10;
    static properties = { name: '' };

    draw(pen, w, h) {
        pen.rect(0, 0, w, h, { body: true });
        pen.text(this.properties.name, w / 2, h + 10, { size: 11, on: 'canvas', cls: 'shape__text--name' });
    }

    getTextTarget() { return { key: 'name', box: { x: -32, y: this.height - 2, width: 80, height: 24 } }; }
}

export class ArtifactShape extends Shape {
    static type = 'artifact';
    static label = 'Artifact';
    static shortcut = 'A';
    static width = 120;
    static height = 70;
    static minWidth = 70;
    static minHeight = 44;
    static properties = { name: 'artifact.jar', stereotype: 'artifact' };
    static editors = [NAME, STEREOTYPE];

    draw(pen, w, h) {
        pen.rect(0, 0, w, h, { body: true });
        const s = pen.icon ? 2 : 1;
        const x = w - 20 * s;
        pen.path(`M ${x} ${6 * s} H ${x + 9 * s} L ${x + 13 * s} ${10 * s} V ${22 * s} H ${x} Z`, { width: 1 });
        this.drawTitle(pen, w, h / 2, { maxWidth: w - 44 });
    }
}

/** Deployment node: a box in perspective that holds components */
export class NodeShape extends Shape {
    static type = 'node';
    static label = 'Node';
    static shortcut = 'N';
    static width = 240;
    static height = 180;
    static minWidth = 90;
    static minHeight = 80;
    static container = true;
    static properties = { name: 'Node', stereotype: '' };
    static editors = [NAME, STEREOTYPE];

    draw(pen, w, h) {
        const d = pen.icon ? w * 0.12 : 14;
        pen.poly([[0, d], [d, 0], [w, 0], [w, h - d], [w - d, h], [0, h]], { body: true });
        pen.path(`M 0 ${d} H ${w - d} V ${h} M ${w - d} ${d} L ${w} 0`, { fill: 'none', width: 1 });
        this.drawTitle(pen, w - d, d + 8 + this.titleHeight(w - d - 16) / 2, { weight: 700 });
    }

    getTextTarget() { return { key: 'name', box: { x: 0, y: 14, width: this.width - 14, height: 30 } }; }
}

export class ComponentPlugin extends DiagramPlugin {
    get id() { return 'component'; }
    get name() { return 'Component Diagram'; }

    get shapes() {
        return [ComponentShape, InterfaceLollipop, ProvidedInterface, RequiredInterface, PortShape, ArtifactShape, NodeShape];
    }

    get connectors() {
        return [
            { type: 'compAssociation', label: 'Connector', shortcut: 'S' },
            { type: 'compDependency', label: 'Dependency', shortcut: 'D', lineStyle: 'dashed', targetArrow: 'open' },
            { type: 'compAssembly', label: 'Assembly', shortcut: 'M', middle: 'assembly' },
            { type: 'compDelegation', label: 'Delegation', shortcut: 'G', targetArrow: 'open', text: '«delegate»' },
            { type: 'compRealization', label: 'Realization', shortcut: 'R', lineStyle: 'dashed', targetArrow: 'triangle' }
        ];
    }

    checkRules(source, target) {
        return source === target ? 'Connect two different elements.' : null;
    }
}
