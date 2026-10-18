/* World 5: Observability. Find it before the players do. */
(() => {
"use strict";
const CR = window.CR, { COL } = CR, K = CR.kit;
const LEVELS = [
K.incident({ id:"o1", num:1, name:"The Average Lies", concept:"Percentiles (p99)",
  intro:"The dashboard says average latency is 80 ms. Support says the site is slow.",
  sceneSign:"1% of backend calls take 4 seconds. The average hides them.",
  alarm:"Users are leaving, and every dashboard is green", meterLabel:"Angry users", meterFail:"Users churned while dashboards stayed green. Averages hide the tail. Alert on p99 from histograms.",
  predict:{ q:"1% of backend calls take 4 s, the rest are fast. A page makes 50 backend calls. Roughly what share of page loads hit at least one slow call?",
    opts:["About 1%","About 40%","Almost none"], a:1,
    why:"1 − 0.99⁵⁰ ≈ 39%. The tail is what users feel, and fan-out multiplies it. Record latency as a histogram and alert on p99 (or p99.9), never on the average."},
  scene:{ type:"chart", mode:"p99", title:"checkout latency", status:["dashboard: average only","dashboard: p50 / p99 from histograms"] },
  levers:[
    { label:"Histograms: alert on p99", right:true, msg:"http_request_duration_seconds_bucket → p99 = 4.1 s. Alert fires; the slow dependency is found" },
    { label:"Alert when average > 100 ms", msg:"Average is 80 ms. The alert never fires", fail:"The average stays at 80 ms while 40% of page loads are slow. Averages hide tails." },
    { label:"Sample 1% of requests", msg:"Now you can see even less of the slow 1%", fail:"Sampling 1% of requests throws away most of the tail you're trying to see." }],
  say:"Averages hide tails, and fan-out multiplies them. I record latency as histograms, alert on p99 per endpoint, and know that you can't average percentiles across hosts.",
  hardNote:"users leave faster" }),

K.incident({ id:"o2", num:2, name:"Lost in Microservices", concept:"Distributed tracing",
  intro:"Checkout calls 8 services. Some requests take 3 seconds.",
  sceneSign:"Each service logs on its own. Nothing links one user's request across them.",
  alarm:"Checkout p99 is 3 s. Which of the 8 services is slow?", meterLabel:"Time to find it", meterFail:"The war room ran for hours grepping 8 log streams. Without a trace ID propagated across services you can't follow one request.",
  predict:{ q:"A request crosses 8 services and is slow. Each service has good logs, but no shared ID. How fast can you find the slow hop?",
    opts:["Quickly: grep the logs","Slowly: you can't connect one request's lines across services","Instantly: the load balancer knows"], a:1,
    why:"Without context propagation every log line is an orphan. Propagate W3C traceparent (OpenTelemetry) on every call and queue message; then one trace shows each span and the slow one is obvious."},
  scene:{ type:"chart", mode:"trace", title:"checkout: one slow request", status:["8 separate log streams","one trace across every service"] },
  levers:[
    { label:"Propagate trace context (OpenTelemetry)", right:true, msg:"traceparent on every hop. The trace shows: fraud-check span = 2.8 s" },
    { label:"grep every service's logs", msg:"Millions of lines, no way to tie them to one request", fail:"Grepping 8 services without a correlation ID is guesswork at scale." },
    { label:"Add more log lines", msg:"More orphan log lines, same problem", fail:"More logs without a shared trace ID are just more noise." }],
  say:"I propagate trace context (W3C traceparent via OpenTelemetry) through HTTP and messages, put the trace ID in every log line, and sample tail-based so slow and failed traces are kept.",
  lesson:"Tail-based sampling keeps the slow and failed traces you actually need." }),

K.incident({ id:"o3", num:3, name:"Cardinality Bomb", concept:"Metric cardinality",
  intro:"Someone added user_id as a label on http_requests_total to debug one customer.",
  sceneSign:"Every unique label combination is a new time series.",
  alarm:"Prometheus memory is climbing. Millions of new series!", meterLabel:"Prometheus memory", meterFail:"Prometheus ran out of memory and monitoring went dark. A user_id label creates one series per user. Keep high-cardinality IDs out of metric labels.",
  predict:{ q:"http_requests_total has labels method, route, status (about 40 combinations). You add user_id with 2 million users. How many series?",
    opts:["About 40","Up to ~80 million","2 million total, once"], a:1,
    why:"Series = product of label values: 40 × 2M. That OOMs Prometheus. Put IDs in logs and traces (or exemplars) and keep metric labels bounded."},
  scene:{ type:"chart", mode:"card", title:"http_requests_total{…, user_id}", status:["labels: method, route, status, user_id","labels: method, route, status (+ exemplars)"] },
  levers:[
    { label:"Drop user_id: IDs go in logs, traces, exemplars", right:true, msg:"Label dropped (and a relabel rule guards it). 40 series. Per-user detail lives in traces" },
    { label:"Give Prometheus more RAM", msg:"Bought an hour. Series keep growing with every new user", fail:"More RAM delays the crash. Cardinality grows with users, so it OOMs again." },
    { label:"Shorten retention to 1 day", msg:"Retention doesn't shrink the active series in memory", fail:"Active series live in memory regardless of retention. The label is the problem." }],
  say:"Metric labels must be bounded: method, route, status. User or request IDs go in logs and traces, linked from metrics with exemplars, and I watch the series count.",
  hardNote:"series explode faster" }),

K.incident({ id:"o4", num:4, name:"Alert Fatigue", concept:"SLOs and burn-rate alerts",
  intro:"On-call gets 20 pages a night: CPU > 80%, disk > 70%, one 500 error.",
  sceneSign:"Nobody reads the pages anymore. Last week a real outage was missed.",
  alarm:"Another page at 3 a.m.: CPU 82%. Users are fine. Meanwhile checkout errors are rising", meterLabel:"Error budget burned", meterFail:"The real outage burned the month's error budget while on-call muted noise. Page on SLO burn rate, not on causes.",
  predict:{ q:"The SLO is 99.9% of checkouts succeed over 30 days. Which alert should page someone at 3 a.m.?",
    opts:["CPU above 80%","The error budget is burning 14× faster than allowed, over both 5 min and 1 h","Any single 500 error"], a:1,
    why:"Page on symptoms users feel. Multi-window burn-rate alerts fire fast for real outages and stay quiet for blips. Causes like CPU go on dashboards and tickets, not pages."},
  scene:{ type:"chart", mode:"slo", title:"checkout SLO: 99.9% / 30 days", status:["paging on CPU, disk, single errors","paging on multi-window burn rate"] },
  levers:[
    { label:"Page on SLO burn rate (5 min + 1 h)", right:true, msg:"One page: burn rate 14.4× over 5 min and 1 h. The real outage is caught in minutes" },
    { label:"Lower the CPU alert to 70%", msg:"Even more noise. 35 pages tonight", fail:"More cause-based alerts mean more noise, and CPU doesn't tell you users are failing." },
    { label:"Mute all alerts", msg:"Silence. Checkout has been failing for an hour", fail:"Muting everything hides the real outage too. Alert on what users experience." }],
  say:"I define SLOs on user-facing symptoms and page on multi-window burn rates. Cause metrics like CPU go on dashboards, and every page must be actionable.",
  lesson:"Burn rate 14.4 over 1 h means 2% of a 30-day budget is gone in an hour." }),

K.incident({ id:"o5", num:5, name:"Probe Cascade", concept:"Health checks",
  intro:"Each pod's liveness probe calls the database. Kubernetes restarts any pod that fails it.",
  sceneSign:"The database just had a 10-second hiccup.",
  alarm:"Every pod failed liveness at once and Kubernetes is restarting all of them!", meterLabel:"Pods restarting", meterFail:"A 10-second DB blip became a 20-minute outage as every pod restarted and stampeded the DB on boot. Liveness checks the process only; readiness checks dependencies.",
  predict:{ q:"Liveness probes call the DB. The DB is slow for 10 s. What does Kubernetes do?",
    opts:["Nothing","Restarts every pod at once, which makes the outage longer","Moves traffic to another region"], a:1,
    why:"Failed liveness means restart. All pods fail together, restart together, and hit the recovering DB together. Liveness answers 'is this process stuck?'; readiness answers 'should I get traffic now?'."},
  scene:{ type:"arch", title:"pods and probes", status:["liveness → checks DB","liveness: process only · readiness: dependencies"], hot:"k8s", hotText:"# % of pods restarting",
    nodes:{ k8s:["kubelet",0,60,"#B48CFF"], p1:["pod 1",170,0], p2:["pod 2",170,60], p3:["pod 3",170,120], db:["MySQL",380,60] },
    edges:[["k8s","p1","hot"],["k8s","p2","hot"],["k8s","p3","hot"],["p1","db"],["p2","db"],["p3","db"]],
    fix:{ nodes:{ rd:["readiness",380,140,COL.ok] }, edges:[["k8s","p1"],["k8s","p2"],["k8s","p3"],["p1","db"],["p2","db"],["p3","db"],["p2","rd"]] },
    caption:["DB blip → liveness fails everywhere → mass restart","DB blip → pods marked unready, nobody restarts"] },
  levers:[
    { label:"Liveness = process only; readiness = dependencies", right:true, msg:"Pods go unready during the blip and come back on their own. No restarts" },
    { label:"Shorter probe timeout", msg:"Pods now fail liveness even sooner", fail:"A shorter timeout makes the cascade start sooner. The probe is checking the wrong thing." },
    { label:"Add more replicas", msg:"More pods, all restarting together", fail:"More replicas just means more pods restarting at once and hammering the DB on boot." }],
  say:"Liveness only checks that the process isn't stuck; readiness checks dependencies and removes the pod from traffic. Dependency hiccups should never cause restarts.",
  hardNote:"pods restart faster" }),

K.boss({ id:"o6", num:6, name:"Pager Wraith", label:"PAGER", short:"Wraith", color:"#B48CFF", dark:"#5A3E99",
  say:"Histograms and p99, not averages; trace context everywhere; bounded labels; page on SLO burn rate; liveness for the process, readiness for dependencies.",
  QS:[
    {id:"oq1", tag:"o1", q:"Average latency is fine but users complain. Look at…", o:["p99 from histograms","The average over a longer window","CPU"], a:0, why:"Tails are what users feel; fan-out multiplies them."},
    {id:"oq2", tag:"o1", q:"Can you average p99s from 10 hosts to get a global p99?", o:["No: merge histograms instead","Yes","Only for counters"], a:0, why:"Percentiles don't average. Aggregate the buckets, then compute."},
    {id:"oq3", tag:"o2", q:"To follow one request across 8 services you need…", o:["Propagated trace context","More logs","Bigger log retention"], a:0, why:"W3C traceparent through every hop, trace ID in every log line."},
    {id:"oq4", tag:"o3", q:"Which label is safe on a Prometheus counter?", o:["status_code","user_id","request_id"], a:0, why:"Labels must be bounded. IDs go in logs and traces."},
    {id:"oq5", tag:"o4", q:"What should page on-call at night?", o:["SLO burn-rate alerts","CPU > 80%","Every 500 error"], a:0, why:"Page on user-facing symptoms; causes go on dashboards."},
    {id:"oq6", tag:"o5", q:"A liveness probe should check…", o:["That the process isn't stuck","The database","Every downstream API"], a:0, why:"Dependencies belong in readiness, or a blip restarts everything."},
    {id:"oq7", tag:"o2", q:"Keep the traces you actually need with…", o:["Tail-based sampling","1% head sampling only","No sampling at all"], a:0, why:"Decide after the request: keep slow and failed traces."}
  ]})
];

const JOURNAL = {
  o1:{ title:"Percentiles", body:"Averages hide the slow tail that users feel, and fan-out multiplies it: 50 calls at 1% slow means ~40% slow pages. Record histograms; alert on p99 per endpoint.", code:"histogram_quantile(0.99,\n  sum by (le, route) (\n    rate(http_request_duration_seconds_bucket[5m])))\n# 1 - 0.99^50 ≈ 0.39", say:"Histograms and p99 alerts; never average percentiles across hosts." },
  o2:{ title:"Distributed tracing", body:"Propagate trace context on every HTTP call and message so one trace shows each service's span. Put the trace ID in logs. Tail-based sampling keeps slow and failed traces.", code:"traceparent: 00-4bf92f…-00f067aa0ba902b7-01\n# OpenTelemetry auto-instrumentation\n# log fields: trace_id, span_id", say:"W3C trace context through every hop, trace IDs in logs, tail-based sampling." },
  o3:{ title:"Cardinality", body:"Each unique label combination is a time series held in memory. Unbounded labels (user_id, request_id, email) explode it. Use logs, traces and exemplars for per-request detail.", code:"series = Π (values per label)\n40 × 2,000,000 = 80,000,000  💥\n# guard: metric_relabel_configs → labeldrop user_id", say:"Bounded labels only; IDs go in traces, linked by exemplars." },
  o4:{ title:"SLO burn-rate alerts", body:"An SLO sets an error budget (0.1% of 30 days). Page when the budget burns fast over two windows; ticket when it burns slowly. Don't page on causes.", code:"page:   burn > 14.4 over 1h AND 5m   (2% budget/h)\npage:   burn > 6 over 6h AND 30m\nticket: burn > 1 over 3d", say:"SLOs on user symptoms, multi-window burn-rate paging, actionable alerts only." },
  o5:{ title:"Liveness vs readiness", body:"Liveness asks whether the process is stuck: restart it. Readiness asks whether it should get traffic: take it out of the load balancer. Dependencies belong in readiness only.", code:"livenessProbe:  GET /healthz  (no dependencies)\nreadinessProbe: GET /ready    (DB, cache)\nstartupProbe:   slow boots", say:"Liveness for the process, readiness for dependencies, so a DB blip never restarts the fleet." },
  o6:{ title:"World 5 in one breath", body:"The observability checklist.", code:"histograms → p99 per endpoint\ntrace context everywhere, IDs in logs\nbounded labels, exemplars\nSLOs + burn-rate paging\nliveness ≠ readiness", say:"See the tail, follow the request, keep metrics bounded, page on what users feel." }
};

const PROMPTS = [
  { tag:"o1", q:"Your average latency is 80 ms but users say the site is slow. Explain what's going on and what you'd measure.", ref:"Averages hide the tail; with fan-out (e.g. 50 calls per page) a 1% slow rate means ~40% of pages hit a slow call (1-0.99^50). Record latency as histograms, look at p95/p99/p99.9 per endpoint, alert on p99, and remember percentiles can't be averaged across instances: aggregate histogram buckets first." },
  { tag:"o2", q:"A request across 8 microservices is sometimes slow. How do you find which service is responsible?", ref:"Distributed tracing: propagate W3C trace context (traceparent) via OpenTelemetry through HTTP, gRPC and message headers; each service emits spans; the trace waterfall shows the slow span. Include trace_id in structured logs for correlation; use tail-based sampling to retain slow/error traces; exemplars link metrics to traces." },
  { tag:"o3", q:"Prometheus memory usage exploded after a deploy. What's the likely cause and fix?", ref:"High cardinality: a new label with unbounded values (user_id, request_id, URL path with IDs) multiplies the number of series (product of label values). Remove/relabel it (metric_relabel_configs labeldrop), normalize paths to route templates, keep labels bounded; put per-request detail in logs/traces and link via exemplars; monitor series count and set limits." },
  { tag:"o4", q:"On-call is drowning in alerts and missed a real outage. How would you redesign alerting?", ref:"Define SLOs on user-facing SLIs (success rate, latency) with an error budget; page only on multi-window multi-burn-rate alerts (e.g. 14.4x over 1h and 5m, 6x over 6h and 30m), ticket on slow burns; move cause metrics (CPU, disk) to dashboards; every page must be actionable with a runbook; review noisy alerts." },
  { tag:"o5", q:"A short database outage turned into a long outage because all your pods restarted. What went wrong?", ref:"Liveness probes depended on the database, so when it blipped Kubernetes restarted every pod simultaneously; they rebooted together and stampeded the recovering DB. Liveness should only check the process is responsive; readiness checks dependencies and removes pods from traffic; use startup probes for slow boots, sensible thresholds, and jittered backoff on reconnect." }
];

CR.addWorld({ id:"w5", name:"World 5 · Observability", tagline:"Find it before the players do.", levels:LEVELS, journal:JOURNAL, prompts:PROMPTS });
})();
