/**
 * Use Case Diagram Plugin
 */

import { DiagramPlugin } from '../../core/PluginRegistry.js';
import { Shape } from '../../shapes/Shape.js';
import { Rectangle } from '../../utils/geometry.js';
import { actorWidth, drawActor } from '../sequence/SequencePlugin.js';

export class UseCaseActor extends Shape {
    static type = 'ucActor';
    static label = 'Actor';
    static shortcut = 'A';
    static width = 60;
    static height = 80;
    static minWidth = 40;
    static minHeight = 60;
    static properties = { name: 'Actor' };

    draw(pen, w, h) { drawActor(this, pen, w, h); }

    /** Connect to the figure, not to the empty space beside it */
    getOutline() {
        const width = actorWidth(this.width, this.height) + 8;
        return { kind: 'rect', box: new Rectangle(this.x + (this.width - width) / 2, this.y, width, this.height) };
    }

    getTextTarget() {
        return { key: 'name', box: { x: 0, y: this.height - 22, width: this.width, height: 26 } };
    }
}

export class UseCaseShape extends Shape {
    static type = 'usecase';
    static label = 'Use Case';
    static shortcut = 'U';
    static width = 140;
    static height = 60;
    static minWidth = 80;
    static minHeight = 40;
    static outline = 'ellipse';
    static properties = { name: 'Use Case', stereotype: '' };
    static editors = [{ key: 'name', label: 'Name', type: 'text' }, { key: 'stereotype', label: 'Stereotype', type: 'text' }];

    measureContent() { return { width: 0, height: this.titleHeight(this.baseWidth * 0.75, 500) * 1.3 + 8 }; }

    draw(pen, w, h) {
        pen.ellipse(w / 2, h / 2, w / 2, h / 2, { body: true });
        this.drawTitle(pen, w, h / 2, { weight: 500, maxWidth: w * 0.75 });
    }
}

export class SystemBoundary extends Shape {
    static type = 'system';
    static label = 'System';
    static shortcut = 'Y';
    static width = 300;
    static height = 400;
    static minWidth = 100;
    static minHeight = 80;
    static container = true;
    static properties = { name: 'System' };

    draw(pen, w, h) {
        pen.rect(0, 0, w, h, { body: true });
        this.drawTitle(pen, w, 18, { weight: 700 });
    }

    getTextTarget() { return { key: 'name', box: { x: 0, y: 2, width: this.width, height: 30 } }; }
}

export class UseCasePlugin extends DiagramPlugin {
    get id() { return 'usecase'; }
    get name() { return 'Use Case Diagram'; }
    get shapes() { return [UseCaseActor, UseCaseShape, SystemBoundary]; }

    get connectors() {
        return [
            { type: 'ucAssociation', label: 'Association', shortcut: 'S' },
            { type: 'include', label: 'Include', shortcut: 'I', lineStyle: 'dashed', targetArrow: 'open', text: '«include»' },
            { type: 'extend', label: 'Extend', shortcut: 'E', lineStyle: 'dashed', targetArrow: 'open', text: '«extend»' },
            { type: 'generalization', label: 'Generalization', shortcut: 'G', targetArrow: 'triangle' }
        ];
    }

    checkRules(source, target, type) {
        if (source === target) return 'Connect two different elements.';
        if ((type === 'include' || type === 'extend') && (source.type !== 'usecase' || target.type !== 'usecase')) {
            return `«${type}» only joins two use cases.`;
        }
        if (type === 'generalization' && source.type !== target.type) {
            return 'Generalization joins two actors or two use cases.';
        }
        return null;
    }
}
