// Coordinates are [x, y]. Keys are "x,y" strings used for Maps and Sets.
export const key = (x, y) => `${x},${y}`;
export const parse = (k) => k.split(',').map(Number);
export const adjacent = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;

export function neighbors(x, y, size) {
  return [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]
    .filter(([a, b]) => a >= 0 && b >= 0 && a < size && b < size);
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class World {
  constructor(size = 4, pitProb = 0.2) {
    this.size = size;

    // Every cell except the start (0,0) is a candidate.
    const candidates = [];
    for (let x = 0; x < size; x++)
      for (let y = 0; y < size; y++)
        if (x || y) candidates.push([x, y]);

    shuffle(candidates);
    this.wumpus = candidates.pop();
    this.gold = candidates.pop();

    // Random pits. Cells next to the start stay pit-free so the game is fair.
    this.pits = new Set();
    for (const [x, y] of candidates) {
      const nearStart = x + y === 1;
      if (!nearStart && Math.random() < pitProb) this.pits.add(key(x, y));
    }
  }

  hasPit(x, y) { return this.pits.has(key(x, y)); }
  isWumpus(x, y) { return this.wumpus[0] === x && this.wumpus[1] === y; }
  isGold(x, y) { return this.gold[0] === x && this.gold[1] === y; }
  isDeadly(x, y) { return this.hasPit(x, y) || this.isWumpus(x, y); }

  percepts(x, y) {
    const ns = neighbors(x, y, this.size);
    return {
      breeze: ns.some(([a, b]) => this.hasPit(a, b)),
      stench: ns.some(([a, b]) => this.isWumpus(a, b)),
      glitter: this.isGold(x, y),
    };
  }
}