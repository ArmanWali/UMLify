/**
 * Class Diagram Plugin
 */

import { DiagramPlugin } from '../../core/PluginRegistry.js';
import { CompartmentShape } from '../../shapes/CompartmentShape.js';
import { PackageShape } from '../../shapes/PackageShape.js';

const NAME = { key: 'name', label: 'Name', type: 'text' };
const STEREOTYPE = { key: 'stereotype', label: 'Stereotype', type: 'text' };
const ATTRIBUTES = { key: 'attributes', label: 'Attributes', type: 'list', placeholder: '- name: Type' };
const METHODS = { key: 'methods', label: 'Methods', type: 'list', placeholder: '+ operation(): void' };

export class ClassShape extends CompartmentShape {
    static type = 'class';
    static label = 'Class';
    static shortcut = 'C';
    static iconLetter = 'C';
    static compartments = ['attributes', 'methods'];
    static properties = { name: 'ClassName', stereotype: '', attributes: [], methods: [], isAbstract: false };
    static editors = [NAME, STEREOTYPE, { key: 'isAbstract', label: 'Abstract', type: 'checkbox' }, ATTRIBUTES, METHODS];
}

export class AbstractClassShape extends ClassShape {
    static type = 'abstractClass';
    static label = 'Abstract Class';
    static shortcut = 'A';
    static iconLetter = 'A';
    static properties = { ...ClassShape.properties, name: 'AbstractClass', stereotype: 'abstract', isAbstract: true };
}

export class InterfaceShape extends ClassShape {
    static type = 'interface';
    static label = 'Interface';
    static shortcut = 'I';
    static iconLetter = 'I';
    static properties = { ...ClassShape.properties, name: 'InterfaceName', stereotype: 'interface' };
    static editors = [NAME, STEREOTYPE, ATTRIBUTES, METHODS];
}

export class EnumShape extends CompartmentShape {
    static type = 'enum';
    static label = 'Enum';
    static shortcut = 'E';
    static iconLetter = 'E';
    static compartments = ['values'];
    static properties = { name: 'EnumName', stereotype: 'enumeration', values: ['VALUE_A', 'VALUE_B'] };
    static editors = [NAME, STEREOTYPE, { key: 'values', label: 'Values', type: 'list', placeholder: 'VALUE' }];
}

export class ClassPlugin extends DiagramPlugin {
    get id() { return 'class'; }
    get name() { return 'Class Diagram'; }
    get shapes() { return [ClassShape, AbstractClassShape, InterfaceShape, EnumShape, PackageShape]; }

    get connectors() {
        return [
            { type: 'association', label: 'Association', shortcut: 'S' },
            { type: 'inheritance', label: 'Inheritance', shortcut: 'N', targetArrow: 'triangle' },
            { type: 'realization', label: 'Realization', shortcut: 'R', lineStyle: 'dashed', targetArrow: 'triangle' },
            { type: 'aggregation', label: 'Aggregation', shortcut: 'G', sourceArrow: 'diamond' },
            { type: 'composition', label: 'Composition', shortcut: 'M', sourceArrow: 'diamond-filled' },
            { type: 'dependency', label: 'Dependency', shortcut: 'D', lineStyle: 'dashed', targetArrow: 'open' }
        ];
    }

    checkRules(source, target, type) {
        if (source === target && (type === 'inheritance' || type === 'realization')) {
            return 'A class cannot inherit from or realize itself.';
        }
        if ([source, target].some(s => s.type === 'package') && type !== 'dependency') {
            return 'Packages can only be joined by a dependency.';
        }
        if (type === 'realization' && target.type !== 'interface') {
            return 'Realization points to an interface. Use Inheritance for classes.';
        }
        return null;
    }
}
