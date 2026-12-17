# UMLify

A browser-based UML diagram editor written in plain JavaScript and SVG. No build step and no dependencies.

Supported diagrams: Sequence, Class, Use Case, State, Activity, ERD, Component and Package. Each header tab holds its own diagram, with its own undo history and view.

## Running it

The app uses ES modules, so it has to be served over HTTP. Opening `index.html` directly as a `file://` URL does not work.

```bash
npx serve .
# or
python3 -m http.server 8000
```

Then open the printed address.

## Working with diagrams

- **Add shapes:** drag a shape from the left toolbar onto the canvas, or select it and click the canvas. Shapes snap to a 20px grid.
- **Connect shapes:** pick a connector, click the source and then the target. You can also press on the source and release on the target. Clicking the same shape twice makes a self-connection. The sequence diagram's *Self Call* needs only one click.
- **Edit text:** double-click a shape or connector, or select it and press Enter. Class attributes and methods, ERD entity attributes (`PK name: TYPE`), state actions and fragment operators are edited in the Properties panel.
- **Connectors:** the Properties panel sets the label, end labels (multiplicities), line style, straight or orthogonal routing, arrowheads, colour and direction. Drag the green dots on a selected connector to add bend points, and double-click a bend point to remove it.
- **Select several:** drag a box on empty canvas, or Shift/Ctrl-click. With several shapes selected, the Properties panel can align and distribute them.
- **Right-click** opens a menu with cut, copy, paste, duplicate, z-order and delete.

## Saving

- Work is autosaved in the browser and restored the next time the app opens.
- **Save** downloads every tab in one `.uml.json` file. **Open** loads it back. Files from the first version (one diagram per file) open as well.
- **Export** writes the current tab as PNG or SVG, cropped to the diagram.
- **New** clears the current tab. It can be undone.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| V / H | Select tool / Pan tool |
| Space + drag, middle-drag, Alt + drag | Pan |
| Mouse wheel | Zoom at the pointer |
| Ctrl/⌘ Z, Ctrl/⌘ Shift Z, Ctrl/⌘ Y | Undo / Redo |
| Ctrl/⌘ C, X, V, D | Copy, cut, paste, duplicate |
| Ctrl/⌘ A | Select all |
| Delete / Backspace | Delete selection |
| Arrow keys (Shift = 20px) | Nudge selection |
| Enter or F2 | Edit text of the selection |
| Ctrl/⌘ S, O, E | Save, open, export |
| Esc | Cancel the current action and clear the selection |

Diagram tools also have single-letter shortcuts, shown in their tooltips (for example C for Class, L for Lifeline, M for Sync Message).

## Code layout

```
src/
  main.js            app setup: per-tab diagrams, save/open, autosave, export
  core/              EventBus (Observer), CommandManager (Command), PluginRegistry (Strategy); all Singletons
  model/Diagram.js   shapes and connections of one diagram, JSON (de)serialization
  shapes/            Shape and Connection base classes, ShapeFactory (Factory, namespaced per diagram type)
  canvas/            SVGCanvas (pan/zoom), InteractionController, SelectionManager, resize handles, text editor
  commands/          every change to a diagram is a Command, so undo/redo covers it
  ui/                Toolbar, PropertiesPanel, DiagramSelector, ContextMenu, Toast
  plugins/<type>/    one DiagramPlugin per diagram type
```

To add a diagram type, create `src/plugins/<type>/` with a `DiagramPlugin` subclass. Register its shapes with `ShapeFactory.register(type, Class, defaults, '<type>')`, add it in `main.js#registerPlugins()`, and add a tab button in `index.html`.
