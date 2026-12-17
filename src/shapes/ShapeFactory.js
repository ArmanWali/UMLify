/**
 * ShapeFactory - Factory Pattern Implementation
 * Creates shapes based on type.
 *
 * Several diagram types reuse the same short type names ('interface' exists in
 * both Class and Component diagrams, 'package' in Class and Package diagrams).
 * Registrations are therefore namespaced by diagram type: a lookup first tries
 * "<diagramType>:<type>" and only then falls back to the bare type.
 */

import { Shape } from './Shape.js';

class ShapeFactoryClass {
    constructor() {
        this.shapeClasses = new Map();
        this.shapeDefaults = new Map();
    }

    #key(type, namespace) {
        return namespace ? `${namespace}:${type}` : type;
    }

    /**
     * Register a shape class for a type
     * @param {string} type - Shape type
     * @param {Function} ShapeClass - Shape class constructor
     * @param {Object} defaults - Default properties
     * @param {string} [namespace] - Diagram type that owns this shape type
     */
    register(type, ShapeClass, defaults = {}, namespace = null) {
        this.shapeClasses.set(this.#key(type, namespace), ShapeClass);
        this.shapeDefaults.set(this.#key(type, namespace), defaults);
        // Keep a bare-name fallback, but never let a later plugin overwrite an earlier one
        if (namespace && !this.shapeClasses.has(type)) {
            this.shapeClasses.set(type, ShapeClass);
            this.shapeDefaults.set(type, defaults);
        }
    }

    #resolve(type, namespace) {
        const nsKey = this.#key(type, namespace);
        if (namespace && this.shapeClasses.has(nsKey)) {
            return { ShapeClass: this.shapeClasses.get(nsKey), defaults: this.shapeDefaults.get(nsKey) };
        }
        return {
            ShapeClass: this.shapeClasses.get(type) || Shape,
            defaults: this.shapeDefaults.get(type) || {}
        };
    }

    /**
     * Create a shape
     * @param {string} type - Shape type
     * @param {Object} options - Shape options (options.diagramType selects the namespace)
     * @returns {Shape}
     */
    create(type, options = {}) {
        const { ShapeClass, defaults } = this.#resolve(type, options.diagramType);
        return new ShapeClass({
            type,
            ...defaults,
            ...options
        });
    }

    /**
     * Recreate a shape from its serialized form (see Shape#toJSON).
     * Subclass constructors assign default property values, so the saved
     * properties, style, geometry and extra state are re-applied afterwards.
     * @param {Object} data - Serialized shape
     * @param {Object} [overrides] - Fields to override (e.g. a new id when pasting)
     * @returns {Shape}
     */
    fromJSON(data, overrides = {}) {
        const props = data.properties || {};
        const shape = this.create(data.type, {
            ...props,
            ...(data.extra || {}),
            id: data.id,
            diagramType: data.diagramType,
            x: data.x,
            y: data.y,
            width: data.width,
            height: data.height,
            style: { ...(data.style || {}) },
            ...overrides
        });

        shape.properties = { ...shape.properties, ...structuredClone(props) };
        shape.style = { ...shape.style, ...(data.style || {}) };
        Object.assign(shape, data.extra || {});
        shape.type = data.type;
        shape.x = overrides.x ?? data.x ?? shape.x;
        shape.y = overrides.y ?? data.y ?? shape.y;
        shape.width = data.width ?? shape.width;
        shape.height = data.height ?? shape.height;
        if (overrides.id) shape.id = overrides.id;
        if (data.diagramType) shape.diagramType = data.diagramType;
        return shape;
    }

    /**
     * Check if a type is registered
     * @param {string} type - Shape type
     * @param {string} [namespace] - Diagram type
     * @returns {boolean}
     */
    has(type, namespace = null) {
        return this.shapeClasses.has(this.#key(type, namespace)) || this.shapeClasses.has(type);
    }

    /**
     * Get all registered types
     * @returns {string[]}
     */
    getTypes() {
        return Array.from(this.shapeClasses.keys());
    }
}

// Singleton export
export const ShapeFactory = new ShapeFactoryClass();

// Register base shape
ShapeFactory.register('rectangle', Shape, {
    width: 120,
    height: 60
});
