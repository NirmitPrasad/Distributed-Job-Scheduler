# Codity

Production-inspired distributed job scheduling platform built with TypeScript, Express, PostgreSQL, and Next.js.

## Quick Start

### Prerequisites
- Node.js 22+
- Docker & Docker Compose
- npm 10+

### 1. Install dependencies
```bash
npm install
```

### 2. Copy environment file
```bash
cp .env.example .env
```

### 3. Start the stack
```bash
docker-compose up -d
```

This starts:
- **PostgreSQL** on port 15432
- **API** on port 3001 (auto-seeds on first boot)
- **Worker** (1 instance by default)
- **Dashboard** on port 3000

On first boot, the API automatically:
1. Pushes the Prisma schema to Postgres
2. Seeds the database with realistic historical data (~200 jobs, 10 queues, 3 workers, heartbeats, DLQ entries)

### 4. Open the dashboard
Navigate to [http://localhost:3000](http://localhost:3000)

### Login Credentials
The dashboard auto-authenticates with these seeded credentials:
- **Email:** `admin@codity.dev` | **Password:** `password123`
- **Email:** `dev@codity.dev` | **Password:** `password123`

---

## Seeded Data

The database is automatically populated with realistic historical data:

| Entity | Count | Description |
|--------|-------|-------------|
| Users | 2 | Admin + developer with login credentials |
| Organizations | 2 | Acme Corp, Side Project Labs |
| Projects | 3 | E-Commerce, Analytics Pipeline, Notification Service |
| Queues | 10 | Different retry strategies, concurrency limits, priorities |
| Jobs | 200 | Spread over 24h with realistic status distribution |
| Executions | ~150 | With timing data and error details |
| Workers | 3 | 2 alive, 1 dead (heartbeat expired) |
| Heartbeats | ~4800 | Last 2 hours at 15s intervals |
| DLQ entries | ~20 | Failed jobs with retry history |
| Job logs | ~400 | Structured log lines per execution |

**Status distribution:** 55% completed, 12% queued, 10% failed, 10% dead letter, 5% scheduled, 5% running, 3% claimed

---

## Architecture

```
┌─────────────┐     ┌──────────────┐     ┌────────────┐
│  Next.js UI  │────▶│  Express API  │────▶│ PostgreSQL  │
│  (port 3000) │◀────│  (port 3001)  │◀────│ (port 5432) │
└─────────────┘     └──────────────┘     └──────┬─────┘
                                                 │
                                          ┌──────▼─────┐
                                          │   Worker    │
                                          │ (port 3002) │
                                          └────────────┘
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full diagram.

---

## Project Structure

```
codity/
├── apps/
│   ├── api/          Express REST API + auth + management
│   ├── worker/       Standalone worker service
│   └── web/          Next.js dashboard
├── packages/
│   ├── db/           Prisma schema, migrations, client
│   └── shared/       Types, enums, validation, backoff
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DESIGN_DECISIONS.md
│   └── ER_DIAGRAM.md
├── docker-compose.yml
└── turbo.json
```

---

## API Endpoints

### Auth
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/register` | Register user |
| POST | `/api/auth/login` | Login, get tokens |

### Organizations
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/organizations` | Create org |
| GET | `/api/organizations` | List user's orgs |
| GET | `/api/organizations/:id` | Get org detail |
| POST | `/api/organizations/:id/members` | Add member |

### Projects
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/projects` | Create project |
| GET | `/api/projects` | List projects |
| GET | `/api/projects/:id` | Get project detail |
| DELETE | `/api/projects/:id` | Delete project |

### Queues
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/queues` | Create queue |
| GET | `/api/queues` | List queues |
| GET | `/api/queues/:id` | Get queue detail |
| PATCH | `/api/queues/:id` | Update queue |
| POST | `/api/queues/:id/pause` | Pause queue |
| POST | `/api/queues/:id/resume` | Resume queue |
| GET | `/api/queues/:id/stats` | Queue statistics |

### Jobs
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/jobs` | Create job |
| POST | `/api/jobs/batch` | Create batch |
| GET | `/api/jobs` | List jobs (cursor pagination) |
| GET | `/api/jobs/:id` | Job detail |
| POST | `/api/jobs/:id/cancel` | Cancel job |
| GET | `/api/jobs/:id/logs` | Job logs |
| GET | `/api/jobs/:id/timeline` | Job timeline |
| POST | `/api/jobs/retry` | Retry from DLQ |
| GET | `/api/jobs/dlq/list` | List DLQ entries |

### Workers
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/workers` | List workers |
| GET | `/api/workers/:id` | Worker detail |

### Health
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Health check |
| GET | `/ready` | Readiness check (DB) |

---

## Development

```bash
# Start all services
docker-compose up

# Run API in dev mode (hot reload)
npm run dev --workspace=apps/api

# Run worker in dev mode
npm run dev --workspace=apps/worker

# Run dashboard in dev mode
npm run dev --workspace=apps/web

# Run tests
npm run test

# Run specific test suite
npx vitest run --config apps/api/vitest.config.ts
```

### Scaling Workers
```bash
docker-compose up --scale worker=3
```

---

## Job Types

| Type | Description |
|------|-------------|
| `IMMEDIATE` | Run as soon as possible |
| `DELAYED` | Run after N seconds (`delaySeconds`) |
| `SCHEDULED` | Run at specific timestamp (`scheduledAt`) |
| `RECURRING` | Cron expression (`cronExpression`) |
| `BATCH` | Group of related jobs with aggregate status |

---

## Job State Machine

```
QUEUED → SCHEDULED → CLAIMED → RUNNING → COMPLETED
                                   ↓
                                Failed → (retry) → QUEUED
                                   ↓
                          Dead Letter Queue (after max retries)
```

---

## Testing

```bash
# Unit tests (backoff, idempotency)
npm run test --workspace=packages/shared

# API integration tests
npm run test --workspace=apps/api

# Concurrency test (requires running Postgres)
npx vitest run apps/worker/src/__tests__/concurrency.test.ts
```

---

## Deployment

### Render
1. Create a PostgreSQL database
2. Deploy API as a Web Service
3. Deploy Worker as a Background Worker
4. Deploy Web as a Static Site (or Web Service)
5. Run `npx prisma migrate deploy` on API startup

### Railway
1. Add a PostgreSQL service
2. Add API service from repo root
3. Add Worker service (same build, different start command)
4. Add Web service
5. Set environment variables

---

## License

MIT
