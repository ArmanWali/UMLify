/**
 * Toolbox icons, drawn by the same code that draws the canvas, so an icon
 * always looks like what it creates.
 */

import { DEFAULT_FILL, DEFAULT_STROKE, Pen, drawLineEnd, svgEl } from '../shapes/draw.js';

const STYLE = { fill: DEFAULT_FILL, stroke: DEFAULT_STROKE, strokeWidth: 1.3 };

export function shapeIcon(ShapeClass) {
    const shape = new ShapeClass();
    const w = shape.width;
    const h = shape.height;
    const pad = Math.max(w, h) * 0.09;
    const svg = svgEl('svg', { viewBox: `${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}`, 'aria-hidden': 'true' });
    shape.draw(new Pen(svg, STYLE, { icon: true }), w, h);
    return svg;
}

export function connectorIcon({ lineStyle, sourceArrow = 'none', targetArrow = 'none', middle, self }) {
    const svg = svgEl('svg', { viewBox: '0 0 46 20', 'aria-hidden': 'true' });
    const pen = new Pen(svg, STYLE);
    const dash = lineStyle === 'dashed' ? '5 3' : null;
    if (self) {
        pen.path('M 10 4 H 34 V 16 H 12', { fill: 'none' });
        drawLineEnd(pen, targetArrow, { x: 10, y: 16 }, -1, 0);
        return svg;
    }
    pen.line(2, 10, 44, 10, { dash });
    drawLineEnd(pen, sourceArrow, { x: 2, y: 10 }, -1, 0);
    drawLineEnd(pen, targetArrow, { x: 44, y: 10 }, 1, 0);
    if (middle) {
        pen.ellipse(23, 10, 4.5, 4.5);
        pen.path('M 22 2 A 8 8 0 0 0 22 18', { fill: 'none' });
    }
    return svg;
}
