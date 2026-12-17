/**
 * State Diagram Plugin
 */

import { DiagramPlugin } from '../../core/PluginRegistry.js';
import { Shape } from '../../shapes/Shape.js';
import { textWidth } from '../../shapes/draw.js';

/** Small symbols without text */
class Pseudostate extends Shape {
    static width = 30;
    static height = 30;
    static minWidth = 16;
    static minHeight = 16;
    static outline = 'ellipse';
    static properties = {};
    static editors = [];
}

export class InitialState extends Pseudostate {
    static type = 'initial';
    static label = 'Initial';
    static shortcut = 'I';
    draw(pen, w, h) { pen.ellipse(w / 2, h / 2, w / 2, h / 2, { fill: 'ink', body: true }); }
}

export class FinalState extends Pseudostate {
    static type = 'final';
    static label = 'Final';
    static shortcut = 'F';
    draw(pen, w, h) {
        pen.ellipse(w / 2, h / 2, w / 2, h / 2, { body: true });
        pen.ellipse(w / 2, h / 2, w * 0.3, h * 0.3, { fill: 'ink' });
    }
}

export class ChoiceState extends Pseudostate {
    static type = 'choice';
    static label = 'Choice';
    static shortcut = 'C';
    static width = 40;
    static height = 40;
    static outline = 'diamond';
    draw(pen, w, h) { pen.poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]], { body: true }); }
}

export class HistoryState extends Pseudostate {
    static type = 'history';
    static label = 'History';
    static shortcut = 'Y';
    static properties = { deep: false };
    static editors = [{ key: 'deep', label: 'Deep history', type: 'checkbox' }];
    draw(pen, w, h) {
        pen.ellipse(w / 2, h / 2, w / 2, h / 2, { body: true });
        pen.text(this.properties.deep ? 'H*' : 'H', w / 2, h / 2, { weight: 700, size: 14 });
        if (pen.icon) pen.path(`M ${w * 0.36} ${h * 0.28} V ${h * 0.72} M ${w * 0.64} ${h * 0.28} V ${h * 0.72} M ${w * 0.36} ${h / 2} H ${w * 0.64}`, { fill: 'none' });
    }
}

export class ForkJoinBar extends Pseudostate {
    static type = 'forkjoin';
    static label = 'Fork/Join';
    static shortcut = 'J';
    static width = 8;
    static height = 80;
    static minWidth = 6;
    static minHeight = 6;
    static outline = 'rect';
    draw(pen, w, h) { pen.rect(0, 0, w, h, { fill: 'ink', rx: 2, body: true }); }
}

export class StateShape extends Shape {
    static type = 'state';
    static label = 'State';
    static shortcut = 'S';
    static width = 120;
    static height = 60;
    static minWidth = 60;
    static minHeight = 36;
    static properties = { name: 'State', entryAction: '', doActivity: '', exitAction: '' };
    static editors = [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'entryAction', label: 'Entry action', type: 'text' },
        { key: 'doActivity', label: 'Do activity', type: 'text' },
        { key: 'exitAction', label: 'Exit action', type: 'text' }
    ];

    #actions() {
        const { entryAction, doActivity, exitAction } = this.properties;
        return [['entry', entryAction], ['do', doActivity], ['exit', exitAction]]
            .filter(([, value]) => value).map(([label, value]) => `${label} / ${value}`);
    }

    measureContent() {
        const actions = this.#actions();
        return {
            width: Math.max(0, ...actions.map(a => textWidth(a, 12) + 24)),
            height: this.titleHeight(this.baseWidth - 16) + 14 + (actions.length ? actions.length * 17 + 10 : 0)
        };
    }

    draw(pen, w, h) {
        const actions = this.#actions();
        pen.rect(0, 0, w, h, { rx: 14, body: true });
        if (!actions.length) {
            this.drawTitle(pen, w, h / 2);
            return;
        }
        const top = this.titleHeight(w - 16) + 14;
        this.drawTitle(pen, w, top / 2);
        pen.line(0, top, w, top, { width: 1 });
        actions.forEach((a, i) => pen.text(a, 12, top + 13 + i * 17, { size: 12, anchor: 'start' }));
    }

    getTextTarget() {
        const height = this.#actions().length ? 34 : this.height;
        return { key: 'name', box: { x: 0, y: 0, width: this.width, height } };
    }
}

export class CompositeState extends Shape {
    static type = 'composite';
    static label = 'Composite State';
    static shortcut = 'M';
    static width = 240;
    static height = 180;
    static minWidth = 100;
    static minHeight = 70;
    static container = true;
    static properties = { name: 'Composite State' };

    draw(pen, w, h) {
        const top = pen.icon ? h * 0.25 : 30;
        pen.rect(0, 0, w, h, { rx: 14, body: true });
        pen.line(0, top, w, top, { width: 1 });
        this.drawTitle(pen, w, 15);
    }

    getTextTarget() { return { key: 'name', box: { x: 0, y: 0, width: this.width, height: 30 } }; }
}

/** Flow rules shared by state and activity diagrams */
export function checkFlow(source, target, initial, final) {
    if (target.type === initial) return 'Nothing can lead into the initial node.';
    if (source.type === final) return 'Nothing can leave the final node.';
    return null;
}

export class StatePlugin extends DiagramPlugin {
    get id() { return 'state'; }
    get name() { return 'State Diagram'; }

    get shapes() {
        return [InitialState, StateShape, CompositeState, ChoiceState, ForkJoinBar, HistoryState, FinalState];
    }

    get connectors() {
        return [
            { type: 'transition', label: 'Transition', shortcut: 'R', targetArrow: 'filled' },
            { type: 'selfTransition', label: 'Self Transition', shortcut: 'L', targetArrow: 'filled', self: true }
        ];
    }

    checkRules(source, target) {
        if (source === target && !['state', 'composite'].includes(source.type)) {
            return 'Only states can have a self transition.';
        }
        return checkFlow(source, target, 'initial', 'final');
    }
}
