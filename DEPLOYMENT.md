# SoleRaw Deployment Preparation

This document prepares containerized deployment of the Angular storefront and .NET 10 API. No public deployment is performed by this repository setup.

## Existing SQL Server (preserved)

The existing SQL Server container `soleraw-sqlserver` and its data volume `soleraw-sql-data` are **external** to `docker-compose.yml`. The Compose file defines only the `api` and `web` application services; it does not create, recreate, stop, or remove SQL Server or its volume.

Never run `docker compose down -v`, database resets, or destructive volume commands against this stack.

Before applying migrations to an existing database:

1. Take and verify a SQL Server backup (`.bak`) using your normal backup procedure.
2. Apply the additive Phase 7 migration only after reviewing it. Either use an idempotent generated script with `sqlcmd` or run EF Core migration update against the target database.
3. Verify the `Orders` and `OrderItems` tables and the migration history before starting the API.

The SQL Server connection is supplied to the container through `ConnectionStrings__DefaultConnection`. With the existing container's host-published port `1433`, the example uses `host.docker.internal,1433`; update it if SQL Server runs elsewhere or uses a different authentication mode.

## Required environment variables

Copy `.env.example` to `.env` in the repository root and replace placeholders. Never commit `.env`.

Required at minimum:

- `ConnectionStrings__DefaultConnection` — SQL Server connection string for the existing `SoleRawDB` database.
- `Jwt__SigningKey` — random secret with at least 32 UTF-8 bytes (for example `openssl rand -base64 48`).
- `APP_ORIGIN` — public browser origin allowed by CORS (default local Compose origin is `http://localhost:8080`).

Optional:

- `Jwt__Issuer`, `Jwt__Audience`, `Jwt__AccessTokenMinutes`
- `WEB_PORT` (host port mapped to nginx; default `8080`)
- `AdminSeed__Email`, `AdminSeed__Password`, `AdminSeed__Name` (leave blank to skip seeding)

The API also supports `Cors__AllowedOrigins__0`, `Cors__AllowedOrigins__1`, etc. for multiple origins and `HttpsRedirection__Enabled=true` if the API itself terminates TLS. In the Compose topology, nginx serves the SPA and proxies `/api/*` to the API over the private Compose network, so the browser uses same-origin `/api` requests.

## Build and run (containerized)

```bash
cp .env.example .env
# Edit .env with real values; keep it untracked.

docker compose config
docker compose build
docker compose up -d
```

The web container publishes `${WEB_PORT:-8080}` and serves the Angular SPA with history fallback. Nginx proxies `/api/` to `api:8080`.

Health checks:

- `http://localhost:8080/healthz` — nginx SPA container liveness.
- `http://localhost:8080/health` — API process liveness through nginx.
- `http://localhost:8080/health/ready` — API database readiness through nginx.

Stop only the application containers without touching SQL Server data:

```bash
docker compose down
```

## Non-containerized frontend build

The Angular production build replaces `src/environments/environment.ts` with `environment.prod.ts`, setting `apiUrl` to relative `/api`. Any static host must proxy `/api/*` to the ASP.NET Core API and rewrite unknown routes to `index.html` (existing `vercel.json` files also provide SPA rewrites).

## TLS and network notes

- The Compose web service listens on HTTP for local use. Terminate TLS in front of nginx or add certificates to the proxy for public traffic.
- The API service is not published to the host by Compose; only nginx reaches it on the private network.
- Forwarded headers are honored by the API for reverse-proxy deployments. Keep the API off the public internet and expose only the reverse proxy.
- Do not rely on the placeholder values in `.env.example`; they are not valid production credentials.
