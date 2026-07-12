# Codity — Design Decisions

## 1. ORM Choice: Prisma

**Decision:** Prisma over Drizzle.

**Rationale:**
- Type-safe client generated from schema — no manual type definitions
- Excellent migration system with `prisma migrate dev`
- Better DX for complex relations (nested includes, transactions)
- Mature ecosystem with good Postgres support
- Schema-as-source-of-truth model ensures types and DB stay in sync

**Trade-offs:**
- Heavier than Drizzle (larger client bundle, runtime overhead)
- Less control over raw SQL generation
- For a job scheduler where the query patterns are well-defined and performance-critical, the raw SQL in `claim.ts` is written directly, bypassing Prisma's query engine for hot paths

---

## 2. Polling vs LISTEN/NOTIFY

**Decision:** Primary polling with LISTEN/NOTIFY as an optimization.

**Rationale:**
- Polling is simpler, more reliable, and easier to debug
- LISTEN/NOTIFY adds latency benefit (sub-second vs poll interval) but requires:
  - Persistent connections per worker
  - Handling of missed notifications (still need polling fallback)
  - More complex connection management
- For v1, polling with a 1-second interval is sufficient for most use cases
- LISTEN/NOTIFY can be added as an optimization in v2

**Implementation:**
- Worker polls every `WORKER_POLL_INTERVAL_MS` (default 1000ms)
- The critical `SELECT ... FOR UPDATE SKIP LOCKED` query is efficient with proper indexing
- Composite index `(queue_id, status, scheduled_at)` enables index-only scan for the poll query

---

## 3. Backoff & Jitter Formula

**Decision:** Decorrelated jitter (simplified variant).

**Formula:**
```
delay = baseDelay * 2^attempt  (for exponential)
final = min(cap, delay * random(0.5, 1.0))
```

**Rationale:**
- Pure decorrelated jitter (AWS variant): `sleep = min(cap, random(base, previous * 3))` requires state (previous delay)
- Our simplified variant achieves the same goal (reducing contention) without needing to persist previous delay
- The `random(0.5, 1.0)` factor ensures delays cluster around 75% of the theoretical max, preventing "thundering herd" while still allowing fast retries for transient errors

**Why not naive random:** `random(0, delay)` has a long tail — 50% of retries happen at < 25% of the delay, providing insufficient backoff.

---

## 4. Idempotency Strategy

**Two layers of idempotency:**

### API Layer (Job Creation)
- `Idempotency-Key` header on `POST /api/jobs`
- Stored as unique column on `jobs.idempotency_key`
- If duplicate key detected, returns existing job (HTTP 200)
- Prevents duplicate job creation on client retry

### Execution Layer (Worker)
- `idempotency_key` on each job row
- Before executing side effects, worker checks if key was already processed
- For crash recovery: if worker crashes mid-execution, the job remains CLAIMED
- Heartbeat detection marks worker as dead, job is requeued
- The execution idempotency prevents double side-effects even if claimed twice

---

## 5. Cascading Rules

| Relationship | Rule | Rationale |
|---|---|---|
| User → OrgMembership | Cascade | Deleting user removes all memberships |
| Org → OrgMembership | Cascade | Deleting org removes all memberships |
| Org → Project | Restrict | Cannot delete org with projects (must clean up first) |
| Project → Queue | Restrict | Cannot delete project with queues |
| Queue → Job | Restrict | Cannot delete queue with jobs |
| Job → JobExecution | Cascade | Deleting job removes execution history |
| Job → JobLog | Cascade | Deleting job removes logs |
| Job → RetryHistory | Cascade | Deleting job removes retry history |
| Worker → Heartbeat | Cascade | Deleting worker removes heartbeats |

---

## 6. Indexing Choices

### Critical: `idx_jobs_poll`
```sql
CREATE INDEX idx_jobs_poll ON jobs (queue_id, status, scheduled_at)
```
- Used by the worker's `FOR UPDATE SKIP LOCKED` claim query
- Composite index allows index-only scan for the poll query
- `queue_id` first (equality filter), `status` second (equality), `scheduled_at` third (range)
- This is the most important index in the system

### Supporting indexes
- `idx_jobs_priority`: (status, priority) for priority ordering
- `idx_jobs_batch`: (batch_id) for batch status queries
- `idx_jobs_worker`: (claimed_by) for worker → job lookups
- `idx_jobs_scheduled`: (scheduled_at) for delayed/scheduled job pickup

---

## 7. Denormalization

**Decision:** `queue_name` is denormalized onto `jobs`.

**Rationale:**
- The jobs table is queried constantly by the worker and dashboard
- JOINing to queues for every job read adds latency on the hot path
- `queue_name` is written once (at job creation) and never changes
- Trade-off: if queue is renamed, existing jobs retain old name — acceptable for audit trail

---

## 8. Worker as Separate Process

**Decision:** Worker runs as a standalone deployable, not a background thread in the API.

**Rationale:**
- Real distributed systems have separate worker processes
- Workers can scale independently (`docker-compose up --scale worker=3`)
- API server failures don't affect job processing
- Worker crashes don't affect API availability
- Enables different resource limits, restart policies, and monitoring
