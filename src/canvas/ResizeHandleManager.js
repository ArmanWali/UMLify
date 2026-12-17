/**
 * ResizeHandleManager - frame and handles around a single selected shape.
 * Handles keep the same size on screen at every zoom level.
 */

import { EventBus, Events } from '../core/EventBus.js';
import { svgEl } from '../shapes/draw.js';

const CURSORS = { nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw', n: 'ns', s: 'ns', e: 'ew', w: 'ew', lifeline: 'ns' };

export class ResizeHandleManager {
    constructor(canvas, selection) {
        this.canvas = canvas;
        this.selection = selection;
        this.group = null;

        const bus = EventBus.getInstance();
        const update = () => this.update();
        [Events.SELECTION_CHANGED, Events.SHAPE_UPDATED, Events.SHAPES_MOVED, Events.CANVAS_VIEW_CHANGED, Events.DIAGRAM_TYPE_CHANGED]
            .forEach(event => bus.on(event, update));
    }

    update() {
        this.group?.remove();
        this.group = null;
        const shape = this.selection.only;
        if (!shape || !this.selection.shapes.has(shape)) return;

        const { zoom } = this.canvas.view;
        const b = shape.getBounds();
        this.group = svgEl('g', { class: 'resize-handles', 'data-shape-id': shape.id });
        this.group.appendChild(svgEl('rect', { class: 'resize-frame', x: b.x, y: b.y, width: b.width, height: b.height }));

        const handles = [['nw', b.left, b.top], ['ne', b.right, b.top], ['se', b.right, b.bottom], ['sw', b.left, b.bottom]];
        if (b.width * zoom > 44) handles.push(['n', b.centerX, b.top], ['s', b.centerX, b.bottom]);
        if (b.height * zoom > 44) handles.push(['w', b.left, b.centerY], ['e', b.right, b.centerY]);
        if (typeof shape.lifelineLength === 'number') handles.push(['lifeline', b.centerX, b.bottom + shape.lifelineLength]);

        const size = 8 / zoom;
        const reach = 18 / zoom;
        for (const [id, x, y] of handles) {
            const handle = svgEl('g', { class: 'resize-handle', 'data-handle': id, style: `cursor: ${CURSORS[id]}-resize` });
            handle.append(
                svgEl('rect', { class: 'resize-handle__hit', x: x - reach / 2, y: y - reach / 2, width: reach, height: reach }),
                svgEl('rect', { class: 'resize-handle__box', x: x - size / 2, y: y - size / 2, width: size, height: size, rx: 1.5 / zoom })
            );
            this.group.appendChild(handle);
        }
        this.canvas.interactionLayer.appendChild(this.group);
    }
}
