/**
 * Entity-Relationship Diagram Plugin
 * Entities list their columns; attributes and relationships can also be drawn
 * as separate ovals and diamonds (Chen notation).
 */

import { DiagramPlugin } from '../../core/PluginRegistry.js';
import { Shape } from '../../shapes/Shape.js';
import { CompartmentShape } from '../../shapes/CompartmentShape.js';
import { formatColumn } from '../../utils/members.js';

export class EntityShape extends CompartmentShape {
    static type = 'entity';
    static label = 'Entity';
    static shortcut = 'E';
    static compartments = ['attributes'];
    static properties = {
        name: 'Entity',
        attributes: [{ name: 'id', type: 'INT', isPK: true }, { name: 'name', type: 'VARCHAR', isPK: false }]
    };
    static editors = [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'attributes', label: 'Columns', type: 'list', placeholder: 'PK id: INT', hint: 'Start a line with PK or FK to mark a key.' }
    ];

    formatMember(member) { return formatColumn(member); }
    memberStyle(member) { return member?.isPK ? { weight: 700 } : {}; }
    drawHeader(pen, w, h) { pen.rect(0, 0, w, h, { fill: 'tint', stroke: false }); }
}

export class WeakEntity extends EntityShape {
    static type = 'weakEntity';
    static label = 'Weak Entity';
    static shortcut = 'W';
    static properties = { ...EntityShape.properties, name: 'WeakEntity' };

    draw(pen, w, h) {
        super.draw(pen, w, h);
        const gap = pen.icon ? 12 : 4;
        pen.rect(-gap, -gap, w + gap * 2, h + gap * 2, { fill: 'none' });
    }

    getOutline() {
        return { kind: 'rect', box: this.getBounds().expand(4) };
    }
}

export class AttributeShape extends Shape {
    static type = 'attribute';
    static label = 'Attribute';
    static shortcut = 'A';
    static width = 110;
    static height = 40;
    static minWidth = 60;
    static minHeight = 30;
    static outline = 'ellipse';
    static properties = { name: 'attribute', isKey: false, isMultivalued: false, isDerived: false };
    static editors = [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'isKey', label: 'Key', type: 'checkbox' },
        { key: 'isMultivalued', label: 'Multivalued', type: 'checkbox' },
        { key: 'isDerived', label: 'Derived', type: 'checkbox' }
    ];

    draw(pen, w, h) {
        const { isKey, isMultivalued, isDerived } = this.properties;
        const dash = isDerived ? '5 4' : null;
        pen.ellipse(w / 2, h / 2, w / 2, h / 2, { body: true, dash });
        if (isMultivalued) pen.ellipse(w / 2, h / 2, w / 2 - 4, h / 2 - 4, { fill: 'none', dash });
        this.drawTitle(pen, w, h / 2, { weight: 500, underline: isKey, maxWidth: w * 0.8 });
    }
}

export class RelationshipShape extends Shape {
    static type = 'relationship';
    static label = 'Relationship';
    static shortcut = 'R';
    static width = 120;
    static height = 70;
    static minWidth = 60;
    static minHeight = 40;
    static outline = 'diamond';
    static properties = { name: 'relates', isIdentifying: false };
    static editors = [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'isIdentifying', label: 'Identifying', type: 'checkbox' }
    ];

    draw(pen, w, h) {
        const diamond = (d) => [[w / 2, d], [w - d * w / h, h / 2], [w / 2, h - d], [d * w / h, h / 2]];
        pen.poly(diamond(0), { body: true });
        if (this.properties.isIdentifying) pen.poly(diamond(5), { fill: 'none' });
        this.drawTitle(pen, w, h / 2, { weight: 500, maxWidth: w * 0.65 });
    }
}

export class ERDPlugin extends DiagramPlugin {
    get id() { return 'erd'; }
    get name() { return 'Entity-Relationship Diagram'; }
    get shapes() { return [EntityShape, WeakEntity, AttributeShape, RelationshipShape]; }

    get connectors() {
        return [
            { type: 'erdLink', label: 'Link', shortcut: 'L' },
            { type: 'erdOneToOne', label: 'One to One', shortcut: 'O', sourceArrow: 'one', targetArrow: 'one' },
            { type: 'erdOneToMany', label: 'One to Many', shortcut: 'M', sourceArrow: 'one', targetArrow: 'crowfoot' },
            { type: 'erdManyToMany', label: 'Many to Many', shortcut: 'N', sourceArrow: 'crowfoot', targetArrow: 'crowfoot' }
        ];
    }

    checkRules(source, target, type) {
        if ([source, target].some(s => s.type === 'attribute') && type !== 'erdLink') {
            return 'Use Link to attach an attribute.';
        }
        if (source === target && !source.type.toLowerCase().includes('entity')) return 'Connect two different elements.';
        return null;
    }
}
