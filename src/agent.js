import { key, parse, neighbors, adjacent } from './world.js';

// The agent's knowledge base is built from two kinds of facts:
//  1. Direct facts: a visited cell with no breeze has no pits around it, and one with
//     no stench has no Wumpus around it.
//  2. Clauses: "at least one neighbour of this breeze cell is a pit", and the same for
//     stench and the Wumpus. A clause with a single unknown cell left resolves to a hazard.
// Each kb map stores 'safe' or 'hazard' per cell. Unlisted cells are unknown.
export class LogicAgent {
  constructor(size) {
    this.size = size;
    this.pos = [0, 0];
    this.hasGold = false;
    this.done = null;               // 'won' | 'dead' | 'stuck'
    this.plan = [];
    this.planReason = '';
    this.visited = new Set();
    this.percepts = new Map();
    this.kb = { pit: new Map(), wump: new Map() };
    this.constraints = [];          // { type: 'pit'|'wump', src, cells: [keys] }

    this.setSafe('pit', key(0, 0));
    this.setSafe('wump', key(0, 0));
  }

  allCells() {
    const out = [];
    for (let x = 0; x < this.size; x++)
      for (let y = 0; y < this.size; y++) out.push([x, y]);
    return out;
  }

  setSafe(type, k) {
    if (!this.kb[type].has(k)) { this.kb[type].set(k, 'safe'); return true; }
    return false;
  }

  setHazard(type, k) {
    if (this.kb[type].get(k) === 'hazard') return false;
    this.kb[type].set(k, 'hazard');
    if (type === 'wump') {
      // There is exactly one Wumpus, so every other cell is Wumpus-free.
      for (const [x, y] of this.allCells()) this.setSafe('wump', key(x, y));
    }
    return true;
  }

  isSafe(k) {
    return this.kb.pit.get(k) === 'safe' && this.kb.wump.get(k) === 'safe';
  }

  isDeadlyKnown(k) {
    return this.kb.pit.get(k) === 'hazard' || this.kb.wump.get(k) === 'hazard';
  }

  addConstraint(type, src, ns) {
    if (this.constraints.some(c => c.src === src && c.type === type)) return;
    this.constraints.push({ type, src, cells: ns.map(([a, b]) => key(a, b)) });
  }

  // Called after the agent arrives on a new cell with its percepts.
  observe(p) {
    const [x, y] = this.pos;
    const k = key(x, y);
    const ns = neighbors(x, y, this.size);

    this.visited.add(k);
    this.percepts.set(k, p);
    this.setSafe('pit', k);
    this.setSafe('wump', k);

    for (const [nx, ny] of ns) {
      const nk = key(nx, ny);
      if (!p.breeze) this.setSafe('pit', nk);
      if (!p.stench) this.setSafe('wump', nk);
    }
    if (p.breeze) this.addConstraint('pit', k, ns);
    if (p.stench) this.addConstraint('wump', k, ns);

    this.infer();
  }

  // Forward-chaining inference: repeat until nothing new is learned.
  infer() {
    let changed = true;
    while (changed) {
      changed = false;
      this.constraints = this.constraints.filter(c => {
        const map = this.kb[c.type];
        if (c.cells.some(n => map.get(n) === 'hazard')) return false;     // already satisfied
        const unknown = c.cells.filter(n => map.get(n) !== 'safe');
        if (unknown.length === 1) {                                        // only one suspect left
          if (this.setHazard(c.type, unknown[0])) changed = true;
          return false;
        }
        return unknown.length > 1;
      });
    }
  }

  // Estimated probability that a cell holds a pit or the Wumpus.
  hazardChance(type, k) {
    const map = this.kb[type];
    if (map.get(k) === 'hazard') return 1;
    if (map.get(k) === 'safe') return 0;
    let p = type === 'pit' ? 0.2 : 1 / (this.size * this.size - 1);
    for (const c of this.constraints) {
      if (c.type !== type || !c.cells.includes(k)) continue;
      const u = c.cells.filter(n => map.get(n) !== 'safe').length;
      if (u > 0) p = Math.max(p, 1 / u);
    }
    return p;
  }

  risk(k) {
    const p = this.hazardChance('pit', k);
    const w = this.hazardChance('wump', k);
    return 1 - (1 - p) * (1 - w);
  }

  // Breadth-first search through proven-safe cells. Returns the path (excluding start).
  pathTo(goalFn) {
    const start = key(...this.pos);
    const prev = new Map([[start, null]]);
    const queue = [this.pos];
    let found = null;
    while (queue.length && !found) {
      const cur = queue.shift();
      for (const n of neighbors(cur[0], cur[1], this.size)) {
        const nk = key(...n);
        if (prev.has(nk) || !this.isSafe(nk)) continue;
        prev.set(nk, key(...cur));
        if (goalFn(n, nk)) { found = nk; break; }
        queue.push(n);
      }
    }
    if (!found) return null;
    const path = [];
    for (let k = found; k !== start; k = prev.get(k)) path.unshift(parse(k));
    return path;
  }

  makePlan() {
    const home = key(0, 0);

    if (this.hasGold) {
      const path = this.pathTo((_, nk) => nk === home);
      return path && { path, reason: 'Gold secured, heading back to the exit' };
    }

    // 1. Explore a cell that is proven safe.
    const safeNew = this.pathTo((_, nk) => !this.visited.has(nk));
    if (safeNew) return { path: safeNew, reason: 'Exploring a cell proven safe' };

    // 2. No proven-safe moves left: take the lowest-risk frontier cell.
    const candidates = [];
    for (const tc of this.allCells()) {
      const t = key(...tc);
      if (this.visited.has(t) || this.isDeadlyKnown(t)) continue;
      const frontier = neighbors(tc[0], tc[1], this.size).some(n => this.visited.has(key(...n)));
      if (frontier) candidates.push({ tc, t, r: this.risk(t) });
    }
    candidates.sort((a, b) => a.r - b.r);

    for (const c of candidates) {
      const path = adjacent(this.pos, c.tc) ? [] : this.pathTo(n => adjacent(n, c.tc));
      if (path) {
        return {
          path: [...path, c.tc],
          reason: `No proven-safe moves left. Risking (${c.tc}) at about ${Math.round(c.r * 100)}% estimated hazard`,
        };
      }
    }
    return null;
  }

  // Returns the next action: { type: 'grab'|'climb'|'move'|'stuck', to?, reason }
  decide() {
    const k = key(...this.pos);
    const here = this.percepts.get(k);

    if (here.glitter && !this.hasGold)
      return { type: 'grab', reason: 'Glitter detected. Grabbing the gold' };

    if (this.hasGold && k === key(0, 0))
      return { type: 'climb', reason: 'Climbing out with the gold' };

    // Discard a stale plan if its next cell turned out to be deadly.
    if (this.plan.length && this.isDeadlyKnown(key(...this.plan[0]))) this.plan = [];

    if (!this.plan.length) {
      const p = this.makePlan();
      if (!p) return { type: 'stuck', reason: 'No safe or viable moves remain. Agent is stuck' };
      this.plan = p.path;
      this.planReason = p.reason;
    }

    const to = this.plan.shift();
    return { type: 'move', to, reason: `${this.planReason} -> (${to.join(', ')})` };
  }
}