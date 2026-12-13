# System Design Architecture — Technova (SmartStore AI)

> **Scope note:** Production runs on **Vercel** (React SPA), **Render** (single Django + Gunicorn service), **TiDB Cloud Serverless** (MySQL 8.0-compatible), **Cloudinary** (uploaded logos/banners), and **Groq** (`openai/gpt-oss-120b`). The multi-replica Nginx + Redis + MySQL Docker Compose stack (`compose.lb.yaml`) is a **local demonstration environment only** and does not alter Render or Vercel deployments.

---

## 1. High-Level Architecture Diagram

```mermaid
flowchart TB
    Browser["Browser / API Client"]
    Proxy["Nginx Reverse Proxy (:8080)<br/>Round-robin /api/ | SPA /*"]

    subgraph AppTier["Stateless Django REST Replicas (Local Demo)"]
        API1["Django + Gunicorn<br/>api-1 (X-Replica-Id: django-replica-1)"]
        API2["Django + Gunicorn<br/>api-2 (X-Replica-Id: django-replica-2)"]
    end

    SPA["React Build Static Container (web)<br/>SPA catch-all try_files -> index.html"]
    Redis[("Redis 7<br/>Public Store Cache & Shared Rate Limits")]
    DB[("MySQL 8.0 (Local Demo) / TiDB Cloud (Prod)<br/>ACID Storage, JWT Blacklist, Stock Locks")]
    Ext["External APIs (Prod / Configured)<br/>Cloudinary Media | Groq LLM | Razorpay"]

    Browser -->|"HTTP :8080"| Proxy
    Proxy -->|"/* (SPA & assets)"| SPA
    Proxy -->|"/api/, /admin/, /media/ (round-robin)"| API1
    Proxy -->|"/api/, /admin/, /media/ (round-robin)"| API2
    API1 <-->|"Public GET cache + throttle counters"| Redis
    API2 <-->|"Public GET cache + throttle counters"| Redis
    API1 <-->|"SQL + SELECT FOR UPDATE"| DB
    API2 <-->|"SQL + SELECT FOR UPDATE"| DB
    API1 -.-> Ext
    API2 -.-> Ext
```

---

## 2. Implemented System Design Concepts

### 2.1 Consistent REST API & OpenAPI Docs (`/api/docs/`)
- **Files:** `backend/config/api_exceptions.py`, `backend/config/pagination.py`, `backend/config/settings.py`, `backend/config/api_urls.py`
- **Uniform Errors (`api_exception_handler`):** Every DRF exception guarantees `detail`, `status_code`, and `code` keys alongside field validation errors, while preserving legacy status codes (`400` validation, `401` auth, `404` missing/unpublished, `409` stock/status/idempotency conflict, `429` rate limit, `502`/`503`/`504` external gateway errors).
- **Non-Breaking Optional Pagination (`OptionalPageNumberPagination`):** Collection views (`categories`, `products`, `store_orders`, `customer_orders`) return plain arrays by default so the React frontend works unchanged, and return paginated `{count, next, previous, results}` when `?page=` or `?page_size=` (max `100`) is provided. `/api/stores/` supports `?page=` and `?page_size=` as well.
- **OpenAPI 3 Schema & Swagger UI:** Generated cleanly via `drf-spectacular` at `/api/schema/` and interactive Swagger UI at `/api/docs/` (`spectacular --validate --fail-on-warn` passes with 0 errors and 0 warnings).

### 2.2 Data Model, Multi-Tenant Isolation & Query Indexes
- **Files:** `backend/apps/stores/models.py`, `backend/apps/stores/migrations/0007_query_performance_indexes.py`, `docs/architecture/DATABASE_DESIGN.md`
- **Multi-Tenancy:** Shared schema discriminated by `store_id` (`Membership` table enforces per-store roles: `owner`, `admin`, `editor`, `viewer`).
- **Non-Redundant Composite Indexes (added in `0007_query_performance_indexes`):**
  - `Product(store, is_demo, is_active)` — public catalog & owner analytics/assistant queries.
  - `Order(store, is_demo, -created_at)` — store order feed and 30-day revenue window.
  - `Order(store, is_demo, status)` — pending order counts in analytics.
  - `Order(customer, is_demo, -created_at)` — `/api/orders/my/` customer order history.
  - Existing unique indexes (`Store.slug`, `Order.order_number`, `Order.idempotency_key`, `Membership(store, user)`, `Category(store, name)`, `Product(store, sku)`) were intentionally not duplicated.
- **Full ER Diagram:** Maintained in [`docs/architecture/DATABASE_DESIGN.md`](./architecture/DATABASE_DESIGN.md).

### 2.3 Store-Scoped Public Read Caching & Invalidation
- **Files:** `backend/apps/stores/cache_utils.py`, `backend/apps/stores/signals.py`, `backend/apps/stores/views.py`, `backend/apps/stores/order_views.py`
- **Backend Selection:** Uses `django.core.cache.backends.redis.RedisCache` when `REDIS_URL` is configured, falling back to `LocMemCache` when unset.
- **What Is Cached:** Only `GET /api/public/stores/<slug>/` and `GET /api/public/stores/<slug>/products/<pk>/` with short TTL (`PUBLIC_CACHE_TTL`, default `60s`), keyed by store slug, per-store version (`public_store_v:{slug}`), and request scheme/host hash. Responses emit `X-Cache: MISS` / `X-Cache: HIT` with `Cache-Control: no-cache`.
- **What Is Never Cached:** Authenticated/private endpoints (`/api/stores/`, `/analytics/`, `/orders/`, `/ai/chat/`, `/auth/me/`) and `404` responses.
- **Immediate Invalidation:** Model signals (`Store`, `Category`, `Product` save/delete) and explicit `invalidate_store_cache` calls on stock changes (`checkout`, `fail_payment`, `cancel_customer_order`, `update_order_status`) advance `public_store_v:{slug}` immediately and on transaction commit, so product edits, stock updates, and `DELETE /api/stores/<slug>/publish/` unpublishing take effect on the very next request.

### 2.4 Stateless Application Replicas & Spoof-Resistant Rate Limiting
- **Files:** `backend/config/throttling.py`, `backend/config/middleware.py`, `backend/config/settings.py`
- **Zero Per-Process User State:** Authentication uses stateless JWT (`rest_framework_simplejwt`) + DB blacklist; cart lives in browser `localStorage`; checkout deduplication uses DB-persisted `Order.idempotency_key`; throttles and public cache live in shared `CACHES['default']` (Redis in Docker Compose).
- **Proxy-Aware Rate Limiting (`TrustedProxyScopedRateThrottle`):**
  - Only trusts `X-Forwarded-For` when `REMOTE_ADDR` belongs to `TRUSTED_PROXY_CIDRS`.
  - Behind Nginx, reads right-to-left (`[-TRUSTED_PROXY_COUNT]`) where Nginx appends the real TCP peer IP, preventing attackers from bypassing limits with fake leftmost `X-Forwarded-For` headers.
- **Replica Tracing:** `ReplicaHeaderMiddleware` adds `X-Replica-Id` (`REPLICA_ID` env var or container hostname) to every response.
- **Production HTTPS Preservation:** `build_security_settings(...)` keeps `SECURE_SSL_REDIRECT=True`, HSTS (`31536000s`), and secure cookies unchanged in production (`DJANGO_DEBUG=false`). Disabling HTTP redirects is gated strictly behind `ALLOW_INSECURE_HTTP_DEMO=true` **and** empty `RENDER_EXTERNAL_HOSTNAME`.

### 2.5 Local Load Balancing & Traffic Routing (`compose.lb.yaml`)
- **Files:** `compose.lb.yaml`, `deploy/nginx/default.conf`, `deploy/nginx/web-spa.conf`
- **Services:** `nginx` (`:8080`), `api-1`, `api-2`, `web` (React build), `db` (`mysql:8.0`), `redis` (`redis:7-alpine`).
- **Routing:** `/api/` (plus `/admin/`, `/media/`) proxy round-robin to `api-1` and `api-2` with `X-Replica-Id` and `X-Upstream-Addr`; all other paths route to `web` with SPA `try_files` fallback.
- **Failover Without Duplicate Orders:** Nginx sets `proxy_next_upstream error timeout http_502 http_503 http_504;` **without** `non_idempotent`, so safe `GET` requests fail over automatically if one replica stops, whereas `POST` requests (like checkout) are **not** retried blindly across replicas.

---

## 3. How to Run & Demo Locally

Start the full local stack (uses temporary Docker volumes `technova_lb_mysql` / `technova_lb_media`, never production TiDB/Cloudinary):

```powershell
docker compose -f compose.lb.yaml up --build -d
```

### Verify Round-Robin, Caching, SPA Routing & Failover

```powershell
# 1. React frontend & SPA route work through Nginx (:8080)
(Invoke-WebRequest http://localhost:8080/ -UseBasicParsing).StatusCode
(Invoke-WebRequest http://localhost:8080/store/sample-slug -UseBasicParsing).StatusCode

# 2. Round-robin /api/ requests alternate between api-1 and api-2
1..6 | ForEach-Object {
  $r = Invoke-WebRequest http://localhost:8080/api/health/ -UseBasicParsing
  "Req $_ -> X-Replica-Id=$($r.Headers['X-Replica-Id']) | X-Upstream-Addr=$($r.Headers['X-Upstream-Addr'])"
}

# 3. Stop one replica and verify GET traffic continues seamlessly on the survivor
docker compose -f compose.lb.yaml stop api-2
1..4 | ForEach-Object {
  $r = Invoke-WebRequest http://localhost:8080/api/health/ -UseBasicParsing
  "After stopping api-2, Req $_ -> X-Replica-Id=$($r.Headers['X-Replica-Id'])"
}

# 4. Restart the stopped replica and clean up when finished
docker compose -f compose.lb.yaml start api-2
docker compose -f compose.lb.yaml down
```

---

## 4. Known Limits & Production vs. Local Differences

| Area | Local Demo (`compose.lb.yaml`) | Production (`Render` + `Vercel` + `TiDB`) |
|---|---|---|
| Transport Security | Plain HTTP on `:8080` (`ALLOW_INSECURE_HTTP_DEMO=true`) | HTTPS terminated at Render/Vercel (`SECURE_SSL_REDIRECT=True`, HSTS enabled) |
| Cache & Rate Limits | Shared `redis:7-alpine` container across 2 replicas | Free-tier Render runs 1 instance (`REDIS_URL` unset -> `LocMemCache` unless external Redis provisioned) |
| Media Uploads | Docker volume `technova_lb_media` shared between `api-1` and `api-2` | Cloudinary (`CLOUDINARY_CLOUD_NAME`, `API_KEY`, `API_SECRET`) |
| Database | Local `mysql:8.0` container (`DB_SSL_VERIFY_CERT=false`) | TiDB Cloud Serverless over TLS (`DB_SSL_VERIFY_CERT=true` + CA bundle) |
| Database Failover | Single MySQL container (`db`) — not clustered | TiDB Cloud Serverless manages distributed storage replication |
| POST Retries | Nginx refuses to auto-retry `POST` on failure; clients use `Idempotency-Key` UUID for safe manual retry | Browser/checkout generates UUID `Idempotency-Key` enforced transactionally in Django |
