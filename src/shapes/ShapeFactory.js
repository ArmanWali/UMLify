/**
 * ShapeFactory - Factory Pattern Implementation
 *
 * Creates shapes from type names. Names are scoped by diagram type, because
 * 'interface' and 'package' mean different shapes in different diagrams.
 */

import { Shape } from './Shape.js';

class ShapeFactoryClass {
    #classes = new Map();

    /**
     * @param {string} diagramType
     * @param {typeof Shape} ShapeClass - its static `type` is the name
     */
    register(diagramType, ShapeClass) {
        this.#classes.set(`${diagramType}:${ShapeClass.type}`, ShapeClass);
    }

    has(diagramType, type) {
        return this.#classes.has(`${diagramType}:${type}`);
    }

    /**
     * @param {string} type
     * @param {Object} options - shape options; options.diagramType selects the scope
     * @returns {Shape}
     */
    create(type, options = {}) {
        const ShapeClass = this.#classes.get(`${options.diagramType}:${type}`);
        if (!ShapeClass) throw new Error(`Unknown shape "${type}" in ${options.diagramType} diagram`);
        return new ShapeClass(options);
    }

    /**
     * Recreate a shape from Shape#toJSON output
     * @param {Object} data
     * @param {Object} [overrides] - e.g. a new id and position when pasting
     * @returns {Shape}
     */
    fromJSON(data, overrides = {}) {
        return this.create(data.type, { ...data.extra, ...data, ...overrides });
    }
}

export const ShapeFactory = new ShapeFactoryClass();
