/* Level kit: builds "incident" levels and bosses from data, so worlds 2-6 are content, not code.
   An incident level: predict → the incident starts and a pressure meter rises → reach the fix station
   and pull the one right lever (wrong ones fail with the real-world consequence) → gate opens → 200 OK. */
(() => {
"use strict";
const CR = window.CR, { TS, COL, ctx, txt, rect, say, burst, sfx, hurt, fail, overlap, shuffle, G } = CR;
const { ground, pit, plat, col } = CR;
const kit = CR.kit = {};

/* ---------- deterministic layout generator ---------- */
function rng(str){ let h = 2166136261; for(const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296 }
const SEGS = {
  // each returns its width; g = grid, x = start column, R = layout record
  pit(g, x, R){ const n = 2 + (R.r() < .5 ? 1 : 0); pit(g, x + 2, x + 1 + n); R.coins.push([x + 2 + (n >> 1), 11]); return n + 5 },
  plat(g, x, R){ const row = 11; plat(g, x + 1, x + 4, row); for(let k=1;k<=3;k++) R.coins.push([x + 1 + k, row - 1]); R.run(x + 5, x + 8); return 9 },
  step(g, x, R){ col(g, x + 2, 13, 13); col(g, x + 3, 12, 13); col(g, x + 4, 12, 13); R.coins.push([x + 3, 10]); return 7 },
  tower(g, x, R){ plat(g, x + 1, x + 3, 11); plat(g, x + 4, x + 6, 8); R.coins.push([x + 5, 7], [x + 6, 7]); R.run(x + 7, x + 10); return 11 },
  pitplat(g, x, R){ pit(g, x + 2, x + 5); plat(g, x + 3, x + 4, 11); R.coins.push([x + 3, 10], [x + 4, 10]); return 8 },
  run(g, x, R){ R.run(x, x + 6); R.coins.push([x + 3, 12]); return 7 }
};
function layout(cfg, hard){
  const r = rng(cfg.id), segA = cfg.segA || 2, segB = cfg.segB || 3, segC = cfg.segC || 2;
  const kinds = ["pit","plat","step","tower","pitplat","run"];
  const pickSeg = i => kinds[Math.floor(r()*kinds.length)];
  const plan = { segs:[] }; for(let i=0;i<segA + segB + segC;i++) plan.segs.push(pickSeg(i));
  // fixed geometry so W is known before build: measure with a dry run
  return plan;
}

kit.incident = cfg => {
  const S = cfg.scene || {}, segs = layout(cfg).segs, A = cfg.segA || 2, B = cfg.segB || 3;
  // dry-run widths (pit width is random, so measure with the same rng)
  function build(g, hard, rec){
    const R = rec || { coins:[], runs:[], r: rng(cfg.id + ":g") }; R.run = (a, b) => R.runs.push([a, b]);
    let x = 0; const marks = {};
    const W = g[0].length; ground(g, 0, W - 1);
    marks.predict = 9; x = 12;
    segs.slice(0, A).forEach(k => { x += SEGS[k](g, x, R) });
    marks.scene = x; R.run(x + 2, x + 22); R.coins.push([x + 6, 12], [x + 11, 12], [x + 16, 12]); x += 24;
    segs.slice(A, A + B).forEach(k => { x += SEGS[k](g, x, R) });
    marks.station = x; [4, 9, 14].forEach(d => plat(g, x + d, x + d + 1, 11)); x += 20;
    marks.gate = x; col(g, x, 4, 13, "B"); x += 2;
    segs.slice(A + B).forEach(k => { x += SEGS[k](g, x, R) });
    marks.finish = x + 5; x += 10;
    R.marks = marks; R.W = x; return R;
  }
  // measure once
  const probe = build(CR.blank(400), false), M = probe.marks, W = probe.W;
  const lev = cfg.levers;
  const def = {
    id: cfg.id, num: cfg.num, name: cfg.name, concept: cfg.concept, W, start: 2, finish: M.finish, _levers: lev,
    hardNote: cfg.hardNote || "the incident escalates faster and more stale data roams",
    build(g, hard){ build(g, hard) },
    coins: probe.coins,
    enemies: h => { const out = []; probe.runs.forEach(([a, b], i) => { if(b - a >= 3 && b < M.station - 3 && (i % 2 === 0 || h)) out.push([Math.floor((a + b)/2), 13]) }); if(h) out.push([M.scene + 12, 13]); return out },
    signs: [[3, cfg.intro], [M.scene, cfg.sceneSign || "Watch the system while you run."], [M.station + 1, "Fix station: jump onto ONE lever. Only one fix is right."], [M.finish - 3, "Say this: " + cfg.say], ...(cfg.signs || [])],
    checkpoints: [M.scene, M.gate + 2],
    switches: h => { const xs = shuffle([0, 1, 2]); return lev.map((l, i) => ({ id: "c" + i, x: M.station + 4.5 + xs[i]*5, row: 10, pad: M.station + 4 + xs[i]*5, label: l.label, color: l.color || COL.amber })) },
    predict: Object.assign({ at: M.predict }, cfg.predict),
    say: cfg.say,
    setup(L, hard){ L.meter = 0; L.peak = 0; L.live = false; L.fixed = false; L.choice = null; L.failAt = 0; L.marks = M;
      const travel = (M.station + 8 - M.predict)*TS/255; L.meterSecs = travel*(hard ? 1.9 : 2.7) + 2; },
    onPredicted(L){ L.live = true; sfx.bad(); G.shake = .25; say(cfg.alarm, COL.red, 3.6) },
    canSwitch(L){ return L.choice === null && L.live },
    onSwitch(L, s){ const i = +s.id.slice(1), l = lev[i]; L.choice = i;
      if(l.right){ L.fixed = true; L.barrierOpen = true; sfx.good(); G.shake = .2; say(l.msg, COL.ok, 4) }
      else { sfx.bad(); G.shake = .35; say(l.msg, COL.red, 3); L.meter = Math.max(L.meter, .82); L.failAt = L.t + 2.8; L.failWhy = l.fail } },
    update(L, dt){
      const P = L.p;   // landing anywhere on a lever's pedestal pulls it
      if(P.onGround && Math.abs(P.y + P.h - 11*TS) < 2 && this.canSwitch(L)) for(const s of L.switches)
        if(!s.on && P.x + P.w > s.pad*TS + 2 && P.x < (s.pad + 2)*TS - 2){ s.on = true; sfx.lever(); this.onSwitch(L, s); break }
      if(L.live && !L.fixed && L.choice === null){ L.meter = Math.min(1, L.meter + dt/L.meterSecs); L.peak = Math.max(L.peak, L.meter) }
      if(L.fixed) L.meter = Math.max(0, L.meter - dt*.35);
      if(L.failAt && L.t >= L.failAt){ fail(L.failWhy); return }
      if(L.live && !L.fixed && L.choice === null && L.meter >= 1) fail(cfg.meterFail);
    },
    drawBack(L){ const sx = M.scene*TS;
      const sev = L.fixed ? L.meter*.4 : L.live ? L.meter : 0;
      if(SCENES[S.type]) SCENES[S.type](sx, S, L, sev);
      const stx = (M.station + 2)*TS; rect(stx, 6*TS, 16*TS, 8*TS, "#0E1530"); rect(stx, 6*TS, 16*TS, 4, L.fixed ? COL.ok : COL.amber);
      txt(L.fixed ? "FIX APPLIED" : "FIX STATION · PICK ONE", stx + 8*TS, 6*TS + 22, L.fixed ? COL.ok : COL.amber, 12, "center") },
    hud(L){ const p = Math.round(L.meter*100);
      return [[cfg.meterLabel, L.live ? p + "%" : "–", p > 70 ? COL.red : p > 40 ? COL.amber : COL.ok], ["Fix", L.fixed ? "applied" : L.choice !== null ? "wrong" : "none", L.fixed ? COL.ok : L.choice !== null ? COL.red : COL.muted]] },
    lesson(L){ return (cfg.lesson ? cfg.lesson + " " : "") + `${cfg.meterLabel} peaked at ${Math.round(L.peak*100)}% before your fix.` },
    fallMsg(){ return "You fell. Requests fail too." }
  };
  return def;
};

/* ---------- generic boss (the World 1 golem, parameterised) ---------- */
kit.boss = cfg => ({
  id: cfg.id, num: cfg.num, name: cfg.name, concept: "Boss: prove it", W: 30, start: 3, boss: true,
  build(g){ ground(g, 0, 29); g[9][8] = "?"; g[9][14] = "?"; g[9][20] = "?" },
  say: cfg.say, QS: cfg.QS,
  setup(L){ L.hp = cfg.hp || 6; L.cur = null; L.wrong = 0; L.missedNow = []; L.waveT = 2.4; L.waves = []; L.cd = 0; L.flash = 0; L.stomp = 0; L.blockFlash = {};
    const missed = this.QS.filter(q => CR.save.missed.includes(q.id)), rest = shuffle(this.QS.filter(q => !CR.save.missed.includes(q.id)));
    L.queue = [...shuffle(missed), ...rest]; L.reviewCount = missed.length },
  startBoss(L){ this.nextQ(L); if(L.reviewCount) say(`${L.reviewCount} question${L.reviewCount > 1 ? "s" : ""} you missed before come first`, COL.amber) },
  nextQ(L){ if(!L.queue.length) L.queue = shuffle(this.QS); const src = L.queue.shift(), order = shuffle([0, 1, 2]);
    L.cur = { src, q: src.q, o: order.map(i => src.o[i]), a: order.indexOf(src.a), why: src.why };
    document.getElementById("bq-q").textContent = L.cur.q;
    document.getElementById("bq-a").innerHTML = L.cur.o.map((o, i) => `<span><b>${"ABC"[i]}</b> ${CR.esc(o)}</span>`).join("");
    document.getElementById("bq-fb").textContent = "Jump and hit the block with the right letter." },
  onBump(L, tx){ if(L.cd > 0 || !L.cur || L.cur.done) return; const idx = [8, 14, 20].indexOf(tx); if(idx < 0) return; L.cd = .7; const q = L.cur;
    if(idx === q.a){ CR.recordQuestion(q.src.id, q.src.tag, true); L.hp--; L.flash = .5; sfx.good(); burst(26.5*TS, 10*TS, COL.amber, 18); G.shake = .25; L.blockFlash[tx] = [COL.ok, .5];
      document.getElementById("bq-fb").innerHTML = `<span style="color:${COL.ok}">✓ ${CR.esc(q.why)}</span>`; q.done = true;
      if(L.hp <= 0){ setTimeout(() => { if(G.L === L) CR.clearLevel() }, 800); return }
      setTimeout(() => { if(G.L === L) this.nextQ(L) }, 1000) }
    else { CR.recordQuestion(q.src.id, q.src.tag, false); L.wrong++; L.missedNow.push(q.src.q); hurt(L.p, "Out of hearts. Review the questions you missed: they come first next time."); L.blockFlash[tx] = [COL.red, .5]; L.queue.push(q.src); q.done = true;
      document.getElementById("bq-fb").innerHTML = `<span style="color:${COL.red}">✗ Answer: ${CR.esc(q.o[q.a])}. ${CR.esc(q.why)}</span>`;
      setTimeout(() => { if(G.L === L && G.mode === "play") this.nextQ(L) }, 1700) } },
  update(L, dt){ L.cd -= dt; L.flash -= dt; L.stomp -= dt; for(const k in L.blockFlash) L.blockFlash[k][1] -= dt;
    L.waveT -= dt; if(L.waveT <= 0 && L.hp > 0){ L.waveT = 2 + L.hp*.35; L.stomp = .3; L.waves.push({x: 24*TS}); G.shake = .18; sfx.thump() }
    for(const w of L.waves){ w.x -= (cfg.waveSpeed || 300)*dt; if(overlap(L.p, {x: w.x - 14, y: 13*TS + 8, w: 28, h: 24})) hurt(L.p) }
    L.waves = L.waves.filter(w => w.x > -40);
    if(overlap(L.p, {x: 24*TS, y: 9*TS, w: 5*TS, h: 5*TS})){ hurt(L.p); L.p.x = 22*TS; L.p.vx = -200 } },
  drawWorld(L){
    for(const tx of [8, 14, 20]){ const f = L.blockFlash[tx]; if(f && f[1] > 0){ ctx.globalAlpha = Math.min(1, f[1]*2); rect(tx*TS, 9*TS, TS, TS, f[0]); ctx.globalAlpha = 1 }
      txt("ABC"[[8, 14, 20].indexOf(tx)], tx*TS + 16, 9*TS + 22, "#12060A", 16, "center") }
    for(const w of L.waves){ rect(w.x - 14, 13*TS + 16, 28, 16, COL.amber); rect(w.x - 8, 13*TS + 8, 16, 8, COL.red) }
    const x = 24*TS, y = 9*TS + (L.stomp > 0 ? 6 : 0), hit = L.flash > 0 && Math.floor(L.flash*20) % 2, c = cfg.color, d = cfg.dark;
    rect(x + 8, y + 14, 144, 146, hit ? "#FFFFFF" : d); rect(x + 8, y, 144, 30, hit ? "#FFFFFF" : c);
    rect(x + 8, y + 52, 144, 4, "#0B1020"); rect(x + 8, y + 96, 144, 4, "#0B1020");
    rect(x + 40, y + 64, 18, 14, L.hp > 0 ? COL.red : COL.muted); rect(x + 100, y + 64, 18, 14, L.hp > 0 ? COL.red : COL.muted);
    rect(x + 56, y + 116, 48, 10, "#0B1020"); txt(cfg.label, x + 80, y + 20, "#0B1020", 13, "center");
    rect(x - 6, y + 70, 16, 50, d); rect(x + 150, y + 70, 16, 50, d) },
  hud(L){ const n = cfg.hp || 6; return [[cfg.short || "Boss", "♦".repeat(Math.max(0, L.hp)) + "◇".repeat(n - Math.max(0, L.hp)), COL.amber]] },
  lesson(L){ return L.missedNow.length ? "Review: " + [...new Set(L.missedNow)].join(" · ") : "No mistakes. You'd pass this round." }
});

/* ---------- scenes: background props that show the incident getting worse or healthy ---------- */
const lerp = (a, b, k) => a + (b - a)*k;
const heat = s => s > .7 ? COL.red : s > .4 ? COL.amber : COL.ok;
function box(x, y, w, h, label, c, sub){ rect(x, y, w, h, "#0E1530"); rect(x, y, w, 4, c); txt(label, x + w/2, y + 20, c, 11, "center"); if(sub) txt(sub, x + w/2, y + 36, COL.muted, 10, "center") }
function title(sx, S, L, sev){ txt(S.title || "", sx + 11*TS, 3*TS + 6, L.fixed ? COL.ok : sev > .5 ? COL.red : COL.muted, 13, "center"); if(S.status) txt(L.fixed ? S.status[1] : S.status[0], sx + 11*TS, 3*TS + 24, L.fixed ? COL.ok : COL.amber, 10, "center") }
const SCENES = {
  /* message broker: producer → exchange → queue(s) → consumers */
  queue(sx, S, L, sev){ title(sx, S, L, sev); const t = L.t, y = 7*TS, m = S.mode;
    box(sx, y, 70, 48, S.producer || "PRODUCER", COL.cyan);
    box(sx + 120, y, 80, 48, S.exchange || "EXCHANGE", "#FF8A3D", S.exType);
    const qx = sx + 250, qw = 230; rect(qx, y + 10, qw, 28, "#18223F"); txt(S.queue || "queue", qx + qw/2, y + 6, COL.muted, 10, "center");
    const nC = S.consumers || 3; for(let i=0;i<nC;i++){ const cy = 5*TS + i*58, busy = m === "hog" ? (i === 0 ? 1 : (L.fixed ? 1 : 0)) : 1;
      box(sx + 540, cy, 96, 46, "consumer " + (i + 1), busy ? COL.ok : COL.muted, m === "hog" && !L.fixed ? (i === 0 ? "10,000 unacked" : "idle") : (m === "hog" ? "prefetch 10" : "")) }
    // flow dots
    for(let k=0;k<10;k++){ const ph = ((t*.6 + k/10) % 1), px = lerp(sx + 70, qx + qw, ph), py = y + 22;
      let c = L.fixed ? COL.ok : COL.amber;
      if(m === "lost" && !L.fixed && ph > .3 && k % 3 !== 0){ c = COL.red; const fall = (ph - .3)*240; rect(px, py + fall, 8, 8, c); continue }
      if(m === "loop" && !L.fixed && k === 0){ c = COL.red }
      rect(px, py - 4, 8, 8, c) }
    // queue depth
    const depth = L.fixed ? Math.round(lerp(3, 0, 1 - L.meter)) : Math.round(sev*18);
    for(let i=0;i<Math.min(18, depth);i++) rect(qx + qw - 12 - i*12, y + 14, 9, 20, i === 0 && m === "loop" && !L.fixed ? COL.red : COL.amber);
    if(m === "loop" && !L.fixed){ const a = (t*2) % 1; ctx.strokeStyle = COL.red; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(qx + qw - 6, y - 14, 22, Math.PI*(1 + a), Math.PI*(1.9 + a)); ctx.stroke(); txt("redelivered ×" + Math.floor(t*3), qx + qw - 30, y - 42, COL.red, 10, "center") }
    if(S.dlq){ box(qx + 40, y + 96, 120, 40, "DLQ", L.fixed ? COL.violet : "#3A4566", L.fixed ? "poison message parked" : "") }
    if(m === "lost" && !L.fixed) txt(S.lostText || "messages lost", qx + qw/2, y + 76, COL.red, 11, "center");
  },
  /* kafka: partitions as lanes of offsets, consumers reading them */
  log(sx, S, L, sev){ title(sx, S, L, sev); const t = L.t, m = S.mode, nP = (L.fixed && S.fixedPartitions) || S.partitions || 3, top = 4*TS + 14, lh = nP > 3 ? 30 : 46, ch = nP > 3 ? 20 : 30;
    for(let p=0;p<nP;p++){ const y = top + p*lh; txt("P" + p, sx + 10, y + ch/2 + 5, COL.muted, 11);
      const skew = m === "skew" && !L.fixed ? (p === 0 ? 1 : .2) : 1;
      for(let k=0;k<16;k++){ const x = sx + 32 + k*30, on = k < 16*skew; if(!on) continue;
        let c = COL.rack2, tc = COL.muted;
        if(m === "order" && !L.fixed && (k + p) % 5 === 0){ c = "#3B1D2B"; tc = COL.red }
        rect(x, y, 26, ch, c); txt(String(k + (S.base || 40)), x + 13, y + ch/2 + 4, tc, 9, "center") }
      // consumer pointer
      let off = (t*1.6 + p*3) % 16;
      if(m === "idle" || m === "lag") off = L.fixed ? (t*2 + p*4) % 16 : 2 + sev*2;
      if(m === "skip" && !L.fixed) off = (t*2.5 + p*2) % 16;
      if(m === "rebalance" && !L.fixed) off = Math.floor(t) % 2 ? 6 : 6;
      if(m === "replay") off = L.fixed ? (t*4 + p*2) % 16 : 15;
      const cx = sx + 32 + Math.floor(off)*30;
      rect(cx, y + ch + 2, 26, 4, m === "rebalance" && !L.fixed && Math.floor(t*4) % 2 ? COL.red : COL.cyan);
      if(m === "skip" && !L.fixed && Math.floor(off) % 4 === 1) txt("skipped", cx + 13, y - 2, COL.red, 9, "center") }
    // consumer group panel
    const gx = sx + 540, nC = S.consumers || 3;
    for(let i=0;i<nC;i++){ const y = top + i*30, idle = m === "idle" && !L.fixed && i >= nP;
      const frozen = m === "rebalance" && !L.fixed;
      rect(gx, y, 120, 24, "#0E1530"); rect(gx, y, 4, 24, idle ? COL.muted : frozen ? COL.red : COL.ok);
      txt(`c${i + 1} ${idle ? "idle" : frozen ? "rebalancing…" : "P" + (i % (L.fixed && S.fixedPartitions ? S.fixedPartitions : nP))}`, gx + 64, y + 16, idle ? COL.muted : frozen ? COL.red : COL.ink, 10, "center") }
    if(S.lagText) txt(L.fixed ? S.lagText[1] : S.lagText[0].replace("#", Math.round(sev*48000).toLocaleString("en")), sx + 11*TS, 13*TS - 4, L.fixed ? COL.ok : heat(sev), 11, "center");
  },
  /* database: a table, transactions, replicas */
  db(sx, S, L, sev){ title(sx, S, L, sev); const t = L.t, m = S.mode, x0 = sx + 30, y0 = 4*TS + 18;
    if(m === "replica"){ box(x0, y0, 150, 70, "PRIMARY", COL.cyan, "name = 'Gabriel'"); box(x0 + 360, y0, 150, 70, "REPLICA", L.fixed ? COL.ok : heat(sev), L.fixed ? "not read after write" : "name = 'Gabe' (stale)");
      for(let k=0;k<6;k++){ const ph = ((t*.4 + k/6) % 1); rect(lerp(x0 + 150, x0 + 360, ph), y0 + 30, 8, 8, COL.amber) }
      txt(L.fixed ? "reads after a write → primary" : `replica lag ${(sev*2.4).toFixed(1)}s`, x0 + 255, y0 + 100, L.fixed ? COL.ok : heat(sev), 11, "center");
      box(x0 + 180, y0 + 130, 150, 50, "USER", COL.ink, L.fixed ? "sees new name" : "sees OLD name"); return }
    const rows = 7, cols = 5, cw = 64, rh = 22;
    for(let r=0;r<rows;r++) for(let c=0;c<cols;c++){ rect(x0 + c*cw, y0 + r*rh, cw - 4, rh - 4, r === 0 ? "#22305C" : COL.rack2) }
    txt(S.table || "users (50M rows)", x0 + cols*cw/2, y0 - 6, COL.muted, 10, "center");
    if(m === "scan"){ if(L.fixed){ rect(x0, y0 + 3*rh, cols*cw - 4, rh - 4, COL.ok); txt("index seek: 1 row", x0 + cols*cw + 90, y0 + 3*rh + 12, COL.ok, 11, "center") }
      else { const r = 1 + Math.floor(t*12) % (rows - 1); ctx.globalAlpha = .7; rect(x0, y0 + r*rh, cols*cw - 4, rh - 4, COL.amber); ctx.globalAlpha = 1; txt(`full scan · ${Math.round(800 + sev*4200)}ms`, x0 + cols*cw + 90, y0 + 3*rh + 12, heat(sev), 11, "center") } }
    if(m === "race" || m === "lock"){ const a = { x: x0 + cols*cw + 40, y: y0 }, b = { x: x0 + cols*cw + 40, y: y0 + 100 };
      box(a.x, a.y, 120, 46, "TX A", COL.cyan, m === "lock" ? "locks row 1" : "read 100"); box(b.x, b.y, 120, 46, "TX B", COL.violet, m === "lock" ? "locks row 2" : "read 100");
      ctx.strokeStyle = L.fixed ? COL.ok : COL.red; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y + 23); ctx.lineTo(x0 + cols*cw - 4, y0 + rh*1.5); ctx.moveTo(b.x, b.y + 23); ctx.lineTo(x0 + cols*cw - 4, y0 + rh*(m === "lock" ? 2.5 : 1.5)); ctx.stroke(); ctx.setLineDash([]);
      rect(x0, y0 + rh, cols*cw - 4, rh - 4, L.fixed ? "#1B3B2E" : "#3B1D2B"); if(m === "lock") rect(x0, y0 + 2*rh, cols*cw - 4, rh - 4, L.fixed ? "#1B3B2E" : "#3B1D2B");
      txt(m === "lock" ? (L.fixed ? "same lock order: no cycle" : "A waits for B, B waits for A") : (L.fixed ? "balance = balance - 30 → 40 ✓" : "both wrote 70 → €30 vanished"), a.x + 60, b.y + 76, L.fixed ? COL.ok : COL.red, 11, "center") }
    if(m === "migration"){ const lock = !L.fixed; rect(x0 - 6, y0 - 2, cols*cw + 8, rows*rh + 4, lock ? "#FF5A4E33" : "#3CCB8A22");
      txt(lock ? "ALTER TABLE: metadata lock held" : "ghost table + batched backfill", x0 + cols*cw/2, y0 + rows*rh + 18, lock ? COL.red : COL.ok, 11, "center");
      const q = lock ? Math.round(sev*14) : 0; for(let i=0;i<q;i++) rect(x0 + cols*cw + 30 + (i % 7)*18, y0 + Math.floor(i/7)*20, 14, 14, COL.amber);
      txt(lock ? `${Math.round(sev*3000)} writes waiting` : "writes flowing", x0 + cols*cw + 92, y0 + 60, lock ? COL.red : COL.ok, 11, "center") }
  },
  /* observability: charts, traces, series counts, error budget */
  chart(sx, S, L, sev){ title(sx, S, L, sev); const t = L.t, m = S.mode, x0 = sx + 30, y0 = 4*TS + 10, w = 600, h = 150;
    rect(x0, y0, w, h, "#0E1530"); for(let k=1;k<4;k++) rect(x0, y0 + k*h/4, w, 1, "#1B2648");
    if(m === "trace"){ const spans = S.spans || ["gateway","orders","payments","fraud","ledger","email"];
      spans.forEach((s, i) => { const sx2 = x0 + 20 + i*40, wd = i === 3 ? 360 : 120 - i*10, y = y0 + 14 + i*22, slow = i === 3;
        if(L.fixed){ rect(sx2, y, wd, 14, slow ? COL.red : COL.cyan); txt(s + (slow ? " · 2.8s ← here" : ""), sx2 + 6, y + 11, "#0B1020", 9) }
        else { rect(sx2, y, wd, 14, "#22305C"); txt(s + " · no trace id", sx2 + 6, y + 11, COL.muted, 9) } });
      txt(L.fixed ? "one trace id across every service" : "8 services, 8 log streams, no correlation", x0 + w/2, y0 + h + 18, L.fixed ? COL.ok : COL.red, 11, "center"); return }
    if(m === "card"){ const n = L.fixed ? 40 : Math.round(40 + sev*960); const cols = 40;
      for(let i=0;i<Math.min(n, 400);i++){ rect(x0 + 8 + (i % cols)*14.6, y0 + 8 + Math.floor(i/cols)*13, 10, 9, L.fixed ? COL.ok : i > 40 ? COL.red : COL.cyan) }
      txt(L.fixed ? "series: 40 (method × route × status)" : `active series: ${(n*1250).toLocaleString("en")} · memory ${Math.round(20 + sev*78)}%`, x0 + w/2, y0 + h + 18, L.fixed ? COL.ok : heat(sev), 11, "center"); return }
    if(m === "slo"){ const used = L.fixed ? .35 : .35 + sev*.65; rect(x0 + 20, y0 + 30, w - 40, 26, "#18223F"); rect(x0 + 20, y0 + 30, (w - 40)*used, 26, heat(used));
      txt(`error budget used: ${Math.round(used*100)}%`, x0 + w/2, y0 + 22, heat(used), 11, "center");
      const pages = L.fixed ? 1 : Math.round(3 + sev*20); for(let i=0;i<Math.min(pages, 24);i++) rect(x0 + 20 + i*24, y0 + 80, 18, 24, L.fixed ? COL.ok : COL.amber);
      txt(L.fixed ? "1 page: burn rate 14× for 5 min AND 1 h" : `${pages} pages tonight: CPU > 80%, disk > 70%…`, x0 + w/2, y0 + 128, L.fixed ? COL.ok : COL.amber, 11, "center"); return }
    // p99 vs average
    const avgY = y0 + h - 30; ctx.lineWidth = 2;
    ctx.strokeStyle = COL.ok; ctx.beginPath(); for(let i=0;i<=60;i++){ const x = x0 + i*w/60, y = avgY - Math.sin(i*.5 + t)*3; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y) } ctx.stroke();
    ctx.strokeStyle = L.fixed ? COL.red : "#3A4566"; ctx.beginPath(); for(let i=0;i<=60;i++){ const x = x0 + i*w/60, sp = (i + Math.floor(t*6)) % 9 === 0 ? (L.fixed ? 1 : .6) : 0, y = y0 + 40 + 40*Math.sin(i*.9) * .2 - sp*30 + (1 - sev)*10; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y) } ctx.stroke();
    txt("avg 80ms", x0 + w - 40, avgY - 10, COL.ok, 10, "center"); txt(L.fixed ? "p99 4.1s: alert fired" : "p99 (not on any dashboard)", x0 + w - 110, y0 + 30, L.fixed ? COL.red : COL.muted, 10, "center");
    txt(L.fixed ? "histogram buckets → p99 on the dashboard and the alert" : `angry users: ${Math.round(sev*39)}% of page loads hit a slow call`, x0 + w/2, y0 + h + 18, L.fixed ? COL.ok : heat(sev), 11, "center");
  },
  /* architecture: boxes, arrows, traffic; the fix adds a component */
  arch(sx, S, L, sev){ title(sx, S, L, sev); const t = L.t, x0 = sx + 10, y0 = 4*TS;
    const nodes = Object.assign({}, S.nodes, L.fixed && S.fix ? S.fix.nodes : {}); if(L.fixed && S.fix && S.fix.hide) S.fix.hide.forEach(id => delete nodes[id]);
    const edges = (L.fixed && S.fix && S.fix.edges ? S.fix.edges : S.edges) || [];
    const P = id => { const n = nodes[id]; return { x: x0 + n[1], y: y0 + n[2] } };
    ctx.lineWidth = 2;
    for(const [a, b, kind] of edges){ const A = P(a), B = P(b), ax = A.x + 50, ay = A.y + 20, bx = B.x + 50, by = B.y + 20;
      ctx.strokeStyle = kind === "dead" ? COL.red : "#2E3B6A"; ctx.setLineDash(kind === "dead" ? [4, 4] : []); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
      if(kind !== "dead"){ const n = kind === "hot" && !L.fixed ? 6 : 3; for(let k=0;k<n;k++){ const ph = (t*(kind === "hot" && !L.fixed ? 1.2 : .6) + k/n) % 1; rect(lerp(ax, bx, ph) - 3, lerp(ay, by, ph) - 3, 6, 6, kind === "hot" && !L.fixed ? heat(sev) : COL.cyan) } } }
    for(const id in nodes){ const n = nodes[id], p = P(id), isHot = id === S.hot && !L.fixed, isNew = L.fixed && S.fix && S.fix.nodes && S.fix.nodes[id] && !S.nodes[id];
      const c = isHot ? heat(sev) : isNew ? COL.ok : (n[3] || COL.cyan);
      rect(p.x, p.y, 100, 40, isHot && sev > .7 && Math.floor(t*6) % 2 ? "#3B1D2B" : "#0E1530"); rect(p.x, p.y, 100, 4, c); txt(n[0], p.x + 50, p.y + 26, c, 10, "center");
      if(isHot) { rect(p.x, p.y + 44, 100, 5, "#000a"); rect(p.x, p.y + 44, 100*sev, 5, c); txt(S.hotText ? S.hotText.replace("#", Math.round(sev*100)) : Math.round(sev*100) + "% load", p.x + 50, p.y + 62, c, 9, "center") }
      if(isNew) txt("added", p.x + 50, p.y - 6, COL.ok, 9, "center") }
    if(S.caption) txt(L.fixed ? S.caption[1] : S.caption[0], sx + 11*TS, 13*TS - 2, L.fixed ? COL.ok : heat(sev), 11, "center");
  }
};
kit.SCENES = SCENES;
})();
