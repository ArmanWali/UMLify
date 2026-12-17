/**
 * Drawing helpers shared by shapes, connectors and toolbar icons.
 *
 * Colours are written as plain SVG attributes, so an exported file looks the
 * same in any viewer. Parts that use the default colours also get an `auto-*`
 * class; the app's dark theme restyles only those, and exports ignore it.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export const FONT = 'Helvetica, Arial, sans-serif';
export const DEFAULT_FILL = '#FFFFFF';
export const DEFAULT_STROKE = '#333333';
export const TEXT_COLOR = '#1A1A1A';
export const LINE_HEIGHT = 1.35;

export function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const key in attrs) {
        if (attrs[key] !== null && attrs[key] !== undefined) el.setAttribute(key, attrs[key]);
    }
    return el;
}

// ---------------------------------------------------------------- text

let measureContext = null;
const widthCache = new Map();

/** Text width in px, measured off-DOM so it never forces a page layout */
export function textWidth(text, size = 13, weight = 400) {
    const key = `${size}|${weight}|${text}`;
    let width = widthCache.get(key);
    if (width === undefined) {
        if (!measureContext && typeof document !== 'undefined') {
            measureContext = document.createElement('canvas').getContext('2d');
        }
        if (measureContext) {
            measureContext.font = `${weight} ${size}px ${FONT}`;
            width = measureContext.measureText(text).width;
        } else {
            width = text.length * size * 0.55;
        }
        if (widthCache.size > 5000) widthCache.clear();
        widthCache.set(key, width);
    }
    return width;
}

/** Break text into lines no wider than maxWidth (long words are split) */
export function wrapText(text, maxWidth, size = 13, weight = 400) {
    const lines = [];
    for (const paragraph of String(text ?? '').split('\n')) {
        let line = '';
        for (let word of paragraph.split(/\s+/).filter(Boolean)) {
            const joined = line ? `${line} ${word}` : word;
            if (textWidth(joined, size, weight) <= maxWidth) {
                line = joined;
                continue;
            }
            if (line) lines.push(line);
            while (word.length > 1 && textWidth(word, size, weight) > maxWidth) {
                let n = word.length - 1;
                while (n > 1 && textWidth(word.slice(0, n), size, weight) > maxWidth) n--;
                lines.push(word.slice(0, n));
                word = word.slice(n);
            }
            line = word;
        }
        lines.push(line);
    }
    return lines;
}

// ---------------------------------------------------------------- colour

const isDefault = (color, fallback) => String(color).toUpperCase() === fallback;

function readableTextOn(hex) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
    if (!m) return TEXT_COLOR;
    const [r, g, b] = m.slice(1).map(v => parseInt(v, 16));
    return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? TEXT_COLOR : '#FFFFFF';
}

// ---------------------------------------------------------------- pen

/**
 * Pen - draws into a group using one shape's style.
 * fill: 'fill' (shape fill) | 'ink' (stroke colour) | 'tint' (faint ink) | 'none'
 */
export class Pen {
    constructor(group, style, { icon = false } = {}) {
        this.group = group;
        this.style = style;
        this.icon = icon;
    }

    #add(tag, attrs, { fill = 'fill', stroke = true, width, dash, body = false } = {}) {
        const style = this.style;
        const classes = [];
        if (body) classes.push('shape__body');
        const paint = {};
        if (fill === 'fill') {
            paint.fill = style.fill;
            if (isDefault(style.fill, DEFAULT_FILL)) classes.push('auto-fill');
        } else if (fill === 'ink' || fill === 'tint') {
            paint.fill = style.stroke;
            if (fill === 'tint') paint['fill-opacity'] = 0.08;
            if (isDefault(style.stroke, DEFAULT_STROKE)) classes.push('auto-ink');
        } else {
            paint.fill = 'none';
        }
        if (stroke) {
            paint.stroke = style.stroke;
            paint['stroke-width'] = width ?? style.strokeWidth ?? 1.5;
            paint['stroke-linejoin'] = 'round';
            if (dash) paint['stroke-dasharray'] = dash;
            if (isDefault(style.stroke, DEFAULT_STROKE)) classes.push('auto-stroke');
        }
        if (this.icon) paint['vector-effect'] = 'non-scaling-stroke';
        const el = svgEl(tag, { ...attrs, ...paint, class: classes.join(' ') || null });
        this.group.appendChild(el);
        return el;
    }

    rect(x, y, width, height, opts = {}) {
        return this.#add('rect', { x, y, width: Math.max(0, width), height: Math.max(0, height), rx: opts.rx }, opts);
    }

    ellipse(cx, cy, rx, ry, opts) {
        return this.#add('ellipse', { cx, cy, rx: Math.max(0, rx), ry: Math.max(0, ry) }, opts);
    }

    line(x1, y1, x2, y2, opts) {
        return this.#add('line', { x1, y1, x2, y2 }, { fill: 'none', ...opts });
    }

    poly(points, opts) {
        return this.#add('polygon', { points: points.map(p => p.join(',')).join(' ') }, opts);
    }

    path(d, opts) {
        return this.#add('path', { d }, opts);
    }

    /**
     * One line of text. `on: 'fill'` picks a colour readable on the shape's fill.
     */
    text(value, x, y, { size = 13, weight = 400, italic = false, anchor = 'middle', underline = false,
        muted = false, on = 'fill', maxWidth = null, cls = null } = {}) {
        if (this.icon || !value) return null;
        let content = String(value);
        if (maxWidth && textWidth(content, size, weight) > maxWidth) {
            while (content.length > 1 && textWidth(`${content}…`, size, weight) > maxWidth) content = content.slice(0, -1);
            content += '…';
        }
        const auto = on !== 'fill' || isDefault(this.style.fill, DEFAULT_FILL);
        const classes = ['shape__text'];
        if (auto) classes.push('auto-text');
        if (cls) classes.push(cls);
        const el = svgEl('text', {
            x, y,
            class: classes.join(' '),
            'font-size': size,
            'font-weight': weight === 400 ? null : weight,
            'font-style': italic ? 'italic' : null,
            'text-anchor': anchor,
            'text-decoration': underline ? 'underline' : null,
            'dominant-baseline': 'central',
            fill: auto ? TEXT_COLOR : readableTextOn(this.style.fill),
            opacity: muted ? 0.7 : null
        });
        el.textContent = content;
        this.group.appendChild(el);
        return el;
    }

    /** A letter that tells similar toolbox icons apart */
    iconLetter(letter, x, y, size) {
        if (!this.icon || !letter) return;
        const el = svgEl('text', {
            x, y, class: 'auto-ink', fill: this.style.stroke, 'font-size': size, 'font-weight': 700,
            'font-family': FONT, 'text-anchor': 'middle', 'dominant-baseline': 'central'
        });
        el.textContent = letter;
        this.group.appendChild(el);
    }

    /**
     * Wrapped text centred on (cx, cy)
     */
    textBlock(value, cx, cy, maxWidth, opts = {}) {
        if (this.icon || !value) return 0;
        const size = opts.size || 13;
        const lines = wrapText(value, Math.max(20, maxWidth), size, opts.weight || 400);
        const step = size * LINE_HEIGHT;
        lines.forEach((line, i) => this.text(line, cx, cy + (i - (lines.length - 1) / 2) * step, opts));
        return lines.length * step;
    }
}

// ---------------------------------------------------------------- line ends

/** Arrowheads and line ends, in menu order: [value, label] */
export const LINE_ENDS = [
    ['none', 'None'], ['filled', 'Filled arrow'], ['open', 'Open arrow'], ['triangle', 'Hollow triangle'],
    ['diamond', 'Hollow diamond'], ['diamond-filled', 'Filled diamond'], ['circle-plus', 'Containment (+)'],
    ['one', 'One'], ['crowfoot', 'Many'], ['zero-one', 'Zero or one'], ['one-many', 'One or many'], ['zero-many', 'Zero or many']
];

/**
 * Draw a line end at `tip`. (ux, uy) is the unit vector pointing from the line
 * into the shape.
 */
export function drawLineEnd(pen, kind, tip, ux, uy) {
    // Local axes: a = distance back along the line, b = sideways
    const at = (a, b) => [tip.x - ux * a - uy * b, tip.y - uy * a + ux * b];
    const path = (...points) => `M ${points.map(p => p.join(' ')).join(' L ')}`;
    const bar = (a) => pen.path(path(at(a, -6), at(a, 6)), { fill: 'none' });
    const foot = () => pen.path(`${path(at(0, -7), at(12, 0), at(0, 7))}`, { fill: 'none' });
    const ring = (a) => { const [x, y] = at(a, 0); pen.ellipse(x, y, 4.5, 4.5); };

    switch (kind) {
        case 'filled': pen.poly([at(0, 0), at(11, -4.5), at(11, 4.5)], { fill: 'ink', width: 1 }); break;
        case 'open': pen.path(path(at(11, -5.5), at(0, 0), at(11, 5.5)), { fill: 'none' }); break;
        case 'triangle': pen.poly([at(0, 0), at(15, -8), at(15, 8)]); break;
        case 'diamond': pen.poly([at(0, 0), at(10, -6), at(20, 0), at(10, 6)]); break;
        case 'diamond-filled': pen.poly([at(0, 0), at(10, -6), at(20, 0), at(10, 6)], { fill: 'ink' }); break;
        case 'circle-filled': // name used by older files
        case 'circle-plus': {
            const [x, y] = at(8, 0);
            pen.ellipse(x, y, 8, 8);
            pen.path(`M ${x - 5} ${y} H ${x + 5} M ${x} ${y - 5} V ${y + 5}`, { fill: 'none' });
            break;
        }
        case 'one': bar(9); break;
        case 'crowfoot': foot(); break;
        case 'zero-one': bar(7); ring(15); break;
        case 'one-many': foot(); bar(16); break;
        case 'zero-many': foot(); ring(17); break;
        default:
    }
}
