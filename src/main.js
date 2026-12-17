/**
 * UMLify - application setup.
 *
 * The app keeps one Diagram per type (one per tab), each with its own undo
 * history and view. Together they are the workspace, which is kept in the
 * browser automatically and saved to or opened from .uml.json files.
 */

import { EventBus, Events } from './core/EventBus.js';
import { CommandManager } from './core/CommandManager.js';
import { PluginRegistry } from './core/PluginRegistry.js';
import { Diagram } from './model/Diagram.js';
import { FILE_FORMAT, FILE_VERSION, readWorkspace } from './model/migrate.js';
import { SVGCanvas, isMac } from './canvas/SVGCanvas.js';
import { SelectionManager } from './canvas/SelectionManager.js';
import { InteractionController } from './canvas/InteractionController.js';
import { ResizeHandleManager } from './canvas/ResizeHandleManager.js';
import { TextEditor } from './canvas/TextEditor.js';
import { Toolbox } from './ui/Toolbox.js';
import { DiagramTabs } from './ui/DiagramTabs.js';
import { PropertiesPanel } from './ui/PropertiesPanel.js';
import { Toast } from './ui/Toast.js';
import { ContextMenu } from './ui/ContextMenu.js';
import { buildSVG, toSVGBlob, toPNGBlob, toPDFBlob } from './export.js';
import { buildExample } from './examples.js';

import { SequencePlugin } from './plugins/sequence/SequencePlugin.js';
import { ClassPlugin } from './plugins/class/ClassPlugin.js';
import { UseCasePlugin } from './plugins/usecase/UseCasePlugin.js';
import { StatePlugin } from './plugins/state/StatePlugin.js';
import { ActivityPlugin } from './plugins/activity/ActivityPlugin.js';
import { ERDPlugin } from './plugins/erd/ERDPlugin.js';
import { ComponentPlugin } from './plugins/component/ComponentPlugin.js';
import { PackagePlugin } from './plugins/package/PackagePlugin.js';

const STORAGE_KEY = 'umlify-workspace';
const OLD_STORAGE_KEY = 'umlify-diagram';
const THEME_KEY = 'umlify-theme';
const $ = (id) => document.getElementById(id);

class UMLifyApp {
    constructor() {
        this.eventBus = EventBus.getInstance();
        this.commandManager = CommandManager.getInstance();
        this.registry = PluginRegistry.getInstance();
        this.#registerPlugins();

        this.name = 'Untitled';
        this.diagrams = new Map();
        this.histories = new Map();
        this.activeType = 'class';
        this.mounted = false;
        this.dirty = false; // changed since the last file save
        this.saveTimer = 0;
        const restored = this.#restore();
        this.diagram = this.#diagramFor(this.activeType);

        this.canvas = new SVGCanvas($('canvas'));
        this.selection = new SelectionManager();
        this.textEditor = new TextEditor(this.canvas);
        this.controller = new InteractionController({
            canvas: this.canvas, diagram: this.diagram, selection: this.selection, textEditor: this.textEditor
        });
        this.handles = new ResizeHandleManager(this.canvas, this.selection);
        this.toast = new Toast();
        this.toolbox = new Toolbox(this.canvas);
        this.tabs = new DiagramTabs();
        this.panel = new PropertiesPanel(() => this.diagram);
        this.contextMenu = new ContextMenu();

        this.#listen();
        this.#wireInterface();
        this.registry.activate(this.activeType);
        this.#updateName();
        if (restored) this.notify('Your last session is back');
    }

    /** To add a diagram type, write a plugin and register it here */
    #registerPlugins() {
        [SequencePlugin, ClassPlugin, UseCasePlugin, StatePlugin, ActivityPlugin, ERDPlugin, ComponentPlugin, PackagePlugin]
            .forEach(Plugin => this.registry.register(new Plugin()));
    }

    notify(message, type = 'info') { this.eventBus.emit(Events.NOTIFY, { message, type }); }

    // ------------------------------------------------------------ diagrams

    #diagramFor(type) {
        if (!this.diagrams.has(type)) this.diagrams.set(type, new Diagram({ type, name: this.name }));
        return this.diagrams.get(type);
    }

    #mount() {
        this.canvas.clear();
        this.diagram.getShapes().forEach(s => s.render(this.canvas.layerFor(s)));
        this.diagram.getConnections().forEach(c => c.render(this.canvas.connectionLayer));
        this.mounted = true;
    }

    #unmount() {
        this.textEditor.cancel();
        this.controller.cancel();
        this.selection.clear();
        [...this.diagram.getShapes(), ...this.diagram.getConnections()].forEach(e => e.remove());
        this.mounted = false;
    }

    /** Show the diagram of a type; the previous one keeps its history and view */
    show(type) {
        if (this.mounted && type === this.activeType) return;
        if (this.mounted) {
            this.textEditor.finish();
            this.diagram.viewport = this.canvas.getViewport();
            this.histories.set(this.activeType, this.commandManager.takeHistory());
            this.#unmount();
        }
        this.activeType = type;
        this.diagram = this.#diagramFor(type);
        this.controller.setDiagram(this.diagram);
        this.#mount();
        this.canvas.setViewport(this.diagram.viewport);
        this.commandManager.restoreHistory(this.histories.get(type));
        this.#contentChanged();
        this.#saveSoon();
    }

    /** Replace all diagrams with a saved workspace */
    load(data) {
        const { name, activeType, diagrams } = readWorkspace(data);
        const loaded = new Map();
        for (const [type, d] of Object.entries(diagrams)) {
            if (this.registry.has(type)) loaded.set(type, Diagram.fromJSON({ ...d, type }));
        }
        if (!loaded.size) throw new Error('The file has no diagrams UMLify can open.');

        if (this.mounted) this.#unmount();
        this.commandManager.clear();
        this.histories.clear();
        this.diagrams = loaded;
        this.name = name;
        this.activeType = loaded.has(activeType) ? activeType : loaded.keys().next().value;
    }

    toJSON() {
        if (this.mounted) this.diagram.viewport = this.canvas.getViewport();
        const diagrams = {};
        this.diagrams.forEach((diagram, type) => {
            diagram.name = this.name;
            if (!diagram.isEmpty() || type === this.activeType) diagrams[type] = diagram.toJSON();
        });
        return { format: FILE_FORMAT, version: FILE_VERSION, name: this.name, activeType: this.activeType, savedAt: new Date().toISOString(), diagrams };
    }

    loadExample() {
        const { shapes, connections } = buildExample(this.registry.getActive());
        this.controller.insert(shapes, connections, 'Load example');
        this.canvas.fit(this.diagram.getContentBounds());
    }

    clearDiagram() {
        if (this.diagram.isEmpty()) {
            this.notify('This diagram is already empty');
            return;
        }
        this.controller.deleteElements(this.diagram.getShapes(), this.diagram.getConnections());
        this.canvas.setViewport({ x: 0, y: 0, zoom: 1 });
        this.notify('Diagram cleared. Undo brings it back.');
    }

    // ------------------------------------------------------------ events

    #listen() {
        const on = (event, fn) => this.eventBus.on(event, fn);
        on(Events.DIAGRAM_TYPE_CHANGED, ({ pluginId }) => this.show(pluginId));
        on(Events.DIAGRAM_MODIFIED, () => {
            this.dirty = true;
            this.#updateName();
            this.#contentChanged();
            this.#saveSoon();
        });

        // Drawing of elements as they come and go, including through undo
        on(Events.SHAPE_ADDED, ({ shape, diagram }) => {
            if (diagram !== this.diagram || !this.mounted) return;
            shape.render(this.canvas.layerFor(shape));
            diagram.placeElement(shape);
        });
        on(Events.CONNECTION_ADDED, ({ connection, diagram }) => {
            if (diagram === this.diagram && this.mounted) connection.render(this.canvas.connectionLayer);
        });

        // Connectors follow their shapes
        on(Events.SHAPE_UPDATED, ({ shape }) => this.diagram.getConnectionsOf([shape]).forEach(c => c.updateElement()));
        on(Events.SHAPES_MOVED, ({ shapes, dragging }) => {
            // While dragging, connectors that move as a whole are only shifted
            const whole = new Set(dragging?.within);
            const shift = dragging && `translate(${dragging.dx}, ${dragging.dy})`;
            whole.forEach(c => c.element?.setAttribute('transform', shift));
            this.diagram.getConnectionsOf(shapes).forEach(c => { if (!whole.has(c)) c.updateElement(); });
        });

        on(Events.HISTORY_CHANGED, state => {
            for (const [id, can, what, label] of [
                ['btn-undo', state.canUndo, state.undoDescription, 'Undo'], ['btn-redo', state.canRedo, state.redoDescription, 'Redo']
            ]) {
                $(id).disabled = !can;
                $(id).title = can ? `${label} ${what.charAt(0).toLowerCase()}${what.slice(1)}` : label;
            }
        });
        on(Events.CANVAS_VIEW_CHANGED, ({ zoom }) => {
            $('zoom-level').textContent = `${Math.round(zoom * 100)}%`;
            this.#saveSoon();
        });
        on('canvas:hint', ({ text }) => {
            $('canvas-hint').hidden = !text;
            $('canvas-hint').textContent = text || '';
        });
        on(Events.APP_ACTION, ({ action }) => this.#act(action));

        window.addEventListener('pagehide', () => this.saveToBrowser());
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.saveToBrowser(); });
    }

    #act(action) {
        const { zoom } = this.canvas.view;
        ({
            save: () => this.saveToFile(),
            open: () => $('file-open').click(),
            export: () => this.#toggleExportMenu(true),
            fit: () => this.canvas.fit(this.diagram.getContentBounds()),
            zoomIn: () => this.canvas.zoomAt(zoom * 1.2),
            zoomOut: () => this.canvas.zoomAt(zoom / 1.2),
            zoomReset: () => this.canvas.zoomAt(1),
            new: () => this.clearDiagram(),
            example: () => this.loadExample(),
            theme: () => this.#setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
            panel: () => document.body.classList.toggle('panel-closed'),
            help: () => $('help').showModal()
        })[action]?.();
    }

    #wireInterface() {
        document.querySelectorAll('[data-action]').forEach(b => {
            b.addEventListener('click', e => {
                if (e.detail) b.blur(); // pointer clicks leave the keyboard to the canvas
                this.eventBus.emit(Events.APP_ACTION, { action: b.dataset.action });
            });
        });
        if (isMac) document.querySelectorAll('kbd').forEach(k => { k.textContent = k.textContent.replace('Ctrl', '⌘'); });

        $('file-open').addEventListener('change', e => {
            const [file] = e.target.files;
            e.target.value = '';
            if (file) this.openFile(file);
        });

        const name = $('diagram-name');
        name.addEventListener('change', () => {
            this.name = name.value.trim() || 'Untitled';
            this.#updateName();
            this.#saveSoon();
        });
        name.addEventListener('keydown', e => { if (e.key === 'Enter') name.blur(); });

        const menu = $('export-menu');
        menu.addEventListener('click', e => {
            const format = e.target.closest('[data-export]')?.dataset.export;
            this.#toggleExportMenu(false);
            if (format) this.export(format);
        });
        $('btn-export').addEventListener('click', () => this.#toggleExportMenu(menu.hidden));
        window.addEventListener('pointerdown', e => { if (!e.target.closest('#export')) this.#toggleExportMenu(false); }, true);
        window.addEventListener('keydown', e => { if (e.key === 'Escape') this.#toggleExportMenu(false); });

        this.#setTheme(document.documentElement.dataset.theme, false);
    }

    #toggleExportMenu(open) {
        $('export-menu').hidden = !open;
        $('btn-export').setAttribute('aria-expanded', String(open));
        if (open) $('export-menu').querySelector('button').focus();
    }

    #setTheme(theme, remember = true) {
        document.documentElement.dataset.theme = theme;
        document.querySelector('[data-action="theme"]').title = theme === 'dark' ? 'Light theme' : 'Dark theme';
        if (remember) {
            try { localStorage.setItem(THEME_KEY, theme); } catch { /* private mode: the choice just isn't kept */ }
        }
    }

    #updateName() {
        $('diagram-name').value = this.name;
        document.title = `${this.name}${this.dirty ? ' •' : ''} - UMLify`;
    }

    #contentChanged() {
        $('empty-state').hidden = !this.diagram.isEmpty();
        $('empty-title').textContent = this.registry.getActive()?.name || '';
        this.tabs.markContent(type => !(this.diagrams.get(type)?.isEmpty() ?? true));
    }

    // ------------------------------------------------------------ saving

    #saveSoon() {
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => this.saveToBrowser(), 600);
    }

    saveToBrowser() {
        clearTimeout(this.saveTimer);
        const status = $('save-status');
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this.toJSON()));
            status.textContent = 'Saved in this browser';
            status.classList.remove('is-error');
        } catch (error) {
            console.error('Autosave failed:', error);
            status.textContent = 'Not saved. Use Save to keep a file.';
            status.classList.add('is-error');
        }
    }

    /** @returns {boolean} whether there was something to bring back */
    #restore() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(OLD_STORAGE_KEY);
            if (!raw) return false;
            this.load(JSON.parse(raw));
            return Array.from(this.diagrams.values()).some(d => !d.isEmpty());
        } catch (error) {
            console.warn('Could not restore the last session:', error);
            return false;
        }
    }

    #download(blob, filename) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }

    get #fileName() { return this.name.replace(/[\\/:*?"<>|]+/g, '-'); }

    saveToFile() {
        this.#download(new Blob([JSON.stringify(this.toJSON(), null, 2)], { type: 'application/json' }), `${this.#fileName}.uml.json`);
        this.dirty = false;
        this.#updateName();
        this.notify('All diagrams saved to one file', 'success');
    }

    async openFile(file) {
        const hasWork = Array.from(this.diagrams.values()).some(d => !d.isEmpty());
        if (this.dirty && hasWork && !window.confirm('Opening a file replaces the diagrams in every tab. Continue without saving them to a file?')) return;
        try {
            this.load(JSON.parse(await file.text()));
            this.dirty = false;
            this.registry.activate(this.activeType);
            this.canvas.fit(this.diagram.getContentBounds());
            this.#updateName();
            this.notify(`Opened ${file.name}`, 'success');
        } catch (error) {
            this.notify(error instanceof SyntaxError ? 'This file is not a UMLify diagram.' : error.message, 'error');
        }
    }

    /** @param {'png'|'svg'|'pdf'} format */
    async export(format) {
        const built = buildSVG(this.diagram, this.canvas);
        if (!built) {
            this.notify('There is nothing to export yet. Add some shapes first.', 'warning');
            return;
        }
        try {
            const blob = await { svg: toSVGBlob, png: toPNGBlob, pdf: toPDFBlob }[format](built);
            this.#download(blob, `${this.#fileName}-${this.activeType}.${format}`);
        } catch (error) {
            console.error('Export failed:', error);
            this.notify(`The ${format.toUpperCase()} could not be created.`, 'error');
        }
    }
}

window.umlify = new UMLifyApp();
