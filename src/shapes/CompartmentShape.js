/**
 * CompartmentShape - a title box followed by lists of members
 * (classes, interfaces, enumerations, ER entities). It grows to fit its text.
 */

import { Shape } from './Shape.js';
import { textWidth } from './draw.js';

const ROW = 18;
const PAD = 8;

export class CompartmentShape extends Shape {
    static width = 160;
    static height = 80;
    static minWidth = 80;

    /** Shown in the toolbox icon */
    static iconLetter = null;

    /** Property keys of the lists, top to bottom */
    static compartments = [];

    /** One member as display text; override for structured members */
    formatMember(member) { return String(member); }

    memberStyle(member) { return {}; }

    titleBoxHeight() { return this.properties.stereotype ? 44 : 34; }

    compartmentHeight(key) { return Math.max(1, (this.properties[key] || []).length) * ROW + PAD; }

    measureContent() {
        const { name, stereotype } = this.properties;
        let width = Math.max(textWidth(name, 13, 700), stereotype ? textWidth(`«${stereotype}»`, 11) : 0) + 24;
        let height = this.titleBoxHeight();
        for (const key of this.constructor.compartments) {
            for (const m of this.properties[key] || []) {
                width = Math.max(width, textWidth(this.formatMember(m), 12, this.memberStyle(m).weight) + 20);
            }
            height += this.compartmentHeight(key);
        }
        return { width, height };
    }

    draw(pen, w, h) {
        const top = this.titleBoxHeight();
        pen.rect(0, 0, w, h, { body: true });
        this.drawHeader(pen, w, top);
        pen.iconLetter(this.constructor.iconLetter, w / 2, top / 2 + 1, 34);
        this.drawTitle(pen, w, top / 2, { weight: 700, italic: !!this.properties.isAbstract, maxWidth: Infinity });

        let y = top;
        for (const key of this.constructor.compartments) {
            pen.line(0, y, w, y, { width: 1 });
            (this.properties[key] || []).forEach((member, i) => {
                pen.text(this.formatMember(member), 10, y + PAD / 2 + ROW * (i + 0.5), {
                    size: 12, anchor: 'start', cls: `shape__member shape__member--${key}`, ...this.memberStyle(member)
                });
            });
            y += this.compartmentHeight(key);
        }
    }

    drawHeader() { }

    getTextTarget(point) {
        let y = this.titleBoxHeight();
        if (point && point.y > y) {
            const keys = this.constructor.compartments;
            for (const [i, key] of keys.entries()) {
                const last = i === keys.length - 1;
                const height = last ? this.height - y : this.compartmentHeight(key);
                if (point.y <= y + height) {
                    return { key, list: true, box: { x: 0, y, width: this.width, height } };
                }
                y += height;
            }
        }
        return { key: 'name', box: { x: 0, y: 2, width: this.width, height: this.titleBoxHeight() - 4 } };
    }
}
