/**
 * TextEditor - edits text in place on the canvas: names, connector labels,
 * notes and whole member lists. Each edit is one undoable command.
 */

import { EventBus, Events } from '../core/EventBus.js';
import { CommandManager } from '../core/CommandManager.js';
import { UpdatePropertyCommand } from '../commands/Commands.js';
import { Connection } from '../shapes/Connection.js';
import { formatList, parseList, usesColumns } from '../utils/members.js';

export class TextEditor {
    constructor(canvas) {
        this.canvas = canvas;
        this.commandManager = CommandManager.getInstance();
        this.active = null; // { element, key, list, input, original }

        const bus = EventBus.getInstance();
        bus.on(Events.CANVAS_VIEW_CHANGED, () => this.finish());
    }

    isEditing() { return this.active !== null; }

    /**
     * @param {Shape|Connection} element
     * @param {Point} [point] - canvas point that was double-clicked
     */
    start(element, point = null) {
        this.finish();
        const isConnection = element instanceof Connection;
        let target;
        if (isConnection) {
            const path = element.getPath();
            if (path.length < 2) return;
            const { point: mid } = Connection.midpointOf(path);
            target = { key: 'label', box: { x: mid.x - 80, y: mid.y - 16, width: 160, height: 32 } };
        } else {
            target = element.getTextTarget(point && { x: point.x - element.x, y: point.y - element.y });
            if (!target) return;
            target.box = { ...target.box, x: target.box.x + element.x, y: target.box.y + element.y };
        }

        const { key, list = false, multiline = list, box } = target;
        const { zoom } = this.canvas.view;
        const scale = Math.max(0.9, Math.min(zoom, 2));
        const value = element.properties[key];
        const original = list ? formatList(value) : value ?? '';

        const input = document.createElement(multiline ? 'textarea' : 'input');
        input.className = `text-editor${multiline ? ' text-editor--multiline' : ''}`;
        input.value = original;
        input.setAttribute('aria-label', 'Edit text');
        input.style.fontSize = `${13 * scale}px`;

        const at = this.canvas.toClient(box.x, box.y);
        const width = Math.max(box.width * zoom, multiline ? 220 : 130);
        const height = multiline ? Math.max(box.height * zoom, 110) : 32;
        input.style.left = `${Math.max(4, Math.min(at.x + (box.width * zoom - width) / 2, innerWidth - width - 4))}px`;
        input.style.top = `${Math.max(4, Math.min(multiline ? at.y : at.y + (box.height * zoom - height) / 2, innerHeight - height - 4))}px`;
        input.style.width = `${width}px`;
        input.style.height = `${height}px`;

        input.addEventListener('blur', () => this.finish());
        input.addEventListener('keydown', e => {
            e.stopPropagation();
            if (e.key === 'Escape') this.cancel();
            else if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                this.finish();
            }
        });

        document.body.appendChild(input);
        this.active = { element, key, list, input, original };
        input.focus();
        input.select();
    }

    finish() {
        const active = this.active;
        if (!active) return;
        const value = active.input.value;
        this.cancel();
        if (value === active.original) return;
        this.commandManager.execute(new UpdatePropertyCommand(
            active.element, active.key, active.list ? parseList(value, usesColumns(active.element)) : value
        ));
    }

    cancel() {
        const active = this.active;
        this.active = null; // first, because removing the input fires blur
        active?.input.remove();
    }
}
