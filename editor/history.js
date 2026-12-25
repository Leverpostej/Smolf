// Undo and redo: a stack of commands, each { label, undo(), redo() }. Grid edits are recorded
// as changed cells, so one whole brush stroke is one step however many tiles it touched.

export const MAX_STEPS = 200;

export class History {
  constructor({ max = MAX_STEPS, onChange = () => {} } = {}) {
    this.max = max;
    this.done = [];
    this.undone = [];
    this.onChange = onChange;
  }

  /** Records a command that has already been applied. */
  push(cmd) {
    this.done.push(cmd);
    if (this.done.length > this.max) this.done.shift();
    this.undone = [];
    this.onChange();
  }

  undo() {
    const cmd = this.done.pop();
    if (!cmd) return null;
    cmd.undo();
    this.undone.push(cmd);
    this.onChange();
    return cmd;
  }

  redo() {
    const cmd = this.undone.pop();
    if (!cmd) return null;
    cmd.redo();
    this.done.push(cmd);
    this.onChange();
    return cmd;
  }

  clear() {
    this.done = [];
    this.undone = [];
    this.onChange();
  }

  get canUndo() { return this.done.length > 0; }
  get canRedo() { return this.undone.length > 0; }
}

/**
 * Collects changes to one grid during a stroke: set(i, value) writes and remembers the first
 * old value of each cell. command() turns them into an undo step (null if nothing changed).
 * onCells(indices) runs after every apply, so the view can redraw just those cells.
 */
export class GridEdit {
  constructor(grid, label, onCells = () => {}) {
    this.grid = grid;
    this.label = label;
    this.onCells = onCells;
    this.before = new Map();
    this.after = new Map();
  }

  set(i, value) {
    if (i < 0 || i >= this.grid.length) return false;
    const old = this.grid[i];
    if (!this.before.has(i)) {
      if (old === value) return false;
      this.before.set(i, old);
    }
    this.grid[i] = value;
    this.after.set(i, value);
    return true;
  }

  command() {
    const changed = [...this.after.keys()].filter((i) => this.before.get(i) !== this.after.get(i));
    if (!changed.length) return null;
    const before = changed.map((i) => this.before.get(i)), after = changed.map((i) => this.after.get(i));
    const { grid, onCells, label } = this;
    return {
      label,
      undo() { changed.forEach((i, k) => { grid[i] = before[k]; }); onCells(changed); },
      redo() { changed.forEach((i, k) => { grid[i] = after[k]; }); onCells(changed); },
    };
  }
}
