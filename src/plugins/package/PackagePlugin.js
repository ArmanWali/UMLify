/**
 * Package Diagram Plugin
 */

import { DiagramPlugin } from '../../core/PluginRegistry.js';
import { Shape } from '../../shapes/Shape.js';
import { PackageShape } from '../../shapes/PackageShape.js';

export class SubsystemShape extends PackageShape {
    static type = 'subsystem';
    static label = 'Subsystem';
    static shortcut = 'S';
    static properties = { name: 'Subsystem', stereotype: 'subsystem' };
    drawMark(pen, w, top) {
        const s = pen.icon ? 2.4 : 1;
        const x = w - 22 * s;
        const y = top + 6 * s;
        pen.path(`M ${x} ${y + 12 * s} V ${y + 6 * s} H ${x + 12 * s} V ${y + 12 * s} M ${x + 6 * s} ${y + 6 * s} V ${y}`, { fill: 'none', width: 1.2 });
    }
}

export class ModelShape extends PackageShape {
    static type = 'model';
    static label = 'Model';
    static shortcut = 'O';
    static properties = { name: 'Model', stereotype: 'model' };
    drawMark(pen, w, top) {
        const s = pen.icon ? 2.4 : 1;
        const x = w - 22 * s;
        const y = top + 6 * s;
        pen.poly([[x, y + 12 * s], [x + 7 * s, y], [x + 14 * s, y + 12 * s]], { width: 1.2 });
    }
}

export class ProfileShape extends PackageShape {
    static type = 'profile';
    static label = 'Profile';
    static shortcut = 'F';
    static properties = { name: 'Profile', stereotype: 'profile' };
    drawMark(pen, w, top) {
        const s = pen.icon ? 2.4 : 1;
        pen.ellipse(w - 15 * s, top + 13 * s, 6 * s, 6 * s, { width: 1.2 });
    }
}

export class NamespaceShape extends Shape {
    static type = 'namespace';
    static label = 'Namespace';
    static shortcut = 'N';
    static width = 180;
    static height = 100;
    static minWidth = 80;
    static minHeight = 50;
    static container = true;
    static properties = { name: 'Namespace' };
    draw(pen, w, h) {
        pen.rect(0, 0, w, h, { dash: '7 5', body: true });
        this.drawTitle(pen, w, 10 + this.titleHeight(w - 16) / 2);
    }
    getTextTarget() { return { key: 'name', box: { x: 0, y: 2, width: this.width, height: 30 } }; }
}

export class PackagePlugin extends DiagramPlugin {
    get id() { return 'package'; }
    get name() { return 'Package Diagram'; }
    get shapes() { return [PackageShape, SubsystemShape, ModelShape, ProfileShape, NamespaceShape]; }

    get connectors() {
        const dashed = { lineStyle: 'dashed', targetArrow: 'open' };
        return [
            { type: 'pkgDependency', label: 'Dependency', shortcut: 'D', ...dashed },
            { type: 'pkgImport', label: 'Import', shortcut: 'I', ...dashed, text: '«import»' },
            { type: 'pkgAccess', label: 'Access', shortcut: 'A', ...dashed, text: '«access»' },
            { type: 'pkgMerge', label: 'Merge', shortcut: 'M', ...dashed, text: '«merge»' },
            { type: 'pkgContainment', label: 'Containment', shortcut: 'C', sourceArrow: 'circle-plus' }
        ];
    }

    checkRules(source, target) {
        return source === target ? 'Connect two different packages.' : null;
    }
}
