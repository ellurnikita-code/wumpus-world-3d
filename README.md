# Wumpus World 3D — Enhanced

## Run
1. Extract this folder.
2. Open a terminal in the project folder.
3. Run `python -m http.server 8000`
4. Open http://localhost:8000 in a browser.

This project uses Three.js ES modules, so run it through a local web server rather than opening index.html directly.

## Added features
- Navy-blue background and sidebar theme.
- Score: -1 per AI action, +100 for collecting gold, +100 for returning to the exit, and -50 on death.
- Minimap showing explored/safe/known-hazard cells, current agent position, and optional revealed objects.
- Cyan trail showing the agent's route.
- Victory overlay with final score and Play Again.
- Optional generated sound effects (no audio files required).
- Easy / Normal / Hard presets that adjust pit probability and auto-run delay.
- Keyboard shortcuts: Space = one AI step; Enter = auto-run/pause; WASD or arrow keys = pan camera target.
- Existing mouse orbit, zoom, and pan controls remain available.

The AI logic and world-generation files are unchanged.
