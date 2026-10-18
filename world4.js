/* World 4: Databases. Where incidents end up. */
(() => {
"use strict";
const CR = window.CR, { COL } = CR, K = CR.kit;
const LEVELS = [
K.incident({ id:"d1", num:1, name:"Full Scan", concept:"Indexes",
  intro:"Login runs SELECT * FROM users WHERE email = ? on a table with 50 million rows.",
  sceneSign:"There's no index on email. Every login reads the whole table.",
  alarm:"Logins take 4 seconds and the DB CPU is pinned at 100%", meterLabel:"DB CPU", meterFail:"The database fell over under full table scans. Every login read 50M rows. Index the column you filter on.",
  predict:{ q:"WHERE email = ? on 50M rows with no index on email. What does MySQL do per query?",
    opts:["Jumps straight to the row","Reads every row (full table scan)","Uses the primary key automatically"], a:1,
    why:"Without an index the only option is to scan. A B-tree index on email turns it into a few page reads: O(log n). EXPLAIN shows type=ALL for a scan and type=ref with the index."},
  scene:{ type:"db", mode:"scan", title:"SELECT * FROM users WHERE email = ?", status:["EXPLAIN: type=ALL, rows=50,000,000","EXPLAIN: type=ref, key=idx_email, rows=1"], table:"users (50M rows)" },
  levers:[
    { label:"CREATE INDEX idx_email ON users(email)", right:true, msg:"Index built online. EXPLAIN: key=idx_email, rows=1. Login is 2 ms" },
    { label:"Bigger DB instance", msg:"Twice the CPU, still scanning 50M rows per login", fail:"Bigger hardware makes a full scan slightly faster, not O(log n). It falls over again at the next traffic bump." },
    { label:"Add LIMIT 1", msg:"LIMIT 1 still scans until it finds a match", fail:"LIMIT stops after the first match, but without an index it still scans to find it, and scans everything for unknown emails." }],
  say:"I check EXPLAIN for type=ALL. Index the columns in WHERE and JOIN, put the most selective or equality columns first in composite indexes, and don't over-index write-heavy tables.",
  hardNote:"CPU climbs faster" }),

K.incident({ id:"d2", num:2, name:"Lost Update", concept:"Row locks and atomic updates",
  intro:"Two requests withdraw €30 from the same €100 wallet at the same moment.",
  sceneSign:"Both run: SELECT balance; then UPDATE balance = 70 (computed in the app).",
  alarm:"Both requests read 100 and both wrote 70. €30 vanished", meterLabel:"Money lost", meterFail:"The ledger doesn't add up. Read-modify-write in the app without a lock lets two transactions overwrite each other. Update atomically or lock the row.",
  predict:{ q:"Two transactions both SELECT balance (100), subtract 30 in the app, and UPDATE balance = 70. What's the final balance?",
    opts:["40","70: one update is lost","An error"], a:1,
    why:"Both read the same value, so the second write overwrites the first. Use UPDATE … SET balance = balance - 30 WHERE id = ? AND balance >= 30, or SELECT … FOR UPDATE, or optimistic locking with a version column."},
  scene:{ type:"db", mode:"race", title:"wallets: id = 7", status:["read in app, write back","balance = balance - 30 (atomic)"], table:"wallets" },
  levers:[
    { label:"UPDATE … SET balance = balance - 30", right:true, msg:"Atomic update in the DB: the second waits on the row lock and sees 70 → 40" },
    { label:"Retry on error", msg:"There's no error to retry. Both commits succeed", fail:"A lost update raises no error. Both transactions commit happily; retries never trigger." },
    { label:"Read the balance from a replica", msg:"Now you read stale balances too", fail:"Replica reads make it worse: they can be seconds old, so even more updates are based on wrong values." }],
  say:"Never read-modify-write in the app without protection. I use an atomic UPDATE with a guard, SELECT … FOR UPDATE, or optimistic locking with a version column.",
  lesson:"Optimistic locking (WHERE version = ?) scales better when conflicts are rare; FOR UPDATE is simpler when they're common." }),

K.incident({ id:"d3", num:3, name:"Deadlock", concept:"Lock ordering",
  intro:"Transfers lock the sender's row, then the receiver's.",
  sceneSign:"A pays B while B pays A. Each transaction holds one lock and waits for the other.",
  alarm:"Deadlock found when trying to get lock! Transfers are failing", meterLabel:"Transfers failing", meterFail:"Transfers kept dying in deadlocks. Two transactions locked the same rows in opposite order. Always lock in a consistent order and retry deadlock victims.",
  predict:{ q:"TX1 locks wallet 1 then wants wallet 2. TX2 locks wallet 2 then wants wallet 1. What does InnoDB do?",
    opts:["They wait forever","Detects the cycle and rolls one back with a deadlock error","Both commit"], a:1,
    why:"InnoDB detects the wait-for cycle and kills the cheaper transaction (error 1213). Prevent it by always locking rows in the same order (e.g. by id), keep transactions short, and retry victims."},
  scene:{ type:"db", mode:"lock", title:"transfer(A → B) and transfer(B → A)", status:["lock sender, then receiver","lock lower id first"], table:"wallets" },
  levers:[
    { label:"Lock rows in id order + retry on 1213", right:true, msg:"Both lock wallet 1 first. No cycle; the rare victim is retried" },
    { label:"Raise innodb_lock_wait_timeout", msg:"Longer waits, same deadlocks", fail:"Deadlocks aren't timeouts: InnoDB kills one immediately. A longer wait timeout just makes other lock waits hang longer." },
    { label:"Turn off transactions", msg:"Half-applied transfers: money left A but never reached B", fail:"Without a transaction a crash between the two updates loses money. You need atomicity, with a consistent lock order." }],
  say:"Deadlocks come from locking the same rows in different orders. I lock in a consistent order, keep transactions short, index the WHERE so fewer rows lock, and retry deadlock errors.",
  hardNote:"more transfers collide" }),

K.incident({ id:"d4", num:4, name:"Big Migration", concept:"Online schema changes",
  intro:"Deploy at noon: ALTER TABLE orders ADD COLUMN … on 200 million rows.",
  sceneSign:"Some ALTERs copy the whole table, and the metadata lock blocks every write queued behind it.",
  alarm:"Checkout is frozen! Every write to orders is waiting on the ALTER", meterLabel:"Writes blocked", meterFail:"Checkout was down for 40 minutes. A table-copying ALTER at peak blocked every write. Use an online schema change and expand/contract.",
  predict:{ q:"A long ALTER TABLE on a hot 200M-row table runs during peak. What happens to writes?",
    opts:["Nothing, ALTER is always online","They queue behind the metadata lock and checkout stalls","They go to a replica"], a:1,
    why:"Even 'online' DDL needs a metadata lock, and a long-running query ahead of it makes every write queue up. Use gh-ost or pt-online-schema-change (a shadow table plus batched copy), run off-peak, and split the change into expand → migrate → contract."},
  scene:{ type:"db", mode:"migration", title:"ALTER TABLE orders ADD COLUMN gift_note …", status:["direct ALTER at peak","gh-ost: shadow table, batched copy, quick cut-over"], table:"orders (200M rows)" },
  levers:[
    { label:"gh-ost online change, expand / contract", right:true, msg:"Shadow table, batched copy, throttled by replica lag, instant cut-over. Writes never stopped" },
    { label:"Run it again, faster, at peak", msg:"Same lock, same queue, more angry customers", fail:"Running it again at peak repeats the outage. The problem is how the change takes locks, not speed." },
    { label:"Restart the database", msg:"The ALTER rolled back. 40 minutes of work lost; it will lock again", fail:"A restart rolls the ALTER back, then you'll have to run it again and lock again. Use an online tool." }],
  say:"Schema changes on big tables use online tools like gh-ost, throttled by replica lag, and expand/contract: add the new column, dual-write, backfill in batches, switch reads, then drop the old one.",
  hardNote:"writes pile up faster" }),

K.incident({ id:"d5", num:5, name:"Stale Read", concept:"Replication lag",
  intro:"Writes go to the primary. All reads go to replicas to save the primary.",
  sceneSign:"Replicas apply changes asynchronously. Under load they lag by seconds.",
  alarm:"A user renamed themselves, refreshed, and saw the old name. Tickets are pouring in", meterLabel:"Stale reads", meterFail:"Users think saves are broken. Reading from a lagging replica right after a write shows old data. Route read-your-writes to the primary.",
  predict:{ q:"A user saves a new name (primary) and the page reloads it from a replica 2 s behind. What do they see?",
    opts:["The new name","The old name: the replica hasn't applied the write yet","An error"], a:1,
    why:"Asynchronous replication means replicas trail the primary. After a write, read that user's data from the primary for a short window (or wait for the replica to reach the write's GTID)."},
  scene:{ type:"db", mode:"replica", title:"PUT /profile, then GET /profile", status:["all reads → replica","read-your-writes → primary"] },
  levers:[
    { label:"After a write, read from primary (read-your-writes)", right:true, msg:"Session flag after a write: that user's reads go to the primary for 5 s" },
    { label:"Cache the profile longer", msg:"Now the stale name sticks around for an hour", fail:"Caching the stale read makes it stay wrong longer." },
    { label:"Add another replica", msg:"Two lagging replicas instead of one", fail:"Another async replica lags just the same. The fix is where you route reads after a write." }],
  say:"Replicas are eventually consistent. For read-your-writes I route a user's reads to the primary right after they write, or wait for the replica to catch up to that write's GTID, and I monitor replica lag.",
  hardNote:"lag grows faster" }),

K.boss({ id:"d6", num:6, name:"Index Ogre", label:"POSTGRES", short:"Ogre", color:"#3CC7D1", dark:"#1D6E77",
  say:"Index what you filter on and read EXPLAIN; update atomically or lock the row; lock in a consistent order; online schema changes with expand/contract; read-your-writes from the primary.",
  QS:[
    {id:"dq1", tag:"d1", q:"EXPLAIN shows type=ALL on a hot query. You…", o:["Add an index on the filtered column","Add LIMIT 1","Buy a bigger instance"], a:0, why:"type=ALL is a full scan. An index makes it O(log n)."},
    {id:"dq2", tag:"d2", q:"Two requests read 100 and both write 70. Fix with…", o:["UPDATE … SET balance = balance - 30","Retries","Replica reads"], a:0, why:"Let the DB do the math atomically, or lock the row."},
    {id:"dq3", tag:"d2", q:"Optimistic locking uses…", o:["A version column checked in the WHERE","SELECT … FOR UPDATE","Table locks"], a:0, why:"UPDATE … WHERE id = ? AND version = ?; 0 rows means retry."},
    {id:"dq4", tag:"d3", q:"Deadlocks are prevented mostly by…", o:["Locking rows in a consistent order","A longer lock wait timeout","Fewer indexes"], a:0, why:"No opposite-order waits, no cycle. Retry the rare victim."},
    {id:"dq5", tag:"d4", q:"Adding a column to a 200M-row hot table, you use…", o:["gh-ost / pt-osc and expand/contract","ALTER at peak","A restart"], a:0, why:"Shadow table, batched copy, quick cut-over."},
    {id:"dq6", tag:"d5", q:"A user doesn't see their own update after saving. Likely cause:", o:["Reading from a lagging replica","A missing index","A deadlock"], a:0, why:"Route read-your-writes to the primary."},
    {id:"dq7", tag:"d1", q:"Composite index (status, created_at) helps which query most?", o:["WHERE status = ? ORDER BY created_at","WHERE created_at > ?","WHERE name = ?"], a:0, why:"Leftmost prefix: equality first, then the range or sort column."}
  ]})
];

const JOURNAL = {
  d1:{ title:"Indexes", body:"An index is a sorted B-tree over columns. Without one, a filter scans the table. Composite indexes follow the leftmost-prefix rule: equality columns first, then range or sort.", code:"EXPLAIN SELECT * FROM users WHERE email = ?;\n-- type=ALL rows=50M   → scan\nCREATE INDEX idx_email ON users(email);\n-- type=ref key=idx_email rows=1", say:"Read EXPLAIN; index WHERE and JOIN columns, equality first; don't over-index write-heavy tables." },
  d2:{ title:"Lost updates", body:"Read-modify-write in the app lets concurrent transactions overwrite each other. Let the DB do it atomically, lock the row, or use optimistic versioning.", code:"UPDATE wallets SET balance = balance - 30\n WHERE id = 7 AND balance >= 30;\n-- or: SELECT … FOR UPDATE\n-- or: … WHERE id = 7 AND version = 12", say:"Atomic update with a guard, FOR UPDATE, or optimistic locking with a version column." },
  d3:{ title:"Deadlocks", body:"Two transactions waiting on each other's locks. InnoDB kills one (error 1213). Lock in a consistent order, keep transactions short, retry victims.", code:"-- always lock the lower id first\nSELECT … FROM wallets WHERE id IN (?, ?)\n ORDER BY id FOR UPDATE;\n-- retry on ER_LOCK_DEADLOCK (1213)\nSHOW ENGINE INNODB STATUS;  -- last deadlock", say:"Consistent lock order, short transactions, and retry deadlock errors." },
  d4:{ title:"Online schema changes", body:"Big ALTERs can lock or copy the table. Use online tools and expand/contract so old and new code both work during the change.", code:"gh-ost --alter 'ADD COLUMN gift_note TEXT' \\\n  --table orders --max-lag-millis 1500 --execute\n# expand: add column → dual-write → backfill\n# contract: switch reads → drop old", say:"gh-ost or pt-osc throttled by replica lag, and expand/contract migrations." },
  d5:{ title:"Replication lag", body:"Async replicas trail the primary. Reads right after a write must see it: route them to the primary for a short window, or wait for the replica to reach the write's GTID.", code:"after write: session.readPrimaryUntil = now + 5s\nSHOW REPLICA STATUS  → Seconds_Behind_Source\n# or WAIT_FOR_EXECUTED_GTID_SET(gtid, 1)", say:"Replicas are eventually consistent; read-your-writes go to the primary and I alert on replica lag." },
  d6:{ title:"World 4 in one breath", body:"The database incident checklist.", code:"EXPLAIN + indexes (leftmost prefix)\natomic UPDATE / FOR UPDATE / version column\nconsistent lock order + retry 1213\ngh-ost + expand/contract\nread-your-writes from primary, watch lag", say:"Index, lock correctly, migrate online, and know when replicas lie." }
};

const PROMPTS = [
  { tag:"d1", q:"A query that used to be fast now takes seconds as the table grew. How do you investigate and fix it?", ref:"Run EXPLAIN/EXPLAIN ANALYZE: type=ALL or large rows estimate means a full scan. Add an index on the filtered/joined columns; for composite indexes follow leftmost prefix (equality columns first, then range/sort); consider covering indexes. Trade-off: indexes slow writes and use memory; check the slow query log and avoid functions on indexed columns." },
  { tag:"d2", q:"Two concurrent requests update the same account balance and one update gets lost. How do you prevent it?", ref:"Lost update from read-modify-write. Options: atomic UPDATE balance = balance - x WHERE id = ? AND balance >= x; pessimistic SELECT … FOR UPDATE inside a transaction; optimistic locking with a version column (retry when 0 rows updated). Optimistic scales when conflicts are rare; pessimistic when contention is high. Isolation level alone (REPEATABLE READ) doesn't prevent it in MySQL." },
  { tag:"d3", q:"Your service gets deadlock errors in production. What causes them and what do you do?", ref:"Transactions acquire locks on the same rows in different orders, forming a cycle; InnoDB rolls one back (1213). Fix: consistent lock ordering (e.g. by primary key), short transactions, proper indexes so fewer rows/gaps are locked, avoid user interaction inside transactions, and retry deadlock victims with backoff. Inspect SHOW ENGINE INNODB STATUS." },
  { tag:"d4", q:"You need to add a column to a 200M-row table that takes writes all day. How do you do it safely?", ref:"Direct ALTER may copy/lock and its metadata lock queues writes. Use online schema change tools (gh-ost, pt-online-schema-change) that copy in batches to a shadow table, throttle on replica lag, then cut over; run off-peak. Use expand/contract so code works with both schemas: add nullable column, deploy dual-write, backfill in batches, switch reads, then drop old." },
  { tag:"d5", q:"Users sometimes don't see their changes right after saving. You use read replicas. Why, and how do you fix it?", ref:"Asynchronous replication lag: reads hit replicas that haven't applied the write. Implement read-your-writes: route a user's reads to the primary for a window after writing, or track the write's GTID/LSN and wait for the replica to reach it; monitor lag (Seconds_Behind_Source) and remove lagging replicas from the pool. Caching or more replicas doesn't fix it." }
];

CR.addWorld({ id:"w4", name:"World 4 · Databases", tagline:"Where incidents end up.", levels:LEVELS, journal:JOURNAL, prompts:PROMPTS });
})();
