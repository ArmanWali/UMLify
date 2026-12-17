# UMLify

A UML diagram editor that runs in the browser. It is written in plain JavaScript and SVG, with no build step and no runtime dependencies.

It covers eight diagram types: Sequence, Class, Use Case, State, Activity, Entity-Relationship, Component and Package. Each has its own tab, with its own undo history and view. Every tab has a finished example you can load to start from.

## Running it

You need [Node.js](https://nodejs.org) 18 or later.

```bash
npm start
```

Then open the address it prints (normally http://localhost:8000). Any static web server works too, for example `python3 -m http.server`. Opening `index.html` straight from disk does not work, because browsers block ES modules on `file://` pages.

## Using it

- **Add shapes:** drag a shape from the toolbox onto the canvas, or pick it and click the canvas. On a phone or tablet, tap the shape and then tap the canvas.
- **Connect:** pick a connector, then click the first element and then the second. You can also drag from one to the other. If a connection breaks a UML rule, a message explains why, for example an «include» between an actor and a use case.
- **Edit text:** double-click a name, a member list or a connector label, or select the element and press Enter. Everything else is in the Properties panel on the right: class members, entity columns (`PK id: INT`), state actions, multiplicities, line style and line ends, right-angled routing and colours.
- **Arrange:** drag to move. Shapes snap to the grid and to the edges and centres of nearby shapes. Moving a package, system boundary, swimlane or lifeline also moves what is inside or on it. Selecting several shapes gives align and space-evenly buttons. *Arrange automatically* lays out the whole diagram, with parents above their children.
- **Connectors:** drag a green dot to bend a connector, and double-click a bend to remove it. Drag an end onto another element to reconnect it. Several connectors between the same two elements are drawn side by side. Sequence messages can be dragged up and down their lifelines.
- **View:** scroll or two-finger drag to pan, and Ctrl+scroll or pinch to zoom. You can also hold Space and drag, or use the Pan tool.

Press `?` in the app for all keyboard shortcuts.

## Saving and exporting

- Work is saved in the browser as you go and comes back when you reopen the page.
- **Save** downloads every tab in one `.uml.json` file, and **Open** loads it back. Files from earlier versions of UMLify still open.
- **Export** writes the current tab as PNG, SVG or PDF, cropped to the diagram. Exports are always light, even in dark mode.

## Tests

```bash
npm install
npm test
```

The tests drive Google Chrome with real mouse, keyboard and touch input. They cover every shape and connector type, editing, undo, files, export, touch gestures and drawing speed on a 300-shape diagram. If Chrome is installed somewhere unusual, set `CHROME_PATH`. Add a word after `npm test --` to run only the tests whose names contain it.

## How the code is organised

```
index.html, styles/         page layout and styles (base, layout, canvas)
server.mjs                  small local web server used by npm start and the tests
src/main.js                 app setup: one diagram per tab, autosave, save/open, export
src/core/                   EventBus, CommandManager, PluginRegistry
src/model/                  Diagram, file migration (migrate.js), automatic layout (layout.js)
src/shapes/                 Shape, Connection, ShapeFactory, shared shapes, drawing helpers (draw.js)
src/canvas/                 SVGCanvas (view and pointer input), InteractionController (gestures),
                            selection, resize handles, inline text editor, alignment guides
src/commands/Commands.js    every change to a diagram, each undoable
src/ui/                     toolbox, tabs, properties panel, context menu, messages
src/plugins/<type>/         one plugin per diagram type: its shapes, connectors and rules
src/examples.js, export.js  example diagrams; PNG/SVG/PDF export
tests/e2e.mjs               browser tests
```

### Design patterns

| Pattern | Where |
|---|---|
| Singleton | `EventBus`, `CommandManager`, `PluginRegistry` (`getInstance()`) |
| Factory | `ShapeFactory` creates shapes from type names, scoped per diagram type |
| Observer | `EventBus`: components react to events and never call each other directly |
| Command | `commands/Commands.js` and `CompositeCommand`; undo and redo cover every change |
| Strategy | each diagram type is a `DiagramPlugin`, and `PluginRegistry.activate()` switches between them |
| Template Method | `Shape` handles position, size, connection points and saving; each shape only implements `draw()` |

### Adding a diagram type

1. Create `src/plugins/<type>/<Type>Plugin.js` with a class that extends `DiagramPlugin`. Give it an `id`, a `name`, a list of `shapes` (classes that extend `Shape`), its `connectors`, and optionally `checkRules()` for connection rules.
2. Add it to the list in `registerPlugins()` in `src/main.js`.
3. Optionally, add an example in `src/examples.js`.

The tab, toolbox icons, property fields and saving all follow from the plugin. Toolbox icons are drawn by the shapes' own `draw()` method, so they always match the canvas.
