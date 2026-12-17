/**
 * Activity Diagram Plugin
 */

import { DiagramPlugin } from '../../core/PluginRegistry.js';
import { Shape } from '../../shapes/Shape.js';
import { InitialState, FinalState, ChoiceState, ForkJoinBar, checkFlow } from '../state/StatePlugin.js';

export class ActivityInitial extends InitialState { static type = 'actInitial'; }
export class ActivityFinal extends FinalState { static type = 'actFinal'; }

export class DecisionNode extends ChoiceState {
    static type = 'decision';
    static label = 'Decision/Merge';
    static shortcut = 'D';
}

export class ActivityForkJoin extends ForkJoinBar {
    static type = 'actForkJoin';
    static width = 100;
    static height = 8;
}

export class ActionNode extends Shape {
    static type = 'action';
    static label = 'Action';
    static shortcut = 'A';
    static width = 140;
    static height = 50;
    static minWidth = 60;
    static minHeight = 30;
    static properties = { name: 'Action' };
    measureContent() { return { width: 0, height: this.titleHeight(this.baseWidth - 20, 500) + 12 }; }
    draw(pen, w, h) {
        pen.rect(0, 0, w, h, { rx: 14, body: true });
        this.drawTitle(pen, w, h / 2, { weight: 500, maxWidth: w - 20 });
    }
}

export class ObjectNode extends Shape {
    static type = 'objectNode';
    static label = 'Object';
    static shortcut = 'O';
    static width = 100;
    static height = 50;
    static minWidth = 50;
    static minHeight = 30;
    static properties = { name: 'Object' };
    measureContent() { return { width: 0, height: this.titleHeight(this.baseWidth - 16, 500) + 12 }; }
    draw(pen, w, h) {
        pen.rect(0, 0, w, h, { body: true });
        this.drawTitle(pen, w, h / 2, { weight: 500 });
    }
}

export class SendSignal extends ObjectNode {
    static type = 'sendSignal';
    static label = 'Send Signal';
    static shortcut = 'G';
    static width = 120;
    static height = 40;
    static properties = { name: 'Signal' };
    draw(pen, w, h) {
        const tip = Math.min(18, h / 2);
        pen.poly([[0, 0], [w - tip, 0], [w, h / 2], [w - tip, h], [0, h]], { body: true });
        this.drawTitle(pen, w, h / 2, { weight: 500, cx: (w - tip / 2) / 2, maxWidth: w - tip - 12 });
    }
}

export class AcceptEvent extends ObjectNode {
    static type = 'acceptEvent';
    static label = 'Accept Event';
    static shortcut = 'E';
    static width = 120;
    static height = 40;
    static properties = { name: 'Event' };
    draw(pen, w, h) {
        const tip = Math.min(18, h / 2);
        pen.poly([[0, 0], [w, 0], [w, h], [0, h], [tip, h / 2]], { body: true });
        this.drawTitle(pen, w, h / 2, { weight: 500, cx: (w + tip) / 2, maxWidth: w - tip - 12 });
    }
}

export class Swimlane extends Shape {
    static type = 'swimlane';
    static label = 'Swimlane';
    static shortcut = 'W';
    static width = 200;
    static height = 400;
    static minWidth = 80;
    static minHeight = 100;
    static container = true;
    static properties = { name: 'Swimlane' };
    draw(pen, w, h) {
        const top = pen.icon ? h * 0.18 : 30;
        pen.rect(0, 0, w, h, { body: true });
        pen.rect(0, 0, w, top, { fill: 'tint' });
        this.drawTitle(pen, w, 15, { weight: 700 });
    }
    getTextTarget() { return { key: 'name', box: { x: 0, y: 0, width: this.width, height: 30 } }; }
}

export class ActivityPlugin extends DiagramPlugin {
    get id() { return 'activity'; }
    get name() { return 'Activity Diagram'; }

    get shapes() {
        return [ActivityInitial, ActionNode, DecisionNode, ActivityForkJoin, ObjectNode, SendSignal, AcceptEvent, Swimlane, ActivityFinal];
    }

    get connectors() {
        return [
            { type: 'controlFlow', label: 'Control Flow', shortcut: 'C', targetArrow: 'open' },
            { type: 'objectFlow', label: 'Object Flow', shortcut: 'B', lineStyle: 'dashed', targetArrow: 'open' }
        ];
    }

    checkRules(source, target) {
        if ([source, target].some(s => s.type === 'swimlane')) return 'Connect the actions inside a swimlane, not the lane.';
        if (source === target && source.type !== 'action') return 'Connect two different elements.';
        return checkFlow(source, target, 'actInitial', 'actFinal');
    }
}
