# Codity — ER Diagram

```
┌─────────────────┐     ┌──────────────────────┐     ┌─────────────────┐
│     users        │     │   org_memberships     │     │  organizations  │
├─────────────────┤     ├──────────────────────┤     ├─────────────────┤
│ id (PK, UUID)   │────<│ user_id (FK)         │>────│ id (PK, UUID)   │
│ email (UNIQUE)  │     │ organization_id (FK) │     │ name            │
│ password_hash   │     │ role (OrgRole)       │     │ slug (UNIQUE)   │
│ name            │     │ created_at           │     │ created_at      │
│ created_at      │     └──────────────────────┘     │ updated_at      │
│ updated_at      │                                  └────────┬────────┘
└─────────────────┘                                           │
                                                              │ 1:N
┌─────────────────┐     ┌──────────────────────┐              │
│    projects      │     │       queues          │             │
├─────────────────┤     ├──────────────────────┤             │
│ id (PK, UUID)   │────<│ project_id (FK)      │>────────────┘
│ organization_id │     │ id (PK, UUID)        │
│ name            │     │ name                  │
│ slug            │     │ description           │
│ description     │     │ concurrency_limit     │
│ created_at      │     │ priority              │
│ updated_at      │     │ is_paused             │
└─────────────────┘     │ retry_strategy        │
       │ 1:N            │ max_retries           │
       │                 │ retry_base_delay_ms   │
       │                 │ retry_max_delay_ms    │
       │                 │ created_at            │
       │                 │ updated_at            │
       │                 └──────────┬────────────┘
       │                            │ 1:N
       │                            │
┌──────┴────────────────────────────┴────────────────────────┐
│                         jobs                                │
├────────────────────────────────────────────────────────────┤
│ id (PK, UUID)                                              │
│ queue_id (FK)                                               │
│ queue_name (denormalized)                                   │
│ project_id (FK)                                             │
│ type (JobType)                                              │
│ status (JobStatus)                                          │
│ priority                                                     │
│ payload (JSON)                                               │
│ metadata (JSON)                                              │
│ idempotency_key (UNIQUE)                                    │
│ scheduled_at                                                 │
│ cron_expression                                              │
│ next_run_at                                                  │
│ claimed_by (FK → workers)                                   │
│ claimed_at                                                   │
│ started_at                                                   │
│ completed_at                                                 │
│ attempt                                                      │
│ max_retries                                                  │
│ last_error                                                   │
│ batch_id                                                     │
│ batch_index                                                  │
│ created_at                                                   │
│ updated_at                                                   │
│                                                              │
│ INDEX idx_jobs_poll: (queue_id, status, scheduled_at)        │
│ INDEX idx_jobs_priority: (status, priority)                  │
│ INDEX idx_jobs_batch: (batch_id)                             │
│ INDEX idx_jobs_worker: (claimed_by)                          │
│ INDEX idx_jobs_scheduled: (scheduled_at)                     │
└──────┬────────────────┬────────────────┬───────────────────┘
       │                │                │
       │ 1:N            │ 1:N            │ 1:N
       │                │                │
┌──────┴──────┐  ┌──────┴──────┐  ┌─────┴───────────┐
│job_executions│  │  job_logs    │  │ retry_history    │
├─────────────┤  ├─────────────┤  ├─────────────────┤
│ id (PK)     │  │ id (PK)     │  │ id (PK)         │
│ job_id (FK) │  │ job_id (FK) │  │ job_id (FK)     │
│ worker_id   │  │ level       │  │ attempt          │
│ attempt     │  │ message     │  │ error (JSON)     │
│ status      │  │ metadata    │  │ backoff_delay_ms │
│ started_at  │  │ timestamp   │  │ retried_at       │
│ completed_at│  └─────────────┘  │ reason           │
│ duration_ms  │                   └─────────────────┘
│ error (JSON) │
│ result (JSON)│
│ created_at   │
└──────────────┘

┌─────────────────┐     ┌──────────────────────┐
│     workers      │     │  worker_heartbeats   │
├─────────────────┤     ├──────────────────────┤
│ id (PK, UUID)   │────<│ worker_id (FK)       │
│ hostname        │     │ id (PK, UUID)        │
│ pid             │     │ timestamp             │
│ version         │     │ active_jobs           │
│ started_at      │     │ metadata              │
│ last_heartbeat  │     └──────────────────────┘
│ is_alive        │
│ metadata        │
└─────────────────┘

┌─────────────────────┐
│ dead_letter_queue    │
├─────────────────────┤
│ id (PK, UUID)       │
│ job_id (FK, UNIQUE) │
│ queue_id (FK)       │
│ project_id (FK)     │
│ payload (JSON)      │
│ metadata (JSON)     │
│ last_error          │
│ attempts            │
│ dead_at             │
│ retried_at          │
│ is_retried          │
└─────────────────────┘
```
