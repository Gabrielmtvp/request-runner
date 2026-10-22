/* Request Runner engine: physics, rendering, overlays, progress. Worlds register with CR.addWorld(). */
(() => {
"use strict";
const CR = window.CR = {};
const TS = 32, VW = 960, VH = 540, ROWS = 17, STEP = 1/120;
const GRAV = 2050, JUMPV = 770, MAXV = 255, MAXFALL = 900;
const cv = document.getElementById("game"), ctx = cv.getContext("2d");
ctx.imageSmoothingEnabled = false;
const $ = s => document.querySelector(s);
const ov = $("#ov");
const COL = { sky1:"#070B16", sky2:"#111A33", rack:"#121A31", rack2:"#18223F", led1:"#3CCB8A", led2:"#FF5A4E", led3:"#3CC7D1",
  gTop:"#3A4F8C", gIn:"#1B2648", gLine:"#26345F", plat:"#4A5C9A", platD:"#2E3B6A", red:"#FF5A4E", redD:"#A8302A",
  key:"#F2C14B", keyD:"#B8862A", ink:"#E8ECF6", muted:"#8C97B2", ok:"#3CCB8A", amber:"#F2B24B", cyan:"#3CC7D1", violet:"#B48CFF",
  stale:"#8FA35A", staleD:"#5D6B36", db:"#4D7CFE", dbD:"#2C4BB0" };
Object.assign(CR, { TS, VW, VH, ROWS, COL, ctx });

/* ---------- save ---------- */
const SAVE_KEY = "cache-runner-v2";
const save = (() => { try{ return JSON.parse(localStorage.getItem(SAVE_KEY)) || {} }catch(e){ return {} } })();
save.levels = save.levels || {}; save.missed = save.missed || []; save.qstats = save.qstats || {}; save.explain = save.explain || {};
function persist(){ try{ localStorage.setItem(SAVE_KEY, JSON.stringify(save)) }catch(e){} }
CR.save = save; CR.persist = persist;
const track = CR.track = (name, data) => { try{ window.va && window.va("event", { name, data }) }catch(e){} };

/* ---------- settings ---------- */
const DEFAULT_KEYS = { left:["arrowleft","a"], right:["arrowright","d"], jump:[" ","arrowup","w"], dash:["shift","x","k"] };
const ST = save.settings = Object.assign({hearts:3, speed:1, music:true, sound: !save.muted, reduced:false}, save.settings || {});
ST.keys = Object.assign({}, DEFAULT_KEYS, ST.keys || {});
CR.settings = ST; CR.DEFAULT_KEYS = DEFAULT_KEYS;
const keyName = k => k === " " ? "Space" : k.startsWith("arrow") ? {arrowleft:"←", arrowright:"→", arrowup:"↑", arrowdown:"↓"}[k] : k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1);
CR.keyName = keyName;
function updateHelp(){
  const h = $("#help"); if(!h) return;
  const kb = k => k ? `<kbd>${esc(keyName(k))}</kbd>` : "";
  const show = a => ST.keys[a].slice(0, 2).map(kb).join(" / ");
  const L0 = ST.keys.left, R0 = ST.keys.right;
  h.innerHTML = `<span>${kb(L0[0])}${kb(R0[0])}${L0[1] && R0[1] ? " / " + kb(L0[1]) + kb(R0[1]) : ""} move</span><span>${show("jump")} jump (hold for higher)</span><span>${show("dash")} cache dash</span><span><kbd>P</kbd> pause</span><span><button class="btn" id="open-settings" style="padding:2px 8px;font-size:11px">⚙ Settings</button></span>`;
  $("#open-settings").onclick = () => CR.settingsScreen();
}
CR.updateHelp = updateHelp;

/* ---------- audio ---------- */
let AC = null, master = null, musicGain = null;
function ensureAC(){
  try{
    if(!AC){ AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = 1; master.connect(AC.destination); musicGain = AC.createGain(); musicGain.gain.value = .55; musicGain.connect(master) }
    if(AC.state === "suspended") AC.resume();
  }catch(e){ AC = null }
  return AC;
}
function tone(f1, f2, dur, type = "square", vol = .06, delay = 0){
  if(!ST.sound || !ensureAC()) return;
  try{
    const t = AC.currentTime + delay, o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .02);
  }catch(e){}
}
const sfx = CR.sfx = {
  jump: () => tone(380, 720, .12),
  coin: () => { tone(988, 988, .06, "square", .05); tone(1319, 1319, .12, "square", .05, .06) },
  hurt: () => tone(260, 70, .3, "sawtooth", .07),
  stomp: () => tone(220, 90, .12, "square", .07),
  good: () => { [523,659,784,1046].forEach((f,i) => tone(f, f, .12, "triangle", .07, i*.08)) },
  bad: () => { tone(300, 150, .18, "square", .06); tone(200, 100, .25, "square", .06, .15) },
  lever: () => tone(600, 300, .15, "triangle", .08),
  thump: () => tone(120, 50, .14, "sine", .12),
  item: () => { [660,880,1100].forEach((f,i) => tone(f, f*1.02, .1, "square", .05, i*.06)) },
  freeze: () => tone(900, 200, .35, "sine", .06),
  star: () => { [784,988,1319].forEach((f,i) => tone(f, f, .14, "triangle", .07, i*.12)) },
  dash: () => tone(500, 1400, .1, "sawtooth", .04),
  land: () => tone(160, 70, .06, "square", .035)
};

/* ---------- chiptune music: a tiny step sequencer ---------- */
const hz = m => 440*Math.pow(2, (m - 69)/12);
const TRACKS = {
  title:{ bpm:128, chords:[[48,52,55],[45,48,52],[41,45,48],[43,47,50]], arp:[0,1,2,1, 0,1,2,3, 0,1,2,1, 2,1,0,1], bass:[1,0,0,1, 0,0,1,0, 1,0,0,1, 0,1,0,0], lead:"square", hat:[0,0,1,0] },
  level:{ bpm:144, chords:[[45,48,52],[41,45,48],[48,52,55],[43,47,50]], arp:[0,2,1,2, 0,2,3,2, 0,2,1,2, 3,2,1,0], bass:[1,0,1,0, 1,0,1,1, 1,0,1,0, 1,1,0,1], lead:"square", hat:[0,1,1,1] },
  boss:{ bpm:168, chords:[[45,48,52],[45,48,52],[46,50,53],[40,44,47]], arp:[0,1,2,3, 2,1,0,1, 0,1,2,3, 3,2,1,0], bass:[1,1,0,1, 1,0,1,1, 1,1,0,1, 1,1,1,1], lead:"sawtooth", hat:[1,1,1,1] }
};
const MUS = { want:null, playing:null, step:0, next:0, timer:null, noise:null };
function noiseBuf(){ if(MUS.noise) return MUS.noise; const b = AC.createBuffer(1, AC.sampleRate*.05, AC.sampleRate), d = b.getChannelData(0); for(let i=0;i<d.length;i++) d[i] = (Math.random()*2 - 1)*(1 - i/d.length); return MUS.noise = b }
function mnote(freq, t, dur, type, vol){ const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur); o.connect(g); g.connect(musicGain); o.start(t); o.stop(t + dur + .02) }
function schedule(){
  const tr = TRACKS[MUS.playing]; if(!tr || !AC) return; const sp = 60/tr.bpm/4;
  while(MUS.next < AC.currentTime + .15){
    const s = MUS.step, bar = Math.floor(s/16) % tr.chords.length, ch = tr.chords[bar], i = s % 16, t = MUS.next;
    const notes = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[0] + 24];
    mnote(hz(notes[tr.arp[i]] + 12), t, sp*.9, tr.lead, .028);
    if(tr.bass[i]) mnote(hz(ch[0] - 12 + (i % 8 === 6 ? 7 : 0)), t, sp*1.8, "triangle", .09);
    if(tr.hat[i % 4]){ const n = AC.createBufferSource(), g = AC.createGain(), f = AC.createBiquadFilter(); n.buffer = noiseBuf(); f.type = "highpass"; f.frequency.value = 6000; g.gain.value = i % 4 === 2 ? .05 : .025; n.connect(f); f.connect(g); g.connect(musicGain); n.start(t) }
    if(i % 8 === 0){ const o = AC.createOscillator(), g = AC.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + .12); g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .14); o.connect(g); g.connect(musicGain); o.start(t); o.stop(t + .16) }
    MUS.next += sp; MUS.step++;
  }
}
function music(name){
  MUS.want = name;
  if(!ST.music || !name){ stopMusic(); return }
  if(!AC || AC.state !== "running") return;              // starts after the first tap or key press
  if(MUS.playing === name) return;
  MUS.playing = name; MUS.step = 0; MUS.next = AC.currentTime + .05;
  clearInterval(MUS.timer); MUS.timer = setInterval(schedule, 40); schedule();
}
function stopMusic(){ clearInterval(MUS.timer); MUS.timer = null; MUS.playing = null }
CR.music = music;
const unlockAudio = () => { if(ensureAC()){ const go = () => { if(MUS.want) music(MUS.want) }; AC.state === "running" ? go() : AC.resume().then(go).catch(() => {}) } };
addEventListener("pointerdown", unlockAudio); addEventListener("keydown", unlockAudio);
document.addEventListener("visibilitychange", () => { if(!AC) return; if(document.hidden) AC.suspend().catch(() => {}); else if(MUS.want) AC.resume().catch(() => {}) });

/* ---------- input ---------- */
const keys = CR.keys = { left:false, right:false, jump:false, dash:false }; let jumpPressed = false, dashPressed = false;
const norm = k => k.length === 1 ? k.toLowerCase() : k.toLowerCase();
const actionOf = k => { k = norm(k); for(const a in ST.keys) if(ST.keys[a].includes(k)) return a; return null };
addEventListener("keydown", e => {
  if(e.target && (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT" || e.target.tagName === "SELECT")) return;
  if(G.rebind){ e.preventDefault(); const k = norm(e.key); if(k !== "escape" && k !== "p"){ for(const a in ST.keys) ST.keys[a] = ST.keys[a].filter(x => x !== k); ST.keys[G.rebind] = [k, ...DEFAULT_KEYS[G.rebind].filter(x => x.startsWith("arrow") && !ST.keys[G.rebind].includes(x) && x !== k)]; persist(); updateHelp() } G.rebind = null; CR.settingsScreen(true); return }
  const k = actionOf(e.key);
  if(k && G.mode === "play") e.preventDefault();
  if(k === "jump" && !keys.jump) jumpPressed = true;
  if(k === "dash" && !keys.dash) dashPressed = true;
  if(k) keys[k] = true;
  if((e.key === "p" || e.key === "P" || e.key === "Escape") && (G.mode === "play" || G.mode === "pause")) togglePause();
  if(G.mode === "predict" && ["1","2","3"].includes(e.key)) choosePredict(+e.key - 1);
});
addEventListener("keyup", e => { const k = actionOf(e.key); if(k) keys[k] = false });
addEventListener("blur", () => { keys.left = keys.right = keys.jump = keys.dash = false });
document.querySelectorAll("#pad button").forEach(b => {
  const k = b.dataset.k;
  const on = e => { e.preventDefault(); if(k === "jump" && !keys.jump) jumpPressed = true; if(k === "dash" && !keys.dash) dashPressed = true; keys[k] = true; b.classList.add("on") };
  const off = e => { e.preventDefault(); keys[k] = false; b.classList.remove("on") };
  b.addEventListener("pointerdown", on); b.addEventListener("pointerup", off); b.addEventListener("pointerleave", off); b.addEventListener("pointercancel", off);
});

/* ---------- helpers ---------- */
CR.blank = W => Array.from({length: ROWS}, () => Array(W).fill("."));
CR.ground = (g,a,b) => { for(let x=a;x<=b;x++) for(let y=14;y<ROWS;y++) g[y][x] = "#" };
CR.pit = (g,a,b) => { for(let x=a;x<=b;x++) for(let y=14;y<ROWS;y++) g[y][x] = "." };
CR.plat = (g,a,b,row,ch="=") => { for(let x=a;x<=b;x++) g[row][x] = ch };
CR.col = (g,x,r0,r1,ch="#") => { for(let y=r0;y<=r1;y++) g[y][x] = ch };
const shuffle = CR.shuffle = a => { a = a.slice(); for(let i=a.length-1;i>0;i--){ const j = Math.floor(Math.random()*(i+1)); [a[i],a[j]] = [a[j],a[i]] } return a };
const overlap = CR.overlap = (a,b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const esc = CR.esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

/* ---------- worlds ---------- */
const WORLDS = CR.worlds = [];
CR.addWorld = w => { w.levels.forEach(l => l.world = w.id); WORLDS.push(w) };
const allLevels = CR.allLevels = () => WORLDS.flatMap(w => w.levels);

/* ---------- state ---------- */
const G = CR.G = { mode:"menu", L:null, shake:0, msg:"", msgC:COL.ink, msgT:0, particles:[], camX:0, tab:"levels" };
const say = CR.say = (m, c = COL.ink, t = 3.4) => { G.msg = m; G.msgC = c; G.msgT = t };
const dust = CR.dust = (x, y, n = 1) => { for(let i=0;i<n;i++) G.particles.push({x: x + (Math.random()-.5)*8, y: y - 2, vx:(Math.random()-.5)*70, vy:-Math.random()*50 - 10, life:.3 + Math.random()*.2, c:"#8C97B2", g:120}) };
const burst = CR.burst = (x, y, c, n = 8) => { for(let i=0;i<n;i++) G.particles.push({x, y, vx:(Math.random()-.5)*260, vy:-Math.random()*260, life:.6 + Math.random()*.4, c}) };

function loadLevel(i, hard = false){
  const levels = allLevels(), def = levels[i], g = CR.blank(def.W); def.build(g, hard);
  const prev = G.L && G.L.idx === i ? G.L : null;
  const L = { def, idx:i, hard, W:def.W, g, t:0, time:0, hits:0, lost:0, attempts: prev ? prev.attempts + 1 : 1,
    coins: (def.coins || []).map(([x,y]) => ({x:x*TS + 6, y:y*TS + 6, w:20, h:20, taken:false})),
    enemies: (typeof def.enemies === "function" ? def.enemies(hard) : def.enemies || []).map(([x,y]) => ({x:x*TS + 3, y:y*TS + 10, w:26, h:22, vx:-55, alive:true, sq:0, row:y})),
    signs: (def.signs || []).map(([x,t,row]) => ({x:x*TS, y:(row ?? 13)*TS, t})),
    cps: (def.checkpoints || []).map(x => ({x:x*TS, on:false})),
    items: (typeof def.items === "function" ? def.items(hard) : def.items || []).map(it => ({...it, px:it.x*TS + 4, py:it.row*TS + 2, w:24, h:28, taken:false})),
    switches: (typeof def.switches === "function" ? def.switches(hard) : def.switches || []).map(s => ({...s, on:false})),
    cp: {x:def.start*TS + 5, y:13*TS + 4}, predictDone: !def.predict, predictChoice: null, inv:{}, freeze:0, barrierOpen:false };
  L.p = { x:L.cp.x, y:L.cp.y, w:22, h:28, vx:0, vy:0, onGround:false, coy:0, buf:0, face:1, hearts:ST.hearts, inv:0, anim:0, sx:1, sy:1, dashT:0, dashCD:0, airDash:false, dustT:0, dashReq:false, trailT:0 };
  def.setup && def.setup(L, hard);
  G.L = L; G.camX = 0; G.particles = []; G.trail = []; G.msgT = 0; G.fade = ST.reduced ? 0 : 1;
  music(def.boss ? "boss" : "level");
  $("#bossq").classList.toggle("hidden", !def.boss);
  def.boss && def.startBoss && def.startBoss(L);
  setMode("play");
  if(hard) say("Hard mode: " + (def.hardNote || "less room for mistakes"), COL.amber, 3.5);
  track("level_start", { level: def.id, world: def.world, hard });
}
CR.loadLevel = loadLevel;
function setMode(m){ G.mode = m; ov.classList.toggle("hidden", m === "play"); ov.classList.toggle("front", m === "title") }
CR.setMode = setMode;

/* ---------- physics ---------- */
const tileRect = (tx,ty) => ({x:tx*TS, y:ty*TS, w:TS, h:TS});
function solidAt(L, tx, ty){
  if(tx < 0 || tx >= L.W) return true;
  if(ty < 0 || ty >= ROWS) return false;
  const c = L.g[ty][tx];
  if(c === "." ) return false;
  if(c === "#" || c === "=" || c === "?" || c === "R") return true;
  let s;
  if(c === "B") s = !L.barrierOpen;
  else if(L.def.solid) s = L.def.solid(L, c, tx, ty);
  else s = false;
  if(s){ const P = L.p; if(overlap({x:P.x + 8, y:P.y + 8, w:P.w - 16, h:P.h - 16}, tileRect(tx,ty))) return false }   // never materialise inside the player
  return !!s;
}
CR.solidAt = solidAt;
function moveX(L, b){
  b.x += b.vx*STEP;
  const top = Math.floor(b.y/TS), bot = Math.floor((b.y + b.h - 1)/TS);
  if(b.vx > 0){ const tx = Math.floor((b.x + b.w)/TS); for(let ty=top;ty<=bot;ty++) if(solidAt(L,tx,ty)){ b.x = tx*TS - b.w - .01; b.vx = 0; break } }
  else if(b.vx < 0){ const tx = Math.floor(b.x/TS); for(let ty=top;ty<=bot;ty++) if(solidAt(L,tx,ty)){ b.x = (tx+1)*TS + .01; b.vx = 0; break } }
}
function moveY(L, b){
  const was = b.onGround; b.y += b.vy*STEP; b.onGround = false;
  const l = Math.floor((b.x + 1)/TS), r = Math.floor((b.x + b.w - 1)/TS);
  if(b.vy > 0){ const ty = Math.floor((b.y + b.h)/TS); for(let tx=l;tx<=r;tx++) if(solidAt(L,tx,ty)){ b.y = ty*TS - b.h; b.vy = 0; b.onGround = true; if(!was && L.def.onLand) L.def.onLand(L, tx, ty, L.g[ty][tx]); break } }
  else if(b.vy < 0){ const ty = Math.floor(b.y/TS); for(let tx=l;tx<=r;tx++) if(solidAt(L,tx,ty)){ b.y = (ty+1)*TS; b.vy = 0; if(L.g[ty][tx] === "?" && L.def.onBump) L.def.onBump(L,tx,ty); sfx.stomp(); break } }
}
const hurt = CR.hurt = (P, why) => {
  if(P.inv > 0 || G.mode !== "play") return;
  P.hearts--; G.L.lost++; P.inv = 1.3; P.vy = -420; P.vx = -P.face*220; sfx.hurt(); G.shake = .3; burst(P.x + 11, P.y + 14, COL.red, 10);
  if(P.hearts <= 0) fail(why || "Out of hearts. Requests fail too.");
};
function step(dt){
  const L = G.L, P = L.p, def = L.def;
  L.t += dt; L.time += dt;
  let dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if(L.freeze > 0){ L.freeze -= dt; dir = 0; P.buf = 0 }
  const acc = P.onGround ? 2600 : 1700, fr = P.onGround ? 2400 : 500;
  if(dir){ P.vx += dir*acc*dt; P.face = dir } else { const d = Math.min(Math.abs(P.vx), fr*dt); P.vx -= Math.sign(P.vx)*d }
  P.vx = Math.max(-MAXV, Math.min(MAXV, P.vx));
  P.dashCD -= dt;
  if(P.dashReq){ P.dashReq = false; if(P.dashCD <= 0 && L.freeze <= 0 && (P.onGround || !P.airDash)){ P.dashT = .15; P.dashDir = dir || P.face; P.dashCD = 1; if(!P.onGround) P.airDash = true; sfx.dash(); P.sx = 1.35; P.sy = .72 } }
  P.coy = P.onGround ? .1 : P.coy - dt; P.buf -= dt;
  if(P.buf > 0 && P.coy > 0){ P.vy = -JUMPV; P.buf = 0; P.coy = 0; sfx.jump(); P.sx = .78; P.sy = 1.25; dust(P.x + 11, P.y + P.h, 3) }
  if(!keys.jump && P.vy < -300) P.vy = -300;
  if(P.dashT > 0){ P.dashT -= dt; P.vx = P.dashDir*520; P.vy = 0; P.trailT -= dt; if(P.trailT <= 0){ P.trailT = .025; G.trail.push({x:P.x, y:P.y, f:P.face, life:.22}) } }
  else P.vy = Math.min(MAXFALL, P.vy + GRAV*dt);
  const wasG = P.onGround, vyBefore = P.vy;
  moveX(L, P); moveY(L, P);
  if(P.onGround){ P.airDash = false; if(!wasG && vyBefore > 260){ P.sx = 1.3; P.sy = .72; dust(P.x + 11, P.y + P.h, 6); if(vyBefore > 520) sfx.land() } }
  if(P.onGround && Math.abs(P.vx) > 200){ P.dustT -= dt; if(P.dustT <= 0){ P.dustT = .11; dust(P.x + (P.vx > 0 ? 3 : 19), P.y + P.h) } }
  P.sx += (1 - P.sx)*Math.min(1, dt*14); P.sy += (1 - P.sy)*Math.min(1, dt*14);
  P.inv -= dt; P.anim += Math.abs(P.vx)*dt;
  if(P.y > ROWS*TS + 40){
    P.hearts--; L.lost++; sfx.hurt(); G.shake = .3;
    if(P.hearts <= 0){ fail(def.fallMsg ? def.fallMsg(L) : "You fell. Requests fail too."); return }
    P.x = L.cp.x; P.y = L.cp.y; P.vx = P.vy = 0; P.inv = 1; L.freeze = 0;
    def.onRespawn && def.onRespawn(L);
  }
  for(const c of L.coins) if(!c.taken && overlap(P, c)){ c.taken = true; L.hits++; sfx.coin(); burst(c.x + 10, c.y + 10, COL.key, 6) }
  for(const it of L.items) if(!it.taken && overlap(P, {x:it.px, y:it.py, w:it.w, h:it.h}) && (!def.canPick || def.canPick(L, it))){
    it.taken = true; L.inv[it.id] = true; sfx.item(); burst(it.px + 12, it.py + 12, it.color || COL.cyan, 12); def.onPick && def.onPick(L, it) }
  for(const s of L.switches) if(!s.on && overlap(P, {x:s.x*TS + 6, y:(s.row - 1)*TS + 8, w:20, h:56}) && (!def.canSwitch || def.canSwitch(L, s))){
    s.on = true; sfx.lever(); def.onSwitch && def.onSwitch(L, s) }
  for(const e of L.enemies){
    if(!e.alive){ e.sq -= dt; continue }
    e.x += e.vx*dt;
    const front = e.vx > 0 ? Math.floor((e.x + e.w)/TS) : Math.floor(e.x/TS);
    if(solidAt(L, front, e.row) || !solidAt(L, front, e.row + 1)) e.vx = -e.vx;
    if(overlap(P, e)){
      if(P.vy > 0 && P.y + P.h - e.y < 16){ e.alive = false; e.sq = .4; P.vy = -480; sfx.stomp(); burst(e.x + 13, e.y + 10, COL.stale, 8) }
      else hurt(P);
    }
  }
  if(G.mode !== "play") return;
  for(const c of L.cps) if(!c.on && P.x > c.x){ c.on = true; L.cp = {x:c.x + 5, y:13*TS + 4} }
  if(!L.predictDone && P.x > def.predict.at*TS){ L.predictDone = true; P.vx = 0; showPredict(); return }
  def.update && def.update(L, dt);
  if(G.mode !== "play") return;
  if(def.finish && P.x + P.w > def.finish*TS + 8 && (!def.canFinish || def.canFinish(L))) clearLevel();
  for(const p of G.particles){ p.x += p.vx*dt; p.y += p.vy*dt; p.vy += (p.g ?? 900)*dt; p.life -= dt }
  for(const t of G.trail) t.life -= dt; G.trail = G.trail.filter(t => t.life > 0);
  G.particles = G.particles.filter(p => p.life > 0);
  G.shake = Math.max(0, G.shake - dt); G.msgT -= dt;
}

/* ---------- drawing primitives ---------- */
const txt = CR.txt = (s, x, y, c = COL.ink, size = 12, align = "left") => { ctx.font = `700 ${size}px "JetBrains Mono", ui-monospace, monospace`; ctx.textAlign = align; ctx.fillStyle = c; ctx.fillText(s, x, y) };
function wrap(s, maxW, size){ ctx.font = `700 ${size}px "JetBrains Mono", monospace`; const words = s.split(" "), lines = []; let cur = "";
  for(const w of words){ const t = cur ? cur + " " + w : w; if(ctx.measureText(t).width > maxW && cur){ lines.push(cur); cur = w } else cur = t } if(cur) lines.push(cur); return lines }
CR.wrap = wrap;
const rect = CR.rect = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h) };
function drawBG(L){
  const gr = ctx.createLinearGradient(0,0,0,VH); gr.addColorStop(0, COL.sky1); gr.addColorStop(1, COL.sky2); ctx.fillStyle = gr; ctx.fillRect(0,0,VW,VH);
  const t = L ? L.t : performance.now()/1000;
  for(let layer=0; layer<2; layer++){
    const par = layer ? .5 : .25, w = layer ? 90 : 70, gap = layer ? 150 : 120, top = layer ? 210 : 150;
    const off = -(G.camX*par) % gap;
    for(let x = off - gap; x < VW + gap; x += gap){
      const id = Math.floor((x - off + G.camX*par)/gap);
      rect(x, top + (id%3)*14, w, VH - top, layer ? COL.rack2 : COL.rack);
      for(let r=0; r<8; r++){ const ly = top + 20 + (id%3)*14 + r*26; const on = ((id*7 + r*3 + Math.floor(t*(1.5 + (r%3)))) % 5) !== 0;
        ctx.globalAlpha = layer ? .5 : .3; if(on){ rect(x + 8, ly, 4, 4, [COL.led1, COL.led3, COL.led2][(Math.abs(id) + r)%3]); rect(x + 16, ly, 4, 4, [COL.led1, COL.led3, COL.led2][(Math.abs(id) + r + 1)%3]) } ctx.globalAlpha = 1;
        rect(x + 4, ly - 6, w - 8, 2, "#ffffff08") }
    }
  }
}
function drawTiles(L){
  const x0 = Math.max(0, Math.floor(G.camX/TS) - 1), x1 = Math.min(L.W - 1, Math.ceil((G.camX + VW)/TS) + 1);
  for(let ty=0; ty<ROWS; ty++) for(let tx=x0; tx<=x1; tx++){
    const c = L.g[ty][tx]; if(c === ".") continue; const x = tx*TS, y = ty*TS;
    if(c === "#"){ const top = ty === 0 || L.g[ty-1][tx] !== "#";
      rect(x, y, TS, TS, COL.gIn); rect(x + 3, y + 10, TS - 6, 2, COL.gLine); rect(x + 3, y + 22, TS - 6, 2, COL.gLine);
      if(top){ rect(x, y, TS, 7, COL.gTop); rect(x, y, TS, 2, "#6F86C9") }
      if((tx*7 + ty*3) % 9 === 0) rect(x + 24, y + 14, 3, 3, COL.led1) }
    else if(c === "="){ rect(x, y, TS, TS, COL.platD); rect(x, y, TS, 10, COL.plat); rect(x, y, TS, 2, "#8EA2E0"); rect(x + 5, y + 4, 3, 3, COL.platD); rect(x + 24, y + 4, 3, 3, COL.platD) }
    else if(c === "B"){ if(!L.barrierOpen){ rect(x, y, TS, TS, "#3B1D2B"); for(let k=0;k<3;k++) rect(x + 4 + k*9, y + 2, 4, TS - 4, COL.red) } else { ctx.globalAlpha = .15; rect(x, y, TS, TS, COL.ok); ctx.globalAlpha = 1 } }
    else if(c === "?"){ rect(x, y, TS, TS, COL.keyD); rect(x + 2, y + 2, TS - 4, TS - 4, COL.key); rect(x + 3, y + 3, 3, 3, COL.keyD); rect(x + TS - 6, y + 3, 3, 3, COL.keyD) }
    else if(c === "R"){ const st = L.def.padState ? L.def.padState(L, tx) : "up";
      const top = st === "down" ? COL.red : st === "skip" ? "#3A4566" : st === "probe" ? COL.amber : COL.cyan;
      rect(x, y, TS, TS, st === "skip" ? "#1A2034" : "#2A1C2E"); rect(x, y, TS, 6, top); txt("GET", x + 16, y + 22, st === "skip" ? "#55607E" : top, 9, "center") }
    else if(L.def.drawTile) L.def.drawTile(L, c, tx, ty, x, y);
  }
}
const drawKey = (x, y, t) => { y += Math.sin(t*4 + x)*2;
  rect(x + 1, y + 5, 10, 10, COL.keyD); rect(x + 2, y + 6, 8, 8, COL.key); rect(x + 4, y + 8, 4, 4, COL.keyD);
  rect(x + 10, y + 9, 9, 3, COL.key); rect(x + 15, y + 12, 2, 3, COL.key); rect(x + 18, y + 12, 2, 4, COL.key) };
const drawPip = CR.drawPip = (x, y, f, t, opts = {}) => {
  x = Math.round(x); y = Math.round(y); const leg = opts.leg || 0, body = opts.body || "#2A9AA6", head = opts.head || COL.cyan, foot = opts.foot || "#1D6E77";
  rect(x + 3, y + 22, 6, 6 - leg*2, foot); rect(x + 13, y + 22, 6, 6 - (1-leg)*2, foot);
  rect(x, y + 8, 22, 15, body); rect(x + 1, y + 8, 20, 4, head);
  rect(x + 3 + (f > 0 ? 6 : 0), y + 12, 10, 6, "#0B1020"); rect(x + 5 + (f > 0 ? 8 : 0), y + 14, 3, 2, COL.ok); rect(x + (f > 0 ? 9 : 4), y + 14, 3, 2, COL.ok);
  rect(x + 10, y + 2, 2, 6, body); rect(x + 8, y, 6, 4, Math.floor(t*3) % 2 ? COL.red : COL.amber);
  rect(x + (f > 0 ? 0 : 18), y + 16, 4, 4, "#E8ECF6");
};
function drawPlayer(L){
  const P = L.p; if(P.inv > 0 && Math.floor(P.inv*14) % 2) return;
  const leg = P.onGround && Math.abs(P.vx) > 20 ? Math.floor(P.anim/10) % 2 : 0;
  for(const t of G.trail){ ctx.globalAlpha = t.life*2.2; drawPip(t.x, t.y, t.f, L.t, {body:"#1D6E77", head:COL.cyan, foot:"#145058"}) } ctx.globalAlpha = 1;
  ctx.save(); ctx.translate(Math.round(P.x + 11), Math.round(P.y + 28)); ctx.scale(P.sx, P.sy); drawPip(-11, -28, P.face, L.t, {leg}); ctx.restore();
  if(P.dashCD > 0 && P.dashCD < .9){ rect(P.x - 1, P.y + 32, 24*(1 - P.dashCD), 2, COL.cyan) }
  if(L.freeze > 0){ ctx.globalAlpha = .55; rect(P.x - 3, P.y - 3, P.w + 6, P.h + 6, "#9FE8FF"); ctx.globalAlpha = 1; txt(`timeout ${L.freezeLabel || ""}`, P.x + 11, P.y - 8, "#9FE8FF", 10, "center") }
  let stackY = P.y - 6;
  const badges = L.def.badges ? L.def.badges(L) : [];
  for(const b of badges){ stackY -= 16; ctx.font = '700 9px "JetBrains Mono", monospace'; const bw = ctx.measureText(b.t).width + 10, bx = P.x + 11 - bw/2; rect(bx, stackY, bw, 13, "#0B1020CC"); rect(bx, stackY, 3, 13, b.c); txt(b.t, P.x + 12, stackY + 10, b.c, 9, "center") }
}
const drawItem = (it, t) => { if(it.taken) return; const x = it.px, y = it.py + Math.sin(t*4 + it.px)*2, c = it.color || COL.cyan;
  rect(x - 2, y - 2, 28, 28, "#0B1020"); rect(x, y, 24, 24, c); rect(x + 3, y + 3, 18, 18, "#0B1020");
  txt(it.icon || "?", x + 12, y + 17, c, 10, "center"); txt(it.label || "", x + 12, y - 8, c, 10, "center") };
const drawSwitch = (s, t) => { const lx = s.x*TS, ly = s.row*TS;
  rect(lx + 6, ly + 20, 20, 12, "#444C6B"); ctx.save(); ctx.translate(lx + 16, ly + 22); ctx.rotate(s.on ? .6 : -.6); rect(-2, -22, 4, 22, s.on ? COL.ok : (s.color || COL.red)); rect(-5, -26, 10, 8, s.on ? COL.ok : (s.color || COL.red)); ctx.restore();
  if(s.label){ const lines = wrap(s.label, 130, 10); lines.forEach((l,i) => txt(l, lx + 16, ly - 34 - (lines.length - 1 - i)*12, s.on ? COL.ok : (s.color || COL.red), 10, "center")) } };
function drawEnemy(e, t){ if(!e.alive){ if(e.sq > 0) rect(e.x, e.y + 16, e.w, 6, COL.staleD); return }
  const x = Math.round(e.x), y = Math.round(e.y) + (Math.floor(t*6) % 2);
  rect(x + 2, y + 4, 22, 18, COL.staleD); rect(x + 4, y + 2, 18, 16, COL.stale);
  rect(x + 7, y + 7, 4, 5, "#1A1F0E"); rect(x + 15, y + 7, 4, 5, "#1A1F0E"); rect(x + 8, y + 7, 2, 2, "#E8ECF6"); rect(x + 16, y + 7, 2, 2, "#E8ECF6");
  txt("stale", x + 13, y - 4, "#B9C98A", 9, "center") }
function drawSign(s, near){ rect(s.x + 14, s.y + 8, 4, 24, "#5B4A2E"); rect(s.x + 2, s.y - 4, 28, 16, "#8A7044"); txt("i", s.x + 16, s.y + 9, "#F6E7C4", 12, "center");
  if(near){ const lines = wrap(s.t, 300, 13), w = Math.min(330, Math.max(...lines.map(l => ctx.measureText(l).width)) + 20), h = lines.length*18 + 14;
    let bx = s.x + 16 - w/2; bx = Math.max(G.camX + 8, Math.min(G.camX + VW - w - 8, bx)); const by = Math.max(40, s.y - 16 - h);
    rect(bx, by, w, h, "#0B1020EE"); ctx.strokeStyle = COL.cyan; ctx.strokeRect(bx + .5, by + .5, w - 1, h - 1);
    lines.forEach((l,i) => txt(l, bx + 10, by + 20 + i*18, COL.ink, 13)) } }
function drawFade(){ if(G.fade > 0){ ctx.globalAlpha = Math.min(1, G.fade); rect(0, 0, VW, VH, "#05070E"); ctx.globalAlpha = 1; G.fade -= .06 } }
CR.fadeIn = () => { if(!ST.reduced) G.fade = .8 };
function render(){ renderInner(); drawFade() }
function renderInner(){
  ctx.save();
  const L = G.L;
  if(!L){ G.camX += .6; drawBG(null); if(CR.drawFront) CR.drawFront(); ctx.restore(); return }
  const target = Math.max(0, Math.min(L.W*TS - VW, L.p.x - VW*.4)); G.camX += (target - G.camX)*.15;
  drawBG(L);
  const k = G.shake > 0 && !ST.reduced ? G.shake/0.3 : 0;
  ctx.translate(-Math.round(G.camX) + (Math.random() - .5)*10*k, -4 + (Math.random() - .5)*8*k);
  L.def.drawBack && L.def.drawBack(L);
  drawTiles(L);
  L.def.drawWorld && L.def.drawWorld(L);
  for(const s of L.switches) drawSwitch(s, L.t);
  for(const c of L.cps){ rect(c.x + 14, 11*TS, 3, 3*TS, "#6C7695"); rect(c.x + 17, 11*TS + 2, 16, 10, c.on ? COL.ok : COL.muted) }
  if(L.def.finish){ const fx = L.def.finish*TS, open = !L.def.canFinish || L.def.canFinish(L), fc = open ? COL.ok : COL.muted;
    rect(fx, 10*TS, 48, 4*TS, open ? "#1B3B2E" : "#1E2236"); rect(fx, 10*TS, 48, 6, fc); rect(fx, 10*TS, 6, 4*TS, fc); rect(fx + 42, 10*TS, 6, 4*TS, fc); txt("200", fx + 24, 11*TS + 20, fc, 14, "center"); txt("OK", fx + 24, 12*TS + 14, fc, 12, "center") }
  for(const c of L.coins) if(!c.taken) drawKey(c.x, c.y, L.t);
  for(const it of L.items) drawItem(it, L.t);
  for(const e of L.enemies) drawEnemy(e, L.t);
  const P = L.p; let nearSign = null; for(const s of L.signs){ if(Math.abs(P.x - s.x) < 56 && Math.abs(P.y - s.y) < 140) nearSign = s; drawSign(s, false) }
  L.def.drawActors && L.def.drawActors(L);
  drawPlayer(L);
  for(const p of G.particles){ ctx.globalAlpha = Math.max(0, p.life); rect(p.x, p.y, 4, 4, p.c) } ctx.globalAlpha = 1;
  if(nearSign) drawSign(nearSign, true);
  ctx.restore();
  // HUD
  rect(0, 0, VW, 34, "#070B16CC");
  const nH = Math.max(3, ST.hearts);
  for(let i=0;i<nH;i++){ const hx = 12 + i*22, c = i < P.hearts ? COL.red : "#3A2030"; rect(hx, 10, 6, 6, c); rect(hx + 8, 10, 6, 6, c); rect(hx - 1, 14, 16, 6, c); rect(hx + 2, 20, 10, 3, c); rect(hx + 5, 23, 4, 3, c) }
  txt(`${L.def.num}. ${L.def.name}${L.hard ? " · HARD" : ""}`, 18 + nH*22, 22, L.hard ? COL.amber : COL.ink, 13);
  if(!L.def.boss && L.coins.length) txt(`hits ${L.hits}/${L.coins.length}`, 250 + nH*22, 22, COL.key, 12);
  const items = L.def.hud ? L.def.hud(L) : []; let hx = VW - 12;
  for(let i=items.length-1;i>=0;i--){ const [kk,v,c] = items[i]; ctx.font = '700 12px "JetBrains Mono", monospace'; const w = ctx.measureText(v).width; txt(v, hx, 22, c, 12, "right"); hx -= w + 8; txt(kk, hx, 22, COL.muted, 11, "right"); ctx.font = '700 11px "JetBrains Mono", monospace'; hx -= ctx.measureText(kk).width + 18 }
  if(G.msgT > 0){ ctx.globalAlpha = Math.min(1, G.msgT*2); const lines = wrap(G.msg, 700, 15), h = lines.length*20 + 14, by = L.def.boss ? 112 : 48;
    rect(VW/2 - 370, by, 740, h, "#070B16E6"); rect(VW/2 - 370, by, 4, h, G.msgC); lines.forEach((l,i) => txt(l, VW/2, by + 22 + i*20, G.msgC, 15, "center")); ctx.globalAlpha = 1 }
}

/* ---------- loop ---------- */
let last = performance.now(), accT = 0;
function frame(now){
  const dt = Math.min(.05, (now - last)/1000); last = now;
  if(G.mode === "play" && G.L){
    if(jumpPressed){ G.L.p.buf = .13; jumpPressed = false }
    if(dashPressed){ G.L.p.dashReq = true; dashPressed = false }
    accT += dt*ST.speed; while(accT >= STEP && G.mode === "play"){ step(STEP); accT -= STEP }
  } else { accT = 0; jumpPressed = false; dashPressed = false }
  render(); requestAnimationFrame(frame);
}

/* ---------- progress ---------- */
const lvSave = id => (save.levels[id] = save.levels[id] || {stars:[false,false,false], best:null, hard:false, pred:null});
const starCount = id => { const s = save.levels[id]; return s ? s.stars.filter(Boolean).length : 0 };
const cleared = CR.cleared = id => !!(save.levels[id] && save.levels[id].best);
CR.starCount = id => starCount(id);
CR.recordQuestion = (qid, tag, right) => {
  const s = save.qstats[qid] = save.qstats[qid] || {tag, right:0, wrong:0}; s.tag = tag;
  if(right){ s.right++; save.missed = save.missed.filter(x => x !== qid) } else { s.wrong++; if(!save.missed.includes(qid)) save.missed.push(qid) }
  persist();
};
function mastery(lv){
  const s = save.levels[lv.id] || {stars:[false,false,false]}; const qs = Object.values(save.qstats).filter(q => q.tag === lv.id);
  const r = qs.reduce((a,q) => a + q.right, 0), w = qs.reduce((a,q) => a + q.wrong, 0);
  const acc = r + w ? r/(r + w) : null, ex = save.explain[lv.id];
  const parts = [[s.stars.filter(Boolean).length/3, .45], [s.hard ? 1 : 0, .15]];
  if(acc !== null) parts.push([acc, .25]); if(ex !== undefined) parts.push([ex/10, .15]);
  const tw = parts.reduce((a,p) => a + p[1], 0);
  return {score: Math.round(parts.reduce((a,p) => a + p[0]*p[1], 0)/tw*100), acc, s, ex, pred:s.pred};
}

/* ---------- overlays ---------- */
function menu(tab){
  if(tab) G.tab = tab;
  G.L = null; $("#bossq").classList.add("hidden"); setMode("menu"); music("title");
  const w = WORLDS.find(x => x.id === G.world) || WORLDS[0], lvls = w.levels;
  const tabs = [["levels","Levels"],["journal","Journal"],["mastery","Mastery"],["explain","Explain it"]];
  const total = lvls.reduce((a,l) => a + starCount(l.id), 0);
  let body = "";
  if(G.tab === "levels"){
    const gi = l => allLevels().indexOf(l);
    body = `<div class="levels">${lvls.map(l => { const i = gi(l), s = save.levels[l.id], st = s ? s.stars.map(x => x ? "★" : "☆").join("") : "☆☆☆";
      return `<div class="lv"><span class="n">LEVEL ${l.num}${l.boss ? " · BOSS" : ""}</span><span class="t">${esc(l.name)}</span><span class="c">${esc(l.concept)}</span>
        <span class="s">${st}${s && s.hard ? ` <span class="crown">♛ hard</span>` : ""}</span>
        <span class="lvb"><button class="btn pri sm" data-play="${i}">▶ Play</button>${cleared(l.id) && !l.boss ? `<button class="btn sm" data-hard="${i}">Hard</button>` : ""}</span></div>` }).join("")}</div>`;
  } else if(G.tab === "journal"){
    body = `<div class="journal">${lvls.map(l => { const j = w.journal[l.id]; if(!j) return "";
      return cleared(l.id) ? `<article class="jc"><span class="n">LEVEL ${l.num}</span><h3>${esc(j.title)}</h3><p>${esc(j.body)}</p><pre>${esc(j.code)}</pre><div class="say"><small>Say this</small>${esc(j.say)}</div></article>`
        : `<article class="jc locked"><span class="n">LEVEL ${l.num}</span><h3>${esc(j.title)}</h3><p class="muted">Clear level ${l.num} to unlock this card.</p></article>` }).join("")}</div>`;
  } else if(G.tab === "mastery"){
    const weak = lvls.filter(l => !l.boss).map(l => ({l, m: mastery(l)})).sort((a,b) => a.m.score - b.m.score);
    body = `<div class="mast">${lvls.filter(l => !l.boss).map(l => { const m = mastery(l), s = m.s;
      return `<div class="mrow"><div><b>${esc(l.concept)}</b><span class="muted"> · ${esc(l.name)}</span></div>
        <div class="mbar"><i style="width:${m.score}%;background:${m.score >= 75 ? COL.ok : m.score >= 40 ? COL.amber : COL.red}"></i></div><b class="mono">${m.score}%</b>
        <div class="mmeta">${s.stars.map(x => x ? "★" : "☆").join("")} ${s.hard ? "♛" : ""} · prediction ${m.pred === null || m.pred === undefined ? "–" : m.pred ? "✓" : "✗"} · boss ${m.acc === null ? "–" : Math.round(m.acc*100) + "%"} · explain ${m.ex === undefined ? "–" : m.ex + "/10"}</div></div>` }).join("")}</div>
      <p class="muted">Weakest right now: <b>${esc(weak[0].l.concept)}</b>. Replay it in hard mode or answer its Explain-it question.</p>
      ${save.missed.length ? `<p class="muted">${save.missed.length} boss question${save.missed.length > 1 ? "s" : ""} queued for review: they come first next time you fight the boss.</p>` : ""}`;
  } else {
    body = CR.explainPanel ? CR.explainPanel() : "";
  }
  ov.innerHTML = `<div class="card wide">
    <div class="mhead"><button class="btn sm" id="o-worlds">← World map</button><div class="eyebrow">${esc(w.name)} · ${total}/${lvls.length*3} ★</div></div>
    <h2>${esc(w.tagline || "You are Pip, a request. Get a 200 OK.")}</h2>
    <div class="tabsr">${tabs.map(([id,lb]) => `<button class="tabb" data-tab="${id}" aria-selected="${G.tab === id}">${lb}</button>`).join("")}</div>
    ${body}
  </div>`;
  $("#o-worlds").onclick = () => CR.worldMap();
  ov.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => menu(b.dataset.tab));
  ov.querySelectorAll("[data-play]").forEach(b => b.onclick = () => loadLevel(+b.dataset.play, false));
  ov.querySelectorAll("[data-hard]").forEach(b => b.onclick = () => loadLevel(+b.dataset.hard, true));
  if(G.tab === "explain" && CR.explainBind) CR.explainBind(ov);
}
CR.menu = menu;
function showPredict(){
  const pr = G.L.def.predict; setMode("predict");
  ov.innerHTML = `<div class="card"><div class="eyebrow">Predict first</div><h2 class="amb">What happens?</h2><p>${esc(pr.q)}</p>
    <div class="opts">${pr.opts.map((o,i) => `<button class="opt" data-c="${i}"><b>${i+1}</b>${esc(o)}</button>`).join("")}</div>
    <p class="muted">Commit to an answer. You'll find out if you were right by playing it.</p></div>`;
  ov.querySelectorAll("[data-c]").forEach(b => b.onclick = () => choosePredict(+b.dataset.c));
}
function choosePredict(i){ const L = G.L; if(!L || G.mode !== "predict") return; L.predictChoice = i; setMode("play"); L.def.onPredicted && L.def.onPredicted(L) }
function togglePause(){
  if(G.mode === "play"){ setMode("pause"); ov.innerHTML = `<div class="card"><h2>Paused</h2><div class="btns"><button class="btn pri" id="o-res">Resume</button><button class="btn" id="o-rst">Restart level</button><button class="btn" id="o-set">⚙ Settings</button><button class="btn" id="o-menu">Level select</button></div></div>`;
    $("#o-set").onclick = () => CR.settingsScreen(); $("#o-res").onclick = togglePause; $("#o-rst").onclick = () => loadLevel(G.L.idx, G.L.hard); $("#o-menu").onclick = () => menu() }
  else if(G.mode === "pause") setMode("play");
}
const fail = CR.fail = reason => {
  if(G.mode !== "play") return; setMode("fail"); sfx.bad();
  const L = G.L; track("level_fail", { level: L.def.id, hard: L.hard });
  ov.innerHTML = `<div class="card"><div class="eyebrow">503 Service Unavailable</div><h2 class="red">Request failed</h2><p>${esc(reason)}</p>
    <div class="btns"><button class="btn pri" id="o-retry">↻ Retry</button><button class="btn" id="o-menu">Level select</button></div></div>`;
  $("#o-retry").onclick = () => loadLevel(L.idx, L.hard); $("#o-menu").onclick = () => menu();
};
const clearLevel = CR.clearLevel = () => {
  const L = G.L; if(G.mode !== "play") return; setMode("clear"); sfx.good();
  const def = L.def, s = lvSave(def.id), pr = def.predict, right = pr ? L.predictChoice === pr.a : null;
  const stars = def.boss ? [true, !L.wrong, L.lost === 0] : [!!right, L.lost === 0, L.hits === L.coins.length];
  const labels = def.boss ? ["Cleared", "No wrong answers", "No hearts lost"] : ["Prediction right", "No hearts lost", "Every cache hit"];
  const newStars = stars.map((v,i) => v && !s.stars[i]);
  s.stars = s.stars.map((v,i) => v || stars[i]);
  const tm = Math.max(.01, L.time); if(!s.best || tm < s.best) s.best = tm;
  if(L.hard) s.hard = true;
  if(pr && (s.pred === null || s.pred === undefined)) s.pred = right;
  persist(); track("level_clear", { level: def.id, world: def.world, hard: L.hard, stars: stars.filter(Boolean).length, prediction: right === null ? "none" : String(right) });
  if(newStars.some(Boolean)) setTimeout(sfx.star, 500);
  const lesson = def.lesson ? def.lesson(L) : "", levels = allLevels(), next = L.idx + 1 < levels.length && levels[L.idx + 1].world === def.world ? L.idx + 1 : -1;
  const unlockNote = def.boss && CR.unlockedAfter ? CR.unlockedAfter(def.world) : "";
  ov.innerHTML = `<div class="card"><div class="eyebrow">200 OK${L.hard ? " · hard mode ♛" : ""}</div><h2 class="ok">${def.boss ? "World cleared" : "Level cleared"}</h2>
    <div class="stars">${stars.map((v,i) => `<span class="star ${v ? "on" : ""} ${newStars[i] ? "new" : ""}"><b>${v ? "★" : "☆"}</b>${labels[i]}</span>`).join("")}</div>
    <div class="statrow"><span class="st"><span>time</span>${L.time.toFixed(1)}s</span><span class="st"><span>attempts</span>${L.attempts}</span>${def.boss ? "" : `<span class="st"><span>cache hits</span>${L.hits}/${L.coins.length}</span>`}</div>
    ${pr ? `<p><b class="${right ? "res-ok" : "res-bad"}">${right ? "Your prediction was right." : "Your prediction was off."}</b> You said "${esc(pr.opts[L.predictChoice ?? 0])}". ${esc(pr.why)}</p>` : ""}
    ${lesson ? `<p class="muted">${esc(lesson)}</p>` : ""}
    <div class="say"><small>Say it like this</small>${esc(def.say)}</div>
    ${unlockNote ? `<p class="unlock">🔓 ${esc(unlockNote)}</p>` : ""}
    <div class="btns">${next >= 0 ? `<button class="btn pri" id="o-next">▶ Next: ${esc(levels[next].name)}</button>` : `<button class="btn pri" id="o-explain">Explain it to Claude</button><button class="btn" id="o-map">World map</button>`}
      ${!def.boss && !L.hard ? `<button class="btn" id="o-hard">Try hard mode</button>` : ""}<button class="btn" id="o-again">↻ Replay</button><button class="btn" id="o-menu">Level select</button></div></div>`;
  if(next >= 0) $("#o-next").onclick = () => loadLevel(next); else { $("#o-explain").onclick = () => menu("explain"); $("#o-map").onclick = () => CR.worldMap() }
  if($("#o-hard")) $("#o-hard").onclick = () => loadLevel(L.idx, true);
  $("#o-again").onclick = () => loadLevel(L.idx, L.hard); $("#o-menu").onclick = () => menu("levels");
  $("#bossq").classList.add("hidden");
};

CR.togglePause = togglePause;
CR._step = step;   // used by the automated level tests
CR.start = () => { updateHelp(); CR.title(); requestAnimationFrame(frame) };
})();
