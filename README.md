<p align="center">
  <img src="press/landing.svg" alt="Request Runner title screen: pixel-art logo, Pip the request jumping, and the Start game button" width="100%">
</p>

<h1 align="center">Request Runner</h1>

<p align="center"><b>Learn distributed systems by breaking them.</b><br>
A pixel-art platformer where every level is a production bug.</p>

<p align="center">
  <a href="https://request-runner-lake.vercel.app"><img alt="Play now" src="https://img.shields.io/badge/%E2%96%B6%20PLAY%20NOW-request--runner--lake.vercel.app-FF5A4E?style=for-the-badge"></a>
</p>

<p align="center">
  <img alt="HTML5 Canvas" src="https://img.shields.io/badge/HTML5-Canvas-FF5A4E?style=flat-square">
  <img alt="No dependencies" src="https://img.shields.io/badge/dependencies-0-3CCB8A?style=flat-square">
  <img alt="No build step" src="https://img.shields.io/badge/build-none-3CC7D1?style=flat-square">
  <img alt="Size" src="https://img.shields.io/badge/size-~220KB-B48CFF?style=flat-square">
  <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-F2B24B?style=flat-square">
</p>

---

You are **Pip**, a request fighting for a `200 OK`. Instead of reading about cache stampedes and stolen locks, you live through them: the bridge of cached keys vanishes in one second, 500 requests stampede into MySQL, worker B steals your lock. Then you fix it the way you would at work.

It was built for engineers preparing for senior backend interviews, and for anyone who wants to see why "just add a cache" is never the whole answer.

## How a level works

Every level follows the same four beats, which is also how you'd answer the question in an interview:

| Beat | What happens | Example (Mass Expiry) |
|---|---|---|
| **1. Predict** | Before the bug hits, you commit to what will happen. | *10,000 keys share `EX 3600`. What happens at minute 60?* |
| **2. Live it** | The bug plays out in the level. | The whole bridge of keys expires at once and you fall into the database. |
| **3. Fix it** | You apply the real fix as a game mechanic. | Pull the **TTL jitter** lever. Now only small gaps open. |
| **4. Say it** | You get the one sentence to use in the interview. | *"TTL plus random jitter spreads expiry, so the database never takes every miss at once."* |

## World 1: Redis

| # | Level | Concept | The bug you live through | The fix you apply |
|---|---|---|---|---|
| 1 | Mass Expiry | TTL and jitter | Same TTL, so every key expires in the same second | `EX 3600 + rand(0, 360)` |
| 2 | The Stampede | `SET NX` lock | A hot key expires and 500 requests query MySQL | One request takes the lock and rebuilds; hard mode adds a watchdog |
| 3 | Stolen Lock | Token release | Your lock expires mid-job and a plain `DEL` deletes worker B's lock | Lua compare-and-delete on your token, plus fencing |
| 4 | Double Click | Idempotency key | A double click withdraws €100 twice | `SET idem:<key> NX`; hard mode needs a DB `UNIQUE` after a failover |
| 5 | Rate Limit | Fixed vs sliding window | Bots fit 10 guesses into 1 second at the window boundary | Sliding window on a sorted set, atomic in Lua |
| 6 | Hot Key | One key, one node | Node 2 melts at 95% CPU while the others idle | In-process L1 cache, or split the key across slots |
| 7 | Redis Down | Circuit breaker | Every `GET` waits 2 s for a dead Redis | 100 ms timeouts, breaker opens, half-open probe |
| 8 | Interview Golem | Boss | 9 interview questions | Hit the right answer block; missed questions come back first next time |

## The world map

Beat a world's boss to unlock the next one. Each world adds a new ability.

<p align="center"><img src="press/worlds.svg" alt="World map with six worlds: Redis, RabbitMQ, Kafka, Databases, Observability and System Design" width="100%"></p>

| World | Topics | Levels |
|---|---|---|
| 1. Redis | TTL, locks, idempotency, rate limits, hot keys, breakers | ✅ 7 + boss |
| 2. RabbitMQ | Routing, acks, dead letters, prefetch, outbox | ✅ 5 + boss |
| 3. Kafka | Partitions, consumer groups, offsets, rebalancing, replay | ✅ 5 + boss |
| 4. Databases | Indexes, lost updates, deadlocks, migrations, replicas | ✅ 5 + boss |
| 5. Observability | p99, traces, cardinality, SLOs, health checks | ✅ 5 + boss |
| 6. System Design | Caching, queues, sharding, retries, multi-region | ✅ 5 + boss |

**38 levels in total.** In worlds 2–6 every level is an incident: you predict, the incident starts and a pressure meter rises, and you race to the **fix station** to pull one of three levers. Only one is the right fix. The wrong ones fail with what would really happen in production.

<details>
<summary><b>World 2: RabbitMQ</b></summary>

| # | Level | The bug | The right fix |
|---|---|---|---|
| 1 | Unroutable | A direct exchange silently drops keys with no binding | Topic binding `order.created.*` + mandatory publishing |
| 2 | Auto-Ack | A consumer crash loses every in-flight message | Manual ack after the work commits |
| 3 | Poison Message | `nack(requeue = true)` loops forever and blocks the queue | Reject to a dead-letter queue after 3 tries |
| 4 | Prefetch Hog | One consumer hoards 10,000 unacked messages | `basic.qos` prefetch = 10 |
| 5 | Dual Write | Crash between DB commit and publish | Transactional outbox + relay |
| 6 | Queue Kraken | Boss: 7 questions | |
</details>

<details>
<summary><b>World 3: Kafka</b></summary>

| # | Level | The bug | The right fix |
|---|---|---|---|
| 1 | Out of Order | Keyless events for one order spread across partitions | Produce with `key = orderId` |
| 2 | Idle Consumers | 6 consumers, 3 partitions: half do nothing | More partitions (parallelism = partitions) |
| 3 | Commit Too Soon | Auto-commit before processing skips messages on crash | Commit after processing, idempotent handler |
| 4 | Rebalance Storm | 500 records × 1 s exceeds `max.poll.interval.ms` | Smaller polls + cooperative rebalancing |
| 5 | Replay | A consumer bug wrote 2 days of bad data | Reset offsets to a timestamp and replay |
| 6 | Log Leviathan | Boss: 7 questions | |
</details>

<details>
<summary><b>World 4: Databases</b></summary>

| # | Level | The bug | The right fix |
|---|---|---|---|
| 1 | Full Scan | `WHERE email = ?` scans 50M rows | `CREATE INDEX` (read the EXPLAIN) |
| 2 | Lost Update | Two read-modify-writes, €30 vanishes | `SET balance = balance - 30` (atomic) |
| 3 | Deadlock | Two transfers lock rows in opposite order | Lock in id order + retry error 1213 |
| 4 | Big Migration | `ALTER TABLE` at peak blocks every write | gh-ost online change, expand/contract |
| 5 | Stale Read | Users read their own write from a lagging replica | Read-your-writes from the primary |
| 6 | Index Ogre | Boss: 7 questions | |
</details>

<details>
<summary><b>World 5: Observability</b></summary>

| # | Level | The bug | The right fix |
|---|---|---|---|
| 1 | The Average Lies | Average 80 ms, but 40% of pages hit a 4 s call | Histograms, alert on p99 |
| 2 | Lost in Microservices | 8 services, no way to follow one request | Propagate trace context (OpenTelemetry) |
| 3 | Cardinality Bomb | A `user_id` label creates 80M series | Bounded labels; IDs go in logs, traces, exemplars |
| 4 | Alert Fatigue | 20 cause-based pages a night, a real outage missed | Page on SLO burn rate |
| 5 | Probe Cascade | Liveness checks the DB, so a blip restarts every pod | Liveness = process, readiness = dependencies |
| 6 | Pager Wraith | Boss: 7 questions | |
</details>

<details>
<summary><b>World 6: System Design</b></summary>

| # | Level | The bug | The right fix |
|---|---|---|---|
| 1 | Launch Day | 200k reads/s hit the primary | CDN + Redis cache-aside |
| 2 | Flash Sale | 50k synchronous checkouts in a minute | Accept, enqueue, process async |
| 3 | One Big Table | Writes exceed one primary | Shard by `hash(user_id)` |
| 4 | Retry Storm | 3 layers × 3 retries = 27× load | Backoff + jitter, retry budget, breaker |
| 5 | Region Down | 3 AZs, one region, all dark | Second region, replicated data, tested failover |
| 6 | Architect Titan | Final boss: 8 questions | |
</details>

## Screenshots

| | |
|---|---|
| ![The TTL bridge over the database](press/shot-bridge.png) | ![The stampede queue outside MySQL](press/shot-stampede.png) |
| **Mass Expiry:** the bridge of cached keys over the database | **The Stampede:** requests queue while you hold the `SET NX` lock |
| ![Hot key melting node 2](press/shot-hotkey.png) | ![Interview Golem boss fight](press/shot-boss.png) |
| **Hot Key:** one node melts, the others idle | **Interview Golem:** jump into the right answer |

## What makes it stick

- **Predict first.** Committing to a wrong answer and then watching it fail is what makes the lesson memorable.
- **3 stars per level:** a correct prediction, no hearts lost, and every cache hit collected.
- **Hard mode** unlocks after a clear and adds the production twist, such as a lock TTL shorter than the job or Redis forgetting the idempotency key in a failover.
- **Journal cards** unlock per level, with the real commands and Lua you'd write.
- **Mastery** tracks each concept from stars, hard mode, boss accuracy and explanations, and points out your weakest one.
- **Spaced review:** questions you miss against the boss come back first.
- **Explain it:** write a 3–5 sentence interview answer and compare it with a strong reference answer. When the game is opened inside Claude, Claude also grades it out of 10.

## Controls and assists

| Action | Keyboard | Touch |
|---|---|---|
| Move | `←` `→` or `A` `D` | ◀ ▶ |
| Jump (hold for higher) | `Space` / `W` / `↑` | JUMP |
| Cache dash (once per jump) | `Shift` / `X` / `K` | DASH |
| Pause | `P` / `Esc` | |
| Answer a prediction | `1` `2` `3` | tap |

**Assists** (Settings): 3, 5 or 7 hearts · 70–100% game speed · music and sound toggles · reduced motion · rebindable keys. Assists still earn stars, because the point is the concepts, not precise jumping.

It works on phones in landscape and can be installed as a PWA ("Add to Home Screen") for offline play.

**Play it in the browser:** https://request-runner-lake.vercel.app (desktop or phone in landscape; installable as an app).

## Run it locally

No build step and no dependencies:

```bash
git clone https://github.com/Gabrielmtvp/request-runner.git
cd request-runner
python3 -m http.server 8000     # or: npx serve .
# open http://localhost:8000
```

Opening `index.html` directly also works, but the service worker (offline mode) only registers over `http(s)`.

## Deploy

- **Vercel:** import this repo, set Framework Preset to **Other**, and leave the build command and output directory empty. `vercel.json` makes sure `sw.js` is never cached, so updates reach players.
- **itch.io:** zip the files in the repo root (excluding `press/`, `README.md` and `vercel.json`), upload it as an **HTML** project and tick *"played in the browser"*. Set the viewport to 960×620 and tick *Mobile friendly* and *Fullscreen button*.
- **Any static host** works: GitHub Pages, Netlify, Cloudflare Pages or S3.

## How it's built

```
index.html            page shell, styles, touch pad, service-worker registration
engine.js             physics, rendering, audio, input, menus, progress (window.CR)
world1.js             World 1: 8 hand-built Redis levels, journal cards, Explain-it
kit.js                level kit: layout generator, incident levels, scenes, bosses
world2.js … world6.js RabbitMQ, Kafka, Databases, Observability, System Design
front.js              title screen, pixel logo, world map, settings
sw.js                 offline cache (stale-while-revalidate)
manifest.webmanifest  PWA manifest
press/                README art, cover and screenshots
```

- **Engine:** HTML5 Canvas 2D at 960×540, a fixed 1/120 s timestep, AABB tile collision, coyote time and jump buffering, plus squash-and-stretch and particles.
- **Audio:** a tiny WebAudio step sequencer for the chiptune tracks (title, level, boss) and synthesized sound effects. There are no audio files.
- **Levels are data.** Each level is an object with a tile `build()`, entities, and hooks (`setup`, `update`, `solid`, `onSwitch`, `onPick`, `drawWorld`, `hud`, `lesson`). The engine runs the rest.
- **Saves** live in `localStorage` under `cache-runner-v2`.

### Adding a world

Worlds 2–6 are pure content on top of `kit.js`. An incident level is one object:

```js
CR.kit.incident({
  id: "x1", num: 1, name: "Hot Partition", concept: "Partition skew",
  intro: "…", sceneSign: "…", alarm: "…",
  meterLabel: "Lag", meterFail: "What happened if you were too slow",
  predict: { q: "…", opts: ["…", "…", "…"], a: 1, why: "…" },
  scene: { type: "log", mode: "skew", title: "topic: clicks" },  // queue | log | db | chart | arch
  levers: [
    { label: "The right fix", right: true, msg: "…" },
    { label: "A tempting wrong fix", msg: "…", fail: "Why it fails in production" },
    { label: "Another wrong fix", msg: "…", fail: "…" }
  ],
  say: "The sentence to use in the interview."
})
```

Bosses use `CR.kit.boss({ id, num, name, label, color, dark, QS: [...] })`. Register the world with `CR.addWorld({ id, name, tagline, levels, journal, prompts })`, load the file in `index.html` and add it to `META` in `front.js`. Layouts are generated deterministically from the level id, so every level is the same on every play.

Every level is tested by a fixed-timestep bot that plays it start to finish: normal mode, hard mode, and pulling a wrong lever (which must fail).

## License

[MIT](LICENSE) © 2026 Gabriel Gomes Pacheco
