/**
 * UMLify - Main Application Entry Point
 * Initializes all components and starts the application.
 *
 * The app keeps one Diagram per diagram type (one per header tab), each with
 * its own undo history and viewport. The whole set is the "workspace": it is
 * autosaved to localStorage and saved to / opened from .uml.json files.
 */

// Core imports
import { EventBus, Events } from './core/EventBus.js';
import { CommandManager } from './core/CommandManager.js';
import { PluginRegistry } from './core/PluginRegistry.js';

// Model
import { Diagram } from './model/Diagram.js';

// Canvas
import { SVGCanvas } from './canvas/SVGCanvas.js';
import { SelectionManager } from './canvas/SelectionManager.js';
import { InteractionController } from './canvas/InteractionController.js';
import { ResizeHandleManager } from './canvas/ResizeHandleManager.js';
import { TextEditor } from './canvas/TextEditor.js';

// UI
import { Toolbar } from './ui/Toolbar.js';
import { PropertiesPanel } from './ui/PropertiesPanel.js';
import { DiagramSelector } from './ui/DiagramSelector.js';
import { Toast } from './ui/Toast.js';
import { ContextMenu } from './ui/ContextMenu.js';

// Plugins
import { SequencePlugin } from './plugins/sequence/SequencePlugin.js';
import { ClassPlugin } from './plugins/class/ClassPlugin.js';
import { UseCasePlugin } from './plugins/usecase/UseCasePlugin.js';
import { StatePlugin } from './plugins/state/StatePlugin.js';
import { ActivityPlugin } from './plugins/activity/ActivityPlugin.js';
import { ERDPlugin } from './plugins/erd/ERDPlugin.js';
import { ComponentPlugin } from './plugins/component/ComponentPlugin.js';
import { PackagePlugin } from './plugins/package/PackagePlugin.js';

const STORAGE_KEY = 'umlify-workspace';
const LEGACY_STORAGE_KEY = 'umlify-diagram';
const FILE_FORMAT = 'umlify-workspace';
const FILE_VERSION = 2;
const AUTOSAVE_DELAY = 800;

/**
 * UMLify Application
 */
class UMLifyApp {
    constructor() {
        // Core singletons
        this.eventBus = EventBus.getInstance();
        this.commandManager = CommandManager.getInstance();
        this.pluginRegistry = PluginRegistry.getInstance();

        // Workspace: one diagram per diagram type
        this.workspaceName = 'Untitled';
        this.diagrams = new Map();
        this.histories = new Map();
        this.activeType = 'sequence';
        this.mounted = false;
        this.dirty = false;
        this.autosaveTimer = null;

        this.diagram = this.getOrCreateDiagram(this.activeType);

        this.init();
    }

    init() {
        this.registerPlugins();

        // Canvas
        this.canvas = new SVGCanvas('#canvas-container', '#canvas');
        this.selectionManager = new SelectionManager();
        this.interactionController = new InteractionController(this.canvas, this.diagram, this.selectionManager);
        this.resizeHandleManager = new ResizeHandleManager(this.canvas, this.selectionManager);
        this.textEditor = new TextEditor(this.canvas);
        this.interactionController.setTextEditor(this.textEditor);

        // UI components
        this.toolbar = new Toolbar();
        this.propertiesPanel = new PropertiesPanel();
        this.diagramSelector = new DiagramSelector();
        this.toast = new Toast();
        this.contextMenu = new ContextMenu();

        this.setupEventListeners();
        this.setupHeaderButtons();

        // Bring back the last session, then show its active tab
        const restored = this.restoreFromBrowser();
        this.diagramSelector.selectDiagram(this.activeType);
        this.updateNameField();
        this.updateTitle();
        if (restored) {
            this.notify('Restored your last session');
        }
    }

    registerPlugins() {
        this.pluginRegistry.register(new SequencePlugin());
        this.pluginRegistry.register(new ClassPlugin());
        this.pluginRegistry.register(new UseCasePlugin());
        this.pluginRegistry.register(new StatePlugin());
        this.pluginRegistry.register(new ActivityPlugin());
        this.pluginRegistry.register(new ERDPlugin());
        this.pluginRegistry.register(new ComponentPlugin());
        this.pluginRegistry.register(new PackagePlugin());
    }

    notify(message, type = 'info') {
        this.eventBus.emit(Events.NOTIFY, { message, type });
    }

    // ------------------------------------------------------------------
    // Diagrams per tab
    // ------------------------------------------------------------------

    getOrCreateDiagram(type) {
        if (!this.diagrams.has(type)) {
            this.diagrams.set(type, new Diagram({ type, name: this.workspaceName }));
        }
        return this.diagrams.get(type);
    }

    /**
     * Draw a diagram's shapes and connections on the canvas
     */
    mountDiagram(diagram) {
        diagram.getShapes().forEach(shape => shape.mount(this.canvas.getShapeLayer()));
        diagram.getConnections().forEach(conn => conn.render(this.canvas.getConnectionLayer()));
        this.mounted = true;
    }

    /**
     * Remove a diagram's elements from the canvas (the model is kept)
     */
    unmountDiagram(diagram) {
        diagram.getConnections().forEach(conn => conn.remove());
        diagram.getShapes().forEach(shape => shape.remove());
        this.canvas.clearAll();
        this.mounted = false;
    }

    /**
     * Show the diagram for a type, keeping the previous one's history and view
     * @param {string} type
     */
    switchDiagram(type) {
        if (this.mounted && type === this.activeType) return;

        this.textEditor.cancelEditing();
        this.selectionManager.clearSelection();

        if (this.mounted) {
            this.diagram.viewport = this.canvas.getViewport();
            this.histories.set(this.activeType, this.commandManager.takeHistory());
            this.unmountDiagram(this.diagram);
        }

        this.activeType = type;
        this.diagram = this.getOrCreateDiagram(type);
        this.interactionController.setDiagram(this.diagram);
        this.mountDiagram(this.diagram);
        this.canvas.setViewport(this.diagram.viewport);
        this.commandManager.restoreHistory(this.histories.get(type));
        this.scheduleAutosave();
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    setupEventListeners() {
        this.eventBus.on(Events.DIAGRAM_TYPE_CHANGED, ({ pluginId }) => this.switchDiagram(pluginId));

        this.eventBus.on(Events.HISTORY_CHANGED, this.updateUndoRedoButtons.bind(this));

        this.eventBus.on(Events.DIAGRAM_MODIFIED, () => {
            this.dirty = true;
            this.updateTitle();
            this.scheduleAutosave();
        });

        // Draw connections when they are added (also on undo of a delete)
        this.eventBus.on(Events.CONNECTION_ADDED, ({ connection, diagram }) => {
            if (diagram !== this.diagram) return;
            connection.render(this.canvas.getConnectionLayer());
        });

        // Keep attached connections in place when shapes move or resize
        this.eventBus.on(Events.SHAPE_UPDATED, ({ shape }) => {
            this.diagram.getConnectionsForShape(shape.id).forEach(conn => conn.updateElement());
        });

        // App-level actions from shortcuts and menus
        this.eventBus.on(Events.APP_ACTION, ({ action }) => {
            switch (action) {
                case 'save': this.saveToFile(); break;
                case 'open': this.openFilePicker(); break;
                case 'export': this.toggleExportMenu(true); break;
                case 'fit': this.canvas.fitToContent(); break;
                default:
            }
        });

        window.addEventListener('beforeunload', () => this.saveToBrowser());
    }

    setupHeaderButtons() {
        const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);

        on('btn-undo', () => this.commandManager.undo());
        on('btn-redo', () => this.commandManager.redo());
        on('btn-save', () => this.saveToFile());
        on('btn-open', () => this.openFilePicker());
        on('btn-new', () => this.clearCurrentDiagram());

        document.getElementById('file-open')?.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) this.openFile(file);
        });

        // Diagram name
        const nameInput = document.getElementById('diagram-name');
        nameInput?.addEventListener('change', () => {
            this.workspaceName = nameInput.value.trim() || 'Untitled';
            this.diagrams.forEach(d => { d.name = this.workspaceName; });
            this.updateNameField();
            this.updateTitle();
            this.scheduleAutosave();
        });
        nameInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === 'Escape') nameInput.blur();
        });

        // Export menu
        const exportBtn = document.getElementById('btn-export');
        const menu = document.getElementById('export-menu');
        exportBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleExportMenu(menu.hidden);
        });
        menu?.querySelectorAll('[data-export]').forEach(item => {
            item.addEventListener('click', () => {
                this.toggleExportMenu(false);
                if (item.dataset.export === 'png') this.exportPNG();
                else this.exportSVG();
            });
        });
        document.addEventListener('mousedown', (e) => {
            if (menu && !menu.hidden && !e.target.closest('#export-dropdown')) this.toggleExportMenu(false);
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && menu && !menu.hidden) this.toggleExportMenu(false);
        });

        this.updateUndoRedoButtons(this.commandManager.getState());
    }

    toggleExportMenu(open) {
        const menu = document.getElementById('export-menu');
        const btn = document.getElementById('btn-export');
        if (!menu) return;
        menu.hidden = !open;
        btn?.setAttribute('aria-expanded', String(open));
        if (open) menu.querySelector('.dropdown__item')?.focus();
    }

    updateUndoRedoButtons({ canUndo, canRedo, undoDescription, redoDescription }) {
        const undoBtn = document.getElementById('btn-undo');
        const redoBtn = document.getElementById('btn-redo');
        if (undoBtn) {
            undoBtn.disabled = !canUndo;
            undoBtn.title = canUndo ? `Undo ${undoDescription} (Ctrl+Z)` : 'Undo (Ctrl+Z)';
        }
        if (redoBtn) {
            redoBtn.disabled = !canRedo;
            redoBtn.title = canRedo ? `Redo ${redoDescription} (Ctrl+Y)` : 'Redo (Ctrl+Y)';
        }
    }

    updateNameField() {
        const nameInput = document.getElementById('diagram-name');
        if (nameInput) nameInput.value = this.workspaceName;
    }

    updateTitle() {
        document.title = `UMLify - ${this.workspaceName}${this.dirty ? ' *' : ''}`;
    }

    // ------------------------------------------------------------------
    // New / clear
    // ------------------------------------------------------------------

    clearCurrentDiagram() {
        if (this.diagram.isEmpty()) {
            this.notify('This diagram is already empty');
            return;
        }
        // Clearing is a normal (undoable) delete of everything on this tab
        this.interactionController.deleteElements(this.diagram.getShapes(), this.diagram.getConnections());
        this.canvas.setViewport({ x: 0, y: 0, zoom: 1 });
        this.notify('Diagram cleared. Press Ctrl+Z to undo.');
    }

    // ------------------------------------------------------------------
    // Serialization
    // ------------------------------------------------------------------

    toWorkspaceJSON() {
        if (this.mounted) this.diagram.viewport = this.canvas.getViewport();
        const diagrams = {};
        this.diagrams.forEach((diagram, type) => {
            if (!diagram.isEmpty() || type === this.activeType) {
                diagram.name = this.workspaceName;
                diagrams[type] = diagram.toJSON();
            }
        });
        return {
            format: FILE_FORMAT,
            version: FILE_VERSION,
            name: this.workspaceName,
            activeType: this.activeType,
            savedAt: new Date().toISOString(),
            diagrams
        };
    }

    /**
     * Replace the workspace with saved data. Accepts the workspace format and
     * single-diagram files written by earlier versions.
     * @param {Object} data
     * @returns {boolean} success
     */
    loadWorkspace(data) {
        let diagramsData;
        let activeType;
        let name;

        if (data && data.format === FILE_FORMAT && data.diagrams && typeof data.diagrams === 'object') {
            diagramsData = data.diagrams;
            activeType = data.activeType;
            name = data.name;
        } else if (data && Array.isArray(data.shapes) && data.type) {
            // Single diagram (version 1 files)
            diagramsData = { [data.type]: data };
            activeType = data.type;
            name = data.name;
        } else {
            throw new Error('This file is not a UMLify diagram.');
        }

        const loaded = new Map();
        for (const [type, diagramData] of Object.entries(diagramsData)) {
            if (!this.pluginRegistry.has(type)) continue;
            loaded.set(type, Diagram.fromJSON({ ...diagramData, type }));
        }
        if (loaded.size === 0) {
            throw new Error('The file has no diagrams this version of UMLify can open.');
        }

        // Swap in the loaded diagrams
        this.textEditor?.cancelEditing();
        this.selectionManager?.clearSelection();
        if (this.mounted) this.unmountDiagram(this.diagram);
        this.commandManager.clear();
        this.histories.clear();
        this.diagrams = loaded;
        this.workspaceName = (name && String(name).trim()) || 'Untitled';
        this.activeType = this.pluginRegistry.has(activeType) && loaded.has(activeType)
            ? activeType
            : loaded.keys().next().value;
        this.diagram = this.getOrCreateDiagram(this.activeType);
        return true;
    }

    // ------------------------------------------------------------------
    // Browser storage (autosave)
    // ------------------------------------------------------------------

    scheduleAutosave() {
        clearTimeout(this.autosaveTimer);
        this.autosaveTimer = setTimeout(() => this.saveToBrowser(), AUTOSAVE_DELAY);
    }

    saveToBrowser() {
        clearTimeout(this.autosaveTimer);
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this.toWorkspaceJSON()));
            const status = document.getElementById('status-saved');
            if (status) {
                const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                status.textContent = `Saved in browser ${time}`;
            }
        } catch (e) {
            console.error('Autosave failed:', e);
            const status = document.getElementById('status-saved');
            if (status) status.textContent = 'Autosave failed';
        }
    }

    /**
     * @returns {boolean} whether a previous session was restored
     */
    restoreFromBrowser() {
        const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
        if (!raw) return false;
        try {
            const data = JSON.parse(raw);
            this.loadWorkspace(data);
            const hasContent = Array.from(this.diagrams.values()).some(d => !d.isEmpty());
            return hasContent;
        } catch (e) {
            console.warn('Could not restore the saved session:', e);
            return false;
        }
    }

    // ------------------------------------------------------------------
    // Files
    // ------------------------------------------------------------------

    fileBaseName() {
        return (this.workspaceName || 'diagram').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'diagram';
    }

    download(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    saveToFile() {
        const json = JSON.stringify(this.toWorkspaceJSON(), null, 2);
        this.download(new Blob([json], { type: 'application/json' }), `${this.fileBaseName()}.uml.json`);
        this.saveToBrowser();
        this.dirty = false;
        this.updateTitle();
        this.notify('Saved all diagrams to a .uml.json file', 'success');
    }

    openFilePicker() {
        document.getElementById('file-open')?.click();
    }

    async openFile(file) {
        const hasContent = Array.from(this.diagrams.values()).some(d => !d.isEmpty());
        if (hasContent && this.dirty &&
            !window.confirm('Opening a file replaces the diagrams in all tabs. Your current work is not saved to a file. Continue?')) {
            return;
        }
        try {
            const data = JSON.parse(await file.text());
            this.loadWorkspace(data);
            this.dirty = false;
            this.diagramSelector.selectDiagram(this.activeType);
            this.updateNameField();
            this.updateTitle();
            this.saveToBrowser();
            this.canvas.fitToContent();
            this.diagram.viewport = this.canvas.getViewport();
            this.notify(`Opened ${file.name}`, 'success');
        } catch (e) {
            console.error('Error opening file:', e);
            this.notify(e instanceof SyntaxError ? 'That file is not valid JSON.' : e.message, 'error');
        }
    }

    // ------------------------------------------------------------------
    // Export
    // ------------------------------------------------------------------

    /**
     * CSS needed to draw shapes outside the app (design tokens + shape styles)
     */
    collectExportCSS() {
        const rules = [];
        for (const sheet of Array.from(document.styleSheets)) {
            const href = sheet.href || '';
            const isShapes = href.endsWith('shapes.css');
            const isMain = href.endsWith('main.css');
            if (!isShapes && !isMain) continue;
            let cssRules;
            try { cssRules = sheet.cssRules; } catch (e) { continue; }
            for (const rule of Array.from(cssRules)) {
                if (isShapes || (rule.selectorText && rule.selectorText.includes(':root'))) {
                    rules.push(rule.cssText);
                }
            }
        }
        return rules.join('\n');
    }

    /**
     * Standalone SVG of the current diagram, cropped to its content
     * @returns {{svg: SVGSVGElement, width: number, height: number}|null}
     */
    buildExportSVG() {
        const bbox = this.canvas.getContentBBox();
        if (!bbox) {
            this.notify('Nothing to export yet. Add some shapes first.', 'warning');
            return null;
        }
        const ns = 'http://www.w3.org/2000/svg';
        const pad = 24;
        const width = Math.ceil(bbox.width + pad * 2);
        const height = Math.ceil(bbox.height + pad * 2);

        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('xmlns', ns);
        svg.setAttribute('width', width);
        svg.setAttribute('height', height);
        svg.setAttribute('viewBox', `${bbox.x - pad} ${bbox.y - pad} ${width} ${height}`);
        svg.setAttribute('font-family', 'Inter, -apple-system, Segoe UI, Roboto, sans-serif');

        const style = document.createElementNS(ns, 'style');
        style.textContent = this.collectExportCSS();
        svg.appendChild(style);

        // Arrowhead markers only (not the grid patterns)
        const defs = this.canvas.svg.querySelector('defs').cloneNode(true);
        defs.querySelectorAll('pattern').forEach(p => p.remove());
        svg.appendChild(defs);

        const bg = document.createElementNS(ns, 'rect');
        bg.setAttribute('x', bbox.x - pad);
        bg.setAttribute('y', bbox.y - pad);
        bg.setAttribute('width', width);
        bg.setAttribute('height', height);
        bg.setAttribute('fill', '#ffffff');
        svg.appendChild(bg);

        for (const layer of [this.canvas.getConnectionLayer(), this.canvas.getShapeLayer()]) {
            const clone = layer.cloneNode(true);
            clone.removeAttribute('id');
            clone.querySelectorAll('.connection-point, .connector__handles, .connector__hitarea, .lifeline-hit').forEach(n => n.remove());
            clone.querySelectorAll('.shape--selected, .shape--hovered, .shape--connecting, .connector--selected, .is-editing')
                .forEach(n => n.classList.remove('shape--selected', 'shape--hovered', 'shape--connecting', 'connector--selected', 'is-editing'));
            svg.appendChild(clone);
        }
        return { svg, width, height };
    }

    exportSVG() {
        const result = this.buildExportSVG();
        if (!result) return;
        const markup = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(result.svg);
        this.download(new Blob([markup], { type: 'image/svg+xml' }), `${this.fileBaseName()}-${this.activeType}.svg`);
    }

    exportPNG(scale = 2) {
        const result = this.buildExportSVG();
        if (!result) return;
        const markup = new XMLSerializer().serializeToString(result.svg);
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = result.width * scale;
            canvas.height = result.height * scale;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            canvas.toBlob(blob => {
                if (blob) this.download(blob, `${this.fileBaseName()}-${this.activeType}.png`);
                else this.notify('PNG export failed', 'error');
            }, 'image/png');
        };
        img.onerror = () => this.notify('PNG export failed', 'error');
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
    }
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    window.umlify = new UMLifyApp();
});

export { UMLifyApp };
