# Technova — SmartStore AI

Multi-tenant online store builder powered by **React + TypeScript** and **Django REST Framework**. Shop owners create a store, upload CSV or Excel sheets with flexible column names with automatic column matching, publish their shop to `/store/{slug}` under one shared deployment, manage orders, and ask store-scoped questions through an AI assistant backed by Groq.

---

## Live Links

- **Frontend App (Vercel):** https://technova-olive-two.vercel.app
- **Backend API & Swagger Docs (Render):** https://technova-api-ain7.onrender.com/api/docs/
- **OpenAPI Schema:** https://technova-api-ain7.onrender.com/api/schema/

> **Verification note:** After merging to `main`, the project owner tested login, private shop access, COD checkout, order status updates, price updates, and the AI assistant on the live site.

---

## What It Does

### For Store Owners
- **Overview Dashboard:** Displays store count, 30-day revenue, order totals, low-stock alerts, and quick store navigation (`Overview`, `My Store`, `AI Assistant`).
- **4-Step Store Setup Wizard:** Captures shop name, phone, country, and logo; imports `.csv` or `.xlsx` catalogs of any column layout (auto-matching headers, letting owners adjust mappings, and confirming creation of missing categories); previews the storefront; and publishes with a copyable/shareable `/store/{slug}` URL and QR code.
- **Inventory & Orders Management:** Inline price and stock editing, category filtering, store-level fulfilment status tracking (`placed -> confirmed -> processing -> shipped -> delivered / cancelled`), COD collection confirmation, and customer order history.
- **Store-Scoped AI Assistant:** Sends compact, tenant-isolated store inventory and order summaries to **Groq** (`openai/gpt-oss-120b`), with strict server-side membership checks, rate limiting (`10/min`), and timeout/error handling.

### For Customers (`/store/{slug}`)
- Browse published storefronts with custom themes, search, and category filters.
- Add items to a cart persisted in browser `localStorage` across page refreshes, with live quantity controls and stock guards.
- Place **Cash on Delivery (COD)** orders (or optional test **Razorpay** payments when keys are configured) with server-verified pricing, atomic `SELECT FOR UPDATE` stock reservation, and UUID `Idempotency-Key` deduplication.

---

## Screenshots

Captured locally on `http://localhost:8080` using synthetic sample data only:

| Owner Overview Dashboard | 4-Step Create Store Wizard (Flexible CSV Import) |
|---|---|
| ![Overview Dashboard](docs/screenshots/overview.png) | ![Create Store Wizard](docs/screenshots/create-store-wizard.png) |

| Published Storefront (`/store/{slug}`) with Cart | OpenAPI 3 / Swagger UI (`/api/docs/`) |
|---|---|
| ![Shop Page with Cart](docs/screenshots/shop-cart.png) | ![API Docs](docs/screenshots/api-docs.png) |

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18.3, TypeScript 5.7, Vite 6.0, Lucide React |
| **Backend API** | Python 3.12 / 3.14, Django 5.2.19, Django REST Framework 3.18.3, `djangorestframework-simplejwt` 5.5.1, `drf-spectacular` 0.30.0 |
| **Database** | TiDB Cloud Serverless (production, MySQL wire protocol over TLS via `PyMySQL`), MySQL 8.0 (local Docker demo) |
| **Media & Assets** | Cloudinary (`django-cloudinary-storage`) in production; local `MEDIA_ROOT` in dev/demo |
| **AI & Payments** | Groq API (`openai/gpt-oss-120b` via `httpx`), Razorpay test mode (optional; COD always enabled) |
| **Local LB Demo** | Docker Compose, Nginx (`nginx:alpine`), 2 Gunicorn/Django replicas, Redis 7 (`redis:7-alpine`), MySQL 8.0 |

---

## Architecture

> **Production vs. Local Demo Scope:** Multi-replica **Nginx load balancing** and **Redis-backed shared caching/rate limiting** were built and verified **only in the local Docker Compose demo** ([compose.lb.yaml](compose.lb.yaml)). The live production deployment runs Vercel (React SPA), a single Render backend service (using `LocMemCache` without external Redis), TiDB Cloud Serverless, Cloudinary, and Groq.

```mermaid
flowchart TB
    Client["Browser / API Client"]
    Proxy["Nginx Reverse Proxy (:8080, Local Demo)<br/>Round-robin /api/ | SPA /*"]

    subgraph LocalOrProd["Application & Data Tier"]
        API1["Django + Gunicorn Replica 1<br/>(X-Replica-Id: django-replica-1)"]
        API2["Django + Gunicorn Replica 2 (Local Demo)<br/>(X-Replica-Id: django-replica-2)"]
        Web["React Build (Vercel in Prod / web container locally)<br/>Routes / and /store/{slug}"]
        Redis[("Redis 7 (Local Demo) / LocMemCache (Render Free)<br/>Public GET Cache & Shared Rate Limits")]
        DB[("TiDB Cloud Serverless (Prod) / MySQL 8.0 (Local Demo)<br/>Stores, Products, Atomic Stock & JWT Blacklist")]
    end

    Ext["External Services<br/>Cloudinary Media | Groq LLM | Razorpay"]

    Client --> Proxy
    Proxy -->|"/* (SPA)"| Web
    Proxy -->|"/api/, /admin/, /media/"| API1
    Proxy -->|"/api/, /admin/, /media/"| API2
    API1 <--> Redis
    API2 <--> Redis
    API1 <--> DB
    API2 <--> DB
    API1 -.-> Ext
    API2 -.-> Ext
```

Further details on caching, spoof-resistant proxy rate limiting (`TrustedProxyScopedRateThrottle`), indexes, failover rules (no automatic `POST` retry), and database ER diagrams are in [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md) and [docs/architecture/DATABASE_DESIGN.md](docs/architecture/DATABASE_DESIGN.md).

---

## How to Run Locally

### Option 1: Docker Compose Load-Balanced Demo (Nginx + 2 Replicas + MySQL + Redis)
Uses isolated local Docker volumes (`technova_lb_mysql` / `technova_lb_media`) and never touches production databases or keys:

```powershell
docker compose -f compose.lb.yaml up --build -d
```

- **App & Storefronts:** http://localhost:8080/
- **API Docs (Swagger UI):** http://localhost:8080/api/docs/
- **Verify round-robin & failover (`api-1` stopped):** see demo commands in [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md).
- **Stop & clean up:** `docker compose -f compose.lb.yaml down`

### Option 2: Standard Local Dev (Backend + Vite Dev Server)
1. Copy `backend/.env.example` to `backend/.env` and fill in your local MySQL/TiDB variables (`DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`) plus optional `GROQ_API_KEY` (never commit `.env`). `backend/config/settings.py` automatically loads `backend/.env` on startup via `python-dotenv`, and raises an error if `DB_NAME` is unset.
2. Start backend and frontend:

```powershell
# Terminal 1 — Backend
cd backend
python -m pip install -r requirements.txt
python manage.py migrate
python manage.py runserver 127.0.0.1:8000

# Terminal 2 — Frontend
cd frontend/smartstore-ai-react
npm install
npm run dev
```

Frontend runs at http://localhost:5173/ (defaulting `API_BASE` to `http://127.0.0.1:8000/api` in local dev).

---

## Verification & Tests

The following automated checks were run and verified on the `system-design` merge (`390931a`):

- **Backend unit & integration tests:** `python manage.py test` — **96 tests passed** (`OK`, covering tenant isolation, auth/JWT refresh/blacklist, flexible CSV/XLSX import, checkout concurrency/idempotency, Razorpay webhook signatures, Groq assistant errors, OpenAPI schema/pagination/errors, indexes, store-scoped cache + unpublish eviction, and proxy rate-limit enforcement).
- **Frontend build:** `npm run build` (`tsc -b && vite build --configLoader runner`) — passed with 0 errors.
- **OpenAPI validation:** `python manage.py spectacular --validate --fail-on-warn --file NUL` — passed with 0 errors and 0 warnings.
- **MySQL 8.0 migration check:** Applied all migrations from `0001` through `0007_query_performance_indexes` on a clean temporary MySQL 8.0 database (`makemigrations --check --dry-run` reported `No changes detected`), verified composite indexes via `SHOW INDEX`, and dropped the temporary database.

---

## Team & Hackathon Context

- **Team:** Technova
- **Event:** Cyber 4.0 Hackathon
- **Role:** Backend Developer

> *Note: Production deployment and several features (multi-tenant hardening, flexible spreadsheet import, system design optimizations, and UI polish) were completed after the hackathon.*
