/**
 * Text form of list members. Class members are plain strings; entity columns
 * are { name, type, isPK, isFK } and read as "PK id: INT".
 */

export function formatColumn(column) {
    if (typeof column === 'string') return column;
    const key = [column.isPK && 'PK', column.isFK && 'FK'].filter(Boolean).join(' ');
    return `${key ? `${key} ` : ''}${column.name}${column.type ? `: ${column.type}` : ''}`;
}

export function parseColumn(line) {
    let rest = line.trim();
    const flags = { isPK: false, isFK: false };
    for (let m; (m = /^(PK|FK)[\s,]+/i.exec(rest));) {
        flags[m[1].toUpperCase() === 'PK' ? 'isPK' : 'isFK'] = true;
        rest = rest.slice(m[0].length);
    }
    const [name, ...type] = rest.split(':');
    return { name: name.trim(), type: type.join(':').trim(), ...flags };
}

export function formatList(items) {
    return (items || []).map(formatColumn).join('\n');
}

/** @param {boolean} columns - parse as entity columns */
export function parseList(text, columns) {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    return columns ? lines.map(parseColumn) : lines;
}

/** Entities keep their columns as objects */
export function usesColumns(shape) {
    return shape.diagramType === 'erd';
}
