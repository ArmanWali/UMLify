/**
 * PropertiesPanel - form for the selection. The fields come from each shape's
 * `editors`; every change is an undoable command.
 */

import { EventBus, Events } from '../core/EventBus.js';
import { CommandManager } from '../core/CommandManager.js';
import { PluginRegistry } from '../core/PluginRegistry.js';
import { Connection } from '../shapes/Connection.js';
import { LINE_ENDS } from '../shapes/draw.js';
import { formatList, parseList, usesColumns } from '../utils/members.js';
import {
    MoveShapesCommand, ResizeShapeCommand, ReverseConnectionCommand, SetShapeFieldCommand,
    UpdatePropertyCommand, UpdateStyleCommand, UpdateWaypointsCommand
} from '../commands/Commands.js';

function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v !== null && v !== undefined) node.setAttribute(k, v);
    }
    node.append(...children);
    return node;
}

let fieldId = 0;

export class PropertiesPanel {
    /** @param {() => Diagram} getDiagram */
    constructor(getDiagram) {
        this.getDiagram = getDiagram;
        this.form = document.getElementById('properties-form');
        this.title = document.getElementById('properties-title');
        this.eventBus = EventBus.getInstance();
        this.commandManager = CommandManager.getInstance();
        this.element = null;
        this.refreshers = [];

        this.form.addEventListener('submit', e => e.preventDefault());
        this.eventBus.on(Events.SELECTION_CHANGED, selection => this.build(selection));
        this.eventBus.on(Events.SHAPE_UPDATED, ({ shape }) => { if (shape === this.element) this.refresh(); });
        this.eventBus.on(Events.SHAPES_MOVED, ({ shapes }) => { if (shapes.includes(this.element)) this.refresh(); });
        this.eventBus.on(Events.CONNECTION_UPDATED, ({ connection }) => { if (connection === this.element) this.refresh(); });
        this.build({ shapes: [], connections: [], count: 0, primary: null });
    }

    refresh() { this.refreshers.forEach(fn => fn()); }

    run(command) { this.commandManager.execute(command); }

    action(action) { this.eventBus.emit(Events.APP_ACTION, { action }); }

    // ------------------------------------------------------------ building blocks

    section(title) {
        const section = el('section', { class: 'panel__section' });
        if (title) section.append(el('h3', {}, title));
        this.form.append(section);
        return section;
    }

    row(parent) {
        const row = el('div', { class: 'field-row' });
        parent.append(row);
        return row;
    }

    /**
     * @param {Object} field - { label, type, get, set, options, placeholder, hint }
     */
    field(parent, { label, type = 'text', get, set, options, placeholder, hint }) {
        const id = `field-${++fieldId}`;
        let input;
        if (type === 'select') {
            input = el('select', { id }, ...options.map(o => {
                const [value, text] = Array.isArray(o) ? o : [o, o];
                return el('option', { value }, text);
            }));
        } else if (type === 'textarea' || type === 'list') {
            input = el('textarea', { id, rows: type === 'list' ? 4 : 3, placeholder, spellcheck: type === 'list' ? 'false' : null });
        } else {
            input = el('input', { id, type, placeholder });
        }
        const isCheckbox = type === 'checkbox';
        const labelEl = el('label', { for: id }, label);
        parent.append(el('div', { class: `field${isCheckbox ? ' field--check' : ''}` }, ...(isCheckbox ? [input, labelEl] : [labelEl, input])));
        if (hint) input.after(el('p', { class: 'hint' }, hint));

        const refresh = (force) => {
            if (isCheckbox) input.checked = !!get();
            else if (force || document.activeElement !== input) input.value = get() ?? '';
        };
        input.addEventListener('change', () => {
            set(isCheckbox ? input.checked : input.value);
            refresh(true); // show what was actually stored
        });
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter' && input.tagName === 'INPUT') input.blur();
            if (e.key === 'Escape') {
                refresh(true);
                input.blur();
            }
        });
        refresh(true);
        this.refreshers.push(refresh);
    }

    button(parent, label, onClick, className = 'btn') {
        const button = el('button', { type: 'button', class: className }, label);
        button.addEventListener('click', onClick);
        parent.append(button);
        return button;
    }

    // ------------------------------------------------------------ changes

    setProperty(element, key, value) {
        if (JSON.stringify(element.properties[key] ?? '') !== JSON.stringify(value)) {
            this.run(new UpdatePropertyCommand(element, key, value));
        }
    }

    setStyle(element, key, value) {
        if (element.style[key] !== value) this.run(new UpdateStyleCommand(element, { [key]: value }));
    }

    #number(value, then) {
        const n = Math.round(Number(value));
        if (value !== '' && Number.isFinite(n)) then(n);
    }

    move(shape, axis, value) {
        this.#number(value, n => {
            const d = n - shape[axis];
            const diagram = this.getDiagram();
            if (d) this.run(new MoveShapesCommand(diagram, diagram.withContents([shape]), axis === 'x' ? d : 0, axis === 'y' ? d : 0));
        });
    }

    resize(shape, side, value) {
        this.#number(value, n => {
            const before = shape.getBaseBounds();
            const after = { ...before, [side]: Math.max(n, shape.getMinSize()[side]) };
            if (after[side] !== shape[side]) this.run(new ResizeShapeCommand(shape, before, after));
        });
    }

    // ------------------------------------------------------------ forms

    build({ shapes, connections, count, primary }) {
        // A field still being edited belongs to the old selection: commit it first
        if (this.form.contains(document.activeElement)) document.activeElement.blur();
        this.form.replaceChildren();
        this.refreshers = [];
        this.element = primary;
        document.body.classList.toggle('has-selection', count > 0);

        if (!count) {
            this.title.textContent = 'Properties';
            this.form.append(el('p', { class: 'panel__empty' }, 'Select an element to edit its text, size, colors and connections.'));
        } else if (primary instanceof Connection) this.buildConnection(primary);
        else if (primary) this.buildShape(primary);
        else this.buildMultiple(shapes, connections);
    }

    buildShape(shape) {
        this.title.textContent = shape.constructor.label;
        const { editors } = shape.constructor;
        if (editors.length) {
            const section = this.section();
            for (const editor of editors) {
                const { key } = editor;
                const list = editor.type === 'list';
                this.field(section, {
                    ...editor,
                    label: list ? `${editor.label} (one per line)` : editor.label,
                    get: () => (list ? formatList(shape.properties[key]) : shape.properties[key]),
                    set: v => {
                        if (list) v = parseList(v, usesColumns(shape));
                        if (key === 'stereotype') v = v.replace(/[«»<>]/g, '').trim();
                        this.setProperty(shape, key, v);
                    }
                });
            }
        }

        const layout = this.section('Position and size');
        const at = this.row(layout);
        this.field(at, { label: 'X', type: 'number', get: () => Math.round(shape.x), set: v => this.move(shape, 'x', v) });
        this.field(at, { label: 'Y', type: 'number', get: () => Math.round(shape.y), set: v => this.move(shape, 'y', v) });
        const size = this.row(layout);
        this.field(size, { label: 'Width', type: 'number', get: () => Math.round(shape.width), set: v => this.resize(shape, 'width', v) });
        this.field(size, { label: 'Height', type: 'number', get: () => Math.round(shape.height), set: v => this.resize(shape, 'height', v) });
        if (typeof shape.lifelineLength === 'number') {
            this.field(layout, {
                label: 'Lifeline length',
                type: 'number',
                get: () => shape.lifelineLength,
                set: v => this.#number(v, n => {
                    const length = Math.max(40, n);
                    if (length !== shape.lifelineLength) this.run(new SetShapeFieldCommand(shape, 'lifelineLength', shape.lifelineLength, length));
                })
            });
        }

        this.#colors(this.section('Style'), shape, [['fill', 'Fill'], ['stroke', 'Line']]);
        this.#actions(true);
    }

    buildConnection(conn) {
        const plugin = PluginRegistry.getInstance().get(conn.diagramType);
        this.title.textContent = plugin.getConnector(conn.type)?.label || 'Connector';
        const isMessage = conn.diagramType === 'sequence' && conn.type !== 'noteAnchor';
        const text = this.section();
        const property = (parent, key, label, placeholder) => this.field(parent, {
            label, placeholder, get: () => conn.properties[key], set: v => this.setProperty(conn, key, v)
        });
        property(text, 'label', isMessage ? 'Message' : 'Label', isMessage ? 'operation(args)' : '');
        if (isMessage) property(text, 'sequenceNumber', 'Number', '1.1');
        else {
            const ends = this.row(text);
            property(ends, 'sourceLabel', 'Start label', '1');
            property(ends, 'targetLabel', 'End label', '0..*');
        }

        const line = this.section('Line');
        const choice = (parent, key, label, options) => this.field(parent, {
            label, type: 'select', options, get: () => conn.style[key], set: v => this.setStyle(conn, key, v)
        });
        const look = this.row(line);
        choice(look, 'lineStyle', 'Style', [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']]);
        if (!isMessage) choice(look, 'routing', 'Route', [['straight', 'Straight'], ['orthogonal', 'Right angles']]);
        const ends = this.row(line);
        choice(ends, 'sourceArrow', 'Start', LINE_ENDS);
        choice(ends, 'targetArrow', 'End', LINE_ENDS);
        this.#colors(line, conn, [['stroke', 'Color']]);

        if (!conn.isSelfLoop()) {
            const actions = this.section();
            this.button(actions, 'Swap direction', () => this.run(new ReverseConnectionCommand(conn)));
            const straighten = this.button(actions, 'Remove bends', () => this.run(new UpdateWaypointsCommand(conn, conn.waypoints, [], 'Remove bends')));
            const refresh = () => { straighten.disabled = !conn.waypoints.length; };
            refresh();
            this.refreshers.push(refresh);
            actions.append(el('p', { class: 'hint' }, 'Drag a green dot on the line to bend it. Double-click a bend to remove it.'));
        }
        this.#actions(false);
    }

    buildMultiple(shapes, connections) {
        this.title.textContent = `${shapes.length + connections.length} selected`;
        if (shapes.length > 1) {
            const align = this.section('Align');
            const grid = el('div', { class: 'button-grid' });
            align.append(grid);
            for (const [action, label] of [
                ['alignLeft', 'Left'], ['alignCenter', 'Center'], ['alignRight', 'Right'],
                ['alignTop', 'Top'], ['alignMiddle', 'Middle'], ['alignBottom', 'Bottom']
            ]) this.button(grid, label, () => this.action(action), 'btn btn--small');
        }
        if (shapes.length > 2) {
            const space = this.section('Space evenly');
            const grid = el('div', { class: 'button-grid button-grid--two' });
            space.append(grid);
            this.button(grid, 'Across', () => this.action('distributeX'), 'btn btn--small');
            this.button(grid, 'Down', () => this.action('distributeY'), 'btn btn--small');
        }
        this.#actions(shapes.length > 0);
    }

    #colors(parent, element, fields) {
        const row = this.row(parent);
        for (const [key, label] of fields) {
            this.field(row, { label, type: 'color', get: () => element.style[key].toLowerCase(), set: v => this.setStyle(element, key, v.toUpperCase()) });
        }
    }

    #actions(canDuplicate) {
        const grid = el('div', { class: 'button-grid button-grid--two' });
        this.section().append(grid);
        if (canDuplicate) this.button(grid, 'Duplicate', () => this.action('duplicate'));
        this.button(grid, 'Delete', () => this.action('delete'), 'btn btn--danger');
    }
}
