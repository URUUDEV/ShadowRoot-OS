# Local Development Setup Instructions

## Prerequisites

- **Node.js**: `>= 22.0.0` (verified on `v24.14.1`) and **npm** `>= 10.0.0`
- **PostgreSQL 18**: Installed locally (verified on `18.3`) OR Docker (`infra/docker/docker-compose.yml` using `pgvector/pgvector:pg18`, `redis:7-alpine`, `minio`, and `otel-collector`)
- **Supabase Project or Local Supabase CLI** (required only for interactive `/login` browser authentication)

## 1. Install Dependencies

```bash
npm install
```

## 2. Configure Local Environment Variables

Copy `.env.development.example` to `.env.local` (for Next.js) or `.env` (for Docker/worker):

```bash
cp .env.development.example .env.local
```

Replace placeholder passwords and Supabase URL/anon key with your local or dev project values. Never commit `.env` or `.env.local`.

## 3. Start Local Backing Services

### Option A: Docker Compose (Recommended when Docker Desktop / Engine is available)
```bash
docker compose -f infra/docker/docker-compose.yml up -d postgres redis minio minio-init otel-collector
```
Docker Compose automatically initializes `shadowroot_app`, `shadowroot_worker`, `shadowroot_migrator`, and `shadowroot_readonly` via `infra/docker/postgres-init/01-roles.sql`.

### Option B: Local PostgreSQL 18 Installation
```bash
psql "$DATABASE_DIRECT_URL" -f infra/docker/postgres-init/01-roles.sql
```

## 4. Apply Database Migrations

```bash
npm run db:migrate
```

## 5. Run Verification & Start Applications

```bash
npm run typecheck
npm run lint
npm run security:secrets
npm test
npm run dev --workspace=@shadowroot/web
```
