/* World 3: Kafka. The log never forgets. */
(() => {
"use strict";
const CR = window.CR, { COL } = CR, K = CR.kit;
const LEVELS = [
K.incident({ id:"k1", num:1, name:"Out of Order", concept:"Partition keys",
  intro:"Order events go to a Kafka topic with 3 partitions. The producer sends them with no key.",
  sceneSign:"Kafka only orders messages within a partition. These events are spread across all three.",
  alarm:"OrderPaid arrived before OrderCreated! The read model is corrupt", meterLabel:"Events out of order", meterFail:"The projections are garbage. Without a key, one order's events land on different partitions, so they're read out of order. Key by orderId.",
  predict:{ q:"OrderCreated, OrderPaid and OrderShipped for one order are produced with no key to a topic with 3 partitions. Will a consumer group see them in order?",
    opts:["Yes, Kafka keeps topic order","Not guaranteed: order is per partition, and these spread out","Only with one consumer"], a:1,
    why:"Kafka orders within a partition, not across a topic. With a key, hash(key) picks the partition, so every event for that order lands in one partition, in order."},
  scene:{ type:"log", mode:"order", title:"topic: orders (3 partitions)", status:["key = null (spread)","key = orderId"], consumers:3, base:120 },
  levers:[
    { label:"Produce with key = orderId", right:true, msg:"hash(orderId) % 3: all events for an order share one partition, in order" },
    { label:"Add more partitions", msg:"6 partitions: events are now spread even wider", fail:"More partitions without a key spreads one order's events even more. Ordering needs a key." },
    { label:"One consumer for the whole topic", msg:"One consumer, still reading 3 partitions in interleaved order", fail:"A single consumer still interleaves partitions. You'd lose scaling and still not get per-order ordering." }],
  say:"Kafka orders within a partition, so I key by the entity ID. Every event for an order lands in one partition, in order, and partitions still scale.",
  lesson:"Watch for hot keys: one huge customer on one partition is the Kafka version of World 1's hot key." }),

K.incident({ id:"k2", num:2, name:"Idle Consumers", concept:"Consumer groups",
  intro:"Lag is growing, so the team scales the consumer group from 3 to 6 instances.",
  sceneSign:"Each partition goes to exactly one consumer in a group. There are only 3 partitions.",
  alarm:"Lag keeps growing! 3 of your 6 consumers are doing nothing", meterLabel:"Consumer lag", meterFail:"Lag hit the retention limit and messages expired unread. In a group, each partition has one consumer, so consumers beyond the partition count sit idle.",
  predict:{ q:"A topic has 3 partitions. You scale its consumer group to 6 consumers. How many consume?",
    opts:["6","3: one per partition, the rest are idle","1, the group leader"], a:1,
    why:"A partition is assigned to one consumer per group. Max parallelism = partition count. Plan partitions for peak consumers, because adding them later remaps keys."},
  scene:{ type:"log", mode:"idle", title:"group: billing (6 consumers)", status:["3 partitions","6 partitions"], consumers:6, partitions:3, fixedPartitions:6, lagText:["lag: # messages","lag: 0, all 6 consumers busy"] },
  levers:[
    { label:"Increase partitions to 6", right:true, msg:"6 partitions, 6 consumers: everyone has work. (Key → partition mapping changes for new events)" },
    { label:"Add 6 more consumers", msg:"12 consumers, still only 3 working", fail:"Consumers beyond the partition count are idle. Parallelism is capped by partitions." },
    { label:"Give each instance its own group", msg:"Every instance now gets EVERY message", fail:"Separate groups each receive the full stream: every bill is processed 6 times." }],
  say:"Max consumer parallelism is the partition count. I size partitions for peak consumers up front, since adding them later changes which partition a key maps to.",
  hardNote:"lag grows faster" }),

K.incident({ id:"k3", num:3, name:"Commit Too Soon", concept:"Offset commits",
  intro:"The consumer uses enable.auto.commit = true and processes messages in a background thread.",
  sceneSign:"Auto-commit saves the offset on a timer, whether or not the work finished.",
  alarm:"A consumer crashed. Its replacement skipped the messages it was working on", meterLabel:"Messages skipped", meterFail:"Refunds were silently skipped. The offset was committed before the work finished, so the replacement started after them. Commit after processing.",
  predict:{ q:"Auto-commit stored offset 500. The consumer had fetched 450–499 but only processed up to 470 when it crashed. Where does the new consumer start?",
    opts:["At 471","At 500: 471–499 are skipped","At 450"], a:1,
    why:"The committed offset is the restart point. Committing before processing gives at-most-once. Commit after processing (at-least-once) and make the handler idempotent."},
  scene:{ type:"log", mode:"skip", title:"topic: refunds", status:["auto-commit before processing","commit after processing"], consumers:3, base:450 },
  levers:[
    { label:"Commit after processing + idempotent handler", right:true, msg:"enable.auto.commit=false, commitSync after the work. A crash now replays, never skips" },
    { label:"Auto-commit every 100 ms", msg:"Commits even sooner. Even more gets skipped", fail:"A shorter auto-commit interval commits ahead of the work more often. Still at-most-once." },
    { label:"auto.offset.reset = latest", msg:"The new consumer jumped to the end of the topic", fail:"latest skips everything not yet committed. That's the opposite of what you want for refunds." }],
  say:"I commit offsets after processing, which is at-least-once, and make handlers idempotent. Exactly-once needs transactions, or an idempotent sink.",
  hardNote:"the crash comes sooner" }),

K.incident({ id:"k4", num:4, name:"Rebalance Storm", concept:"Poll interval and rebalancing",
  intro:"Each poll returns 500 records. Each record calls a slow API: about 1 second.",
  sceneSign:"If poll() isn't called within max.poll.interval.ms (5 min), the consumer is kicked out of the group.",
  alarm:"Rebalance! And another! The group never stops rebalancing", meterLabel:"Rebalances", meterFail:"The group spent the night rebalancing and processed nothing. 500 records × 1 s is longer than max.poll.interval.ms, so each consumer gets kicked.",
  predict:{ q:"max.poll.records = 500, each record takes 1 s, max.poll.interval.ms = 300,000 (5 min). What happens?",
    opts:["It's slow but fine","The consumer misses the poll deadline, is kicked, and the group rebalances in a loop","Kafka speeds up the API"], a:1,
    why:"500 s of work between polls exceeds 300 s, so the coordinator evicts the consumer and its partitions move. The next one hits the same limit. Shrink the batch or move slow work off the poll loop."},
  scene:{ type:"log", mode:"rebalance", title:"group: enrich", status:["500 records × 1 s per poll","50 records per poll + cooperative rebalancing"], consumers:3 },
  levers:[
    { label:"max.poll.records = 50, cooperative rebalancing", right:true, msg:"50 s per poll, well inside 5 min. Cooperative-sticky rebalances stop the world less" },
    { label:"Add more consumers", msg:"More consumers → more members to kick → more rebalances", fail:"More consumers don't shorten the work per poll. Each still misses the deadline and triggers another rebalance." },
    { label:"Lower session.timeout.ms", msg:"Now even heartbeats time out sooner", fail:"Lower timeouts kick consumers sooner. The problem is the time between polls, not heartbeats." }],
  say:"Work per poll must fit inside max.poll.interval.ms. I lower max.poll.records or process asynchronously, and use cooperative-sticky assignment to make rebalances cheap.",
  lesson:"Also consider static membership (group.instance.id) so a restart doesn't trigger a rebalance." }),

K.incident({ id:"k5", num:5, name:"Replay", concept:"Retention and replay",
  intro:"A bug in the pricing consumer wrote wrong prices to the read model for 2 days. It's fixed now.",
  sceneSign:"Kafka kept every event: retention is 7 days. The log is the source of truth.",
  alarm:"The bug is fixed, but the read model is still full of wrong prices", meterLabel:"Wrong prices live", meterFail:"Customers kept seeing wrong prices. The events are still in Kafka: reset the group's offsets to before the bug and replay.",
  predict:{ q:"The topic has 7-day retention. A consumer bug wrote bad data for the last 2 days. What's the cleanest recovery?",
    opts:["Reset the group's offsets to 2 days ago and replay","Ask every producer to resend","Restore last week's DB backup"], a:0,
    why:"The log is replayable. Reset offsets to a timestamp (kafka-consumer-groups --reset-offsets --to-datetime) and reprocess. That's only safe if the handler is idempotent (upserts)."},
  scene:{ type:"log", mode:"replay", title:"topic: prices (retention 7d)", status:["consumer at latest, bad data stays","offsets reset to T-2d, replaying"], consumers:3, base:9000 },
  levers:[
    { label:"Reset offsets to T-2d, replay (idempotent upserts)", right:true, msg:"--reset-offsets --to-datetime … --execute. Replaying 2 days with upserts" },
    { label:"Delete and recreate the topic", msg:"Topic deleted. Seven days of history gone", fail:"Deleting the topic destroys the very events you needed to replay." },
    { label:"Consume from latest", msg:"Only new events are fixed. Two days of bad prices stay", fail:"Starting from latest never reprocesses the 2 bad days." }],
  say:"Kafka is a replayable log. After fixing a consumer bug I reset its group offsets to a timestamp and reprocess, which is why handlers must be idempotent.",
  hardNote:"wrong prices spread faster" }),

K.boss({ id:"k6", num:6, name:"Log Leviathan", label:"KAFKA", short:"Leviathan", color:"#8D90FF", dark:"#3E3F8A",
  say:"Key by entity for ordering; partitions cap consumer parallelism; commit after processing with idempotent handlers; keep work per poll small; replay by resetting offsets.",
  QS:[
    {id:"kq1", tag:"k1", q:"Kafka guarantees ordering…", o:["Across the whole topic","Within a partition","Never"], a:1, why:"Key by entity so related events share one partition."},
    {id:"kq2", tag:"k2", q:"3 partitions, 6 consumers in one group. Active consumers:", o:["6","3","1"], a:1, why:"One consumer per partition per group. The rest idle."},
    {id:"kq3", tag:"k3", q:"Committing the offset before processing gives…", o:["At-least-once","At-most-once","Exactly-once"], a:1, why:"A crash after commit skips the unprocessed messages."},
    {id:"kq4", tag:"k3", q:"At-least-once consumers must be…", o:["Idempotent","Single-threaded","Auto-committing"], a:0, why:"Replays after a crash produce duplicates."},
    {id:"kq5", tag:"k4", q:"A group rebalances in a loop. The usual cause:", o:["Work per poll exceeds max.poll.interval.ms","Too few partitions","Compression"], a:0, why:"Lower max.poll.records or process asynchronously."},
    {id:"kq6", tag:"k5", q:"Fix bad data from a consumer bug 2 days ago by…", o:["Resetting offsets to a timestamp and replaying","Recreating the topic","Consuming from latest"], a:0, why:"The log is replayable within retention."},
    {id:"kq7", tag:"k1", q:"Adding partitions to a keyed topic…", o:["Changes which partition keys map to","Changes nothing","Deletes data"], a:0, why:"hash(key) % N changes, so per-key ordering breaks across the change."}
  ]})
];

const JOURNAL = {
  k1:{ title:"Partition keys", body:"Ordering is per partition. A key routes every event for one entity to the same partition. No key means round-robin or sticky spreading.", code:"producer.send({ topic: 'orders',\n  messages: [{ key: orderId, value }] })\n# partition = murmur2(key) % numPartitions", say:"I key by the entity ID so its events stay in one partition, in order." },
  k2:{ title:"Consumer groups", body:"Within a group, each partition goes to exactly one consumer. Parallelism is capped by partitions. Different groups each get the full stream.", code:"partitions: 6   consumers: ≤ 6 useful\n# new group.id = a full independent copy of the stream", say:"Max parallelism equals the partition count, so I size partitions for peak load up front." },
  k3:{ title:"Offset commits", body:"The committed offset is where a restarted consumer resumes. Commit after processing for at-least-once, and make handlers idempotent.", code:"enable.auto.commit = false\nfor (rec of poll()) handle(rec)  // idempotent\nconsumer.commitSync()", say:"Commit after processing, idempotent handlers. Exactly-once needs Kafka transactions or an idempotent sink." },
  k4:{ title:"Rebalances", body:"A consumer that doesn't poll within max.poll.interval.ms is evicted, and its partitions are reassigned. Keep work per poll small, or hand slow work to a worker pool.", code:"max.poll.records = 50\nmax.poll.interval.ms = 300000\npartition.assignment.strategy =\n  CooperativeStickyAssignor\ngroup.instance.id = pod-name   # static membership", say:"Work per poll fits inside the poll interval, and cooperative-sticky assignment keeps rebalances cheap." },
  k5:{ title:"Replay", body:"Events stay for the retention period, so a fixed consumer can reprocess history. Reset the group to a timestamp; handlers must be idempotent upserts.", code:"kafka-consumer-groups --group pricing \\\n  --topic prices --reset-offsets \\\n  --to-datetime 2026-10-16T00:00:00.000 --execute", say:"Kafka is a replayable log: fix the consumer, reset offsets to a timestamp, reprocess idempotently." },
  k6:{ title:"World 3 in one breath", body:"The Kafka consumer checklist.", code:"key by entity → per-entity ordering\npartitions ≥ peak consumers\ncommit after processing, idempotent handlers\nsmall polls, cooperative rebalancing\nretention long enough to replay", say:"Key for ordering, partitions for parallelism, commits after work, small polls, and replay when bugs happen." }
};

const PROMPTS = [
  { tag:"k1", q:"How does Kafka guarantee ordering, and how would you make sure all events for an order are processed in order?", ref:"Ordering is only within a partition. Produce with key = orderId so hash(key) puts all of an order's events on one partition; a consumer group processes each partition sequentially. Trade-offs: hot keys can overload one partition; adding partitions changes key mapping; idempotent producer (enable.idempotence) avoids reordering on retries." },
  { tag:"k2", q:"Your Kafka consumer lag keeps growing. You add consumers but nothing improves. Why?", ref:"In a consumer group each partition is consumed by exactly one consumer, so parallelism is capped by the number of partitions; extra consumers sit idle. Increase partitions (planning ahead since it remaps keys), speed up processing, or batch; separate groups would duplicate processing rather than share it." },
  { tag:"k3", q:"Explain at-most-once, at-least-once and exactly-once in Kafka consumers. Which do you use?", ref:"Commit before processing = at-most-once (crash skips messages). Commit after processing = at-least-once (crash replays, duplicates), the common choice with idempotent handlers/dedupe keys. Exactly-once: Kafka transactions for read-process-write within Kafka (isolation.level=read_committed), or idempotent/transactional writes to the sink storing offsets with the data." },
  { tag:"k4", q:"Your consumer group keeps rebalancing and makes no progress. How do you diagnose and fix it?", ref:"Likely processing time per poll exceeds max.poll.interval.ms (e.g. 500 records × 1s), so consumers are evicted repeatedly; or session timeouts from GC pauses. Fix: lower max.poll.records, process asynchronously with pause/resume, raise the interval carefully; use cooperative-sticky assignor and static membership to make rebalances incremental and avoid them on restarts." },
  { tag:"k5", q:"A consumer bug wrote bad data for two days. How do you recover using Kafka?", ref:"If retention covers the window, fix the consumer, stop the group, reset its offsets to a timestamp before the bug (kafka-consumer-groups --reset-offsets --to-datetime), and reprocess. Requires idempotent writes (upserts) or rebuilding the read model; consider a separate group to rebuild in parallel and switch over. Compacted topics keep latest state per key." }
];

CR.addWorld({ id:"w3", name:"World 3 · Kafka", tagline:"The log never forgets.", levels:LEVELS, journal:JOURNAL, prompts:PROMPTS });
})();
