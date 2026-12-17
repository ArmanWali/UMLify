/**
 * Alignment guides: while shapes are dragged, find nearby shapes whose edges or
 * centres line up.
 */

import { svgEl } from '../shapes/draw.js';

const linesX = (b) => [b.x, b.x + b.width / 2, b.x + b.width];
const linesY = (b) => [b.y, b.y + b.height / 2, b.y + b.height];

/**
 * @param {Object} box - box being moved, at its unsnapped position
 * @param {Object[]} others - boxes of the shapes that stay
 * @param {number} reach - snapping distance
 * @returns {{x: ?Object, y: ?Object}} for each axis { delta, at, from, to } or null
 */
export function findGuides(box, others, reach) {
    const best = { x: null, y: null };
    for (const other of others) {
        const check = (axis, mine, theirs, from, to) => {
            for (const a of mine) {
                for (const b of theirs) {
                    const delta = b - a;
                    if (Math.abs(delta) > reach) continue;
                    if (!best[axis] || Math.abs(delta) < Math.abs(best[axis].delta)) best[axis] = { delta, at: b, from, to };
                }
            }
        };
        check('x', linesX(box), linesX(other), Math.min(box.y, other.y), Math.max(box.y + box.height, other.y + other.height));
        check('y', linesY(box), linesY(other), Math.min(box.x, other.x), Math.max(box.x + box.width, other.x + other.width));
    }
    return best;
}

export function drawGuides(layer, { x, y }) {
    clearGuides(layer);
    if (x) layer.appendChild(svgEl('line', { class: 'guide', x1: x.at, x2: x.at, y1: x.from - 12, y2: x.to + 12 }));
    if (y) layer.appendChild(svgEl('line', { class: 'guide', y1: y.at, y2: y.at, x1: y.from - 12, x2: y.to + 12 }));
}

export function clearGuides(layer) {
    layer.querySelectorAll('.guide').forEach(g => g.remove());
}
