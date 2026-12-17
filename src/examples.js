/**
 * A small example for each diagram type.
 *   shapes: [id, type, x, y, properties, options]
 *   links:  [connector type, from, to, label, options]
 * `at` is the height of a sequence message; ends are [start label, end label].
 */

import { ShapeFactory } from './shapes/ShapeFactory.js';
import { Connection } from './shapes/Connection.js';
import { generateId } from './utils/geometry.js';

const EXAMPLES = {
    sequence: {
        shapes: [
            ['f', 'fragment', 230, 310, { operator: 'alt', guard: '[in stock]', elseGuard: '[sold out]' }, { width: 590, height: 190 }],
            ['u', 'actor', 90, 50, { name: 'Customer' }, { lifelineLength: 400 }],
            ['s', 'object', 340, 80, { name: 'Web Shop' }, { lifelineLength: 400 }],
            ['k', 'object', 620, 80, { name: 'Inventory' }, { lifelineLength: 400 }],
            ['b', 'activation', 392, 170, {}, { height: 310 }]
        ],
        links: [
            ['syncMessage', 'u', 'b', 'placeOrder(items)', { at: 190 }],
            ['syncMessage', 'b', 'k', 'checkStock(items)', { at: 230 }],
            ['returnMessage', 'k', 'b', 'stock level', { at: 280 }],
            ['selfMessage', 'k', 'k', 'reserve()', { at: 350 }],
            ['returnMessage', 'b', 'u', 'confirmation', { at: 380 }],
            ['returnMessage', 'b', 'u', 'out of stock', { at: 450 }]
        ]
    },
    class: {
        shapes: [
            ['p', 'interface', 380, 40, { name: 'Payable', methods: ['+ pay(amount: double): bool'] }],
            ['o', 'class', 380, 220, { name: 'Order', attributes: ['- id: int', '- date: Date', '- status: Status'], methods: ['+ total(): double', '+ place(): void'] }],
            ['c', 'class', 60, 240, { name: 'Customer', attributes: ['- name: String', '- email: String'], methods: ['+ register(): void'] }],
            ['l', 'class', 390, 460, { name: 'OrderLine', attributes: ['- quantity: int'], methods: ['+ subtotal(): double'] }],
            ['d', 'class', 740, 460, { name: 'Product', attributes: ['- title: String', '- price: double'] }],
            ['e', 'enum', 740, 220, { name: 'Status', values: ['NEW', 'PAID', 'SHIPPED'] }]
        ],
        links: [
            ['realization', 'o', 'p'],
            ['association', 'c', 'o', 'places', { ends: ['1', '0..*'] }],
            ['composition', 'o', 'l', '', { ends: ['1', '1..*'] }],
            ['association', 'l', 'd', '', { ends: ['0..*', '1'] }],
            ['dependency', 'o', 'e']
        ]
    },
    usecase: {
        shapes: [
            ['y', 'system', 260, 40, { name: 'Online Library' }, { width: 520, height: 400 }],
            ['m', 'ucActor', 80, 180, { name: 'Member' }],
            ['l', 'ucActor', 900, 180, { name: 'Librarian' }],
            ['s', 'usecase', 300, 100, { name: 'Search catalogue' }],
            ['b', 'usecase', 300, 200, { name: 'Borrow book' }],
            ['r', 'usecase', 300, 320, { name: 'Return book' }],
            ['a', 'usecase', 600, 200, { name: 'Log in' }],
            ['f', 'usecase', 600, 320, { name: 'Pay late fee' }],
            ['c', 'usecase', 600, 100, { name: 'Manage catalogue' }]
        ],
        links: [
            ['ucAssociation', 'm', 's'], ['ucAssociation', 'm', 'b'], ['ucAssociation', 'm', 'r'], ['ucAssociation', 'l', 'c'],
            ['include', 'b', 'a'], ['extend', 'f', 'r']
        ]
    },
    state: {
        shapes: [
            ['i', 'initial', 80, 145],
            ['n', 'state', 200, 130, { name: 'Draft', doActivity: 'edit text' }, { width: 140 }],
            ['r', 'state', 460, 130, { name: 'In Review', entryAction: 'notify reviewer' }, { width: 160 }],
            ['c', 'choice', 520, 290],
            ['p', 'state', 720, 280, { name: 'Published' }],
            ['f', 'final', 920, 295]
        ],
        links: [
            ['transition', 'i', 'n'], ['transition', 'n', 'r', 'submit'], ['transition', 'r', 'c', 'decide'],
            ['transition', 'c', 'p', '[approved]'], ['transition', 'c', 'n', '[rejected]', { route: 'orthogonal', bends: [[270, 310]] }],
            ['transition', 'p', 'f', 'archive'], ['selfTransition', 'n', 'n', 'save']
        ]
    },
    activity: {
        shapes: [
            ['w1', 'swimlane', 80, 40, { name: 'Customer' }, { width: 260, height: 560 }],
            ['w2', 'swimlane', 340, 40, { name: 'Shop' }, { width: 320, height: 560 }],
            ['i', 'actInitial', 195, 90],
            ['a', 'action', 140, 160, { name: 'Place order' }],
            ['b', 'action', 440, 160, { name: 'Check stock' }],
            ['d', 'decision', 490, 260],
            ['e', 'action', 140, 255, { name: 'Receive apology' }],
            ['s', 'action', 440, 360, { name: 'Ship order' }],
            ['o', 'objectNode', 440, 460, { name: 'Invoice' }, { width: 140 }],
            ['p', 'action', 140, 460, { name: 'Pay invoice' }],
            ['f', 'actFinal', 195, 550]
        ],
        links: [
            ['controlFlow', 'i', 'a'], ['controlFlow', 'a', 'b'], ['controlFlow', 'b', 'd'],
            ['controlFlow', 'd', 'e', '[no]'], ['controlFlow', 'd', 's', '[yes]'], ['objectFlow', 's', 'o'],
            ['objectFlow', 'o', 'p'], ['controlFlow', 'p', 'f']
        ]
    },
    erd: {
        shapes: [
            ['s', 'entity', 80, 120, { name: 'Student', attributes: [{ name: 'id', type: 'INT', isPK: true }, { name: 'name', type: 'VARCHAR' }, { name: 'email', type: 'VARCHAR' }] }],
            ['e', 'entity', 400, 120, { name: 'Enrollment', attributes: [{ name: 'student_id', type: 'INT', isPK: true, isFK: true }, { name: 'course_id', type: 'INT', isPK: true, isFK: true }, { name: 'grade', type: 'CHAR' }] }],
            ['c', 'entity', 760, 120, { name: 'Course', attributes: [{ name: 'id', type: 'INT', isPK: true }, { name: 'title', type: 'VARCHAR' }, { name: 'teacher_id', type: 'INT', isFK: true }] }],
            ['t', 'entity', 760, 340, { name: 'Teacher', attributes: [{ name: 'id', type: 'INT', isPK: true }, { name: 'name', type: 'VARCHAR' }] }],
            ['a', 'attribute', 480, 380, { name: 'office hours', isMultivalued: true }, { width: 130 }]
        ],
        links: [
            ['erdOneToMany', 's', 'e'], ['erdOneToMany', 'c', 'e'], ['erdOneToMany', 't', 'c', 'teaches'], ['erdLink', 'a', 't']
        ]
    },
    component: {
        shapes: [
            ['n', 'node', 400, 60, { name: 'App Server', stereotype: 'device' }, { width: 320, height: 320 }],
            ['u', 'component', 80, 120, { name: 'Web UI' }],
            ['o', 'component', 480, 120, { name: 'Order Service' }, { width: 160 }],
            ['p', 'component', 480, 260, { name: 'Payment Service' }, { width: 160 }],
            ['d', 'component', 840, 120, { name: 'Database', stereotype: 'subsystem' }],
            ['b', 'interface', 860, 275, { name: 'IBank' }]
        ],
        links: [
            ['compAssembly', 'u', 'o', 'IOrders'], ['compDependency', 'o', 'p'], ['compDependency', 'o', 'd', 'SQL'], ['compDependency', 'p', 'b']
        ]
    },
    package: {
        shapes: [
            ['a', 'package', 340, 40, { name: 'Application' }, { width: 420, height: 220 }],
            ['u', 'package', 370, 120, { name: 'ui' }, { width: 150, height: 110 }],
            ['s', 'package', 580, 120, { name: 'services' }, { width: 150, height: 110 }],
            ['d', 'package', 80, 340, { name: 'domain' }],
            ['p', 'subsystem', 460, 340, { name: 'persistence' }],
            ['t', 'note', 80, 100, { name: 'The UI never talks to persistence directly.' }, { width: 170 }]
        ],
        links: [
            ['pkgImport', 'u', 's'], ['pkgAccess', 'a', 'p'], ['pkgImport', 'p', 'd'], ['noteAnchor', 't', 'a']
        ]
    }
};

/**
 * @param {DiagramPlugin} plugin
 * @returns {{shapes: Shape[], connections: Connection[]}}
 */
export function buildExample(plugin) {
    const { shapes, links } = EXAMPLES[plugin.id];
    const byKey = new Map(shapes.map(([key, type, x, y, properties = {}, options = {}]) => [
        key,
        ShapeFactory.create(type, { id: generateId('shape'), diagramType: plugin.id, x, y, properties, ...options })
    ]));
    const connections = links.map(([type, from, to, label, { at = null, ends = ['', ''], route, bends = [] } = {}]) => {
        const { lineStyle = 'solid', sourceArrow = 'none', targetArrow = 'none', middle, text = '' } = plugin.getConnector(type);
        const end = (key) => ({ shapeId: byKey.get(key).id, offsetY: at === null ? null : at - byKey.get(key).y });
        return new Connection({
            type,
            diagramType: plugin.id,
            source: end(from),
            target: end(to),
            waypoints: bends.map(([x, y]) => ({ x, y })),
            properties: { label: label ?? text, sourceLabel: ends[0], targetLabel: ends[1] },
            style: { lineStyle, sourceArrow, targetArrow, ...(middle && { middle }), ...(route && { routing: route }) }
        });
    });
    return { shapes: Array.from(byKey.values()), connections };
}
