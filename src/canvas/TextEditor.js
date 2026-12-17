/**
 * TextEditor - In-place text editing for shapes (name, guard...) and
 * connection labels. Every edit goes through the CommandManager so it can be undone.
 */

import { EventBus, Events } from '../core/EventBus.js';
import { CommandManager } from '../core/CommandManager.js';
import { UpdatePropertyCommand } from '../commands/Commands.js';
import { Connection } from '../shapes/Connection.js';

export class TextEditor {
    constructor(canvas) {
        this.canvas = canvas;
        this.eventBus = EventBus.getInstance();
        this.commandManager = CommandManager.getInstance();

        this.activeElement = null;
        this.inputElement = null;
        this.propertyKey = 'name';

        this.init();
    }

    init() {
        this.createInputElement();
        // The overlay is positioned in screen space; finish if the view changes
        this.eventBus.on(Events.CANVAS_ZOOMED, () => this.finishEditing());
        this.eventBus.on(Events.CANVAS_PANNED, () => this.finishEditing());
        this.eventBus.on(Events.DIAGRAM_TYPE_CHANGED, () => this.cancelEditing());
    }

    createInputElement() {
        this.container = document.createElement('div');
        this.container.className = 'text-editor-container';
        this.container.style.cssText = 'position: fixed; display: none; z-index: 1000;';

        this.inputElement = document.createElement('input');
        this.inputElement.type = 'text';
        this.inputElement.className = 'text-editor-input';
        this.inputElement.setAttribute('aria-label', 'Edit text');

        this.inputElement.addEventListener('blur', () => this.finishEditing());
        this.inputElement.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
                e.preventDefault();
                this.finishEditing();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                this.cancelEditing();
            }
        });

        this.container.appendChild(this.inputElement);
        document.body.appendChild(this.container);
    }

    /**
     * Start editing a text property
     * @param {Shape|Connection} element - Shape or connection to edit
     * @param {string} propertyKey - Property to edit ('name', 'label', ...)
     */
    startEditing(element, propertyKey = 'name') {
        if (this.activeElement) {
            this.finishEditing();
        }

        this.activeElement = element;
        this.propertyKey = propertyKey;

        let centerX, centerY, width;
        if (element instanceof Connection) {
            const path = element.getPath();
            if (path.length < 2) {
                this.activeElement = null;
                return;
            }
            const { point } = Connection.midpointOf(path);
            centerX = point.x;
            centerY = point.y;
            width = 160;
        } else {
            const bounds = element.getBounds();
            centerX = bounds.x + bounds.width / 2;
            // Compartment shapes keep their name near the top
            centerY = element.properties.attributes ? bounds.y + 24 : bounds.y + bounds.height / 2;
            width = Math.max(bounds.width * this.canvas.zoom, 120);
        }

        const screen = this.canvas.svgToScreen(centerX, centerY);
        this.container.style.left = `${screen.x - width / 2}px`;
        this.container.style.top = `${screen.y - 16}px`;
        this.container.style.display = 'block';
        this.inputElement.style.width = `${width}px`;
        this.inputElement.value = element.properties[propertyKey] ?? '';

        element.element?.classList.add('is-editing');

        requestAnimationFrame(() => {
            this.inputElement.focus();
            this.inputElement.select();
        });
    }

    /**
     * Finish editing and save changes (as an undoable command)
     */
    finishEditing() {
        if (!this.activeElement) return;

        const element = this.activeElement;
        const key = this.propertyKey;
        const newValue = this.inputElement.value;
        const oldValue = element.properties[key] ?? '';

        this.cleanup();

        if (newValue !== oldValue) {
            this.commandManager.execute(new UpdatePropertyCommand(element, key, oldValue, newValue));
        }
    }

    /**
     * Cancel editing without saving
     */
    cancelEditing() {
        this.cleanup();
    }

    cleanup() {
        this.activeElement?.element?.classList.remove('is-editing');
        this.container.style.display = 'none';
        this.activeElement = null;
    }

    /**
     * Check if currently editing
     */
    isEditing() {
        return this.activeElement !== null;
    }
}
