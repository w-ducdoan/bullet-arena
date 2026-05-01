// ============================================================
//  BULLET ARENA  —  Top-Down Shooter
// ============================================================

const canvas = document.getElementById('gameCanvas');
const ctx    = canvas.getContext('2d');
canvas.style.cursor = 'none';

const W = 800, H = 600;
canvas.width  = W;
canvas.height = H;

// ── GAME STATES ──────────────────────────────────────────────
const S = {
  MENU:             'MENU',
  WAVE_TRANSITION:  'WAVE_TRANSITION',
  PLAY:             'PLAY',
  LEVEL_COMPLETE:   'LEVEL_COMPLETE',
  GAME_OVER:        'GAME_OVER',
  WIN:              'WIN',
};
let state = S.MENU;

// ── INPUT ────────────────────────────────────────────────────
const keys  = {};
const mouse = { x: W / 2, y: H / 2, down: false, clicked: false };

window.addEventListener('keydown', e => {
  keys[e.code] = true;
  // prevent arrow keys from scrolling the page
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', e => { keys[e.code] = false; });

canvas.addEventListener('mousemove', e => {
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) * (W / r.width);
  mouse.y = (e.clientY - r.top)  * (H / r.height);
});
canvas.addEventListener('mousedown', e => {
  if (e.button === 0) { mouse.down = true; mouse.clicked = true; }
});
canvas.addEventListener('mouseup', e => {
  if (e.button === 0) mouse.down = false;
});
canvas.addEventListener('contextmenu', e => e.preventDefault());

// ── AUDIO ────────────────────────────────────────────────────
let audioCtx = null;

function initAudio() {
  try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch(e) {}
}

function beep(freq, dur, vol = 0.08, type = 'square', freqEnd = null) {
  if (!audioCtx) return;
  try {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.connect(g);
    g.connect(audioCtx.destination);
    o.type = type;
    o.frequency.setValueAtTime(freq, audioCtx.currentTime);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, audioCtx.currentTime + dur);
    g.gain.setValueAtTime(vol, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.start();
    o.stop(audioCtx.currentTime + dur);
  } catch(e) {}
}

const SFX = {
  shoot:    () => beep(880, 0.05, 0.07, 'square', 440),
  hit:      () => beep(380, 0.07, 0.08, 'sawtooth', 180),
  playerHit:() => beep(130, 0.28, 0.15, 'sawtooth', 60),
  enemyDie: () => beep(260, 0.12, 0.10, 'square', 80),
  levelUp:  () => {
    beep(440, 0.10, 0.12);
    setTimeout(() => beep(550, 0.10, 0.12), 120);
    setTimeout(() => beep(660, 0.20, 0.12), 240);
  },
};

// ── LEVEL DEFINITIONS ────────────────────────────────────────
const LEVELS = [
  {
    title: 'LEVEL 1',
    waves: 3,
    spawnList: w => [
      ...Array(5 + w * 2).fill('walker'),
    ],
  },
  {
    title: 'LEVEL 2',
    waves: 4,
    spawnList: w => [
      ...Array(6 + w * 2).fill('walker'),
      ...Array(2 + w).fill('rusher'),
    ],
  },
  {
    title: 'LEVEL 3',
    waves: 4,
    spawnList: w => [
      ...Array(5 + w * 2).fill('walker'),
      ...Array(3 + w).fill('rusher'),
    ],
  },
  {
    title: 'LEVEL 4',
    waves: 5,
    spawnList: w => [
      ...Array(6 + w * 2).fill('walker'),
      ...Array(3 + w).fill('rusher'),
      ...Array(1 + Math.floor(w / 2)).fill('tank'),
    ],
  },
  {
    title: 'LEVEL 5',
    waves: 6,
    boss: true,
    spawnList: w => {
      if (w === 5) return ['boss', ...Array(6).fill('rusher'), ...Array(4).fill('walker')];
      return [
        ...Array(7 + w * 2).fill('walker'),
        ...Array(4 + w).fill('rusher'),
        ...Array(1 + Math.floor(w / 2)).fill('tank'),
      ];
    },
  },
];

// ── GLOBAL GAME VARIABLES ─────────────────────────────────────
let player, bullets, enemies, particles;
let currentLevel = 0;
let currentWave  = 0;
let score        = 0;
let screenShake  = 0;
let transitionTimer = 0;

// ── UTILITIES ────────────────────────────────────────────────
const rand  = (a, b) => Math.random() * (b - a) + a;
const rInt  = (a, b) => Math.floor(rand(a, b + 1));
const dist  = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ── PARTICLES ────────────────────────────────────────────────
class Particle {
  constructor(x, y, vx, vy, color, life, size) {
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.color = color;
    this.life = life;
    this.maxLife = life;
    this.size = size;
  }

  update(dt) {
    this.x  += this.vx * dt;
    this.y  += this.vy * dt;
    this.vx *= 0.91;
    this.vy *= 0.91;
    this.life -= dt;
  }

  draw() {
    ctx.globalAlpha = Math.max(0, this.life / this.maxLife);
    ctx.fillStyle   = this.color;
    ctx.fillRect(this.x - this.size / 2, this.y - this.size / 2, this.size, this.size);
    ctx.globalAlpha = 1;
  }
}

function burst(x, y, color, n = 12, speed = 200) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2);
    const s = rand(speed * 0.3, speed);
    particles.push(new Particle(x, y, Math.cos(a) * s, Math.sin(a) * s,
      color, rand(0.2, 0.7), rand(3, 9)));
  }
}

function muzzleFlash(x, y, angle) {
  for (let i = 0; i < 7; i++) {
    const a = angle + rand(-0.4, 0.4);
    const s = rand(100, 380);
    const color = i % 2 === 0 ? '#ffffa0' : '#ff8800';
    particles.push(new Particle(x, y, Math.cos(a) * s, Math.sin(a) * s,
      color, rand(0.07, 0.18), rand(2, 6)));
  }
}

// ── BULLET ────────────────────────────────────────────────────
class Bullet {
  constructor(x, y, angle) {
    this.x  = x;
    this.y  = y;
    this.vx = Math.cos(angle) * 680;
    this.vy = Math.sin(angle) * 680;
    this.dead  = false;
    this.trail = [];
  }

  update(dt) {
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 8) this.trail.shift();
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (this.x < -30 || this.x > W + 30 || this.y < -30 || this.y > H + 30) this.dead = true;
  }

  draw() {
    for (let i = 0; i < this.trail.length; i++) {
      const t = this.trail[i];
      const a = (i / this.trail.length) * 0.45;
      ctx.globalAlpha = a;
      ctx.fillStyle   = '#44eeff';
      const s = 1 + (i / this.trail.length) * 4;
      ctx.fillRect(t.x - s / 2, t.y - s / 2, s, s);
    }
    ctx.globalAlpha  = 1;
    ctx.shadowBlur   = 14;
    ctx.shadowColor  = '#00ffff';
    ctx.fillStyle    = '#ffffff';
    ctx.fillRect(this.x - 3, this.y - 3, 6, 6);
    ctx.shadowBlur   = 0;
  }
}

// ── PLAYER ────────────────────────────────────────────────────
class Player {
  constructor() {
    this.x       = W / 2;
    this.y       = H / 2;
    this.speed   = 215;
    this.angle   = 0;
    this.hp      = 5;
    this.maxHp   = 5;
    this.iframes = 0;
    this.shootCD = 0.5;   // small initial delay so menu click doesn't fire
    this.recoil  = 0;
    this.walkFrame = 0;
    this.walkTimer = 0;
    this.dead      = false;
    this.radius    = 13;
    this.moving    = false;
  }

  update(dt) {
    let dx = 0, dy = 0;
    if (keys['ArrowLeft']  || keys['KeyA']) dx -= 1;
    if (keys['ArrowRight'] || keys['KeyD']) dx += 1;
    if (keys['ArrowUp']    || keys['KeyW']) dy -= 1;
    if (keys['ArrowDown']  || keys['KeyS']) dy += 1;

    this.moving = (dx !== 0 || dy !== 0);

    if (this.moving) {
      const len = Math.hypot(dx, dy);
      this.x = clamp(this.x + (dx / len) * this.speed * dt, 18, W - 18);
      this.y = clamp(this.y + (dy / len) * this.speed * dt, 18, H - 18);
      this.walkTimer += dt;
      if (this.walkTimer > 0.11) { this.walkFrame = (this.walkFrame + 1) % 4; this.walkTimer = 0; }
    }

    this.angle   = Math.atan2(mouse.y - this.y, mouse.x - this.x);
    this.shootCD = Math.max(0, this.shootCD - dt);
    this.recoil  = Math.max(0, this.recoil - dt * 9);
    if (this.iframes > 0) this.iframes -= dt;

    if (mouse.down && this.shootCD === 0) this._shoot();
  }

  _shoot() {
    this.shootCD = 0.16;
    this.recoil  = 0.2;
    const gx = this.x + Math.cos(this.angle) * 22;
    const gy = this.y + Math.sin(this.angle) * 22;
    bullets.push(new Bullet(gx, gy, this.angle));
    muzzleFlash(gx, gy, this.angle);
    SFX.shoot();
  }

  takeDamage() {
    if (this.iframes > 0) return;
    this.hp--;
    this.iframes = 1.5;
    screenShake  = 0.3;
    burst(this.x, this.y, '#ff4444', 10, 130);
    SFX.playerHit();
    if (this.hp <= 0) this.dead = true;
  }

  draw() {
    // invincibility blink
    if (this.iframes > 0 && Math.floor(this.iframes * 10) % 2 === 0) return;

    const bob = (this.walkFrame === 1 || this.walkFrame === 3) ? -1 : 0;

    ctx.save();
    ctx.translate(this.x, this.y + bob);
    ctx.rotate(this.angle + Math.PI / 2);

    // drop shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(1, 6, 10, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // legs
    const swing = this.moving ? ((this.walkFrame % 2 === 0) ? 3 : -3) : 0;
    ctx.fillStyle = '#1133bb';
    ctx.fillRect(-8 + swing, 7, 6, 10);
    ctx.fillRect(2  - swing, 7, 6, 10);

    // body
    ctx.fillStyle = '#1144cc';
    ctx.fillRect(-10, -7, 20, 16);
    // body highlight
    ctx.fillStyle = '#2255ee';
    ctx.fillRect(-8, -5, 7, 12);
    // dark edge
    ctx.fillStyle = '#0c35aa';
    ctx.fillRect(5, -7, 5, 16);

    // head
    ctx.fillStyle = '#f0c080';
    ctx.fillRect(-7, -19, 14, 14);

    // helmet
    ctx.fillStyle = '#0022bb';
    ctx.fillRect(-8, -21, 16, 9);
    // visor
    ctx.fillStyle = '#00ccff';
    ctx.shadowBlur  = 5;
    ctx.shadowColor = '#00aaff';
    ctx.fillRect(-5, -18, 10, 5);
    ctx.shadowBlur = 0;

    // gun arm
    const rc = this.recoil * 8;
    ctx.fillStyle = '#778899';
    ctx.fillRect(7, -10 - rc, 5, 18 + rc);   // gun body
    ctx.fillStyle = '#556677';
    ctx.fillRect(8, -16 - rc, 4, 8);          // barrel
    ctx.fillStyle = '#99aabb';
    ctx.fillRect(7, -17 - rc, 5, 3);          // muzzle

    ctx.restore();
  }
}

// ── ENEMY STATS ───────────────────────────────────────────────
const EDEFS = {
  walker: { speed: 85,  hp: 2,  radius: 14, size: 20, color: '#cc2222', dark: '#881111', score: 100 },
  rusher: { speed: 170, hp: 1,  radius: 10, size: 14, color: '#ff6600', dark: '#cc4400', score: 150 },
  tank:   { speed: 50,  hp: 8,  radius: 22, size: 30, color: '#8800cc', dark: '#550088', score: 300 },
  boss:   { speed: 55,  hp: 35, radius: 38, size: 46, color: '#cc0044', dark: '#880022', score: 2000 },
};

// ── ENEMY ────────────────────────────────────────────────────
class Enemy {
  constructor(x, y, type) {
    this.x = x; this.y = y; this.type = type;
    const d = EDEFS[type];
    this.speed    = d.speed;
    this.hp       = d.hp;
    this.maxHp    = d.hp;
    this.radius   = d.radius;
    this.size     = d.size;
    this.color    = d.color;
    this.dark     = d.dark;
    this.score    = d.score;
    this.dead     = false;
    this.hitFlash = 0;
    this.wobbleT  = 0;
    this.walkFrame = 0;
    this.walkT     = 0;
    this.angle     = 0;
  }

  update(dt) {
    if (!player) return;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d  = Math.hypot(dx, dy) || 1;
    this.x += (dx / d) * this.speed * dt;
    this.y += (dy / d) * this.speed * dt;
    this.angle  = Math.atan2(dy, dx);
    this.wobbleT += dt;
    this.walkT   += dt;
    if (this.walkT > 0.13) { this.walkFrame = (this.walkFrame + 1) % 4; this.walkT = 0; }
    if (this.hitFlash > 0) this.hitFlash -= dt * 6;
    if (dist(this.x, this.y, player.x, player.y) < this.radius + player.radius) {
      player.takeDamage();
    }
  }

  hit() {
    this.hp--;
    this.hitFlash = 1;
    burst(this.x, this.y, this.color, 5, 110);
    SFX.hit();
    if (this.hp <= 0) {
      this.dead = true;
      burst(this.x, this.y, this.color, 18, 240);
      burst(this.x, this.y, '#ffffff', 8, 180);
      score += this.score;
      SFX.enemyDie();
    }
  }

  draw() {
    const s  = this.size;
    const c  = this.hitFlash > 0 ? '#ffffff' : this.color;
    const dc = this.hitFlash > 0 ? '#cccccc' : this.dark;
    const wobble = Math.sin(this.wobbleT * 7) * 2;

    ctx.save();
    ctx.translate(this.x + wobble, this.y);

    if      (this.type === 'walker') this._drawWalker(s, c, dc);
    else if (this.type === 'rusher') this._drawRusher(s, c, dc);
    else if (this.type === 'tank')   this._drawTank(s, c, dc);
    else if (this.type === 'boss')   this._drawBoss(s, c, dc);

    ctx.restore();

    if (this.type === 'tank' || this.type === 'boss') this._drawHPBar();
  }

  _drawWalker(s, c, dc) {
    const leg = (this.walkFrame % 2 === 0) ? 3 : -3;
    ctx.fillStyle = dc;
    ctx.fillRect(-s / 2 + leg, s / 4,  s / 4, s / 3);
    ctx.fillRect(s / 4 - leg,  s / 4,  s / 4, s / 3);
    ctx.fillStyle = c;
    ctx.fillRect(-s / 2, -s / 2, s, s);
    ctx.fillStyle = dc;
    ctx.fillRect(-s / 2 + 2, -s / 2 + 2, s / 2 - 2, s / 2 - 2);
    // eyes
    ctx.fillStyle = '#ffff44';
    ctx.fillRect(-s / 3,  -s / 4, s / 6, s / 6);
    ctx.fillRect(s / 6,   -s / 4, s / 6, s / 6);
    // angry brow
    ctx.fillStyle = '#000';
    ctx.fillRect(-s / 3,      -s / 3,      s / 3, 2);
    ctx.fillRect(s / 6 + 2,   -s / 3 - 2,  s / 3 - 2, 2);
    // arms
    ctx.fillStyle = c;
    ctx.fillRect(-s / 2 - 5, -s / 6, 6, s / 4);
    ctx.fillRect(s / 2 - 1,  -s / 6, 6, s / 4);
  }

  _drawRusher(s, c, dc) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(0, -s / 2); ctx.lineTo(s / 2, 0);
    ctx.lineTo(0, s / 2);  ctx.lineTo(-s / 2, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = dc;
    ctx.beginPath();
    ctx.moveTo(0, -s / 4); ctx.lineTo(s / 4, 0);
    ctx.lineTo(0, s / 4);  ctx.lineTo(-s / 4, 0);
    ctx.closePath(); ctx.fill();
    // speed streaks
    ctx.fillStyle = '#ffaa00';
    const off = (this.walkFrame % 2 === 0) ? 1 : -1;
    ctx.fillRect(-s * 0.4, -2 + off, s * 0.8, 2);
    ctx.fillRect(-s * 0.3,  3 + off, s * 0.6, 2);
    // eye
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-3, -s / 5, 6, 5);
    ctx.fillStyle = '#000';
    ctx.fillRect(-1, -s / 5 + 1, 3, 3);
  }

  _drawTank(s, c, dc) {
    const leg = (this.walkFrame % 2 === 0) ? 2 : -2;
    ctx.fillStyle = dc;
    ctx.fillRect(-s / 2 + leg, s / 3, s / 3, s / 4);
    ctx.fillRect(s / 6 - leg,  s / 3, s / 3, s / 4);
    ctx.fillStyle = c;
    ctx.fillRect(-s / 2, -s / 2, s, s);
    // armor plate
    ctx.fillStyle = dc;
    ctx.fillRect(-s / 2, -s / 2, s, s / 3);
    ctx.fillRect(-s / 2, -s / 2, s / 4, s);
    // glowing eyes
    ctx.fillStyle = '#ff2200';
    ctx.shadowBlur = 8; ctx.shadowColor = '#ff0000';
    ctx.fillRect(-s / 3, -s / 4, s / 5, s / 4);
    ctx.fillRect(s / 8,  -s / 4, s / 5, s / 4);
    ctx.shadowBlur = 0;
    // shoulder pads
    ctx.fillStyle = dc;
    ctx.fillRect(-s / 2 - 7, -s / 4, 8, s / 2);
    ctx.fillRect(s / 2 - 1,  -s / 4, 8, s / 2);
  }

  _drawBoss(s, c, dc) {
    const pulse = Math.sin(this.wobbleT * 2.5) * 5;
    const p2    = s + pulse * 2;
    // glow aura
    ctx.fillStyle = 'rgba(200,0,68,0.12)';
    ctx.fillRect(-p2 / 2 - 10, -p2 / 2 - 10, p2 + 20, p2 + 20);
    // body
    ctx.fillStyle = c;
    ctx.fillRect(-p2 / 2, -p2 / 2, p2, p2);
    ctx.fillStyle = dc;
    ctx.fillRect(-p2 / 2 + 4, -p2 / 2 + 4, p2 - 8, p2 - 8);
    // face
    ctx.fillStyle = '#ff4488';
    ctx.fillRect(-s / 3, -s / 3, s * 2 / 3, s * 2 / 3);
    // glowing eyes
    ctx.fillStyle = '#ffff00';
    ctx.shadowBlur = 12; ctx.shadowColor = '#ffff00';
    ctx.fillRect(-s / 5, -s / 5, s / 6, s / 5);
    ctx.fillRect(s / 12,  -s / 5, s / 6, s / 5);
    ctx.shadowBlur = 0;
    // crown spikes
    ctx.fillStyle = c;
    for (let i = -2; i <= 2; i++) {
      ctx.fillRect(i * s / 5 - 3, -p2 / 2 - 16, 8, 18);
    }
    // teeth
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(-s / 3 + i * (s / 6), -s / 8, s / 8, s / 6);
    }
  }

  _drawHPBar() {
    const bw = this.size * 2.2, bh = 6;
    const bx = this.x - bw / 2;
    const by = this.y - this.size / 2 - 18;
    ctx.fillStyle = '#222'; ctx.fillRect(bx, by, bw, bh);
    const ratio = this.hp / this.maxHp;
    ctx.fillStyle = ratio > 0.5 ? '#00ee44' : ratio > 0.25 ? '#ffaa00' : '#ff2200';
    ctx.fillRect(bx, by, bw * ratio, bh);
    ctx.strokeStyle = '#555'; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, bh);
    if (this.type === 'boss') {
      ctx.fillStyle = '#ffff00'; ctx.font = '7px "Press Start 2P"';
      ctx.textAlign = 'center';
      ctx.fillText('!! BOSS !!', this.x, by - 5);
      ctx.textAlign = 'left';
    }
  }
}

// ── SPAWN ────────────────────────────────────────────────────
function spawnEnemy(type) {
  const side = rInt(0, 3);
  let x, y;
  if      (side === 0) { x = rand(0, W); y = -50; }
  else if (side === 1) { x = W + 50;     y = rand(0, H); }
  else if (side === 2) { x = rand(0, W); y = H + 50; }
  else                 { x = -50;        y = rand(0, H); }
  enemies.push(new Enemy(x, y, type));
}

function launchWave() {
  const list = LEVELS[currentLevel].spawnList(currentWave);
  list.forEach(t => spawnEnemy(t));
}

// ── GAME INIT / TRANSITIONS ───────────────────────────────────
function initGame() {
  player      = new Player();
  bullets     = [];
  enemies     = [];
  particles   = [];
  score       = 0;
  currentLevel = 0;
  currentWave  = 0;
  screenShake  = 0;
  transitionTimer = 2.5;
  state = S.WAVE_TRANSITION;
}

function onWaveCleared() {
  currentWave++;
  const lvl = LEVELS[currentLevel];
  if (currentWave >= lvl.waves) {
    if (currentLevel >= LEVELS.length - 1) {
      state = S.WIN;
    } else {
      SFX.levelUp();
      state = S.LEVEL_COMPLETE;
    }
  } else {
    transitionTimer = 2.0;
    state = S.WAVE_TRANSITION;
  }
}

function startNextLevel() {
  currentLevel++;
  currentWave = 0;
  bullets = []; enemies = []; particles = [];
  transitionTimer = 2.5;
  state = S.WAVE_TRANSITION;
}

// ── DRAWING HELPERS ───────────────────────────────────────────
function drawBackground() {
  ctx.fillStyle = '#090912';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#13132a'; ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.strokeStyle = '#1e3a6e'; ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, W - 6, H - 6);
  ctx.strokeStyle = '#102040'; ctx.lineWidth = 1;
  ctx.strokeRect(9, 9, W - 18, H - 18);
}

function drawHUD() {
  ctx.font = '12px "Press Start 2P"';
  ctx.fillStyle = '#00ddff';
  ctx.fillText(`SCORE  ${score}`, 14, 30);
  const lvl = LEVELS[currentLevel];
  ctx.fillStyle = '#ffff44';
  ctx.fillText(`${lvl.title}   WAVE ${currentWave + 1} / ${lvl.waves}`, 14, 55);
  // HP bar
  const bw = 160, bh = 14, bx = W - bw - 12, by = 12;
  ctx.fillStyle = '#111'; ctx.fillRect(bx, by, bw, bh);
  const r = player.hp / player.maxHp;
  ctx.fillStyle = r > 0.5 ? '#00ff44' : r > 0.25 ? '#ffaa00' : '#ff2200';
  ctx.fillRect(bx, by, bw * r, bh);
  ctx.strokeStyle = '#555'; ctx.lineWidth = 2; ctx.strokeRect(bx, by, bw, bh);
  ctx.font = '7px "Press Start 2P"'; ctx.fillStyle = '#aaa';
  ctx.fillText('HP', bx - 26, by + 10);
  // enemy count
  ctx.font = '9px "Press Start 2P"'; ctx.fillStyle = '#ff6666';
  ctx.fillText(`ENEMIES: ${enemies.length}`, W - 165, 52);
}

function drawCrosshair() {
  const { x, y } = mouse;
  const r = 11, g = 4;
  ctx.strokeStyle = '#00ffff'; ctx.lineWidth = 2;
  ctx.shadowBlur = 7; ctx.shadowColor = '#00ffff';
  ctx.beginPath();
  ctx.moveTo(x - r, y); ctx.lineTo(x - g, y);
  ctx.moveTo(x + g, y); ctx.lineTo(x + r, y);
  ctx.moveTo(x, y - r); ctx.lineTo(x, y - g);
  ctx.moveTo(x, y + g); ctx.lineTo(x, y + r);
  ctx.stroke();
  ctx.strokeRect(x - g, y - g, g * 2, g * 2);
  ctx.shadowBlur = 0;
}

// ── SCREENS ───────────────────────────────────────────────────
function drawMenu() {
  ctx.fillStyle = '#060610'; ctx.fillRect(0, 0, W, H);
  // scanlines
  for (let y = 0; y < H; y += 4) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, y, W, 2);
  }
  ctx.textAlign = 'center';
  // title glow
  ctx.font = '42px "Press Start 2P"';
  ctx.fillStyle = '#ff2244'; ctx.shadowBlur = 28; ctx.shadowColor = '#ff2244';
  ctx.fillText('BULLET', W / 2, 158);
  ctx.fillStyle = '#ffff00'; ctx.shadowColor = '#ffff00';
  ctx.fillText('ARENA', W / 2, 215);
  ctx.shadowBlur = 0;
  ctx.font = '9px "Press Start 2P"'; ctx.fillStyle = '#667788';
  ctx.fillText('TOP-DOWN SHOOTER  •  5 LEVELS', W / 2, 256);
  if (Math.floor(Date.now() / 500) % 2 === 0) {
    ctx.font = '14px "Press Start 2P"'; ctx.fillStyle = '#00ffff';
    ctx.shadowBlur = 12; ctx.shadowColor = '#00ffff';
    ctx.fillText('CLICK TO START', W / 2, 336);
    ctx.shadowBlur = 0;
  }
  ctx.font = '8px "Press Start 2P"'; ctx.fillStyle = '#445566';
  ctx.fillText('WASD / ARROWS — MOVE', W / 2, 420);
  ctx.fillText('MOUSE — AIM      LMB — SHOOT', W / 2, 447);
  ctx.textAlign = 'left';
}

function drawWaveTransition(dt) {
  drawBackground();
  transitionTimer -= dt;
  ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  const lvl = LEVELS[currentLevel];
  ctx.font = '22px "Press Start 2P"'; ctx.fillStyle = '#ffff44';
  ctx.shadowBlur = 14; ctx.shadowColor = '#ffff44';
  ctx.fillText(lvl.title, W / 2, H / 2 - 55);
  ctx.font = '17px "Press Start 2P"'; ctx.fillStyle = '#ffffff';
  ctx.shadowColor = '#ffffff';
  ctx.fillText(`WAVE ${currentWave + 1} OF ${lvl.waves}`, W / 2, H / 2);
  ctx.shadowBlur = 0;
  ctx.font = '11px "Press Start 2P"'; ctx.fillStyle = '#888899';
  ctx.fillText('GET READY...', W / 2, H / 2 + 55);
  ctx.textAlign = 'left';
  if (transitionTimer <= 0) { launchWave(); state = S.PLAY; }
}

function drawLevelComplete() {
  ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '28px "Press Start 2P"'; ctx.fillStyle = '#ffff00';
  ctx.shadowBlur = 22; ctx.shadowColor = '#ffff00';
  ctx.fillText('LEVEL COMPLETE!', W / 2, H / 2 - 70);
  ctx.shadowBlur = 0;
  ctx.font = '14px "Press Start 2P"'; ctx.fillStyle = '#00ffff';
  ctx.fillText(`SCORE: ${score}`, W / 2, H / 2 - 5);
  if (Math.floor(Date.now() / 500) % 2 === 0) {
    ctx.font = '11px "Press Start 2P"'; ctx.fillStyle = '#ffffff';
    ctx.fillText('CLICK FOR NEXT LEVEL', W / 2, H / 2 + 72);
  }
  ctx.textAlign = 'left';
  if (mouse.clicked) startNextLevel();
}

function drawGameOver() {
  ctx.fillStyle = 'rgba(0,0,0,0.88)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '36px "Press Start 2P"'; ctx.fillStyle = '#ff2244';
  ctx.shadowBlur = 24; ctx.shadowColor = '#ff2244';
  ctx.fillText('GAME OVER', W / 2, H / 2 - 65);
  ctx.shadowBlur = 0;
  ctx.font = '13px "Press Start 2P"'; ctx.fillStyle = '#ffaa00';
  ctx.fillText(`FINAL SCORE: ${score}`, W / 2, H / 2 + 10);
  if (Math.floor(Date.now() / 500) % 2 === 0) {
    ctx.font = '11px "Press Start 2P"'; ctx.fillStyle = '#ffffff';
    ctx.fillText('CLICK TO RETRY', W / 2, H / 2 + 80);
  }
  ctx.textAlign = 'left';
  if (mouse.clicked) initGame();
}

function drawWin() {
  ctx.fillStyle = 'rgba(0,5,20,0.94)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '32px "Press Start 2P"'; ctx.fillStyle = '#ffff00';
  ctx.shadowBlur = 24; ctx.shadowColor = '#ffff00';
  ctx.fillText('YOU WIN!', W / 2, H / 2 - 85);
  ctx.font = '14px "Press Start 2P"'; ctx.fillStyle = '#00ffff';
  ctx.shadowColor = '#00ffff';
  ctx.fillText('ALL LEVELS CLEARED!', W / 2, H / 2 - 30);
  ctx.shadowBlur = 0;
  ctx.font = '13px "Press Start 2P"'; ctx.fillStyle = '#ffffff';
  ctx.fillText(`FINAL SCORE: ${score}`, W / 2, H / 2 + 30);
  if (Math.floor(Date.now() / 500) % 2 === 0) {
    ctx.font = '10px "Press Start 2P"'; ctx.fillStyle = '#88ff88';
    ctx.fillText('CLICK TO PLAY AGAIN', W / 2, H / 2 + 110);
  }
  ctx.textAlign = 'left';
  if (mouse.clicked) initGame();
}

// ── MAIN LOOP ─────────────────────────────────────────────────
let lastTime = 0;

function loop(ts) {
  const dt = Math.min((ts - lastTime) / 1000, 0.05);
  lastTime = ts;

  // screen shake offset
  let sx = 0, sy = 0;
  if (screenShake > 0) {
    screenShake -= dt;
    sx = (Math.random() - 0.5) * 14;
    sy = (Math.random() - 0.5) * 14;
  }

  ctx.save();
  ctx.translate(sx, sy);

  switch (state) {

    case S.MENU:
      drawMenu();
      if (mouse.clicked) { initAudio(); initGame(); }
      break;

    case S.WAVE_TRANSITION:
      drawWaveTransition(dt);
      break;

    case S.PLAY: {
      drawBackground();

      // update
      player.update(dt);
      for (const b of bullets)   b.update(dt);
      for (const e of enemies)   e.update(dt);
      for (const p of particles) p.update(dt);

      // bullet ↔ enemy collisions
      for (const b of bullets) {
        if (b.dead) continue;
        for (const e of enemies) {
          if (!e.dead && dist(b.x, b.y, e.x, e.y) < e.radius) {
            b.dead = true;
            e.hit();
          }
        }
      }

      // cull dead objects
      bullets   = bullets.filter(b => !b.dead);
      enemies   = enemies.filter(e => !e.dead);
      particles = particles.filter(p => p.life > 0);

      // draw (back to front)
      for (const p of particles) p.draw();
      for (const e of enemies)   e.draw();
      for (const b of bullets)   b.draw();
      player.draw();
      drawHUD();
      drawCrosshair();

      // state transitions
      if (player.dead)         state = S.GAME_OVER;
      else if (enemies.length === 0) onWaveCleared();
      break;
    }

    case S.LEVEL_COMPLETE:
      drawBackground();
      drawLevelComplete();
      break;

    case S.GAME_OVER:
      drawGameOver();
      break;

    case S.WIN:
      drawWin();
      break;
  }

  ctx.restore();
  mouse.clicked = false;
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
