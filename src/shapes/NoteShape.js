/**
 * NoteShape - a comment with a folded corner, available in every diagram
 */

import { Shape } from './Shape.js';
import { wrapText, LINE_HEIGHT } from './draw.js';

export class NoteShape extends Shape {
    static type = 'note';
    static label = 'Note';
    static shortcut = 'T';
    static width = 140;
    static height = 60;
    static minWidth = 60;
    static minHeight = 40;
    static properties = { name: 'Note' };
    static editors = [{ key: 'name', label: 'Text', type: 'textarea' }];

    #lines(width) { return wrapText(this.properties.name, width - 28, 12); }

    measureContent() {
        const width = Math.max(this.baseWidth, NoteShape.minWidth);
        return { width: 0, height: this.#lines(width).length * 12 * LINE_HEIGHT + 18 };
    }

    draw(pen, w, h) {
        const fold = 12;
        pen.path(`M 0 0 H ${w - fold} L ${w} ${fold} V ${h} H 0 Z`, { body: true });
        pen.path(`M ${w - fold} 0 V ${fold} H ${w}`, { fill: 'none' });
        this.#lines(w).forEach((line, i) => {
            pen.text(line, 10, 17 + i * 12 * LINE_HEIGHT, { size: 12, anchor: 'start' });
        });
    }

    getTextTarget() {
        return { key: 'name', multiline: true, box: { x: 0, y: 0, width: this.width, height: this.height } };
    }
}
