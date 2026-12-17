/**
 * Toolbox - shapes and connectors of the active diagram type.
 * Click a tool and then the canvas, or drag a shape onto the canvas. Dragging
 * uses pointer events, so it works with touch as well.
 */

import { EventBus, Events } from '../core/EventBus.js';
import { shapeIcon, connectorIcon } from './icons.js';

export class Toolbox {
    constructor(canvas) {
        this.canvas = canvas;
        this.container = document.getElementById('toolbox');
        this.shapes = document.getElementById('shape-tools');
        this.connectors = document.getElementById('connector-tools');
        this.eventBus = EventBus.getInstance();
        this.current = 'select';

        this.eventBus.on(Events.DIAGRAM_TYPE_CHANGED, ({ plugin }) => {
            this.shapes.replaceChildren(...plugin.getShapeTools().map(t => this.#button(t, shapeIcon(t), true)));
            this.connectors.replaceChildren(...plugin.getConnectorTools().map(t => this.#button(t, connectorIcon(t), false)));
            this.select('select');
        });
        this.eventBus.on(Events.TOOL_REQUESTED, ({ toolId }) => this.select(toolId));

        this.container.addEventListener('click', e => {
            const button = e.target.closest('[data-tool]');
            // After a mouse or touch click, keys like Space belong to the canvas again
            if (button && e.detail) button.blur();
            // Choosing the active tool again puts it away
            if (button) this.select(button.dataset.tool === this.current ? 'select' : button.dataset.tool);
        });
    }

    #button(tool, icon, isShape) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `tool ${isShape ? 'tool--shape' : 'tool--connector'}`;
        button.dataset.tool = tool.type;
        button.title = tool.shortcut ? `${tool.label} (${tool.shortcut})` : tool.label;
        const label = document.createElement('span');
        label.className = 'tool__label';
        label.textContent = tool.label;
        button.append(icon, label);
        if (isShape) button.addEventListener('pointerdown', e => this.#startDrag(e, tool, icon));
        return button;
    }

    #startDrag(down, tool, icon) {
        if (down.button !== 0) return;
        let ghost = null;
        const overCanvas = (e) => this.canvas.svg.contains(document.elementFromPoint(e.clientX, e.clientY));

        const move = (e) => {
            if (e.pointerId !== down.pointerId) return;
            if (!ghost) {
                if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 8) return;
                ghost = document.createElement('div');
                ghost.className = 'drag-ghost';
                ghost.appendChild(icon.cloneNode(true));
                document.body.appendChild(ghost);
            }
            ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%)`;
            ghost.classList.toggle('drag-ghost--ok', overCanvas(e));
        };
        const stop = (e) => {
            if (e.type !== 'keydown' && e.pointerId !== down.pointerId) return;
            if (e.type === 'keydown' && e.key !== 'Escape') return;
            window.removeEventListener('pointermove', move);
            ['pointerup', 'pointercancel', 'keydown'].forEach(t => window.removeEventListener(t, stop));
            if (!ghost) return;
            ghost.remove();
            // The click that follows a drag must not also choose the tool
            const swallow = (c) => { c.stopPropagation(); c.preventDefault(); };
            window.addEventListener('click', swallow, { capture: true, once: true });
            setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
            if (e.type === 'pointerup' && overCanvas(e)) {
                const { x, y } = this.canvas.toCanvas(e.clientX, e.clientY);
                this.eventBus.emit(Events.TOOL_DROPPED, { toolId: tool.type, x, y });
            }
        };
        window.addEventListener('pointermove', move);
        ['pointerup', 'pointercancel', 'keydown'].forEach(t => window.addEventListener(t, stop));
    }

    select(toolId) {
        this.current = toolId;
        this.container.querySelectorAll('[data-tool]').forEach(b => {
            const active = b.dataset.tool === toolId;
            b.classList.toggle('tool--active', active);
            b.setAttribute('aria-pressed', String(active));
        });
        this.eventBus.emit(Events.TOOL_SELECTED, { toolId });
    }
}
