<p align="center">
  <img src="press/landing.svg" alt="Request Runner title screen: pixel-art logo, Pip the request jumping, and the Start game button" width="100%">
</p>

<h1 align="center">Request Runner</h1>

<p align="center"><b>Learn distributed systems by breaking them.</b><br>
A pixel-art platformer where every level is a production bug.</p>

<p align="center">
  <img alt="HTML5 Canvas" src="https://img.shields.io/badge/HTML5-Canvas-FF5A4E?style=flat-square">
  <img alt="No dependencies" src="https://img.shields.io/badge/dependencies-0-3CCB8A?style=flat-square">
  <img alt="No build step" src="https://img.shields.io/badge/build-none-3CC7D1?style=flat-square">
  <img alt="Size" src="https://img.shields.io/badge/size-~125KB-B48CFF?style=flat-square">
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

<p align="center"><img src="press/worlds.svg" alt="World map with six worlds: Redis open, RabbitMQ, Kafka, Databases, Observability and System Design locked" width="100%"></p>

| World | Topics | Status |
|---|---|---|
| 1. Redis | TTL, locks, idempotency, rate limits, hot keys, breakers | ✅ Playable, 8 levels |
| 2. RabbitMQ | Routing, acks, dead letters, prefetch, outbox | 🚧 Planned |
| 3. Kafka | Partitions, consumer groups, offsets, replay | 🚧 Planned |
| 4. Databases | Indexes, locks, deadlocks, migrations, replicas | 🚧 Planned |
| 5. Observability | p99, traces, cardinality, SLOs | 🚧 Planned |
| 6. System Design | Everything at once, at 100M users | 🚧 Planned |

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
world1.js             World 1: 8 levels, journal cards, Explain-it prompts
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

```js
CR.addWorld({
  id: "w2",
  name: "World 2 · RabbitMQ",
  levels: [ /* level objects, last one with boss: true */ ],
  journal: { /* levelId: { title, body, code, say } */ }
});
```

Load the file after `world1.js` in `index.html` and add the world's entry to `META` in `front.js`. It unlocks once the World 1 boss is beaten.

## License

[MIT](LICENSE) © 2026 Gabriel Gomes Pacheco
