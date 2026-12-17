/**
 * Export of the current diagram as SVG, PNG or PDF, cropped to its content.
 */

import { svgEl, FONT } from './shapes/draw.js';

const PAD = 24;
const EDITING_PARTS = '.connector__handles, .connector__hitarea, .lifeline-hit, [pointer-events="all"]';

/**
 * Standalone SVG. Colours are plain attributes, so no stylesheet is needed.
 * @returns {{svg: SVGSVGElement, width: number, height: number}|null} null if the diagram is empty
 */
export function buildSVG(diagram, canvas) {
    const box = diagram.getContentBounds();
    if (!box) return null;
    const width = Math.ceil(box.width + PAD * 2);
    const height = Math.ceil(box.height + PAD * 2);
    const x = Math.floor(box.x - PAD);
    const y = Math.floor(box.y - PAD);
    const svg = svgEl('svg', { xmlns: 'http://www.w3.org/2000/svg', width, height, viewBox: `${x} ${y} ${width} ${height}`, 'font-family': FONT });
    svg.appendChild(svgEl('rect', { x, y, width, height, fill: '#FFFFFF' }));
    for (const layer of [canvas.containerLayer, canvas.connectionLayer, canvas.shapeLayer]) {
        const copy = layer.cloneNode(true);
        copy.querySelectorAll(EDITING_PARTS).forEach(n => n.remove());
        [copy, ...copy.querySelectorAll('*')].forEach(n => ['class', 'id', 'data-id'].forEach(a => n.removeAttribute(a)));
        svg.appendChild(copy);
    }
    return { svg, width, height };
}

export function toSVGBlob({ svg }) {
    return new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`], { type: 'image/svg+xml' });
}

async function rasterize(built, type, quality) {
    // Browsers refuse very large canvases; lower the resolution instead of failing
    const scale = Math.min(2, 8000 / Math.max(built.width, built.height));
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(built.svg))}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(built.width * scale);
    canvas.height = Math.round(built.height * scale);
    const context = canvas.getContext('2d');
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, type, quality));
    if (!blob) throw new Error('The browser could not create the image.');
    return { blob, width: canvas.width, height: canvas.height };
}

export async function toPNGBlob(built) {
    return (await rasterize(built, 'image/png')).blob;
}

/** One-page PDF the size of the diagram, holding a high-resolution image */
export async function toPDFBlob(built) {
    const image = await rasterize(built, 'image/jpeg', 0.95);
    const bytes = new Uint8Array(await image.blob.arrayBuffer());
    const w = (built.width * 0.75).toFixed(2); // px to pt
    const h = (built.height * 0.75).toFixed(2);
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;

    const parts = [];
    const offsets = [];
    let length = 0;
    const encoder = new TextEncoder();
    const write = (data) => {
        const chunk = typeof data === 'string' ? encoder.encode(data) : data;
        parts.push(chunk);
        length += chunk.length;
    };
    const object = (...body) => {
        offsets.push(length);
        write(`${offsets.length} 0 obj\n`);
        body.forEach(write);
        write('\nendobj\n');
    };

    write('%PDF-1.4\n');
    object('<< /Type /Catalog /Pages 2 0 R >>');
    object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>`);
    object(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    object(
        `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`,
        bytes, '\nendstream'
    );
    const xref = length;
    write(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
    write(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
}
