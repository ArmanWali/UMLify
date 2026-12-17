/**
 * PackageShape - tabbed folder, used by Class and Package diagrams
 */

import { Shape } from './Shape.js';
import { Point } from '../utils/geometry.js';

const TAB = 20;

export class PackageShape extends Shape {
    static type = 'package';
    static label = 'Package';
    static shortcut = 'P';
    static width = 200;
    static height = 120;
    static minWidth = 90;
    static minHeight = 70;
    static container = true;
    static properties = { name: 'Package', stereotype: '' };
    static editors = [{ key: 'name', label: 'Name', type: 'text' }, { key: 'stereotype', label: 'Stereotype', type: 'text' }];

    draw(pen, w, h) {
        const tab = this.#tabWidth(w);
        const top = pen.icon ? h * 0.18 : TAB;
        pen.rect(0, 0, tab, top);
        pen.rect(0, top, w, h - top, { body: true });
        this.drawTitle(pen, w, top + 10 + this.titleHeight(w - 16) / 2, { weight: 700 });
        this.drawMark(pen, w, top);
    }

    #tabWidth(w) { return Math.min(w * 0.4, 90); }

    /** Beside the tab, the top edge is lower */
    exitPoint(from, dx, dy) {
        const p = super.exitPoint(from, dx, dy);
        if (dy < 0 && p.y <= this.y && p.x > this.x + this.#tabWidth(this.width)) {
            return new Point(p.x - (dx / dy) * -TAB, this.y + TAB);
        }
        return p;
    }

    /** Extra symbol in the top right corner */
    drawMark() { }

    getTextTarget() {
        return { key: 'name', box: { x: 0, y: 22, width: this.width, height: 30 } };
    }
}
