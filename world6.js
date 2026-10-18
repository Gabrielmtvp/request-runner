/* World 6: System Design. Build it, then survive the traffic. */
(() => {
"use strict";
const CR = window.CR, { COL } = CR, K = CR.kit;
const LEVELS = [
K.incident({ id:"s1", num:1, name:"Launch Day", concept:"Caching and CDN",
  intro:"The product page goes viral: 100M users, 200,000 reads per second.",
  sceneSign:"Every page view queries the database. Reads outnumber writes 1000 to 1.",
  alarm:"200k reads per second are hitting the primary database!", meterLabel:"DB load", meterFail:"The launch page went down. Read-heavy traffic must be served from a CDN and cache, not the database.",
  predict:{ q:"A read-heavy page (1000 reads per write) sees 200k RPS. Where should most reads be served from?",
    opts:["The primary database","CDN and cache, with the DB only on misses","More app servers"], a:1,
    why:"Cache what's read often and changes rarely: CDN for static and public pages, Redis cache-aside for data, with TTLs plus jitter. The DB sees only the misses."},
  scene:{ type:"arch", title:"product page at 100M users", status:["every read → DB","CDN → app → Redis → DB on miss"], hot:"db",
    nodes:{ users:["users",0,60], lb:["load balancer",150,60], app:["app ×20",300,60], db:["MySQL",470,60] },
    edges:[["users","lb","hot"],["lb","app","hot"],["app","db","hot"]],
    fix:{ nodes:{ cdn:["CDN",150,0,COL.ok], cache:["Redis",470,0,COL.ok] }, edges:[["users","cdn"],["cdn","lb"],["lb","app"],["app","cache"],["cache","db"]] },
    caption:["200,000 RPS on one primary","CDN hit 92% · cache hit 97% · DB sees 600 RPS"] },
  levers:[
    { label:"CDN + Redis cache-aside", right:true, msg:"CDN absorbs 92%, Redis 97% of the rest. The DB sees about 600 RPS" },
    { label:"Scale the DB vertically", msg:"The biggest instance there is. Still 200k RPS", fail:"There's a ceiling on one machine, and it's far below 200k RPS. Serve reads before they reach the DB." },
    { label:"Add 50 more app servers", msg:"More app servers send even more queries", fail:"App servers are stateless and fine; adding them just multiplies DB connections and queries." }],
  say:"For read-heavy traffic I put a CDN in front, cache-aside in Redis with jittered TTLs, and read replicas behind that. The primary only takes writes and misses.",
  hardNote:"traffic ramps faster" }),

K.incident({ id:"s2", num:2, name:"Flash Sale", concept:"Queues and backpressure",
  intro:"Midnight flash sale: 50,000 orders in one minute.",
  sceneSign:"Each order does payment, inventory and email synchronously, inside the request.",
  alarm:"The checkout API is timing out under the write spike!", meterLabel:"Checkout timeouts", meterFail:"The sale crashed checkout. Spiky writes need to be accepted fast and processed asynchronously from a queue, with backpressure.",
  predict:{ q:"50k orders arrive in a minute. Each takes 2 s of synchronous work. What keeps checkout up?",
    opts:["Accept the order, enqueue it, process asynchronously with backpressure","Make the timeout longer","Retry failed checkouts"], a:0,
    why:"A queue absorbs the spike: the API validates, writes an order (pending) and enqueues; workers drain at a safe rate; the user gets 202 Accepted and a status page. Admission control sheds what can't be handled."},
  scene:{ type:"arch", title:"checkout at midnight", status:["synchronous: payment + stock + email","accept → queue → workers"], hot:"api",
    nodes:{ users:["buyers",0,60], api:["checkout API",160,60], pay:["payments",360,0], inv:["inventory",360,60], mail:["email",360,120] },
    edges:[["users","api","hot"],["api","pay"],["api","inv"],["api","mail"]],
    fix:{ nodes:{ q:["queue",290,60,COL.ok], wk:["workers",430,60,COL.ok], pay:["payments",570,0], inv:["inventory",570,60], mail:["email",570,120] }, edges:[["users","api"],["api","q"],["q","wk"],["wk","pay"],["wk","inv"],["wk","mail"]] },
    caption:["2 s per request × 50k = every thread stuck","202 Accepted in 40 ms · workers drain the queue"] },
  levers:[
    { label:"Accept, enqueue, process async", right:true, msg:"202 Accepted in 40 ms. Workers drain the queue at the rate payments can handle" },
    { label:"Raise the timeout to 60 s", msg:"Threads now hang for 60 s each", fail:"Longer timeouts hold threads longer, so the API runs out of them sooner." },
    { label:"Clients retry until it works", msg:"Retries triple the traffic", fail:"Retries during overload multiply the load. You need to absorb the spike, not repeat it." }],
  say:"For spiky writes I accept fast and process asynchronously: validate, persist as pending, enqueue, return 202, and let workers drain with backpressure and idempotency keys.",
  lesson:"Pair the queue with idempotency keys from World 1, because workers retry." }),

K.incident({ id:"s3", num:3, name:"One Big Table", concept:"Sharding",
  intro:"Writes are 40,000 per second and growing. The single primary is at its limit.",
  sceneSign:"Read replicas help reads. Every write still goes to one primary.",
  alarm:"The primary's disk and CPU are maxed on writes!", meterLabel:"Primary load", meterFail:"The primary hit its write ceiling. Replicas don't scale writes. Shard by a key that spreads load evenly.",
  predict:{ q:"Writes exceed what one primary can take. Which helps?",
    opts:["Add read replicas","Shard by user_id so writes spread across primaries","Shard by created_at"], a:1,
    why:"Sharding splits the data across primaries. The key must spread load evenly and keep related rows together: user_id does. created_at would put every new write on the newest shard."},
  scene:{ type:"arch", title:"orders: 40k writes / s", status:["1 primary + replicas","4 shards by hash(user_id)"], hot:"pri", hotText:"# % write capacity",
    nodes:{ app:["app",0,60], pri:["primary",200,60], r1:["replica",420,0], r2:["replica",420,120] },
    edges:[["app","pri","hot"],["pri","r1"],["pri","r2"]],
    fix:{ nodes:{ router:["shard router",160,60,COL.ok], s1:["shard 1",360,0,COL.ok], s2:["shard 2",360,48,COL.ok], s3:["shard 3",360,96,COL.ok], s4:["shard 4",360,144,COL.ok] },
      edges:[["app","router"],["router","s1"],["router","s2"],["router","s3"],["router","s4"]], hide:["pri","r1","r2"] },
    caption:["every write → one primary","hash(user_id) % 4 → 10k writes / s each"] },
  levers:[
    { label:"Shard by hash(user_id)", right:true, msg:"4 shards, 10k writes per second each. A user's data lives on one shard" },
    { label:"Add read replicas", msg:"Reads are fine. Writes still hit one primary", fail:"Replicas copy every write, so they scale reads, never writes." },
    { label:"Shard by created_at month", msg:"All new writes land on this month's shard", fail:"Time-based shard keys create a hot shard: every new write goes to the latest one." }],
  say:"When one primary can't take the writes I shard by a high-cardinality key that matches access patterns, like user_id with consistent hashing, and accept that cross-shard queries and transactions get hard.",
  hardNote:"writes grow faster" }),

K.incident({ id:"s4", num:4, name:"Retry Storm", concept:"Backoff and circuit breaking",
  intro:"The pricing service slowed down. Every caller retries 3 times immediately on timeout.",
  sceneSign:"Each layer retries. Three layers × 3 retries = 27 requests for one click.",
  alarm:"Pricing is drowning in retries. It can't recover", meterLabel:"Pricing load", meterFail:"The retry storm kept pricing down for an hour. Immediate retries at every layer multiply load. Back off with jitter, cap retries, and break the circuit.",
  predict:{ q:"3 layers each retry 3 times immediately when pricing is slow. How much traffic can one click create for pricing?",
    opts:["3 requests","Up to 27 (3 × 3 × 3)","1 request"], a:1,
    why:"Retries multiply per layer. Retry only at one layer, with exponential backoff plus jitter, a retry budget (e.g. 10% of traffic), and a circuit breaker so a struggling service gets room to recover."},
  scene:{ type:"arch", title:"one click → pricing", status:["3 layers × 3 instant retries","backoff + jitter, retry budget, breaker"], hot:"price", hotText:"# % overload",
    nodes:{ web:["web",0,60], bff:["BFF",150,60], cat:["catalog",300,60], price:["pricing",460,60] },
    edges:[["web","bff","hot"],["bff","cat","hot"],["cat","price","hot"]],
    fix:{ nodes:{ cb:["breaker",380,0,COL.ok] }, edges:[["web","bff"],["bff","cat"],["cat","cb"],["cb","price"]] },
    caption:["27× amplification","retries only at the edge, with backoff and a budget"] },
  levers:[
    { label:"Backoff + jitter, retry budget, breaker", right:true, msg:"Retries spaced out with jitter, capped at 10%, and the breaker opens. Pricing recovers" },
    { label:"Retry 10 times", msg:"Up to 1,000 requests per click", fail:"More retries multiply the storm: 10 × 10 × 10." },
    { label:"Retry faster (no delay)", msg:"Synchronized retry waves", fail:"Immediate retries arrive in waves exactly when the service is weakest." }],
  say:"Retries amplify overload. I retry at one layer only, with exponential backoff and jitter, a retry budget, idempotent requests and a circuit breaker, plus deadlines propagated down the call chain.",
  hardNote:"the storm builds faster" }),

K.incident({ id:"s5", num:5, name:"Region Down", concept:"Multi-region failover",
  intro:"Everything runs in one cloud region, across three availability zones.",
  sceneSign:"The whole region just went dark: networking failed for every zone at once.",
  alarm:"eu-west-1 is down! Every zone, every service", meterLabel:"Downtime", meterFail:"The site was down for 6 hours with the region. Multiple AZs protect against a zone failure, not a region. You need a second region with replicated data and tested failover.",
  predict:{ q:"You run in 3 AZs of one region. The entire region fails. What happens?",
    opts:["Traffic moves to another AZ","Everything is down: all AZs share the region","Backups take over automatically"], a:1,
    why:"AZs protect against a data-centre failure. A regional outage takes them all. Run a second region (active-passive or active-active) with async replication, DNS or global LB failover, and test it with game days. Know your RPO and RTO."},
  scene:{ type:"arch", title:"eu-west-1 (3 AZs)", status:["single region","active-passive: eu-west-1 → eu-central-1"], hot:"reg", hotText:"region outage",
    nodes:{ dns:["DNS",0,90], reg:["eu-west-1",180,45], a1:["AZ a",380,0], a2:["AZ b",380,45], a3:["AZ c",380,90] },
    edges:[["dns","reg","hot"],["reg","a1","dead"],["reg","a2","dead"],["reg","a3","dead"]],
    fix:{ nodes:{ reg2:["eu-central-1",180,160,COL.ok], db2:["replica DB",380,160,COL.ok] }, edges:[["dns","reg","dead"],["dns","reg2"],["reg2","db2"],["reg","reg2","dead"]] },
    caption:["no region to fail over to","DNS failover in 2 min · RPO ≈ 5 s of async lag"] },
  levers:[
    { label:"Second region, replicated data, tested failover", right:true, msg:"Health checks fail → DNS shifts to eu-central-1. Async replica promoted. RTO 2 min, RPO ~5 s" },
    { label:"Add a 4th AZ in the same region", msg:"Four dark zones instead of three", fail:"Another AZ in the same region fails with the region. Region outages need a second region." },
    { label:"Restore from backups in the same region", msg:"The backups are in the region that's down", fail:"Backups stored in the failed region are unreachable too. And restoring takes hours." }],
  say:"AZs cover a data-centre failure; regions cover regional outages. I pick active-passive or active-active from the RPO and RTO, replicate data across regions, automate DNS failover, and run game days.",
  hardNote:"every minute counts more" }),

K.boss({ id:"s6", num:6, name:"Architect Titan", label:"100M USERS", short:"Titan", color:"#3CCB8A", dark:"#1B5E40", hp:7, waveSpeed:340,
  say:"Cache and CDN for reads; queues and backpressure for spikes; shard writes by a good key; backoff, budgets and breakers; multi-region for regional failure.",
  QS:[
    {id:"sq1", tag:"s1", q:"200k RPS of mostly reads. First move?", o:["CDN + cache-aside","Bigger primary","More app servers"], a:0, why:"Serve reads before they reach the database."},
    {id:"sq2", tag:"s2", q:"A write spike of 50k orders per minute. The API should…", o:["Accept, enqueue, return 202","Wait synchronously","Raise timeouts"], a:0, why:"Queues absorb spikes; workers drain with backpressure."},
    {id:"sq3", tag:"s3", q:"Writes exceed one primary. You…", o:["Shard by a high-cardinality key","Add read replicas","Shard by date"], a:0, why:"Replicas don't scale writes; dates create a hot shard."},
    {id:"sq4", tag:"s4", q:"3 layers × 3 immediate retries can amplify load by…", o:["27×","3×","9×"], a:0, why:"Retry at one layer, with backoff, jitter and a budget."},
    {id:"sq5", tag:"s5", q:"Three AZs protect you from…", o:["A data-centre failure","A region failure","Bad deploys"], a:0, why:"Regional outages need a second region."},
    {id:"sq6", tag:"s5", q:"RPO is…", o:["How much data you can lose","How long recovery takes","Requests per operation"], a:0, why:"RPO = data loss window; RTO = time to recover."},
    {id:"sq7", tag:"s4", q:"Retries are only safe when requests are…", o:["Idempotent","Cached","Synchronous"], a:0, why:"Otherwise a retry repeats a side effect, like a payment."},
    {id:"sq8", tag:"s1", q:"Cache-aside on write should…", o:["Update the DB, then delete the cache key","Update the cache first","Never touch the cache"], a:0, why:"Delete on write avoids racing stale values; TTL + jitter backs it up."}
  ]})
];

const JOURNAL = {
  s1:{ title:"Read scaling", body:"Read-heavy systems serve from the edge inward: CDN, then an in-process or Redis cache, then replicas. The primary handles writes and cache misses.", code:"CDN (static + public pages, s-maxage)\n → app → Redis cache-aside (TTL + jitter)\n → read replicas → primary (writes, misses)", say:"CDN and cache-aside take the reads; the primary only sees writes and misses." },
  s2:{ title:"Absorbing spikes", body:"Accept fast and work later: validate, persist as pending, enqueue, return 202. Workers drain at a safe rate; shed load you can't take.", code:"POST /orders → 202 Accepted { id, status: 'pending' }\nqueue → workers (concurrency N, rate limited)\nidempotency key per order", say:"Queues and backpressure turn a spike into a steady drain." },
  s3:{ title:"Sharding", body:"Split data across primaries by a key with even distribution that matches your queries. Consistent hashing eases resharding. Cross-shard joins and transactions get hard.", code:"shard = hash(user_id) % N    # or consistent hashing\n# avoid: created_at (hot shard), country (skew)", say:"Shard by a high-cardinality key that fits access patterns, and accept cross-shard cost." },
  s4:{ title:"Retry safety", body:"Retries multiply under overload. Retry at one layer, back off exponentially with jitter, cap retries with a budget, propagate deadlines, and break the circuit.", code:"delay = random(0, min(cap, base * 2^attempt))\nretry budget: ≤ 10% of requests\ndeadline: pass remaining time downstream", say:"One retry layer, backoff with jitter, budgets, idempotency and breakers." },
  s5:{ title:"Multi-region", body:"AZs cover data-centre failures; regions cover regional ones. Choose active-passive or active-active from RPO/RTO, replicate data, automate failover, and practise it.", code:"RPO: how much data you can lose (≈ replication lag)\nRTO: how long until you're back\nRoute 53 / global LB health-check failover\ngame day every quarter", say:"Pick the topology from RPO and RTO, replicate across regions, and test failover." },
  s6:{ title:"World 6 in one breath", body:"The system design checklist for 100M users.", code:"reads: CDN + cache + replicas\nwrites: queues, idempotency, sharding\nfailure: timeouts, backoff + jitter, breakers\nregions: replicate, fail over, rehearse\nalways: SLOs, p99, traces", say:"Cache reads, queue spikes, shard writes, contain failures, and plan for the region to go away." }
};

const PROMPTS = [
  { tag:"s1", q:"Design the read path for a product page that gets 200k requests per second at peak.", ref:"Serve reads before the DB: CDN for static assets and cacheable HTML (s-maxage, stale-while-revalidate), cache-aside in Redis with TTL + jitter and stampede protection, read replicas for misses; the primary takes writes. Discuss invalidation (delete on write), hot keys (L1 cache), and hit-rate math (e.g. 92% CDN, 97% cache → DB ~600 RPS)." },
  { tag:"s2", q:"A flash sale creates a huge write spike on checkout. How do you keep it up?", ref:"Decouple: the API validates, persists the order as pending and enqueues, returning 202; workers process payment/inventory asynchronously at a controlled rate; idempotency keys guard retries; inventory reservation with atomic decrements; admission control or a waiting room sheds excess; status via polling or push. Avoid long synchronous calls and client retry storms." },
  { tag:"s3", q:"Your single database primary can no longer handle the write volume. What are your options?", ref:"Optimize first (batching, indexes, async writes). Read replicas don't help writes. Shard horizontally by a high-cardinality key matching access patterns (user_id/tenant_id) via hash or consistent hashing; avoid time or skewed keys (hot shards). Costs: cross-shard queries/transactions, resharding, global uniqueness (IDs like Snowflake). Alternatives: functional partitioning or a distributed SQL database." },
  { tag:"s4", q:"A downstream service slows down and then gets overwhelmed and never recovers. What happened and how do you design against it?", ref:"Retry storm: every layer retries immediately, amplifying load (3 layers × 3 retries = 27x) when the service is weakest. Retry at a single layer, exponential backoff with full jitter, retry budgets (~10%), only idempotent requests, deadlines/timeouts propagated, circuit breakers and load shedding so the service can recover." },
  { tag:"s5", q:"How would you make a service survive the loss of an entire cloud region?", ref:"Multi-AZ only covers zone failure. Deploy to a second region: active-passive (async replication, promote replica, DNS/global LB failover; RPO = replication lag, RTO = failover time) or active-active (both serve, conflict handling, data partitioned by region). Keep backups and dependencies cross-region, automate failover with health checks, and rehearse with game days." }
];

CR.addWorld({ id:"w6", name:"World 6 · System Design", tagline:"Build it, then survive the traffic.", levels:LEVELS, journal:JOURNAL, prompts:PROMPTS });
})();
