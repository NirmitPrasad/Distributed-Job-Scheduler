# Codity — Architecture Diagram

```
                    ┌─────────────────────────────────────┐
                    │         Next.js Dashboard            │
                    │         (Port 3000)                  │
                    │                                      │
                    │  - Auth pages                        │
                    │  - Queue management UI               │
                    │  - Job explorer & filters             │
                    │  - Worker status view                 │
                    │  - DLQ view with retry                │
                    │  - Live charts via polling + WS      │
                    └────────────┬────────────────────────┘
                                 │
                         REST API + WebSocket
                                 │
                    ┌────────────▼────────────────────────┐
                    │         Express API Server           │
                    │         (Port 3001)                  │
                    │                                      │
                    │  - JWT Auth (access + refresh)        │
                    │  - Org / Project / Queue CRUD         │
                    │  - Job creation (5 types)             │
                    │  - Job lifecycle management            │
                    │  - DLQ endpoints                      │
                    │  - Worker status endpoints             │
                    │  - Rate limiting                      │
                    │  - Request correlation IDs             │
                    │  - Structured logging (pino)          │
                    │  - WebSocket broadcast                 │
                    └────────────┬────────────────────────┘
                                 │
                         Prisma Client
                                 │
                    ┌────────────▼────────────────────────┐
                    │         PostgreSQL 16                 │
                    │                                      │
                    │  - Users, Orgs, Projects              │
                    │  - Queues (with retry config)         │
                    │  - Jobs (hot-path index)              │
                    │  - JobExecutions, RetryHistory        │
                    │  - WorkerHeartbeats                   │
                    │  - DeadLetterQueue                    │
                    │  - IdempotencyKeys                    │
                    │  - LISTEN/NOTIFY for low-latency      │
                    └────────────┬────────────────────────┘
                                 │
                         Prisma Client
                                 │
                    ┌────────────▼────────────────────────┐
                    │       Worker Service(s)               │
                    │       (Port 3002 per instance)        │
                    │                                      │
                    │  - Atomic claim (SKIP LOCKED)         │
                    │  - Concurrent job execution            │
                    │  - Heartbeat reporting                  │
                    │  - Graceful shutdown (SIGTERM)          │
                    │  - Retry engine with backoff            │
                    │  - DLQ on max retries                   │
                    │  - Structured execution logs             │
                    │  - Idempotency key checking              │
                    └──────────────────────────────────────┘

Communication Flow:
──────────────────
1. Dashboard → API:  REST (JWT auth)
2. API → DB:         Prisma (direct SQL queries)
3. Worker → DB:      Prisma (SKIP LOCKED transactions)
4. API → Dashboard:  WebSocket (live job/worker events)
5. Worker → API:     Health checks (optional)

Scaling:
────────
- API: Horizontal behind load balancer
- Worker: `docker-compose up --scale worker=3`
- DB: Vertical (connection pooling via PgBouncer)
- Dashboard: Static deploy (Vercel, etc.)
```
