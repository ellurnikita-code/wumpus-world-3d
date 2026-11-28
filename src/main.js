import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { World, key, neighbors } from './world.js';
import { LogicAgent } from './agent.js';

const CELL = 1.4;
const COLORS = { unknown: 0x2a2f3a, visited: 0x3d5a80, safe: 0x2f6b4a, hazard: 0x8b2d2d };

const $ = (id) => document.getElementById(id);
const ui = {
  size: $('size'), pit: $('pit'), speed: $('speed'),
  sizeVal: $('sizeVal'), pitVal: $('pitVal'), speedVal: $('speedVal'),
  newBtn: $('newBtn'), stepBtn: $('stepBtn'), autoBtn: $('autoBtn'),
  reveal: $('reveal'), heat: $('heat'), showPath: $('showPath'), sound: $('sound'),
  difficulty: $('difficulty'), minimap: $('minimap'), victory: $('victory'), victoryText: $('victoryText'), playAgain: $('playAgain'),
  stats: $('stats'), banner: $('banner'), log: $('log'),
};

let world, agent, steps = 0, score = 0, timer = null;
let trail = [], pathLine = null;
let agentMesh = null;
const agentTarget = new THREE.Vector3();
const cells = new Map();

// ---------- Three.js setup ----------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#071a33');

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xd6f1ff, 0x304b68, 1.8));

scene.add(new THREE.AmbientLight(0xffffff, 0.9));

const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(6, 12, 8);
scene.add(sun);

const fillLight = new THREE.DirectionalLight(0x65bfff, 1.0);
fillLight.position.set(-8, 5, -6);
scene.add(fillLight);

const rimLight = new THREE.PointLight(0x38cfff, 1.2, 30);
rimLight.position.set(0, 7, 0);
scene.add(rimLight);

const board = new THREE.Group();
scene.add(board);

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------- Helpers ----------
function cellPos(x, y, n) {
  const off = (n - 1) * CELL / 2;
  return new THREE.Vector3(x * CELL - off, 0, y * CELL - off);
}

function makeLabel() {
  const canvasEl = document.createElement('canvas');
  canvasEl.width = 256; canvasEl.height = 128;
  const tex = new THREE.CanvasTexture(canvasEl);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.scale.set(1.1, 0.55, 1);
  return { sprite, canvas: canvasEl, ctx: canvasEl.getContext('2d'), tex, lastText: '' };
}

function drawLabel(entry, lines) {
  const sig = lines.map(l => l.text).join('|');
  entry.sprite.visible = lines.length > 0;
  if (entry.lastText === sig) return;
  entry.lastText = sig;
  const { ctx, canvas: c, tex } = entry;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => { ctx.fillStyle = l.color; ctx.fillText(l.text, 128, 30 + i * 38); });
  tex.needsUpdate = true;
}

// ---------- Board construction ----------
function buildBoard(n) {
  board.clear();
  cells.clear();

  const floorGeo = new THREE.BoxGeometry(CELL * 0.92, 0.12, CELL * 0.92);
  const pitGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.06, 24);
  const ringGeo = new THREE.RingGeometry(0.42, 0.52, 32);
  const wumpMat = new THREE.MeshStandardMaterial({ color: 0x9b2335 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffff66, emissive: 0xaaaa00 });

  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      const p = cellPos(x, y, n);

      const mat = new THREE.MeshStandardMaterial({ color: COLORS.unknown });
      const floor = new THREE.Mesh(floorGeo, mat);
      floor.position.copy(p).setY(-0.06);
      board.add(floor);

      const pit = new THREE.Mesh(pitGeo, new THREE.MeshStandardMaterial({ color: 0x000000 }));
      pit.position.copy(p).setY(0.01);
      pit.visible = false;
      board.add(pit);

      const wump = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 0.5), wumpMat);
      body.position.y = 0.4;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 16), wumpMat);
      head.position.y = 0.85;
      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), eyeMat);
      eyeL.position.set(-0.08, 0.9, 0.2);
      const eyeR = eyeL.clone();
      eyeR.position.x = 0.08;
      wump.add(body, head, eyeL, eyeR);
      wump.position.copy(p);
      wump.visible = false;
      board.add(wump);

      const gold = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.22),
        new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0x553300, metalness: 0.6, roughness: 0.3 })
      );
      gold.position.copy(p).setY(0.45);
      gold.visible = false;
      board.add(gold);

      if (x === 0 && y === 0) {
        const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x7cfc98, side: THREE.DoubleSide }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.copy(p).setY(0.02);
        board.add(ring);
      }

      const label = makeLabel();
      label.sprite.position.copy(p).setY(1.25);
      board.add(label.sprite);

      cells.set(key(x, y), { x, y, mat, pit, wump, gold, label });
    }
  }

  agentMesh = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.6, 16),
    new THREE.MeshStandardMaterial({ color: 0x4cc9f0, emissive: 0x0a3a5a,emissiveIntensity:0.5 })
  );
  board.add(agentMesh);
}

function updateAgentTarget() {
  agentTarget.copy(cellPos(agent.pos[0], agent.pos[1], world.size));
  agentTarget.y = agent.done === 'dead' ? -0.6 : 0.35;
}

// ---------- Visual state sync ----------
function playTone(freq = 440, duration = 0.12, type = 'sine') {
  if (!ui.sound.checked) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + duration);
    osc.onended = () => ctx.close();
  } catch (e) { /* Audio is optional; game remains playable without it. */ }
}

function drawMinimap() {
  const c = ui.minimap, ctx = c.getContext('2d'), n = world.size, cell = c.width / n;
  ctx.clearRect(0, 0, c.width, c.height);
  for (let x=0;x<n;x++) for(let y=0;y<n;y++) {
    const k=key(x,y), visited=agent.visited.has(k);
    const pit=agent.kb.pit.get(k)==='hazard', wump=agent.kb.wump.get(k)==='hazard';
    ctx.fillStyle = visited ? '#3d5a80' : pit||wump ? '#8b2d2d' :
      (agent.kb.pit.get(k)==='safe' && agent.kb.wump.get(k)==='safe') ? '#2f6b4a' : '#26384e';
    ctx.fillRect(y*cell+2,x*cell+2,cell-4,cell-4);
    if (ui.reveal.checked) {
      if(world.hasPit(x,y)) { ctx.fillStyle='#111'; ctx.fillText('P',y*cell+cell*.4,x*cell+cell*.62); }
      if(world.isWumpus(x,y)) { ctx.fillStyle='#ff6677'; ctx.fillText('W',y*cell+cell*.4,x*cell+cell*.62); }
      if(world.isGold(x,y)) { ctx.fillStyle='#ffd34d'; ctx.fillText('G',y*cell+cell*.4,x*cell+cell*.62); }
    }
  }
  if (ui.showPath.checked && trail.length>1) {
    ctx.strokeStyle='#4cc9f0'; ctx.lineWidth=5; ctx.beginPath();
    trail.forEach(([x,y],i)=>{const px=(y+.5)*cell,py=(x+.5)*cell;i?ctx.lineTo(px,py):ctx.moveTo(px,py);});
    ctx.stroke();
  }
  ctx.fillStyle='#4cc9f0'; ctx.beginPath();
  ctx.arc((agent.pos[1]+.5)*cell,(agent.pos[0]+.5)*cell,cell*.23,0,Math.PI*2);ctx.fill();
}

function updatePathVisuals() {
  if (pathLine) { board.remove(pathLine); pathLine.geometry.dispose(); pathLine.material.dispose(); pathLine=null; }
  if (!ui.showPath.checked || trail.length < 2) return;
  const points=trail.map(([x,y])=>cellPos(x,y,world.size).setY(0.16));
  const geometry=new THREE.BufferGeometry().setFromPoints(points);
  pathLine=new THREE.Line(geometry,new THREE.LineBasicMaterial({color:0x4cc9f0,linewidth:3}));
  board.add(pathLine);
}

function updateVisuals() {
  const reveal = ui.reveal.checked;
  const heat = ui.heat.checked;
  const safeC = new THREE.Color(COLORS.safe);
  const hazC = new THREE.Color(COLORS.hazard);
  const cur = key(...agent.pos);

  for (const [k, c] of cells) {
    const visited = agent.visited.has(k);
    const pitK = agent.kb.pit.get(k);
    const wumpK = agent.kb.wump.get(k);
    const hazardKnown = pitK === 'hazard' || wumpK === 'hazard';
    const safeKnown = pitK === 'safe' && wumpK === 'safe';

    let color;
    if (visited) color = COLORS.visited;
    else if (hazardKnown) color = COLORS.hazard;
    else if (safeKnown) color = COLORS.safe;
    else if (heat) color = new THREE.Color().copy(safeC).lerp(hazC, agent.risk(k)).getHex();
    else color = COLORS.unknown;

    c.mat.color.setHex(color);
    c.mat.emissive.setHex(k === cur ? 0x665000 : 0x000000);

    const truePit = world.pits.has(k);
    const trueWump = world.isWumpus(c.x, c.y);
    const trueGold = world.isGold(c.x, c.y);

    c.pit.visible = (reveal && truePit) || pitK === 'hazard';
    c.pit.material.color.setHex(truePit ? 0x000000 : 0xff3344);
    c.wump.visible = (reveal && trueWump) || wumpK === 'hazard';
    c.gold.visible = reveal && trueGold && !agent.hasGold;

    const p = agent.percepts.get(k);
    const lines = [];
    if (p?.breeze) lines.push({ text: 'BREEZE', color: '#7fd3ff' });
    if (p?.stench) lines.push({ text: 'STENCH', color: '#9cff7f' });
    if (p?.glitter) lines.push({ text: 'GLITTER', color: '#ffd34d' });
    if (pitK === 'hazard') lines.push({ text: 'PIT', color: '#ff6b6b' });
    if (wumpK === 'hazard') lines.push({ text: 'WUMPUS', color: '#ff6b6b' });
    drawLabel(c.label, lines.slice(0, 3));
  }
  updateAgentTarget();
  updatePathVisuals();
  drawMinimap();
}

function updateStats() {
  const count = (m) => [...m.values()].filter(v => v === 'hazard').length;
  const statusText = {
    won: 'Won: gold returned to the exit',
    dead: 'Dead: the agent was lost',
    stuck: 'Stuck: no moves remain',
  }[agent.done] || 'Exploring';

  ui.stats.innerHTML = `
    Score: <b>${score}</b><br>
    Step: <b>${steps}</b><br>
    Position: <b>(${agent.pos.join(', ')})</b><br>
    Explored: <b>${agent.visited.size} / ${world.size ** 2}</b><br>
    Gold: <b>${agent.hasGold ? 'Collected' : 'Not yet'}</b><br>
    Known pits: <b>${count(agent.kb.pit)}</b><br>
    Wumpus: <b>${count(agent.kb.wump) ? 'Located' : 'Unknown'}</b><br>
    Knowledge clauses: <b>${agent.constraints.length}</b>`;
  ui.banner.textContent = statusText;
}

function log(msg, cls = '') {
  const li = document.createElement('li');
  li.textContent = msg;
  if (cls) li.className = cls;
  ui.log.appendChild(li);
  ui.log.scrollTop = ui.log.scrollHeight;
}

// ---------- Game control ----------
function newWorld() {
  stopAuto();
  const n = Number(ui.size.value);
  const p = Number(ui.pit.value);
  world = new World(n, p);
  agent = new LogicAgent(n);
  steps = 0; score = 0; trail = [[0, 0]];
  ui.victory.style.display = 'none';

  buildBoard(n);
  agentMesh.position.copy(cellPos(0, 0, n)).setY(0.35);
  agent.observe(world.percepts(0, 0));

  ui.log.innerHTML = '';
  log(`New ${n}x${n} world generated. Agent starts at (0, 0).`);

  camera.position.set(0, n * 1.1, n * 1.2 + 2);
  controls.target.set(0, 0, 0);
  controls.update();

  updateVisuals();
  updateStats();
}

function step() {
  if (!agent || agent.done) return stopAuto();
  const a = agent.decide();
  steps++; score -= 1;

  switch (a.type) {
    case 'grab':
      agent.hasGold = true;
      score += 100; playTone(880, 0.22, 'triangle');
      agent.plan = [];
      log(`${steps}. ${a.reason}`, 'good');
      break;
    case 'climb':
      agent.done = 'won';
      score += 100; playTone(660, 0.18, 'triangle');
      setTimeout(() => playTone(990, 0.28, 'triangle'), 150);
      ui.victoryText.textContent = `Final score: ${score} · Steps: ${steps}`;
      ui.victory.style.display = 'flex';
      log(`${steps}. ${a.reason}. Victory!`, 'good');
      break;
    case 'stuck':
      agent.done = 'stuck';
      log(a.reason, 'bad');
      break;
    case 'move': {
      agent.pos = a.to;
      log(`${steps}. ${a.reason}`);
      if (world.isDeadly(...a.to)) {
        agent.done = 'dead'; score -= 50; playTone(130, 0.4, 'sawtooth');
        const cause = world.hasPit(...a.to) ? 'fell into a pit' : 'was eaten by the Wumpus';
        log(`The agent ${cause} at (${a.to.join(', ')}). Game over.`, 'bad');
      } else {
        agent.observe(world.percepts(...a.to));
        trail.push([...a.to]); playTone(420, 0.07);
      }
      break;
    }
  }

  if (agent.done) stopAuto();
  updateVisuals();
  updateStats();
}

function toggleAuto() {
  if (timer) return stopAuto();
  ui.autoBtn.textContent = 'Pause';
  timer = setInterval(step, Number(ui.speed.value));
}

function stopAuto() {
  clearInterval(timer);
  timer = null;
  ui.autoBtn.textContent = 'Auto Run';
}

// ---------- Wiring ----------
ui.size.oninput = () => (ui.sizeVal.textContent = ui.size.value);
ui.pit.oninput = () => (ui.pitVal.textContent = Number(ui.pit.value).toFixed(2));
ui.speed.oninput = () => (ui.speedVal.textContent = ui.speed.value);
ui.newBtn.onclick = newWorld;
ui.stepBtn.onclick = step;
ui.autoBtn.onclick = toggleAuto;
ui.reveal.onchange = updateVisuals;
ui.heat.onchange = updateVisuals;
ui.showPath.onchange = updateVisuals;
ui.playAgain.onclick = newWorld;
ui.difficulty.onchange = () => {
  const presets = { easy: { pit: 0.10, speed: 700 }, normal: { pit: 0.20, speed: 500 }, hard: { pit: 0.35, speed: 300 } };
  const preset = presets[ui.difficulty.value];
  ui.pit.value = preset.pit; ui.pitVal.textContent = preset.pit.toFixed(2);
  ui.speed.value = preset.speed; ui.speedVal.textContent = preset.speed;
};
window.addEventListener('keydown', (e) => {
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' ','Enter'].includes(e.key)) e.preventDefault();
  if (e.key === ' ' && !e.repeat) step();
  if (e.key === 'Enter' && !e.repeat) toggleAuto();
  const pan = 0.5;
  if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') controls.target.z -= pan;
  if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') controls.target.z += pan;
  if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') controls.target.x -= pan;
  if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') controls.target.x += pan;
});
// ---------- Render loop ----------
function animate() {
  requestAnimationFrame(animate);
  controls.update();
  if (agentMesh) agentMesh.position.lerp(agentTarget, 0.12);
  for (const c of cells.values()) if (c.gold.visible) c.gold.rotation.y += 0.03;
  renderer.render(scene, camera);
}

resize();
newWorld();
animate();