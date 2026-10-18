/* World 2: RabbitMQ. Messages that must not get lost. */
(() => {
"use strict";
const CR = window.CR, { COL } = CR, K = CR.kit;
const LEVELS = [
K.incident({ id:"q1", num:1, name:"Unroutable", concept:"Exchanges and bindings",
  intro:"Orders go to RabbitMQ. A direct exchange routes by exact routing key.",
  sceneSign:"The publisher sends key order.created.eu. The queue is bound to order.created.",
  alarm:"Orders are vanishing! No consumer ever sees them", meterLabel:"Orders lost", meterFail:"You lost the morning's orders. A direct exchange drops messages whose key matches no binding, silently. Bind with a topic pattern and publish with mandatory.",
  predict:{ q:"A direct exchange gets a message with key order.created.eu. The only queue is bound with key order.created. What happens?",
    opts:["It goes to the queue anyway","It's dropped silently: no binding matches","The publisher gets an error"], a:1,
    why:"Direct means exact match. With no match and no mandatory flag or alternate exchange, RabbitMQ just drops it. Nobody finds out."},
  scene:{ type:"queue", mode:"lost", title:"exchange: orders (direct)", status:["binding: order.created","binding: order.created.*  (topic)"], exType:"direct", lostText:"unroutable → dropped", queue:"orders.process" },
  levers:[
    { label:"Topic exchange, bind order.created.*", right:true, msg:"Topic binding order.created.* matches. Publish with mandatory=true so unroutable ones come back" },
    { label:"Add more consumers", msg:"5 more consumers… all idle. The messages never reach the queue", fail:"More consumers can't help: the messages were dropped at the exchange before any queue saw them." },
    { label:"Restart the broker", msg:"Broker restarted. Still dropping every order.created.eu", fail:"A restart changes nothing: routing is configuration. The key still matches no binding." }],
  say:"Direct exchanges match keys exactly and drop the rest silently. I use topic bindings with wildcards, mandatory publishing or an alternate exchange, so nothing vanishes.",
  hardNote:"orders vanish faster" }),

K.incident({ id:"q2", num:2, name:"Auto-Ack", concept:"Acknowledgements",
  intro:"Payment consumers read messages with autoAck = true.",
  sceneSign:"autoAck removes a message the moment it's delivered, before any work is done.",
  alarm:"The consumer crashed mid-batch! Its messages are gone", meterLabel:"Payments lost", meterFail:"Payments lost for good. With autoAck the broker forgets a message on delivery, so a crash loses it. Ack manually after the work is done.",
  predict:{ q:"A consumer with autoAck = true has 10 messages in flight and crashes after processing 4. What happens to the other 6?",
    opts:["They're redelivered to another consumer","They're lost: the broker already removed them","They stay in the queue"], a:1,
    why:"autoAck means delivered = done. The broker deleted all 10 on delivery. With manual acks, the 6 unacked messages go back to the queue when the channel closes."},
  scene:{ type:"queue", mode:"lost", title:"queue: payments", status:["autoAck = true","manual ack after commit"], exType:"direct", lostText:"crash → in-flight messages lost", queue:"payments" },
  levers:[
    { label:"Manual ack after processing", right:true, msg:"basic.ack after the DB commit. A crash now means redelivery, not loss" },
    { label:"Keep autoAck, retry in code", msg:"Retries can't bring back a message the broker already deleted", fail:"Retry logic in the consumer doesn't help: after a crash there's nothing left to retry. The broker deleted it on delivery." },
    { label:"Bigger prefetch", msg:"Prefetch 500: now a crash loses 500 at once", fail:"A bigger prefetch with autoAck just loses more messages per crash." }],
  say:"Ack after the work commits, never on delivery. Unacked messages are redelivered, so handlers must be idempotent: at-least-once delivery.",
  lesson:"Manual acks give you at-least-once delivery, so duplicates are possible: make the handler idempotent." }),

K.incident({ id:"q3", num:3, name:"Poison Message", concept:"Dead-letter queues",
  intro:"One malformed message makes the consumer throw, every time.",
  sceneSign:"The consumer nacks with requeue = true. The message goes straight back to the head of the queue.",
  alarm:"A poison message is looping! The whole queue is stuck behind it", meterLabel:"Queue blocked", meterFail:"The queue is jammed. A message that always fails, requeued forever, blocks everything. Cap retries and dead-letter it.",
  predict:{ q:"A message always throws. The consumer does nack(requeue = true). What happens?",
    opts:["It's retried a few times, then dropped","It loops forever, burning CPU and blocking the queue","RabbitMQ deletes it automatically"], a:1,
    why:"requeue = true puts it back, it fails again, forever. Set a dead-letter exchange, reject with requeue = false after N attempts (or a delivery limit on quorum queues), and alert on the DLQ."},
  scene:{ type:"queue", mode:"loop", title:"queue: emails", status:["nack(requeue = true)","3 tries → reject → DLX"], exType:"direct", queue:"emails", dlq:true },
  levers:[
    { label:"After 3 tries, reject to a DLQ", right:true, msg:"x-dead-letter-exchange set. After 3 attempts the poison message is parked in the DLQ" },
    { label:"nack with requeue = true", msg:"Requeued… failed… requeued… failed…", fail:"Requeueing a message that always fails is an infinite loop. It never succeeds and blocks the queue." },
    { label:"Purge the whole queue", msg:"Purged. 40,000 good emails deleted too", fail:"Purging deletes every healthy message along with the poison one. Dead-letter just the bad message." }],
  say:"Poison messages go to a dead-letter queue after a few retries, with a delivery limit, an alert on DLQ depth, and a way to replay them once fixed.",
  hardNote:"the queue jams twice as fast" }),

K.incident({ id:"q4", num:4, name:"Prefetch Hog", concept:"Prefetch (QoS)",
  intro:"Three consumers share a queue. Prefetch is unlimited.",
  sceneSign:"Consumer 1 connected first and grabbed every message. The others sit idle.",
  alarm:"Consumer 1 is drowning in 10,000 unacked messages while 2 and 3 are idle", meterLabel:"Queue latency", meterFail:"Latency exploded. With unlimited prefetch, one consumer hoards the queue while the rest idle. Set basic.qos prefetch.",
  predict:{ q:"Prefetch is unlimited and 10,000 messages are waiting. Consumer 1 connects a second before consumers 2 and 3. Who processes them?",
    opts:["All three, evenly","Consumer 1 gets almost all of them; 2 and 3 idle","RabbitMQ waits for all consumers"], a:1,
    why:"Without a prefetch limit RabbitMQ pushes everything to whoever is connected. basic.qos(prefetch = 10–50) caps unacked messages per consumer, so work spreads."},
  scene:{ type:"queue", mode:"hog", title:"queue: thumbnails", status:["prefetch: unlimited","basic.qos(prefetch = 10)"], exType:"direct", queue:"thumbnails" },
  levers:[
    { label:"basic.qos prefetch = 10", right:true, msg:"Each consumer holds at most 10 unacked. Work spreads across all three" },
    { label:"Add 10 more consumers", msg:"10 more idle consumers. Consumer 1 still holds everything", fail:"New consumers get nothing: consumer 1 already holds every message unacked." },
    { label:"Prefetch 0 (unlimited)", msg:"That's what you already have", fail:"Prefetch 0 means unlimited: exactly the bug. Set a small number." }],
  say:"Prefetch caps unacked messages per consumer. Small (around 10) for slow work spreads load; larger for fast work boosts throughput. Never unlimited.",
  lesson:"Rule of thumb: prefetch ≈ throughput × processing time, small for slow jobs." }),

K.incident({ id:"q5", num:5, name:"Dual Write", concept:"Transactional outbox",
  intro:"The service saves the order, then publishes OrderCreated.",
  sceneSign:"Two systems, two writes, no shared transaction.",
  alarm:"The service crashed between the DB commit and the publish!", meterLabel:"Orders out of sync", meterFail:"Orders exist that nobody shipped. Writing to the DB and the broker separately will eventually lose one. Use an outbox.",
  predict:{ q:"The code does: COMMIT order; then publish(OrderCreated). It crashes right after the commit. What's the result?",
    opts:["Both are rolled back","The order exists but the event is never sent","RabbitMQ retries the publish"], a:1,
    why:"Two systems can't share a transaction. Write the event into an outbox table in the same DB transaction, and let a relay publish it and mark it sent."},
  scene:{ type:"arch", title:"order service", status:["DB write + publish = 2 writes","outbox row in the same TX"], hot:"svc",
    nodes:{ api:["API",0,30], svc:["order svc",150,30], db:["MySQL",320,0], mq:["RabbitMQ",320,124,"#FF8A3D"], ship:["shipping",500,124] },
    edges:[["api","svc","hot"],["svc","db"],["svc","mq","dead"],["mq","ship"]],
    fix:{ nodes:{ ob:["outbox table",320,62,COL.ok], relay:["relay",470,30,COL.ok] }, edges:[["api","svc"],["svc","db"],["db","ob"],["ob","relay"],["relay","mq"],["mq","ship"]] },
    caption:["crash after COMMIT → event never published","outbox + relay: at-least-once publish"] },
  levers:[
    { label:"Outbox table in the same TX + relay", right:true, msg:"INSERT order + INSERT outbox in one transaction. The relay publishes and marks it sent" },
    { label:"Publish first, then save", msg:"Now the crash sends an event for an order that doesn't exist", fail:"Flipping the order just flips the bug: shipping gets events for orders that were never saved." },
    { label:"Retry publish in a loop", msg:"The process died. Its retry loop died with it", fail:"An in-memory retry dies with the process. The intent must be stored durably, with the order." }],
  say:"Never dual-write. I write the event to an outbox table in the same transaction and a relay publishes it, at least once, so consumers dedupe by event ID.",
  hardNote:"orders drift out of sync faster" }),

K.boss({ id:"q6", num:6, name:"Queue Kraken", label:"RABBIT", short:"Kraken", color:"#FF8A3D", dark:"#8A4519",
  say:"Topic bindings and mandatory publishing so nothing vanishes; manual acks after commit; DLQs with retry limits; small prefetch; outbox instead of dual writes.",
  QS:[
    {id:"mq1", tag:"q1", q:"A direct exchange gets a key with no matching binding. It…", o:["Drops the message silently","Queues it anyway","Errors the publisher"], a:0, why:"Use mandatory publishing or an alternate exchange to catch unroutable messages."},
    {id:"mq2", tag:"q2", q:"autoAck = true and the consumer crashes. In-flight messages are…", o:["Redelivered","Lost","Dead-lettered"], a:1, why:"autoAck deletes on delivery. Ack manually after the work commits."},
    {id:"mq3", tag:"q2", q:"Manual acks give you which delivery guarantee?", o:["Exactly-once","At-least-once","At-most-once"], a:1, why:"Redelivery after a crash means duplicates, so handlers must be idempotent."},
    {id:"mq4", tag:"q3", q:"A message always fails. The right handling is…", o:["nack with requeue = true","Reject after N tries to a DLX","Purge the queue"], a:1, why:"Requeue forever is an infinite loop. Park it in a DLQ and alert."},
    {id:"mq5", tag:"q4", q:"One consumer holds 10,000 unacked messages while others idle. Fix?", o:["basic.qos with a small prefetch","More consumers","Prefetch 0"], a:0, why:"Prefetch caps unacked messages per consumer, so work spreads."},
    {id:"mq6", tag:"q5", q:"Save to DB, then publish. The safe pattern is…", o:["Publish first","Transactional outbox + relay","Two-phase commit with RabbitMQ"], a:1, why:"The event is stored in the same transaction as the data, then relayed."},
    {id:"mq7", tag:"q1", q:"Route order.created.eu and order.created.us to one queue with…", o:["A fanout exchange","A topic binding order.created.*","Two direct exchanges"], a:1, why:"Topic exchanges match on patterns: * is one word, # is zero or more."}
  ]})
];

const JOURNAL = {
  q1:{ title:"Routing that doesn't drop", body:"Direct exchanges match the routing key exactly; topic exchanges match patterns. Unroutable messages are dropped unless you publish with mandatory or set an alternate exchange.", code:"exchange orders  type=topic\nbind  orders.process  'order.created.*'\npublish key='order.created.eu' mandatory=true\n# or: alternate-exchange = orders.unrouted", say:"Topic bindings with wildcards, plus mandatory publishing or an alternate exchange, so nothing vanishes silently." },
  q2:{ title:"Ack after commit", body:"autoAck deletes on delivery. Manual ack after the work commits means a crash causes redelivery instead of loss. That's at-least-once, so the handler must be idempotent.", code:"channel.consume('payments', msg => {\n  process(msg)          // DB commit\n  channel.ack(msg)      // only now\n}, { noAck: false })", say:"Ack after the work commits, never on delivery. Unacked messages are redelivered, so handlers are idempotent." },
  q3:{ title:"Dead-letter queues", body:"A message that always fails must not be requeued forever. Count attempts, reject without requeue to a dead-letter exchange, alert on the DLQ, and replay after a fix.", code:"x-dead-letter-exchange = emails.dlx\nx-delivery-limit = 3        # quorum queues\nchannel.nack(msg, false, false)  // no requeue\n# alert: DLQ depth > 0", say:"Poison messages go to a DLQ after a few retries, with an alert and a replay path." },
  q4:{ title:"Prefetch", body:"Prefetch limits unacked messages per consumer. Unlimited lets the first consumer hoard everything. Small for slow jobs, larger for fast ones.", code:"channel.prefetch(10)   // basic.qos\n# rough sizing: throughput × processing time", say:"Prefetch caps unacked messages per consumer, so work spreads. Never unlimited." },
  q5:{ title:"Transactional outbox", body:"Don't write to the DB and the broker separately. Insert the event into an outbox table in the same transaction; a relay (polling or CDC) publishes and marks it sent.", code:"BEGIN;\n  INSERT INTO orders …;\n  INSERT INTO outbox(id, type, payload) …;\nCOMMIT;\n-- relay: SELECT … FROM outbox WHERE sent_at IS NULL\n--        publish → UPDATE outbox SET sent_at = now()", say:"No dual writes: the event goes in an outbox in the same transaction and a relay publishes it at least once." },
  q6:{ title:"World 2 in one breath", body:"The RabbitMQ reliability checklist.", code:"topic bindings + mandatory / alternate exchange\nmanual ack after commit, idempotent handlers\nDLQ + delivery limit + alert\nprefetch 10–50\noutbox instead of dual writes\npublisher confirms", say:"Nothing vanishes at routing, nothing is lost on crash, poison is parked, load spreads, and events can't drift from data." }
};

const PROMPTS = [
  { tag:"q1", q:"Some messages published to RabbitMQ never reach any consumer, and nothing errors. What's happening and how do you prevent it?", ref:"Unroutable messages: the routing key matches no binding (direct exchange needs an exact match), so the exchange drops them. Fix the binding (topic exchange with wildcards), publish with mandatory=true and handle basic.return, or configure an alternate exchange; use publisher confirms to know the broker accepted it." },
  { tag:"q2", q:"Explain autoAck vs manual ack in RabbitMQ and what delivery guarantee each gives.", ref:"autoAck removes the message on delivery, so a consumer crash loses in-flight messages: at-most-once. Manual ack after the work commits means unacked messages are redelivered on channel close: at-least-once, so duplicates happen and handlers must be idempotent (dedupe by message/event ID)." },
  { tag:"q3", q:"A single bad message keeps crashing your consumer and the queue stops moving. How do you handle it?", ref:"Poison message requeued in a loop. Configure a dead-letter exchange, count attempts (x-delivery-limit on quorum queues or a retry header), reject with requeue=false after N tries, optionally with delayed retry queues; alert on DLQ depth and provide a replay tool after fixing the bug." },
  { tag:"q4", q:"One RabbitMQ consumer is overloaded while the others are idle. Why, and what do you change?", ref:"No prefetch limit: the broker pushes all messages to the first consumer as unacked. Set basic.qos prefetch to a small value (e.g. 10–50, roughly throughput × processing time) so work spreads; lower for slow jobs, higher for fast ones." },
  { tag:"q5", q:"Your service saves an order and then publishes an event. Sometimes the event never arrives. Fix it.", ref:"Dual write problem: a crash between commit and publish loses the event (or the reverse order publishes for a non-existent order). Use the transactional outbox: insert the event into an outbox table in the same transaction, then a relay (polling or CDC like Debezium) publishes with confirms and marks it sent. Delivery is at-least-once, so consumers dedupe by event ID." }
];

CR.addWorld({ id:"w2", name:"World 2 · RabbitMQ", tagline:"Messages that must not get lost.", levels:LEVELS, journal:JOURNAL, prompts:PROMPTS });
})();
