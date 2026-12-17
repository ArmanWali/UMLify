/**
 * Automatic arrangement.
 * Sequence diagrams: lifelines are spaced evenly, wide enough for their messages.
 * Other diagrams: a layered layout, following connector direction from top to
 * bottom, with parents above their children for inheritance.
 */

import { textWidth } from '../shapes/draw.js';

const GAP_X = 60;
const GAP_Y = 80;
const snap = (v) => Math.round(v / 10) * 10;

/**
 * @param {Diagram} diagram
 * @returns {Array<{shape, x: number, y: number}>} new positions
 */
export function arrange(diagram) {
    return diagram.type === 'sequence' ? arrangeLifelines(diagram) : arrangeLayers(diagram);
}

/** Positions for a shape and everything it carries */
function moveUnit(unit, x, y) {
    const dx = snap(x) - unit.shape.x;
    const dy = snap(y) - unit.shape.y;
    return unit.members.map(shape => ({ shape, x: shape.x + dx, y: shape.y + dy }));
}

function arrangeLifelines(diagram) {
    const lifelines = diagram.getShapes().filter(s => typeof s.lifelineLength === 'number').sort((a, b) => a.x - b.x);
    if (lifelines.length < 2) return [];
    const owner = new Map();
    lifelines.forEach((l, i) => diagram.withContents([l]).forEach(s => owner.set(s, i)));

    const result = [];
    let centre = lifelines[0].getBounds().centerX;
    lifelines.forEach((shape, i) => {
        if (i > 0) {
            const prev = lifelines[i - 1];
            const labels = diagram.getConnections()
                .filter(c => {
                    const ends = [owner.get(c.sourceShape), owner.get(c.targetShape)];
                    return (ends.includes(i) && ends.includes(i - 1)) || (c.isSelfLoop() && ends[0] === i - 1);
                })
                .map(c => textWidth(c.getLabelText(), 12) + (c.isSelfLoop() ? 70 : 40));
            centre += Math.max((prev.width + shape.width) / 2 + 60, 160, ...labels);
        }
        const members = diagram.withContents([shape]);
        result.push(...moveUnit({ shape, members }, centre - shape.width / 2, shape.y));
        centre = snap(centre - shape.width / 2) + shape.width / 2;
    });
    return result;
}

function arrangeLayers(diagram) {
    const shapes = diagram.getShapes();
    const tops = shapes.filter(s => !shapes.some(other => other.carries(s)));
    if (tops.length < 2) return [];

    const unitOf = new Map();
    const units = tops.map(shape => {
        const unit = { shape, members: diagram.withContents([shape]), next: new Set(), prev: new Set(), rank: 0 };
        unit.members.forEach(m => { if (!unitOf.has(m)) unitOf.set(m, unit); });
        return unit;
    });
    for (const c of diagram.getConnections()) {
        let [a, b] = [unitOf.get(c.sourceShape), unitOf.get(c.targetShape)];
        if (c.style.targetArrow === 'triangle') [a, b] = [b, a];
        if (a && b && a !== b && !b.next.has(a)) a.next.add(b);
    }
    breakCycles(units);
    units.forEach(u => u.next.forEach(v => v.prev.add(u)));

    const left = Math.min(...tops.map(s => s.x));
    const top = Math.min(...tops.map(s => s.y));
    const result = [];
    let x = left;
    let y = top;
    let rowHeight = 0;
    for (const group of connectedGroups(units)) {
        const { places, width, height } = layoutGroup(group);
        if (x > left && x + width > left + 1400) {
            x = left;
            y += rowHeight + GAP_Y;
            rowHeight = 0;
        }
        places.forEach(p => result.push(...moveUnit(p.unit, x + p.x, y + p.y)));
        x += width + GAP_X;
        rowHeight = Math.max(rowHeight, height);
    }
    return result;
}

function breakCycles(units) {
    const state = new Map();
    const visit = (u) => {
        state.set(u, 'open');
        for (const v of [...u.next]) {
            if (state.get(v) === 'open') u.next.delete(v);
            else if (!state.has(v)) visit(v);
        }
        state.set(u, 'done');
    };
    // Start from units nothing points to, so real starting points stay on top
    const hasIncoming = new Set(units.flatMap(u => [...u.next]));
    [...units.filter(u => !hasIncoming.has(u)), ...units].forEach(u => { if (!state.has(u)) visit(u); });
}

function connectedGroups(units) {
    const seen = new Set();
    const groups = [];
    for (const start of units) {
        if (seen.has(start)) continue;
        const group = [start];
        seen.add(start);
        for (const u of group) {
            [...u.next, ...u.prev].forEach(v => { if (!seen.has(v)) { seen.add(v); group.push(v); } });
        }
        groups.push(group);
    }
    return groups.sort((a, b) => b.length - a.length);
}

function layoutGroup(group) {
    // Longest path from the top decides the row
    const rankOf = new Map();
    const rank = (u) => {
        if (!rankOf.has(u)) rankOf.set(u, Math.max(-1, ...[...u.prev].map(rank)) + 1);
        return rankOf.get(u);
    };
    const rows = [];
    group.forEach(u => { (rows[rank(u)] ||= []).push(u); });

    // Order each row by the average position of its neighbours
    rows.forEach(row => row.sort((a, b) => a.shape.x - b.shape.x));
    const indexIn = new Map();
    const index = () => rows.forEach(row => row.forEach((u, i) => indexIn.set(u, (i + 0.5) / row.length)));
    index();
    const mean = (list, value) => list.reduce((sum, u) => sum + value(u), 0) / list.length;
    for (let pass = 0; pass < 6; pass++) {
        const side = pass % 2 ? 'next' : 'prev';
        rows.forEach(row => {
            const key = new Map(row.map(u => [u, u[side].size ? mean([...u[side]], v => indexIn.get(v)) : indexIn.get(u)]));
            row.sort((a, b) => key.get(a) - key.get(b));
        });
        index();
    }

    // Place rows, then pull each shape towards its neighbours without overlapping
    const centre = new Map();
    rows.forEach(row => {
        let x = 0;
        row.forEach(u => { centre.set(u, x + u.shape.width / 2); x += u.shape.width + GAP_X; });
    });
    for (let pass = 0; pass < 8; pass++) {
        rows.forEach(row => {
            const wish = row.map(u => {
                const near = [...u.prev, ...u.next];
                return near.length ? mean(near, v => centre.get(v)) : centre.get(u);
            });
            let edge = -Infinity;
            const placed = row.map((u, i) => {
                const c = Math.max(wish[i], edge + u.shape.width / 2);
                edge = c + u.shape.width / 2 + GAP_X;
                return c;
            });
            const shift = wish.reduce((sum, w, i) => sum + w - placed[i], 0) / row.length;
            row.forEach((u, i) => centre.set(u, placed[i] + shift));
        });
    }

    const left = Math.min(...group.map(u => centre.get(u) - u.shape.width / 2));
    const right = Math.max(...group.map(u => centre.get(u) + u.shape.width / 2));
    const places = [];
    let y = 0;
    rows.forEach(row => {
        const height = Math.max(...row.map(u => u.shape.height));
        row.forEach(u => places.push({ unit: u, x: centre.get(u) - u.shape.width / 2 - left, y: y + (height - u.shape.height) / 2 }));
        y += height + GAP_Y;
    });
    return { places, width: right - left, height: y - GAP_Y };
}
