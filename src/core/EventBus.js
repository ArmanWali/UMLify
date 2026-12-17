/**
 * EventBus - Observer Pattern Implementation
 * Central event system for loose coupling between components
 */
export class EventBus {
    static #instance = null;
    
    constructor() {
        if (EventBus.#instance) {
            return EventBus.#instance;
        }
        this.listeners = new Map();
        EventBus.#instance = this;
    }
    
    static getInstance() {
        if (!EventBus.#instance) {
            EventBus.#instance = new EventBus();
        }
        return EventBus.#instance;
    }
    
    /**
     * Subscribe to an event
     * @param {string} event - Event name
     * @param {Function} callback - Callback function
     * @returns {Function} Unsubscribe function
     */
    on(event, callback) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, new Set());
        }
        this.listeners.get(event).add(callback);
        
        // Return unsubscribe function
        return () => this.off(event, callback);
    }
    
    /**
     * Subscribe to an event (fires only once)
     * @param {string} event - Event name
     * @param {Function} callback - Callback function
     */
    once(event, callback) {
        const wrapper = (data) => {
            this.off(event, wrapper);
            callback(data);
        };
        this.on(event, wrapper);
    }
    
    /**
     * Unsubscribe from an event
     * @param {string} event - Event name
     * @param {Function} callback - Callback function
     */
    off(event, callback) {
        if (this.listeners.has(event)) {
            this.listeners.get(event).delete(callback);
        }
    }
    
    /**
     * Emit an event
     * @param {string} event - Event name
     * @param {*} data - Event data
     */
    emit(event, data) {
        if (this.listeners.has(event)) {
            this.listeners.get(event).forEach(callback => {
                try {
                    callback(data);
                } catch (error) {
                    console.error(`Error in event listener for "${event}":`, error);
                }
            });
        }
    }
    
    /**
     * Remove all listeners for an event
     * @param {string} event - Event name
     */
    clear(event) {
        if (event) {
            this.listeners.delete(event);
        } else {
            this.listeners.clear();
        }
    }
}

// Event name constants
export const Events = {
    // Diagram
    DIAGRAM_TYPE_CHANGED: 'diagram:typeChanged',
    DIAGRAM_MODIFIED: 'diagram:modified',

    // Shapes and connections
    SHAPE_ADDED: 'shape:added',
    SHAPE_REMOVED: 'shape:removed',
    SHAPE_UPDATED: 'shape:updated',
    SHAPES_MOVED: 'shape:moved',
    CONNECTION_ADDED: 'connection:added',
    CONNECTION_REMOVED: 'connection:removed',
    CONNECTION_UPDATED: 'connection:updated',

    // Selection: { shapes, connections, count, primary }
    SELECTION_CHANGED: 'selection:changed',

    // Canvas input, in canvas coordinates
    CANVAS_PRESSED: 'canvas:pressed',
    CANVAS_MOVED: 'canvas:moved',
    CANVAS_RELEASED: 'canvas:released',
    CANVAS_CANCELLED: 'canvas:cancelled',
    CANVAS_DOUBLE_CLICKED: 'canvas:doubleClicked',
    CANVAS_CONTEXT_MENU: 'canvas:contextMenu',
    CANVAS_VIEW_CHANGED: 'canvas:viewChanged',

    // Tools
    TOOL_REQUESTED: 'tool:requested',
    TOOL_SELECTED: 'tool:selected',
    TOOL_DROPPED: 'tool:dropped',

    // Undo history
    HISTORY_CHANGED: 'history:changed',

    // Interface
    NOTIFY: 'ui:notify',
    SHOW_CONTEXT_MENU: 'ui:showContextMenu',
    APP_ACTION: 'app:action'
};
