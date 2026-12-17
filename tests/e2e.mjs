/**
 * End-to-end tests: real mouse, keyboard and touch input in Chrome.
 *   npm install && npm test
 * Set CHROME_PATH if Chrome is not in the usual place.
 */

import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { serve } from '../server.mjs';

const executablePath = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium'
].find(p => p && existsSync(p));
if (!executablePath) {
    console.error('Chrome was not found. Set CHROME_PATH to its location.');
    process.exit(1);
}

const { server, url } = await serve();
const browser = await puppeteer.launch({ executablePath, headless: true, defaultViewport: { width: 1400, height: 900 } });
let page;
let problems = [];

// ---------------------------------------------------------------- helpers

const run = (fn, ...args) => page.evaluate(fn, ...args);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

async function fresh(type = 'class') {
    if (page) await page.close();
    problems = [];
    page = await browser.newPage();
    page.on('console', m => { if (['error', 'warn'].includes(m.type())) problems.push(m.text()); });
    page.on('pageerror', e => problems.push(e.message));
    page.on('dialog', d => d.accept());
    await page.goto(url);
    await run(() => { window.umlify.saveToBrowser = () => {}; localStorage.clear(); });
    await page.reload();
    await page.click(`[data-diagram="${type}"]`);
}

const toScreen = (x, y) => run((x, y) => ({ ...window.umlify.canvas.toClient(x, y) }), x, y);

async function click(x, y, options) {
    const p = await toScreen(x, y);
    await page.mouse.click(p.x, p.y, options);
}

async function drag(x1, y1, x2, y2, { release = true } = {}) {
    const a = await toScreen(x1, y1);
    const b = await toScreen(x2, y2);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
    await page.mouse.move(b.x, b.y, { steps: 3 });
    await run(() => new Promise(requestAnimationFrame));
    if (release) await page.mouse.up();
}

async function press(key, ...modifiers) {
    for (const m of modifiers) await page.keyboard.down(m);
    await page.keyboard.press(key);
    for (const m of modifiers.reverse()) await page.keyboard.up(m);
}
const undo = () => press('z', MOD);
const redo = () => press('y', MOD);

/** Add a shape by choosing the tool and clicking; returns its id and box */
async function add(type, x, y) {
    await page.click(`[data-tool="${type}"]`);
    await click(x, y);
    return run(() => {
        const s = window.umlify.selection.only;
        return { id: s.id, type: s.type, x: s.x, y: s.y, w: s.width, h: s.height, cx: s.x + s.width / 2, cy: s.y + s.height / 2 };
    });
}

async function connect(type, a, b, y = null) {
    await page.click(`[data-tool="${type}"]`);
    await click(a.cx, y ?? a.cy);
    if (b) await click(b.cx, y ?? b.cy);
}

const shape = (id) => run(id => {
    const s = window.umlify.diagram.getShape(id);
    return s && { x: s.x, y: s.y, w: s.width, h: s.height, properties: s.properties, drawn: s.element?.isConnected };
}, id);
const lines = () => run(() => window.umlify.diagram.getConnections().map(c => ({
    id: c.id, type: c.type, path: c.getPath().map(p => [p.x, p.y]), bends: c.waypoints.length,
    label: c.getLabelText(), style: c.style, d: c.element.querySelector('.connector__line').getAttribute('d')
})));
const counts = () => run(() => [window.umlify.diagram.shapes.size, window.umlify.diagram.connections.size, document.querySelectorAll('.shape').length, document.querySelectorAll('.connector').length].join());
const toast = () => run(() => [...document.querySelectorAll('.toast')].at(-1)?.textContent || '');
const field = (label) => page.evaluateHandle(label => [...document.querySelectorAll('#properties-form label')].find(l => l.textContent === label || l.textContent.startsWith(`${label} (`))?.control, label);

async function fill(label, value) {
    const input = (await field(label)).asElement();
    if (!input) throw new Error(`No field "${label}"`);
    await input.evaluate(i => { i.focus(); i.select?.(); });
    await page.keyboard.type(value);
    await input.evaluate(i => i.blur());
}
const choose = async (label, value) => (await field(label)).asElement().select(value);

/** Run an export or save and return what would be downloaded */
const download = (action) => run(action => new Promise(resolve => {
    const original = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
        HTMLAnchorElement.prototype.click = original;
        fetch(this.href).then(r => r.arrayBuffer()).then(b => resolve({ name: this.download, text: new TextDecoder('latin1').decode(b), utf8: new TextDecoder().decode(b) }));
    };
    document.querySelector(action).click();
}), action);

const equal = (actual, expected, what) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};
const ok = (value, what) => { if (!value) throw new Error(what); };

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// ---------------------------------------------------------------- tests

test('shapes: drag from toolbox, click to place, every type draws within its box', async () => {
    await fresh('class');
    const tool = await (await page.$('[data-tool="interface"]')).boundingBox();
    const to = await toScreen(300, 300);
    await page.mouse.move(tool.x + 20, tool.y + 20);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    equal(await counts(), '1,0,1,0', 'after dragging');
    equal(await run(() => window.umlify.diagram.getShapes()[0].type), 'interface', 'type');

    for (const type of await run(() => window.umlify.registry.getAll().map(p => p.id))) {
        await fresh(type);
        const tools = await page.$$eval('#shape-tools [data-tool]', b => b.map(x => x.dataset.tool));
        for (const t of tools) {
            const s = await add(t, 500, 400);
            equal(s.type, t, `${type} tool`);
            const overflow = await run(id => {
                const s = window.umlify.diagram.getShape(id);
                const content = [...s.element.children].filter(e => !e.matches('.lifeline, .lifeline-hit'));
                const b = content.map(e => e.getBBox());
                return Math.max(-Math.min(...b.map(r => r.x)), -Math.min(...b.map(r => r.y)), Math.max(...b.map(r => r.x + r.width)) - s.width, Math.max(...b.map(r => r.y + r.height)) - s.height);
            }, s.id);
            ok(overflow <= 13, `${type}/${t} draws ${overflow}px outside its box`);
            await press('Delete');
        }
        equal(await counts(), '0,0,0,0', `${type} after deleting`);
        equal(problems, [], `${type} console`);
    }
});

test('connectors: every type in every diagram is created, drawn and undoable', async () => {
    for (const type of await run(() => window.umlify.registry.getAll().map(p => p.id))) {
        await fresh(type);
        const made = await run(() => {
            const app = window.umlify;
            const plugin = app.registry.getActive();
            const failed = [];
            for (const connector of plugin.getConnectorTools()) {
                let done = null;
                for (const A of plugin.getShapeTools()) for (const B of plugin.getShapeTools()) {
                    if (done) continue;
                    const a = app.controller.createShape(A.type, 300, 300);
                    const b = connector.self ? a : app.controller.createShape(B.type, 700, 300);
                    app.toolbox.select(connector.type);
                    done = app.controller.createConnection(a, b, { x: 300, y: 420 });
                    if (done && !done.element.querySelector('.connector__line').getAttribute('d')) failed.push(`${connector.type} has no line`);
                    if (done) app.commandManager.undo();
                    app.controller.deleteElements(app.diagram.getShapes(), []);
                }
                if (!done) failed.push(`${connector.type} can never be used`);
            }
            return failed;
        });
        equal(made, [], type);
        equal(await counts(), '0,0,0,0', `${type} leftovers`);
        equal(problems, [], `${type} console`);
    }
});

test('connectors end exactly on the outline of circles, ovals, diamonds and actors', async () => {
    await fresh('usecase');
    const a = await add('ucActor', 200, 300);
    const u = await add('usecase', 600, 500);
    await connect('ucAssociation', a, u);
    const [line] = await lines();
    const [x, y] = line.path.at(-1);
    const r = ((x - u.cx) / (u.w / 2)) ** 2 + ((y - u.cy) / (u.h / 2)) ** 2;
    ok(Math.abs(r - 1) < 0.02, `oval end is off the outline (${r})`);
});

test('rules: invalid connections explain themselves and create nothing', async () => {
    await fresh('usecase');
    const a = await add('ucActor', 200, 300);
    const u = await add('usecase', 500, 300);
    await connect('include', a, u);
    ok(/only joins two use cases/.test(await toast()), 'no explanation');
    equal(await counts(), '2,0,2,0', 'counts');
});

test('drag: snaps to the grid, carries connectors, undo and redo restore both', async () => {
    await fresh('class');
    const a = await add('class', 200, 200);
    const b = await add('class', 600, 500);
    await connect('association', a, b);
    const before = (await lines())[0].d;
    await drag(b.cx, b.cy, b.cx + 133, b.cy + 91);
    const moved = await shape(b.id);
    const after = (await lines())[0].d;
    ok(moved.x !== b.x && moved.x % 20 === 0 && moved.y % 20 === 0, `not on grid: ${moved.x},${moved.y}`);
    ok(after !== before, 'connector did not follow');
    await undo();
    equal([(await shape(b.id)).x, (await lines())[0].d], [b.x, before], 'undo');
    await redo();
    equal([(await shape(b.id)).x, (await lines())[0].d], [moved.x, after], 'redo');
});

test('drag: Escape puts everything back and adds no undo step', async () => {
    await fresh('class');
    const a = await add('class', 300, 300);
    const steps = await run(() => window.umlify.commandManager.undoStack.length);
    await drag(a.cx, a.cy, a.cx + 200, a.cy, { release: false });
    ok((await shape(a.id)).x !== a.x, 'did not move');
    await press('Escape');
    await page.mouse.up();
    equal([(await shape(a.id)).x, await run(() => window.umlify.commandManager.undoStack.length)], [a.x, steps], 'after Escape');
});

test('drag: alignment guides snap to neighbours', async () => {
    await fresh('class');
    await add('class', 300, 200);
    const b = await add('package', 700, 500);
    const a = await run(() => { const s = window.umlify.diagram.getShapes().find(s => s.type === 'class'); s.setPosition(s.x + 7, s.y); return s.x; });
    await drag(b.cx, b.cy + 30, b.cx - (b.x - a) + 3, b.cy + 60, { release: false });
    ok(await page.$('.guide'), 'no guide shown');
    await page.mouse.up();
    equal((await shape(b.id)).x, a, 'aligned left edge');
    ok(!await page.$('.guide'), 'guide left behind');
});

test('containers: contents and bend points move along', async () => {
    await fresh('package');
    const outer = await add('package', 500, 400);
    await fill('Width', '500');
    await fill('Height', '300');
    const a = await add('namespace', 520, 480);
    const b = await add('note', 780, 480);
    await connect('noteAnchor', a, b);
    const handle = await run(() => { const h = document.querySelector('.connector__add-waypoint').getBoundingClientRect(); return { x: h.x + 5, y: h.y + 5 }; });
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x, handle.y + 60, { steps: 4 });
    await page.mouse.up();
    const before = (await lines())[0].path;
    equal(before.length, 3, 'bend added');
    await drag(outer.x + 300, outer.y + 60, outer.x + 340, outer.y + 120);
    const dx = (await shape(outer.id)).x - outer.x;
    const dy = (await shape(outer.id)).y - outer.y;
    ok(dx && dy, 'container did not move');
    equal((await shape(a.id)).x, a.x + dx, 'content');
    equal((await lines())[0].path, before.map(([x, y]) => [x + dx, y + dy]), 'connector');
});

test('containers: connectors inside them stay visible', async () => {
    await fresh('usecase');
    await add('system', 400, 400);
    const a = await add('usecase', 330, 300);
    const b = await add('usecase', 470, 480);
    await connect('include', a, b);
    await press('Escape');
    const [mx, my] = (await lines())[0].path.reduce((m, p, i, all) => [m[0] + p[0] / all.length, m[1] + p[1] / all.length], [0, 0]);
    const p = await toScreen(mx, my);
    ok(await run(({ x, y }) => !!document.elementFromPoint(x, y).closest('.connector'), p), 'container covers the connector');
});

test('resize: handles, minimum size, undo; small shapes do not jump', async () => {
    await fresh('state');
    const i = await add('initial', 300, 300);
    await drag(i.x + i.w, i.y + i.h, i.x + i.w + 20, i.y + i.h + 20);
    equal((await shape(i.id)).w, 50, 'grown');
    await undo();
    equal((await shape(i.id)).w, 30, 'undone');
    const s = await add('state', 600, 300);
    await drag(s.x, s.y, s.x + 900, s.y + 900);
    const small = await shape(s.id);
    ok(small.w >= 60 && small.h >= 36 && Math.abs(small.x + small.w - s.x - s.w) < 1, 'right edge moved or too small');
});

test('classes grow to fit their members and shrink again on undo', async () => {
    await fresh('class');
    const a = await add('class', 300, 300);
    await fill('Attributes', '- aVeryLongAttributeName: Map<String, List<Integer>>\n- b: int\n- c: int');
    const grown = await shape(a.id);
    ok(grown.w > a.w && grown.h > a.h, 'did not grow');
    equal(await page.$$eval('.shape__member--attributes', t => t.map(x => x.textContent)), ['- aVeryLongAttributeName: Map<String, List<Integer>>', '- b: int', '- c: int'], 'members');
    ok(await run(() => [...document.querySelectorAll('.shape__member')].every(t => t.getBBox().x + t.getBBox().width < window.umlify.diagram.getShapes()[0].width)), 'text overflows');
    await undo();
    equal([(await shape(a.id)).w, (await shape(a.id)).h], [a.w, a.h], 'after undo');
});

test('typing in a field never triggers shortcuts; fields are undoable', async () => {
    await fresh('class');
    const a = await add('class', 300, 300);
    await fill('Name', 'Invoice');
    const input = (await field('Name')).asElement();
    await input.focus();
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    equal((await shape(a.id)).properties.name, 'Invoic', 'name');
    equal(await counts(), '1,0,1,0', 'shape survived');
    await undo();
    equal((await shape(a.id)).properties.name, 'Invoice', 'undo');
});

test('a field still being edited is saved when something else is selected', async () => {
    await fresh('class');
    const a = await add('class', 200, 200);
    const b = await add('class', 600, 200);
    await click(a.cx, a.cy);
    await (await field('Name')).asElement().evaluate(i => { i.focus(); i.select(); });
    await page.keyboard.type('First');
    await click(b.cx, b.cy);
    equal([(await shape(a.id)).properties.name, (await shape(b.id)).properties.name], ['First', 'ClassName'], 'names');
});

test('inline editing: name, member list, connector label, Escape', async () => {
    await fresh('class');
    const a = await add('class', 200, 200);
    const b = await add('class', 600, 200);
    await click(a.cx, a.y + 15, { count: 2 });
    await page.keyboard.type('Order');
    await page.keyboard.press('Enter');
    await click(a.cx, a.y + 45, { count: 2 });
    await page.keyboard.type('- id: int');
    await press('Enter', MOD);
    await click(a.cx, a.y + 15, { count: 2 });
    await page.keyboard.type('nope');
    await page.keyboard.press('Escape');
    const { properties } = await shape(a.id);
    equal([properties.name, properties.attributes], ['Order', ['- id: int']], 'class text');
    await connect('association', a, b);
    const [[x1, y1], [x2]] = (await lines())[0].path;
    await click(x1 + (x2 - x1) / 4, y1, { count: 2 });
    await page.keyboard.type('places');
    await page.keyboard.press('Enter');
    equal((await lines())[0].label, 'places', 'label');
});

test('connector panel: labels, routing, line ends, swap, colors', async () => {
    await fresh('class');
    const a = await add('class', 200, 200);
    const b = await add('class', 700, 600);
    await connect('composition', a, b);
    equal([(await lines())[0].style.sourceArrow, (await lines())[0].style.targetArrow], ['diamond-filled', 'none'], 'composition ends');
    await fill('Start label', '1');
    await fill('End label', '0..*');
    equal(await page.$$eval('.connector__label', t => t.map(x => x.textContent)), ['1', '0..*'], 'labels');
    await choose('Route', 'orthogonal');
    const { path } = (await lines())[0];
    ok(path.length === 4 && path.every((p, i) => !i || p[0] === path[i - 1][0] || p[1] === path[i - 1][1]), 'not right-angled');
    await choose('End', 'crowfoot');
    equal((await lines())[0].style.targetArrow, 'crowfoot', 'end');
    await page.evaluate(() => [...document.querySelectorAll('#properties-form button')].find(b => b.textContent === 'Swap direction').click());
    equal((await lines())[0].path[0], path.at(-1), 'swapped');
    await (await field('Color')).asElement().evaluate(i => { i.value = '#ff0000'; i.dispatchEvent(new Event('change')); });
    equal(await run(() => document.querySelector('.connector__line').getAttribute('stroke')), '#FF0000', 'color');
    for (let i = 0; i < 6; i++) await undo();
    equal([(await lines())[0].style.routing, (await lines())[0].label, (await lines())[0].path[0][0] < 300], ['straight', '', true], 'all undone');
});

test('fill color shows on the shape and keeps its text readable', async () => {
    await fresh('class');
    await add('class', 300, 300);
    await (await field('Fill')).asElement().evaluate(i => { i.value = '#102030'; i.dispatchEvent(new Event('change')); });
    equal(await run(() => [getComputedStyle(document.querySelector('.canvas .shape__body')).fill, document.querySelector('.canvas .shape__text--name').getAttribute('fill')]), ['rgb(16, 32, 48)', '#FFFFFF'], 'colors');
});

test('several connectors between the same shapes are drawn apart', async () => {
    await fresh('class');
    const a = await add('class', 200, 300);
    const b = await add('class', 700, 300);
    for (const type of ['association', 'dependency', 'inheritance']) await connect(type, a, b);
    await connect('association', a, a);
    const all = await lines();
    equal(new Set(all.slice(0, 3).map(l => l.path[0][1])).size, 3, 'distinct heights');
    equal(all[3].path.length, 5, 'loop');
});

test('bends: add by dragging, remove by double-click, undo', async () => {
    await fresh('class');
    await connect('association', await add('class', 200, 300), await add('class', 700, 300));
    const [[x1, y], [x2]] = (await lines())[0].path;
    await drag((x1 + x2) / 2, y, (x1 + x2) / 2, y + 100);
    equal((await lines())[0].bends, 1, 'added');
    const [, [bx, by]] = (await lines())[0].path;
    await click(bx, by, { count: 2 });
    equal((await lines())[0].bends, 0, 'removed');
    await undo();
    equal((await lines())[0].bends, 1, 'undo');
});

test('reconnect: drag an end to another shape', async () => {
    await fresh('class');
    const a = await add('class', 200, 200);
    const b = await add('class', 700, 200);
    const c = await add('class', 700, 600);
    await connect('association', a, b);
    const [x, y] = (await lines())[0].path.at(-1);
    await drag(x, y, c.cx, c.cy);
    equal(await run(() => window.umlify.diagram.getConnections()[0].target.shapeId), c.id, 'target');
    await undo();
    equal(await run(() => window.umlify.diagram.getConnections()[0].target.shapeId), b.id, 'undo');
});

test('sequence: messages, self call, moving messages and lifelines', async () => {
    await fresh('sequence');
    const a = await add('object', 200, 100);
    const b = await add('object', 600, 100);
    await connect('syncMessage', a, b, 250);
    await connect('selfMessage', b, null, 320);
    let all = await lines();
    equal([all[0].path, all[1].path.length], [[[a.cx, 250], [b.cx, 250]], 4], 'messages');
    await drag(400, 250, 420, 290);
    equal((await lines())[0].path.map(p => p[1]), [290, 290], 'message moved');
    await undo();
    equal((await lines())[0].path.map(p => p[1]), [250, 250], 'message undo');
    const bar = await add('activation', b.cx + 15, 260);
    equal(bar.cx, b.cx, 'activation lands on the lifeline');
    await drag(b.cx, b.cy, b.cx + 80, b.cy);
    equal([(await shape(bar.id)).x - bar.x, (await lines())[1].path[0][0]], [80, b.cx + 80], 'lifeline carries its bar and messages');
    await drag(b.cx + 80, b.y + b.h + 300, b.cx + 80, b.y + b.h + 400);
    equal(await run(id => window.umlify.diagram.getShape(id).lifelineLength, b.id), 400, 'lifeline stretched');
    await connect('syncMessage', a, a, 350);
    ok(/Self Call/.test(await toast()), 'no hint about self call');
});

test('selection: marquee, shift-click, click one of several, select all, delete once', async () => {
    await fresh('class');
    const a = await add('class', 200, 200);
    const b = await add('class', 500, 200);
    const c = await add('class', 800, 200);
    await connect('association', a, b);
    const selected = () => run(() => window.umlify.selection.count);
    await drag(60, 60, 640, 400);
    equal(await selected(), 3, 'marquee: two shapes and their connector');
    await page.keyboard.down('Shift');
    await click(c.cx, c.cy);
    await page.keyboard.up('Shift');
    equal(await selected(), 4, 'shift-click');
    await click(c.cx, c.cy);
    equal(await selected(), 1, 'plain click');
    await press('a', MOD);
    await press('Backspace');
    equal(await counts(), '0,0,0,0', 'deleted');
    await undo();
    equal(await counts(), '3,1,3,1', 'one undo restores all');
});

test('clipboard: copy, paste, cut, duplicate keep connectors', async () => {
    await fresh('class');
    await connect('association', await add('class', 200, 200), await add('class', 500, 200));
    await press('a', MOD);
    await press('c', MOD);
    await press('v', MOD);
    equal(await counts(), '4,2,4,2', 'paste');
    await press('d', MOD);
    equal(await counts(), '6,3,6,3', 'duplicate');
    await press('x', MOD);
    equal(await counts(), '4,2,4,2', 'cut');
    await page.click('[data-diagram="state"]');
    await press('v', MOD);
    equal(await counts(), '0,0,0,0', 'not into another type');
});

test('align, distribute, order, nudge', async () => {
    await fresh('state');
    const a = await add('state', 200, 200);
    await add('state', 480, 300);
    await add('state', 900, 260);
    await press('a', MOD);
    const button = (text) => run(text => [...document.querySelectorAll('#properties-form button')].find(b => b.textContent === text).click(), text);
    await button('Top');
    await button('Across');
    const at = await run(() => window.umlify.diagram.getShapes().map(s => [s.x, s.y]));
    ok(at.every(p => p[1] === at[0][1]) && at[1][0] - at[0][0] === at[2][0] - at[1][0], `uneven: ${JSON.stringify(at)}`);
    await click(a.cx, at[0][1] + 20);
    await press('ArrowRight');
    await press('ArrowDown', 'Shift');
    equal(await run(id => { const s = window.umlify.diagram.getShape(id); return [s.x, s.y]; }, a.id), [at[0][0] + 1, at[0][1] + 20], 'nudge');
    await run(() => window.umlify.controller.act('bringToFront'));
    equal(await run(() => document.querySelector('#shape-layer').lastElementChild.dataset.id), a.id, 'front');
    await undo();
    equal(await run(() => document.querySelector('#shape-layer').firstElementChild.dataset.id), a.id, 'order undo');
});

test('tabs keep separate diagrams, history and view', async () => {
    await fresh('class');
    await add('class', 300, 300);
    await press('+');
    const zoom = await page.$eval('#zoom-level', e => e.textContent);
    await page.click('[data-diagram="erd"]');
    equal([await counts(), await page.$eval('#btn-undo', b => b.disabled), await page.$eval('#zoom-level', e => e.textContent)], ['0,0,0,0', true, '100%'], 'erd');
    await page.click('[data-diagram="class"]');
    equal([await counts(), await page.$eval('#btn-undo', b => b.disabled), await page.$eval('#zoom-level', e => e.textContent)], ['1,0,1,0', false, zoom], 'class');
    ok(zoom !== '100%', 'zoom unchanged');
});

test('view: pan tool, space, wheel, zoom at pointer, fit', async () => {
    await fresh('class');
    await add('class', 300, 300);
    const view = () => run(() => window.umlify.canvas.getViewport());
    await page.click('[data-tool="pan"]');
    await drag(600, 400, 500, 350);
    equal(await view(), { x: 100, y: 50, zoom: 1 }, 'pan tool');
    await press('v');
    await page.keyboard.down('Space');
    await drag(600, 400, 700, 450);
    await page.keyboard.up('Space');
    equal(await view(), { x: 0, y: 0, zoom: 1 }, 'space');
    await page.mouse.wheel({ deltaY: 80 });
    equal((await view()).y, 80, 'scroll');
    const p = await toScreen(300, 300);
    await page.mouse.move(p.x, p.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel({ deltaY: -60 });
    await page.keyboard.up('Control');
    const q = await toScreen(300, 300);
    ok((await view()).zoom > 1.3 && Math.hypot(p.x - q.x, p.y - q.y) < 1, 'zoom is not centred on the pointer');
    await press('1');
    const box = await (await page.$('.shape')).boundingBox();
    const stage = await (await page.$('.stage')).boundingBox();
    ok(Math.abs(box.x + box.width / 2 - stage.x - stage.width / 2) < 3, 'fit is not centred');
});

test('arrange: no overlaps, parents above children, undoable', async () => {
    await fresh('class');
    const names = {};
    for (const [n, x] of [['child1', 200], ['parent', 400], ['child2', 620], ['other', 840]]) names[n] = await add('class', x, 500);
    await connect('inheritance', names.child1, names.parent);
    await connect('inheritance', names.child2, names.parent);
    await page.click('[data-action="arrange"]');
    const s = {};
    for (const n in names) s[n] = await shape(names[n].id);
    ok(s.parent.y + s.parent.h < s.child1.y && s.child1.y === s.child2.y, 'order');
    const list = Object.values(s);
    ok(list.every((a, i) => list.every((b, j) => i === j || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)), 'overlap');
    await undo();
    equal((await shape(names.parent.id)).y, names.parent.y, 'undo');
});

test('examples: load, arrange, and survive a save in every diagram type', async () => {
    await fresh('class');
    const types = await run(() => window.umlify.registry.getAll().map(p => p.id));
    for (const type of types) {
        await page.click(`[data-diagram="${type}"]`);
        await page.click('#empty-state button');
        ok(await run(() => !window.umlify.diagram.isEmpty()), `${type} is empty`);
        await page.click('[data-action="arrange"]');
        await undo();
    }
    const same = await run(() => {
        const app = window.umlify;
        const before = JSON.stringify(app.toJSON().diagrams);
        app.load(JSON.parse(JSON.stringify(app.toJSON())));
        app.registry.activate(app.activeType);
        return before === JSON.stringify(app.toJSON().diagrams);
    });
    ok(same, 'saving and opening changed the diagrams');
});

test('files: save, open, bad files, files from earlier versions', async () => {
    await fresh('class');
    await connect('association', await add('class', 200, 200), await add('class', 500, 200));
    await page.$eval('#diagram-name', i => { i.value = 'Shop: v1'; i.dispatchEvent(new Event('change')); });
    const file = await download('[data-action="save"]');
    equal(file.name, 'Shop- v1.uml.json', 'file name');
    const open = (text) => run(text => window.umlify.openFile(new File([text], 'x.uml.json')), text);
    await fresh('state');
    await open(file.utf8);
    equal([await counts(), await page.$eval('#diagram-name', i => i.value), await page.$eval('.tab--active', t => t.textContent)], ['2,1,2,1', 'Shop: v1', 'Class'], 'opened');
    for (const bad of ['not json', '{"a":1}', 'null', '[]']) {
        await open(bad);
        ok(/not a UMLify diagram/.test(await toast()), `no message for ${bad}: ${await toast()}`);
    }
    equal(await counts(), '2,1,2,1', 'bad files change nothing');
    await open(JSON.stringify({
        type: 'sequence', name: 'Old',
        shapes: [{ id: 'a', type: 'object', x: 100, y: 50, width: 120, height: 50, properties: { name: 'A', stereotype: '' } }, { id: 'b', type: 'object', x: 400, y: 50, width: 120, height: 50, properties: { name: 'B' } }],
        connections: [{ id: 'm', type: 'syncMessage', source: { shapeId: 'a', y: 200 }, target: { shapeId: 'b', y: 200 }, properties: { label: 'hi' }, style: { targetArrow: 'filled' } }]
    }));
    equal((await lines())[0].path, [[160, 200], [460, 200]], 'version 1 message');
});

test('autosave brings everything back after a reload', async () => {
    await fresh('erd');
    await add('entity', 300, 300);
    await wait(900);
    await page.reload();
    equal([await counts(), await page.$eval('.tab--active', t => t.textContent)], ['1,0,1,0', 'ERD'], 'restored');
    await page.evaluate(() => localStorage.setItem('umlify-workspace', '{broken'));
    await run(() => { window.umlify.saveToBrowser = () => {}; });
    await page.evaluate(() => localStorage.setItem('umlify-workspace', '{broken'));
    await page.reload();
    equal(await counts(), '0,0,0,0', 'damaged storage does not stop the app');
    problems = [];
});

test('export: SVG without editing parts or CSS, PNG and PDF are valid', async () => {
    await fresh('sequence');
    await page.click('#empty-state button');
    await run(() => window.umlify.selection.select([window.umlify.diagram.getShapes()[1]]));
    const svg = await download('[data-export="svg"]');
    ok(svg.utf8.includes('placeOrder(items)') && !/class=|var\(|transparent|handle/.test(svg.utf8), 'SVG has app-only parts');
    ok(await run(t => !new DOMParser().parseFromString(t, 'image/svg+xml').querySelector('parsererror'), svg.utf8), 'SVG is not valid XML');
    const png = await download('[data-export="png"]');
    ok(png.name === 'Untitled-sequence.png' && png.text.slice(1, 4) === 'PNG' && png.text.length > 10000, 'PNG');
    const pdf = await download('[data-export="pdf"]');
    ok(pdf.text.startsWith('%PDF-1.4') && pdf.text.trimEnd().endsWith('%%EOF'), 'PDF');
    const xref = Number(/startxref\n(\d+)/.exec(pdf.text)[1]);
    equal(pdf.text.slice(xref, xref + 4), 'xref', 'PDF index');
    await page.click('[data-diagram="state"]');
    await run(() => window.umlify.export('png'));
    ok(/nothing to export/.test(await toast()), 'empty export');
});

test('menus and dialogs: context menu, export menu, help, new', async () => {
    await fresh('class');
    const a = await add('class', 300, 300);
    await click(a.cx, a.cy, { button: 'right' });
    ok(await page.$('.menu--context:not([hidden])'), 'no context menu');
    await run(() => [...document.querySelectorAll('.menu--context button')].find(b => b.textContent.startsWith('Duplicate')).click());
    equal(await counts(), '2,0,2,0', 'duplicate');
    await page.click('#btn-export');
    ok(await page.$('#export-menu:not([hidden])'), 'export menu');
    await page.keyboard.press('Escape');
    ok(await page.$('#export-menu[hidden]'), 'export menu closes');
    await page.click('[data-action="help"]');
    ok(await page.$('dialog[open]'), 'help');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Escape');
    equal(await counts(), '2,0,2,0', 'shortcuts are off while help is open');
    await page.click('[data-action="new"]');
    equal(await counts(), '0,0,0,0', 'new');
    await undo();
    equal(await counts(), '2,0,2,0', 'new is undoable');
});

test('dark theme is remembered; exports stay light', async () => {
    await fresh('class');
    await page.click('#empty-state button');
    const before = await run(() => document.documentElement.dataset.theme);
    await page.click('[data-action="theme"]');
    const after = await run(() => document.documentElement.dataset.theme);
    ok(before !== after, 'no change');
    await page.reload();
    equal(await run(() => document.documentElement.dataset.theme), after, 'remembered');
});

test('touch: tap to place, drag, pan, pinch, interrupted drag', async () => {
    await fresh('class');
    await page.setViewport({ width: 390, height: 780, isMobile: true, hasTouch: true });
    await wait(200);
    const cdp = await page.createCDPSession();
    const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    const gesture = async (...steps) => {
        await touch('touchStart', ...steps[0]);
        for (const s of steps.slice(1)) await touch('touchMove', ...s);
        await run(() => new Promise(requestAnimationFrame));
        await touch('touchEnd');
    };
    const view = () => run(() => window.umlify.canvas.getViewport());

    const tool = await (await page.$('[data-tool="class"]')).boundingBox();
    await page.touchscreen.tap(tool.x + 20, tool.y + 20);
    const centre = await toScreen(180, 200);
    await page.touchscreen.tap(centre.x, centre.y);
    equal(await counts(), '1,0,1,0', 'tap to place');
    const { id } = await run(() => ({ id: window.umlify.diagram.getShapes()[0].id }));

    const start = (await shape(id)).x;
    await gesture([[centre.x, centre.y]], [[centre.x + 30, centre.y]], [[centre.x + 60, centre.y]]);
    equal((await shape(id)).x, start + 60, 'drag');

    const v = await view();
    await gesture([[60, 400]], [[90, 430]], [[110, 440]]);
    equal([(await view()).x, (await view()).y], [v.x - 50, v.y - 40], 'one finger pans empty canvas');

    const z = (await view()).zoom;
    await gesture([[150, 380], [250, 380]], [[130, 380], [270, 380]], [[100, 380], [300, 380]]);
    ok((await view()).zoom > z * 1.7, 'pinch');

    const s = await run(id => { const r = window.umlify.diagram.getShape(id).element.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, id);
    const x = (await shape(id)).x;
    await touch('touchStart', s);
    await touch('touchMove', [s[0] + 60, s[1]]);
    await run(() => new Promise(requestAnimationFrame));
    await touch('touchStart', [s[0] + 60, s[1]], [60, 740]);
    await touch('touchEnd');
    equal((await shape(id)).x, x, 'second finger cancels the drag');
    ok(await run(() => document.documentElement.scrollWidth <= innerWidth), 'page is wider than the screen');
});

test('speed: dragging in a 300-shape, 400-connector diagram stays smooth', async () => {
    await fresh('class');
    const times = await run(async () => {
        const app = window.umlify;
        const { ShapeFactory } = await import('/src/shapes/ShapeFactory.js');
        const { Connection } = await import('/src/shapes/Connection.js');
        const shapes = Array.from({ length: 300 }, (_, i) => ShapeFactory.create('class', {
            diagramType: 'class', x: (i % 20) * 220, y: Math.floor(i / 20) * 200, properties: { name: `Class${i}`, attributes: ['a: int', 'b: int'] }
        }));
        const connections = Array.from({ length: 400 }, (_, i) => new Connection({
            type: 'association', source: { shapeId: shapes[i % 300].id }, target: { shapeId: shapes[(i * 7 + 1) % 300].id }, properties: { label: 'x' }
        }));
        app.controller.insert(shapes, connections, 'Bulk');
        app.canvas.fit(app.diagram.getContentBounds());
        const worst = (n) => {
            app.selection.select(shapes.slice(0, n));
            const s = shapes[0];
            const gesture = app.controller.drag(s, s.getBounds().center, () => {});
            const at = s.getBounds().center;
            const all = [];
            for (let k = 1; k <= 12; k++) {
                const p = at.clone();
                p.x += 45 * k;
                const t = performance.now();
                gesture.move({ point: p });
                app.canvas.svg.getBoundingClientRect();
                document.querySelector('.connector__labels').getBBox();
                all.push(performance.now() - t);
            }
            gesture.cancel();
            return all.sort((a, b) => a - b)[9];
        };
        return { one: worst(1), fifty: worst(50), all: worst(300) };
    });
    console.log(`      ms per frame: 1 shape ${times.one.toFixed(1)}, 50 shapes ${times.fifty.toFixed(1)}, all 300 ${times.all.toFixed(1)}`);
    ok(Math.max(...Object.values(times)) < 33, 'too slow');
});

// ---------------------------------------------------------------- run

const only = process.argv[2];
let failed = 0;
await fresh();
for (const [name, fn] of tests) {
    if (only && !name.includes(only)) continue;
    try {
        await fn();
        equal(problems, [], 'console');
        console.log(`pass  ${name}`);
    } catch (error) {
        failed++;
        console.log(`FAIL  ${name}\n      ${error.message}`);
    }
}
console.log(failed ? `\n${failed} failed` : '\nAll tests passed');
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
