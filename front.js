/* Title screen and world map. */
(() => {
"use strict";
const CR = window.CR, { COL, ctx, txt, rect, VW, VH, G, esc } = CR;
const ov = document.getElementById("ov");

const META = [
  {id:"w1", name:"Redis", tag:"Caches under pressure", color:"#FF5A4E", topics:"TTL, locks, idempotency, rate limits, hot keys, breakers", ability:"Cache dash"},
  {id:"w2", name:"RabbitMQ", tag:"Messages that must not get lost", color:"#FF8A3D", topics:"Routing, acks, dead letters, prefetch, outbox", ability:"Ack: confirm checkpoints"},
  {id:"w3", name:"Kafka", tag:"The log never forgets", color:"#8D90FF", topics:"Partitions, consumer groups, offsets, replay"},
  {id:"w4", name:"Databases", tag:"Where incidents end up", color:"#3CC7D1", topics:"Indexes, locks, deadlocks, migrations, replicas"},
  {id:"w5", name:"Observability", tag:"Find it before the players do", color:"#B48CFF", topics:"p99, traces, cardinality, SLOs"},
  {id:"w6", name:"System Design", tag:"Build it, then survive the traffic", color:"#3CCB8A", topics:"Everything at once, at 100M users"}
];
const built = id => CR.worlds.find(w => w.id === id);
const bossCleared = id => { const w = built(id); if(!w) return false; const b = w.levels.find(l => l.boss); return !!b && CR.cleared(b.id) };
const unlocked = i => i === 0 || bossCleared(META[i-1].id);
const worldStars = id => { const w = built(id); return w ? w.levels.reduce((a,l) => a + CR.starCount(l.id), 0) : 0 };
CR.unlockedAfter = id => { const i = META.findIndex(m => m.id === id); const nx = META[i+1]; if(!nx) return "You finished every world.";
  return `World ${i+2}: ${nx.name} is unlocked${built(nx.id) ? "." : ". It's still under construction."}` };

/* ---------- pixel logo ---------- */
const GLYPH = {
  C:[".###.","#...#","#....","#....","#....","#...#",".###."], A:[".###.","#...#","#...#","#####","#...#","#...#","#...#"],
  H:["#...#","#...#","#...#","#####","#...#","#...#","#...#"], E:["#####","#....","#....","####.","#....","#....","#####"],
  R:["####.","#...#","#...#","####.","#.#..","#..#.","#...#"], U:["#...#","#...#","#...#","#...#","#...#","#...#",".###."],
  N:["#...#","##..#","#.#.#","#..##","#...#","#...#","#...#"],
  Q:[".###.","#...#","#...#","#...#","#.#.#","#..#.",".##.#"], S:[".####","#....","#....",".###.","....#","....#","####."],
  T:["#####","..#..","..#..","..#..","..#..","..#..","..#.."]
};
function word(w, cx, y, s, fill, shade, t, phase){
  const width = w.length*5*s + (w.length - 1)*s; let x = cx - width/2;
  [...w].forEach((ch, i) => { const g = GLYPH[ch], by = y + Math.sin(t*3 + i*.7 + phase)*4;
    g.forEach((row, r) => [...row].forEach((c, k) => { if(c !== "#") return; const px = x + k*s, py = by + r*s;
      rect(px + 4, py + 4, s, s, "#05070E"); rect(px, py, s, s, shade); rect(px, py, s - 2, s - 2, fill) }));
    x += 6*s });
}

/* ---------- title scene ---------- */
const T = { y:0, vy:0, en:[], keys:[], se:1.2, sk:.5, last:performance.now(), stars:Array.from({length:60}, () => [Math.random()*VW, Math.random()*230, Math.random()]) };
function drawTitle(){
  const now = performance.now(), dt = Math.min(.05, (now - T.last)/1000); T.last = now; const t = now/1000;
  const gy = 440, px = 250, speed = 190;
  for(const [x,y,b] of T.stars){ ctx.globalAlpha = .3 + .5*Math.abs(Math.sin(t*1.5 + b*9)); rect(x, y, 2, 2, b > .7 ? COL.cyan : "#C9D2E8") } ctx.globalAlpha = 1;
  // ground
  const off = -((t*speed) % 32);
  for(let x = off; x < VW; x += 32){ rect(x, gy, 32, VH - gy, COL.gIn); rect(x, gy, 32, 7, COL.gTop); rect(x, gy, 32, 2, "#6F86C9"); rect(x + 3, gy + 14, 26, 2, COL.gLine); rect(x + 3, gy + 26, 26, 2, COL.gLine) }
  // spawns
  T.se -= dt; T.sk -= dt;
  if(T.se <= 0){ T.en.push({x:VW + 20}); T.se = 1.8 + Math.random()*1.6 }
  if(T.sk <= 0){ T.keys.push({x:VW + 20, y:gy - 70 - Math.random()*60, got:false}); T.sk = .7 + Math.random()*.6 }
  for(const e of T.en) e.x -= (speed + 50)*dt;
  for(const k of T.keys) k.x -= speed*dt;
  // pip auto-jump
  const onG = T.y >= 0;
  if(onG && T.en.some(e => e.x - px > 40 && e.x - px < 95)) T.vy = -640;
  T.vy += 1900*dt; T.y = Math.min(0, T.y + T.vy*dt); if(T.y >= 0) T.vy = 0;
  for(const k of T.keys) if(!k.got && Math.abs(k.x - px) < 18 && Math.abs(k.y - (gy - 28 + T.y)) < 40){ k.got = true; CR.burst(k.x + G.camX, k.y, COL.key, 6) }
  T.en = T.en.filter(e => e.x > -40); T.keys = T.keys.filter(k => k.x > -40 && !k.got);
  for(const k of T.keys){ const yy = k.y + Math.sin(t*4 + k.x*.05)*3; rect(k.x + 1, yy + 5, 10, 10, COL.keyD); rect(k.x + 2, yy + 6, 8, 8, COL.key); rect(k.x + 4, yy + 8, 4, 4, COL.keyD); rect(k.x + 10, yy + 9, 9, 3, COL.key); rect(k.x + 15, yy + 12, 2, 3, COL.key) }
  for(const e of T.en){ const y = gy - 22 + (Math.floor(t*6) % 2); rect(e.x + 2, y + 4, 22, 18, COL.staleD); rect(e.x + 4, y + 2, 18, 16, COL.stale); rect(e.x + 7, y + 7, 4, 5, "#1A1F0E"); rect(e.x + 15, y + 7, 4, 5, "#1A1F0E") }
  CR.drawPip(px, gy - 28 + T.y, 1, t, {leg: onG ? Math.floor(t*10) % 2 : 0});
  // trail of requests behind pip
  for(let i=0;i<4;i++){ ctx.globalAlpha = .12 + i*.05; CR.drawPip(px - 70 - i*44, gy - 28 + Math.sin(t*6 + i)*2, 1, t + i, {leg: Math.floor(t*10 + i) % 2, body:"#3A4F8C", head:"#5B6FB0", foot:"#26345F"}) } ctx.globalAlpha = 1;
  // particles from key grabs
  for(const p of G.particles){ p.x += p.vx*dt; p.y += p.vy*dt; p.vy += 900*dt; p.life -= dt; ctx.globalAlpha = Math.max(0, p.life); rect(p.x - G.camX, p.y, 4, 4, p.c) } ctx.globalAlpha = 1;
  G.particles = G.particles.filter(p => p.life > 0);
  // logo
  word("REQUEST", VW/2, 62, 12, "#E8ECF6", COL.cyan, t, 0);
  word("RUNNER", VW/2, 62 + 13*9, 12, COL.red, "#8E2A23", t, 2);
  txt("Learn distributed systems by breaking them.", VW/2, 318, "#C9D2E8", 16, "center");
  if(Math.floor(t*1.6) % 2) txt("PRESS ENTER", VW/2, 344, COL.amber, 12, "center");
}
CR.drawFront = () => { if(G.mode === "title") drawTitle() };

/* ---------- screens ---------- */
CR.title = () => {
  G.L = null; document.getElementById("bossq").classList.add("hidden"); CR.setMode("title"); CR.music("title"); CR.fadeIn();
  ov.innerHTML = `<div class="tbtns"><button class="btn pri big" id="t-start">▶ Start game</button><button class="btn" id="t-how">How to play</button><button class="btn" id="t-set">⚙ Settings</button></div>`;
  document.getElementById("t-set").onclick = () => CR.settingsScreen();
  document.getElementById("t-start").onclick = CR.worldMap;
  document.getElementById("t-how").onclick = howTo;
};
function howTo(){
  CR.setMode("how");
  ov.innerHTML = `<div class="card"><div class="eyebrow">How to play</div><h2>Every level is a production bug</h2>
    <p>You are <b>Pip</b>, a request. Each level starts with a prediction: what happens when this bug hits production? Then you live through it and fix it the way you would at work.</p>
    <p class="muted">Move with ← → or A D, jump with Space or W (hold for higher), and cache dash with Shift or X: a quick burst, once per jump. Stomp stale data from above. On a phone, use the buttons under the screen. Keys can be changed in Settings.</p>
    <p class="muted">Earn 3 stars per level: predict right, lose no hearts, grab every cache hit. Clear a level to unlock its hard mode and its journal card. Beat a world's boss to unlock the next world.</p>
    <div class="btns"><button class="btn pri" id="h-go">▶ Start game</button><button class="btn" id="h-back">Back</button></div></div>`;
  document.getElementById("h-go").onclick = CR.worldMap; document.getElementById("h-back").onclick = CR.title;
}
CR.worldMap = () => {
  G.L = null; document.getElementById("bossq").classList.add("hidden"); CR.setMode("worlds"); CR.music("title"); CR.fadeIn();
  const total = META.reduce((a,m) => a + worldStars(m.id), 0);
  ov.innerHTML = `<div class="card wide"><div class="mhead"><button class="btn sm" id="w-title">← Title</button><div class="eyebrow">World map · ${total} ★</div><button class="btn sm" id="w-set" style="margin-left:auto">⚙ Settings</button></div>
    <h2>Choose a world</h2>
    <div class="worlds">${META.map((m,i) => { const u = unlocked(i), b = built(m.id), st = b ? `${worldStars(m.id)}/${b.levels.length*3} ★` : "";
      const state = !u ? `🔒 Beat the World ${i} boss` : b ? (bossCleared(m.id) ? `✓ Cleared · ${st}` : `Open · ${st}`) : "Unlocked · under construction";
      return `<button class="world ${u ? "" : "locked"}" data-w="${i}" ${u && b ? "" : "aria-disabled=\"true\""} style="--wc:${m.color}">
        <canvas class="wthumb" width="96" height="56" data-thumb="${i}"></canvas>
        <span class="wn">WORLD ${i+1}</span><span class="wt">${esc(m.name)}</span><span class="wg">${esc(m.tag)}</span>
        <span class="wtp">${esc(m.topics)}</span>${m.ability ? `<span class="wab">Ability: ${esc(m.ability)}</span>` : ""}<span class="ws">${state}</span></button>` }).join("")}</div>
    <p class="muted small" id="w-note"></p></div>`;
  document.getElementById("w-title").onclick = CR.title; document.getElementById("w-set").onclick = () => CR.settingsScreen();
  ov.querySelectorAll("[data-thumb]").forEach(c => thumb(c, +c.dataset.thumb, unlocked(+c.dataset.thumb)));
  ov.querySelectorAll("[data-w]").forEach(b => b.onclick = () => { const i = +b.dataset.w, m = META[i];
    if(!unlocked(i)){ document.getElementById("w-note").textContent = `Beat the World ${i} boss to unlock ${m.name}.`; return }
    if(!built(m.id)){ document.getElementById("w-note").textContent = `${m.name} is unlocked but still under construction.`; return }
    G.world = m.id; G.tab = "levels"; CR.menu("levels") });
};

/* ---------- world thumbnails ---------- */
function thumb(c, i, open){
  const g = c.getContext("2d"), r = (x,y,w,h,col) => { g.fillStyle = col; g.fillRect(x,y,w,h) }; g.imageSmoothingEnabled = false;
  r(0,0,96,56,"#0B1020"); for(let k=0;k<8;k++) r(6 + k*12, 8 + (k%3)*4, 6, 30, "#121A31");
  r(0,46,96,10,COL.gIn); r(0,46,96,3,COL.gTop);
  const m = META[i].color;
  if(i === 0){ r(30,22,14,14,"#A8302A"); r(31,23,12,10,m); r(46,30,14,14,"#A8302A"); r(47,31,12,10,m); r(38,10,14,14,"#A8302A"); r(39,11,12,10,m); r(64,30,8,6,COL.key); r(71,32,8,2,COL.key) }
  if(i === 1){ r(8,38,80,4,"#444C6B"); for(let k=0;k<4;k++){ r(12 + k*20,28,12,10,m); r(14 + k*20,30,8,2,"#12060A") } r(80,20,10,18,"#2E3B6A") }
  if(i === 2){ for(let k=0;k<3;k++){ r(6,12 + k*11,84,8,"#18223F"); for(let j=0;j<5;j++) r(10 + j*16 + k*4,13 + k*11,10,6,[m,"#3CCB8A","#F2B24B"][(j + k)%3]) } }
  if(i === 3){ r(34,14,28,30,"#1D6E77"); r(34,12,28,8,m); r(34,24,28,3,m); r(34,34,28,3,m) }
  if(i === 4){ let px = 8, py = 38; g.fillStyle = m; [[20,34],[30,36],[40,30],[50,33],[58,10],[66,32],[78,28],[88,30]].forEach(([x,y]) => { for(let s=0;s<=10;s++){ const xx = px + (x - px)*s/10, yy = py + (y - py)*s/10; g.fillRect(xx, yy, 3, 3) } px = x; py = y }); r(56,8,6,6,COL.red) }
  if(i === 5){ [[10,26,10,20],[24,18,12,28],[40,22,10,24],[54,12,14,34],[72,24,12,22]].forEach(([x,y,w,h]) => { r(x,y,w,h,"#1B3B2E"); r(x,y,w,2,m); for(let k=y+5;k<y+h-2;k+=5) r(x+3,k,2,2,COL.key) }) }
  if(!open){ g.fillStyle = "#05070ECC"; g.fillRect(0,0,96,56); r(42,24,12,10,"#8C97B2"); g.strokeStyle = "#8C97B2"; g.lineWidth = 2; g.strokeRect(45,18,6,7) }
}

/* ---------- settings ---------- */
CR.settingsScreen = (refresh) => {
  const ST = CR.settings;
  if(!refresh){
    if(G.mode === "play") CR.togglePause();
    const prev = G.mode;
    G.settingsBack = prev === "pause" ? () => { CR.setMode("play"); CR.togglePause() } : prev === "worlds" ? CR.worldMap : prev === "menu" ? () => CR.menu() : prev === "how" ? CR.title : CR.title;
  }
  CR.setMode("settings");
  const seg = (name, opts, cur) => `<div class="seg">${opts.map(([v,l]) => `<button class="tabb" data-set="${name}" data-v="${v}" aria-selected="${String(cur) === String(v)}">${l}</button>`).join("")}</div>`;
  const row = (label, hint, ctl) => `<div class="setrow"><div><b>${label}</b>${hint ? `<span class="muted small">${hint}</span>` : ""}</div>${ctl}</div>`;
  const keyRow = a => `<div class="keyrow"><span>${{left:"Move left", right:"Move right", jump:"Jump", dash:"Cache dash"}[a]}</span><span class="kk">${ST.keys[a].map(k => `<kbd>${esc(CR.keyName(k))}</kbd>`).join(" ")}</span><button class="btn sm" data-rebind="${a}">${G.rebind === a ? "Press a key…" : "Change"}</button></div>`;
  ov.innerHTML = `<div class="card"><div class="mhead"><button class="btn sm" id="s-back">← Back</button><div class="eyebrow">Settings</div></div>
    <h2>Assists and controls</h2>
    <p class="muted small">The goal is learning the concepts, not precise jumps. Assists still earn stars.</p>
    ${row("Hearts", "per attempt", seg("hearts", [[3,"3"],[5,"5"],[7,"7"]], ST.hearts))}
    ${row("Game speed", "slower gives more time to read and react", seg("speed", [[1,"100%"],[.85,"85%"],[.7,"70%"]], ST.speed))}
    ${row("Music", "", seg("music", [[true,"On"],[false,"Off"]], ST.music))}
    ${row("Sound effects", "", seg("sound", [[true,"On"],[false,"Off"]], ST.sound))}
    ${row("Reduced motion", "no screen shake or fades", seg("reduced", [[false,"Off"],[true,"On"]], ST.reduced))}
    <div class="setrow col"><b>Controls</b>${["left","right","jump","dash"].map(keyRow).join("")}<div class="btns"><button class="btn sm" id="s-reset">Reset controls</button></div><span class="muted small">Arrow keys always work too.</span></div>
  </div>`;
  document.getElementById("s-back").onclick = () => { G.rebind = null; G.settingsBack ? G.settingsBack() : CR.title() };
  ov.querySelectorAll("[data-set]").forEach(b => b.onclick = () => { const k = b.dataset.set, raw = b.dataset.v;
    ST[k] = raw === "true" ? true : raw === "false" ? false : Number(raw); CR.persist();
    if(k === "music") CR.music(ST.music ? "title" : null);
    CR.settingsScreen(true) });
  ov.querySelectorAll("[data-rebind]").forEach(b => b.onclick = () => { G.rebind = b.dataset.rebind; CR.settingsScreen(true) });
  document.getElementById("s-reset").onclick = () => { ST.keys = JSON.parse(JSON.stringify(CR.DEFAULT_KEYS)); CR.persist(); CR.updateHelp(); CR.settingsScreen(true) };
};

addEventListener("keydown", e => { if(G.mode === "title" && (e.key === "Enter" || e.key === " ")){ e.preventDefault(); CR.worldMap() } });
})();
