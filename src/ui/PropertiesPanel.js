/**
 * Properties Panel UI Component
 *
 * Builds a form for the current selection:
 *  - a shape: its text properties (from the plugin's property editors plus any
 *    other properties it has), lists such as class attributes/methods, geometry and colours
 *  - a connection: label, end labels (multiplicities), line style, routing, arrowheads
 *  - several shapes: alignment and distribution
 * Every change is executed as a Command, so it can be undone.
 */

import { EventBus, Events } from '../core/EventBus.js';
import { PluginRegistry } from '../core/PluginRegistry.js';
import { CommandManager } from '../core/CommandManager.js';
import { Connection } from '../shapes/Connection.js';
import {
    UpdatePropertyCommand,
    UpdateStyleCommand,
    ResizeShapeCommand,
    SetShapeFieldCommand,
    UpdateWaypointsCommand,
    ReverseConnectionCommand
} from '../commands/Commands.js';

/** Shape types where a «stereotype» is meaningful even if empty */
const STEREOTYPE_TYPES = new Set([
    'class', 'interface', 'component', 'object', 'boundary', 'package', 'subsystem',
    'model', 'profile', 'usecase', 'ucActor', 'actor', 'entity', 'artifact', 'namespace'
]);

/** Fixed choices for some property keys */
const SELECT_OPTIONS = {
    operator: ['alt', 'opt', 'loop', 'par', 'break', 'critical', 'neg', 'ref', 'seq', 'strict', 'assert', 'ignore', 'consider']
};

const LINE_STYLES = [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']];
const ROUTINGS = [['straight', 'Straight'], ['orthogonal', 'Orthogonal']];
const ARROWS = [
    ['none', 'None'], ['filled', 'Filled arrow'], ['open', 'Open arrow'],
    ['triangle', 'Hollow triangle'], ['diamond', 'Hollow diamond'], ['diamond-filled', 'Filled diamond']
];

/** "isMultivalued" -> "Multivalued", "entryAction" -> "Entry action" */
function humanize(key) {
    const words = key.replace(/^is(?=[A-Z])/, '').replace(/([A-Z])/g, ' $1').trim();
    return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (k === 'text') node.textContent = v;
        else if (k === 'className') node.className = v;
        else node.setAttribute(k, v);
    }
    children.forEach(c => node.appendChild(c));
    return node;
}

let fieldCounter = 0;

export class PropertiesPanel {
    constructor() {
        this.container = document.getElementById('properties-panel');
        this.content = document.getElementById('properties-content');
        this.form = document.getElementById('properties-form');
        this.emptyState = this.content.querySelector('.properties__empty');

        this.currentElement = null;
        this.selection = { shapes: [], connections: [] };
        this.refreshers = [];

        this.eventBus = EventBus.getInstance();
        this.pluginRegistry = PluginRegistry.getInstance();
        this.commandManager = CommandManager.getInstance();

        this.init();
    }

    init() {
        this.eventBus.on(Events.SELECTION_CHANGED, this.handleSelectionChanged.bind(this));
        this.eventBus.on(Events.SHAPE_UPDATED, ({ shape }) => {
            if (this.currentElement === shape) this.refreshProperties();
        });
        this.eventBus.on(Events.CONNECTION_UPDATED, ({ connection }) => {
            if (this.currentElement === connection) this.refreshProperties();
        });

        this.form.addEventListener('submit', (e) => e.preventDefault());

        const collapseBtn = document.getElementById('btn-collapse-properties');
        if (collapseBtn) {
            collapseBtn.addEventListener('click', () => this.toggleCollapse());
        }
    }

    handleSelectionChanged({ shapes, connections, count, primary }) {
        this.selection = { shapes, connections };
        if (count === 0 || !primary) {
            this.currentElement = null;
            this.showEmptyState();
            return;
        }
        this.currentElement = count === 1 ? primary : null;
        this.build();
    }

    showEmptyState() {
        this.emptyState.style.display = 'flex';
        this.form.style.display = 'none';
        this.form.replaceChildren();
        this.refreshers = [];
    }

    /**
     * Re-read values into the inputs (skips the field being typed in)
     */
    refreshProperties() {
        this.refreshers.forEach(fn => fn());
    }

    // ------------------------------------------------------------------
    // Form building blocks
    // ------------------------------------------------------------------

    section(title) {
        const sec = el('div', { className: 'property-section' });
        if (title) sec.appendChild(el('div', { className: 'property-section__title', text: title }));
        this.form.appendChild(sec);
        return sec;
    }

    /**
     * Labelled input bound to a getter and a setter
     */
    field(parent, { label, type = 'text', get, set, options = null, placeholder = '', small = false, rows = 4 }) {
        const id = `prop-field-${++fieldCounter}`;
        let input;

        if (type === 'checkbox') {
            input = el('input', { type: 'checkbox', id });
            const wrap = el('label', { className: 'form-checkbox', for: id }, [input, el('span', { text: label })]);
            parent.appendChild(el('div', { className: 'form-group' }, [wrap]));
            input.addEventListener('change', () => set(input.checked));
            const refresh = () => { input.checked = !!get(); };
            refresh();
            this.refreshers.push(refresh);
            return input;
        }

        if (type === 'select') {
            input = el('select', { className: 'form-select', id });
            options.forEach(([value, text]) => input.appendChild(el('option', { value, text })));
        } else if (type === 'textarea') {
            input = el('textarea', { className: 'form-textarea', id, rows: String(rows), placeholder });
        } else if (type === 'color') {
            input = el('input', { type: 'color', className: 'form-color', id });
        } else {
            input = el('input', { type, className: 'form-input', id, placeholder });
        }

        const group = el('div', { className: small ? 'form-col' : 'form-group' }, [
            el('label', { className: `form-label${small ? ' form-label--sm' : ''}`, for: id, text: label }),
            input
        ]);
        parent.appendChild(group);

        input.addEventListener('change', () => set(input.value));
        // Enter commits text inputs without submitting the form
        if (type === 'text' || type === 'number') {
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
            });
        }

        const refresh = () => {
            if (document.activeElement === input) return;
            const value = get();
            input.value = value ?? '';
        };
        refresh();
        this.refreshers.push(refresh);
        return input;
    }

    row(parent) {
        const r = el('div', { className: 'form-row' });
        parent.appendChild(el('div', { className: 'form-group' }, [r]));
        return r;
    }

    button(parent, label, onClick, { className = 'btn btn--secondary btn--block', title = '' } = {}) {
        const b = el('button', { type: 'button', className, text: label, title: title || label });
        b.addEventListener('click', onClick);
        parent.appendChild(b);
        return b;
    }

    // ------------------------------------------------------------------
    // Commands
    // ------------------------------------------------------------------

    setProperty(element, key, value) {
        const oldValue = element.properties[key];
        if (JSON.stringify(oldValue) === JSON.stringify(value)) return;
        this.commandManager.execute(new UpdatePropertyCommand(element, key, oldValue, value));
    }

    setStyle(element, key, value) {
        if (element.style[key] === value) return;
        const oldStyle = { ...element.style };
        this.commandManager.execute(new UpdateStyleCommand(element, oldStyle, { ...oldStyle, [key]: value }));
    }

    setBounds(shape, changes) {
        const oldBounds = { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
        const newBounds = { ...oldBounds };
        for (const [k, v] of Object.entries(changes)) {
            const n = Math.round(Number(v));
            if (!Number.isFinite(n)) { this.refreshProperties(); return; }
            newBounds[k] = n;
        }
        newBounds.width = Math.max(newBounds.width, shape.minWidth || 10);
        newBounds.height = Math.max(newBounds.height, shape.minHeight || 10);
        if (JSON.stringify(oldBounds) === JSON.stringify(newBounds)) { this.refreshProperties(); return; }
        this.commandManager.execute(new ResizeShapeCommand(shape, oldBounds, newBounds));
        shape.rerender();
    }

    // ------------------------------------------------------------------
    // Lists (class attributes/methods, entity attributes)
    // ------------------------------------------------------------------

    static formatListItem(item) {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && 'name' in item) {
            return `${item.isPK ? 'PK ' : ''}${item.name}${item.type ? `: ${item.type}` : ''}`;
        }
        return String(item);
    }

    static parseList(text, previous) {
        const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
        const objectItems = Array.isArray(previous) && previous.some(i => i && typeof i === 'object');
        if (!objectItems) return lines;
        // Entity attributes: "PK name: TYPE"
        return lines.map(line => {
            const isPK = /^(PK|\*)\s+/i.test(line);
            const rest = line.replace(/^(PK|\*)\s+/i, '');
            const [name, ...typeParts] = rest.split(':');
            return { name: name.trim(), type: typeParts.join(':').trim(), isPK };
        });
    }

    // ------------------------------------------------------------------
    // Build
    // ------------------------------------------------------------------

    build() {
        this.form.replaceChildren();
        this.refreshers = [];
        this.emptyState.style.display = 'none';
        this.form.style.display = 'flex';

        const { shapes, connections } = this.selection;
        if (this.currentElement instanceof Connection) {
            this.buildConnection(this.currentElement);
        } else if (this.currentElement) {
            this.buildShape(this.currentElement);
        } else {
            this.buildMulti(shapes, connections);
        }
    }

    pluginFor(element) {
        return this.pluginRegistry.get(element.diagramType) || this.pluginRegistry.getActive();
    }

    toolName(element) {
        const plugin = this.pluginFor(element);
        const tools = plugin ? [...plugin.getShapeTools(), ...plugin.getConnectorTools()] : [];
        return tools.find(t => t.id === element.type)?.name || humanize(element.type);
    }

    /**
     * Which property editors to show for a shape
     */
    editorsFor(shape) {
        const plugin = this.pluginFor(shape);
        const declared = plugin ? plugin.getPropertyEditors(shape) || [] : [];
        const editors = [...declared];
        const covered = new Set(declared.map(e => e.key));

        for (const [key, value] of Object.entries(shape.properties)) {
            if (covered.has(key)) continue;
            if (key === 'stereotype' && !value && !STEREOTYPE_TYPES.has(shape.type)) continue;
            let type = null;
            if (SELECT_OPTIONS[key]) type = 'select';
            else if (typeof value === 'string' || value === null) type = 'text';
            else if (typeof value === 'boolean') type = 'checkbox';
            else if (Array.isArray(value)) type = 'list';
            if (type) editors.push({ key, label: humanize(key), type });
        }
        // Name first
        editors.sort((a, b) => (a.key === 'name' ? -1 : 0) - (b.key === 'name' ? -1 : 0));
        return editors;
    }

    buildShape(shape) {
        const header = this.section(this.toolName(shape));

        this.editorsFor(shape).forEach(editor => {
            const { key, label } = editor;
            switch (editor.type) {
                case 'checkbox':
                    this.field(header, {
                        label, type: 'checkbox',
                        get: () => shape.properties[key],
                        set: v => this.setProperty(shape, key, v)
                    });
                    break;
                case 'list':
                    this.field(header, {
                        label: `${label} (one per line)`,
                        type: 'textarea',
                        placeholder: key === 'methods' ? '+ operation(): void' : '+ name: Type',
                        get: () => (shape.properties[key] || []).map(PropertiesPanel.formatListItem).join('\n'),
                        set: v => this.setProperty(shape, key, PropertiesPanel.parseList(v, shape.properties[key]))
                    });
                    break;
                case 'select': {
                    const choices = SELECT_OPTIONS[key] || [];
                    this.field(header, {
                        label, type: 'select',
                        options: choices.map(c => [c, c]),
                        get: () => shape.properties[key],
                        set: v => this.setProperty(shape, key, v)
                    });
                    break;
                }
                default:
                    this.field(header, {
                        label,
                        placeholder: key === 'stereotype' ? 'e.g. entity' : '',
                        get: () => shape.properties[key],
                        set: v => this.setProperty(shape, key, key === 'stereotype' ? v.replace(/^«|»$|^<<|>>$/g, '') : v)
                    });
            }
        });

        if (typeof shape.lifelineLength === 'number') {
            this.field(header, {
                label: 'Lifeline length',
                type: 'number',
                get: () => Math.round(shape.lifelineLength),
                set: v => {
                    const n = Math.max(40, Math.round(Number(v)));
                    if (!Number.isFinite(n) || n === shape.lifelineLength) return this.refreshProperties();
                    this.commandManager.execute(new SetShapeFieldCommand(shape, 'lifelineLength', shape.lifelineLength, n));
                }
            });
        }

        const layout = this.section('Layout');
        const pos = this.row(layout);
        this.field(pos, { label: 'X', type: 'number', small: true, get: () => Math.round(shape.x), set: v => this.setBounds(shape, { x: v }) });
        this.field(pos, { label: 'Y', type: 'number', small: true, get: () => Math.round(shape.y), set: v => this.setBounds(shape, { y: v }) });
        const size = this.row(layout);
        this.field(size, { label: 'W', type: 'number', small: true, get: () => Math.round(shape.width), set: v => this.setBounds(shape, { width: v }) });
        this.field(size, { label: 'H', type: 'number', small: true, get: () => Math.round(shape.height), set: v => this.setBounds(shape, { height: v }) });

        const style = this.section('Style');
        const colors = this.row(style);
        this.field(colors, { label: 'Fill', type: 'color', small: true, get: () => shape.style.fill, set: v => this.setStyle(shape, 'fill', v) });
        this.field(colors, { label: 'Stroke', type: 'color', small: true, get: () => shape.style.stroke, set: v => this.setStyle(shape, 'stroke', v) });
    }

    buildConnection(conn) {
        const header = this.section(this.toolName(conn));
        const isSequence = conn.diagramType === 'sequence';

        this.field(header, {
            label: isSequence ? 'Message' : 'Label',
            placeholder: isSequence ? 'operation(args)' : '',
            get: () => conn.properties.label,
            set: v => this.setProperty(conn, 'label', v)
        });

        if (isSequence) {
            this.field(header, {
                label: 'Sequence number',
                placeholder: '1.1',
                get: () => conn.properties.sequenceNumber,
                set: v => this.setProperty(conn, 'sequenceNumber', v)
            });
        } else {
            const ends = this.row(header);
            this.field(ends, {
                label: 'Source end', small: true, placeholder: '1',
                get: () => conn.properties.sourceLabel,
                set: v => this.setProperty(conn, 'sourceLabel', v)
            });
            this.field(ends, {
                label: 'Target end', small: true, placeholder: '0..*',
                get: () => conn.properties.targetLabel,
                set: v => this.setProperty(conn, 'targetLabel', v)
            });
        }

        const line = this.section('Line');
        this.field(line, { label: 'Style', type: 'select', options: LINE_STYLES, get: () => conn.style.lineStyle, set: v => this.setStyle(conn, 'lineStyle', v) });
        if (!isSequence) {
            this.field(line, { label: 'Routing', type: 'select', options: ROUTINGS, get: () => conn.style.routing || 'straight', set: v => this.setStyle(conn, 'routing', v) });
        }
        const arrows = this.row(line);
        this.field(arrows, { label: 'Start', type: 'select', small: true, options: ARROWS, get: () => conn.style.sourceArrow, set: v => this.setStyle(conn, 'sourceArrow', v) });
        this.field(arrows, { label: 'End', type: 'select', small: true, options: ARROWS, get: () => conn.style.targetArrow, set: v => this.setStyle(conn, 'targetArrow', v) });
        this.field(line, { label: 'Colour', type: 'color', get: () => conn.style.stroke, set: v => this.setStyle(conn, 'stroke', v) });

        const actions = this.section('');
        this.button(actions, 'Reverse direction', () => {
            this.commandManager.execute(new ReverseConnectionCommand(conn));
        });
        const clear = this.button(actions, 'Remove bend points', () => {
            if (conn.waypoints.length === 0) return;
            this.commandManager.execute(new UpdateWaypointsCommand(conn, conn.waypoints, [], 'Remove bend points'));
        });
        const refreshClear = () => { clear.disabled = conn.waypoints.length === 0; };
        refreshClear();
        this.refreshers.push(refreshClear);
        actions.appendChild(el('p', {
            className: 'properties__hint',
            text: 'Drag the green dots to add bends. Double-click a bend to remove it.'
        }));
    }

    buildMulti(shapes, connections) {
        const total = shapes.length + connections.length;
        const header = this.section(`${total} elements selected`);
        const parts = [];
        if (shapes.length) parts.push(`${shapes.length} shape${shapes.length > 1 ? 's' : ''}`);
        if (connections.length) parts.push(`${connections.length} connection${connections.length > 1 ? 's' : ''}`);
        header.appendChild(el('p', { className: 'properties__hint', text: parts.join(', ') }));

        if (shapes.length >= 2) {
            const align = this.section('Align');
            const grid = el('div', { className: 'align-grid' });
            align.appendChild(grid);
            const alignButtons = [
                ['alignLeft', 'Left'], ['alignCenter', 'Centre'], ['alignRight', 'Right'],
                ['alignTop', 'Top'], ['alignMiddle', 'Middle'], ['alignBottom', 'Bottom']
            ];
            alignButtons.forEach(([action, label]) => {
                this.button(grid, label, () => this.eventBus.emit(Events.APP_ACTION, { action }), {
                    className: 'btn btn--secondary btn--sm', title: `Align ${label.toLowerCase()}`
                });
            });

            const dist = this.section('Distribute');
            const distGrid = el('div', { className: 'align-grid align-grid--two' });
            dist.appendChild(distGrid);
            [['distributeHorizontal', 'Horizontally'], ['distributeVertical', 'Vertically']].forEach(([action, label]) => {
                const b = this.button(distGrid, label, () => this.eventBus.emit(Events.APP_ACTION, { action }), {
                    className: 'btn btn--secondary btn--sm', title: 'Needs at least 3 shapes'
                });
                b.disabled = shapes.length < 3;
            });
        }

        const actions = this.section('');
        this.button(actions, 'Delete selection', () => this.eventBus.emit(Events.APP_ACTION, { action: 'delete' }), {
            className: 'btn btn--danger btn--block'
        });
    }

    toggleCollapse() {
        this.container.classList.toggle('properties--collapsed');
    }
}
