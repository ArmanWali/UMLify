/**
 * Brings saved files from earlier versions up to date.
 *   v1: one diagram per file, absolute Y for sequence messages
 *   v2: workspace with all tabs
 *   v3: corrected line ends
 */

export const FILE_FORMAT = 'umlify-workspace';
export const FILE_VERSION = 3;

/** Earlier versions gave these a stray arrow, or referred to a missing one */
const LINE_END_FIXES = {
    aggregation: { targetArrow: 'none' },
    composition: { targetArrow: 'none' },
    pkgContainment: { sourceArrow: 'circle-plus', targetArrow: 'none' },
    erdOneToMany: { sourceArrow: 'one', targetArrow: 'crowfoot' },
    compAssembly: { middle: 'assembly' }
};

function migrateDiagram(data) {
    const shapes = (data.shapes || []).map(s => {
        const properties = { ...s.properties };
        if (!properties.stereotype) delete properties.stereotype;
        return { ...s, properties };
    });
    const byId = new Map(shapes.map(s => [s.id, s]));
    const connections = (data.connections || []).map(c => {
        const end = ({ shapeId, anchor = 'auto', offsetY = null, y = null } = {}) => ({
            shapeId,
            anchor,
            offsetY: offsetY ?? (y !== null && byId.has(shapeId) ? y - byId.get(shapeId).y : null)
        });
        return { ...c, source: end(c.source), target: end(c.target), style: { ...c.style, ...LINE_END_FIXES[c.type] } };
    });
    return { ...data, shapes, connections };
}

/**
 * @param {Object} data - parsed file
 * @returns {{name: string, activeType: string, diagrams: Object}}
 * @throws {Error} with a message for the user
 */
export function readWorkspace(data) {
    let { name, activeType, diagrams, version } = data || {};
    if (data && Array.isArray(data.shapes) && data.type) {
        diagrams = { [data.type]: data };
        activeType = data.type;
        version = 1;
    } else if (data?.format !== FILE_FORMAT || !diagrams || typeof diagrams !== 'object') {
        throw new Error('This file is not a UMLify diagram.');
    }
    if (version > FILE_VERSION) throw new Error('This file was saved by a newer version of UMLify.');
    if (version < FILE_VERSION) {
        diagrams = Object.fromEntries(Object.entries(diagrams).map(([type, d]) => [type, migrateDiagram(d)]));
    }
    return { name: String(name || '').trim() || 'Untitled', activeType, diagrams };
}
