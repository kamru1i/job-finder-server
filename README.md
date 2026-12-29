<div align="center">

# Job Finder — REST API Server

**A modular ESM Express 5 backend powering Job Finder with MongoDB 8 aggregations, `scrypt` + `jose` JWT RBAC, private Vercel Blob resume streaming, Vercel AI SDK 7 (Gemini 3.7 Flash), and scheduled job-alert digests.**

<p>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.24-339933?style=flat-square&logo=nodedotjs&logoColor=fff" alt="Node.js >=22.24" />
  <img src="https://img.shields.io/badge/Express-5.3-000000?style=flat-square&logo=express&logoColor=fff" alt="Express 5.3" />
  <img src="https://img.shields.io/badge/MongoDB-8.0-47A248?style=flat-square&logo=mongodb&logoColor=fff" alt="MongoDB 8.0" />
  <img src="https://img.shields.io/badge/Zod-4.6-3E67B1?style=flat-square" alt="Zod 4.6" />
  <img src="https://img.shields.io/badge/Vercel_AI_SDK-7.1-000000?style=flat-square&logo=vercel&logoColor=fff" alt="Vercel AI SDK 7.1" />
  <img src="https://img.shields.io/badge/Fluid_Compute-Vercel-000000?style=flat-square&logo=vercel&logoColor=fff" alt="Vercel Fluid Compute" />
  <img src="https://img.shields.io/badge/npm_audit-0_vulnerabilities-22C55E?style=flat-square" alt="npm audit 0 vulnerabilities" />
  <img src="https://img.shields.io/badge/Tests-12%2F12_Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=fff" alt="Vitest 12/12 passing" />
</p>

<p>
  <strong><a href="https://job-filder-server.vercel.app">Live REST API</a></strong>
  &nbsp;&middot;&nbsp;
  <strong><a href="https://job-finder-one-xi.vercel.app">Live Client App</a></strong>
  &nbsp;&middot;&nbsp;
  <strong><a href="https://github.com/kamru1i/job-finder-client">Client Repository</a></strong>
</p>

</div>

> **1-Click Live API Check (click to inspect live JSON in browser)**
>
> - [`GET /health`](https://job-filder-server.vercel.app/health) — Database, Vercel Blob, SMTP email, and AI Gateway readiness status
> - [`GET /categoryList`](https://job-filder-server.vercel.app/categoryList) — 10 job categories with live aggregated open-role counts
> - [`GET /allJobs?page=1&limit=5`](https://job-filder-server.vercel.app/allJobs?page=1&limit=5) — Paginated job feed with computed deadline metadata
> - [`GET /api/companies`](https://job-filder-server.vercel.app/api/companies) — Aggregated hiring companies directory

---

## Table of Contents

- [Project Overview & System Architecture](#project-overview--system-architecture)
- [API Endpoints](#api-endpoints)
- [Query Parameters (`GET /allJobs` & `GET /api/jobs`)](#query-parameters-get-alljobs--get-apijobs)
- [Example JSON Responses](#example-json-responses)
- [Security & Engineering Highlights](#security--engineering-highlights)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Local Development Setup](#local-development-setup)
- [Environment Variables](#environment-variables)
- [CI/CD & Deployment](#cicd--deployment)
- [Author](#author)

---

## Project Overview & System Architecture

The **Job Finder REST API** provides the complete backend engine for the companion **[`job-finder-client`](https://github.com/kamru1i/job-finder-client)** web application. It is organized into clean ESM route, service, middleware, config, and validation modules deployed as a single Express 5 function on **Vercel Fluid Compute**.

```mermaid
flowchart LR
  subgraph Client["Frontend SPA (Vercel — Vite 8)"]
    UI["React 19 + Tailwind CSS v4"]
    Router["React Router 7 (Lazy Routes)"]
    Charts["Recharts Analytics (Async Chunk)"]
  end

  subgraph Server["REST API (Vercel Fluid Compute — Node 24)"]
    API["Express 5 Modular API"]
    Auth["scrypt + jose HS256 JWT"]
    AI["Vercel AI SDK 7 (Gemini 3.7 Flash)"]
    Sched["Vercel Schedules (Daily Digest)"]
  end

  subgraph Services["Cloud Services"]
    DB[("MongoDB Atlas 8")]
    Blob["Private Vercel Blob Storage"]
    SMTP["Nodemailer (Gmail SMTP)"]
  end

  subgraph DevOps["CI/CD Pipeline"]
    GH["GitHub Actions (check · test)"]
    Deploy["Vercel Git Auto-Deploy"]
  end

  UI --> Router
  Router --> Charts
  UI -- "HTTPS JSON / Bearer JWT" --> API
  API --> Auth
  API --> DB
  API --> Blob
  API --> AI
  API --> SMTP
  Sched -- "POST /api/schedules/job-alerts" --> API
  GH --> Deploy
  Deploy --> Client
  Deploy --> Server
```

---

## API Endpoints

### Health & Root

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `GET` | `/` | Public | Service running message | `200` |
| `GET` | `/health` | Public | DB ping + Blob, Email & AI configuration flags | `200`, `503` |

### Authentication & Profile

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public (rate-limited) | Register a `candidate` or `recruiter` account | `201`, `400`, `409` |
| `POST` | `/api/auth/login` | Public (rate-limited) | Authenticate user and issue 7-day HS256 JWT | `200`, `400`, `401` |
| `GET` | `/api/auth/me` | Authenticated | Return current sanitized user profile | `200`, `401`, `404` |
| `PATCH` | `/api/auth/me` | Authenticated | Update name, phone, headline, company, or skills | `200`, `400`, `401`, `404` |

### Jobs, Categories & Companies

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `GET` | `/allJobs`, `/api/jobs` | Public (`optionalAuth`) | Filter, sort, search, and paginate jobs | `200` |
| `GET` | `/jobs/:id`, `/api/jobs/:id` | Public | Fetch single job with `applicationCount` & deadline flags | `200`, `400`, `404` |
| `POST` | `/api/jobs/:id/view` | Public | Increment view counter for a job posting | `200`, `400` |
| `POST` | `/addJob`, `/api/jobs` | Recruiter | Create a new job posting (`open` or `draft`) | `201`, `400`, `401`, `403` |
| `PATCH` | `/api/jobs/:id` | Recruiter | Edit job details, toggle `featuredJob`, or update status | `200`, `400`, `401`, `403`, `404` |
| `DELETE` | `/api/jobs/:id` | Recruiter | Delete job posting and cascade remove saved bookmarks | `200`, `400`, `401`, `403`, `404` |
| `GET` | `/categoryList` | Public | All 10 categories with live aggregated open `jobCount` | `200` |
| `GET` | `/api/companies` | Public | Aggregated directory of companies with open roles | `200` |
| `GET` | `/api/companies/:slug` | Public | Company profile summary and its open job listings | `200`, `404` |

### Saved Jobs (Bookmarks)

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `GET` | `/api/saved-jobs` | Authenticated | Return user's saved job IDs and enriched job documents | `200`, `401` |
| `POST` | `/api/saved-jobs/:jobId` | Authenticated | Bookmark a job posting (idempotent upsert) | `201`, `400`, `401`, `404` |
| `DELETE` | `/api/saved-jobs/:jobId` | Authenticated | Remove a saved job bookmark | `200`, `401` |

### Applications & Private Resumes

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `POST` | `/appliedJob`, `/api/applications` | Public (`optionalAuth`) | Submit application with validated PDF resume (stored privately) + email notification | `201`, `400`, `404`, `413` |
| `GET` | `/api/applications/mine` | Authenticated | Fetch candidate's applications and status timeline | `200`, `401` |
| `GET` | `/api/applications` | Recruiter | List/filter all applications (`status`, `jobId`, `search`) | `200`, `401`, `403` |
| `PATCH` | `/api/applications/:id/status` | Recruiter | Update ATS status (`Pending`–`Rejected`), add notes, email candidate | `200`, `400`, `401`, `403`, `404` |
| `GET` | `/api/applications/:id/resume` | Owner or Recruiter | Stream private PDF resume from Vercel Blob (or MongoDB fallback) | `200`, `400`, `401`, `403`, `404` |

### Newsletter, Job Alerts & Scheduler

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `POST` | `/addEmail` | Public | Subscribe to newsletter (checks duplicates) | `201`, `200`, `400` |
| `GET` | `/api/alerts` | Authenticated | List user's alerts (Recruiter `?all=true` includes subscriber count) | `200`, `401` |
| `POST` | `/api/alerts` | Public (`optionalAuth`) | Create a custom daily/weekly job alert subscription | `201`, `400` |
| `DELETE` | `/api/alerts/:id` | Owner or Recruiter | Delete a job alert subscription | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/api/schedules/job-alerts` | `CRON_SECRET` or Recruiter | Run matching digest across active alerts and send emails | `200`, `401` |

### Analytics & AI Suite

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `GET` | `/api/analytics` | Recruiter | MongoDB aggregations: KPIs, 14-day trend, category counts, ATS funnel, top viewed roles | `200`, `401`, `403` |
| `POST` | `/api/ai/match-resume` | Public (rate-limited) | Analyze PDF resume or summary vs. job (score, matched/missing skills, tips) | `200`, `400`, `404`, `429` |
| `POST` | `/api/ai/cover-letter` | Public (rate-limited) | Generate tailored cover letter for a specific job posting | `200`, `400`, `404`, `429` |
| `POST` | `/api/ai/generate-job` | Recruiter (rate-limited) | Draft job description, responsibilities, requirements & salary | `200`, `400`, `401`, `403`, `429` |

---

## Query Parameters (`GET /allJobs` & `GET /api/jobs`)

| Parameter | Type / Values | Default | Description |
| --- | --- | --- | --- |
| `search` | `string` | — | Escaped case-insensitive search across title, company, location, category & description |
| `category` | `string` | — | Exact match on `jobCategory` (e.g., `Software Development`) |
| `jobType` | `Full Time` \| `Part Time` \| `Contractual` \| `Internship` | — | Case-insensitive match on job type |
| `workMode` | `Remote` \| `Hybrid` \| `On-site` | — | Filter by work arrangement |
| `featured` | `"true"` | — | Filter featured listings only |
| `status` | `open` \| `closed` \| `draft` \| `all` | `open` | Non-recruiters are always restricted to `open` jobs |
| `company` | `string` | — | Case-insensitive match on `companyName` |
| `minSalary` | `number` | — | Minimum normalized annual salary (`salaryMax >= minSalary`) |
| `maxSalary` | `number` | — | Maximum normalized annual salary (`salaryMin <= maxSalary`) |
| `sort` | `newest` \| `deadline` \| `salary_desc` \| `salary_asc` \| `popular` | `newest` | Sort order for returned listings |
| `page` | `integer >= 1` | — | Enables paginated `{ jobs, pagination }` envelope response |
| `limit` | `integer (1..50)` | `9` *(when paged)* | Number of jobs per page (omitting both `page` & `limit` returns a plain array) |

---

## Example JSON Responses

### `200 OK` — `GET /health`

```json
{
  "status": "ok",
  "database": "connected",
  "blobConfigured": true,
  "emailConfigured": true,
  "aiConfigured": true,
  "timestamp": "2026-12-29T19:11:50.461Z"
}
```

### `200 OK` — `GET /allJobs?page=1&limit=1`

```json
{
  "jobs": [
    {
      "_id": "6713a7654225d13b229f2d7c",
      "featuredJob": false,
      "jobTitle": "Illustrator",
      "companyName": "Artworks Inc.",
      "jobType": "Part Time",
      "jobLocation": "Remote",
      "jobCategory": "Creative & Design",
      "salary": "$25 - $40 per hour",
      "deadline": "2027-02-02",
      "salaryMax": 83200,
      "salaryMin": 52000,
      "status": "open",
      "views": 194,
      "workMode": "Remote",
      "isExpired": false,
      "isClosingSoon": false,
      "daysRemaining": 35
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 1,
    "total": 51,
    "totalPages": 51
  }
}
```

### `400 Bad Request` — `GET /jobs/invalid-id`

```json
{
  "error": "Invalid job ID."
}
```

### `404 Not Found` — `GET /api/does-not-exist`

```json
{
  "error": "Route not found"
}
```

---

## Security & Engineering Highlights

- **Security Headers & CORS:** `helmet@9.0.0` sets CSP, HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cross-Origin-Resource-Policy: cross-origin`. CORS supports explicit origin allow-listing via `ALLOWED_ORIGINS` (defaults to `*` without credentials when unset).
- **Tiered Rate Limiting:** `express-rate-limit@8.7.6` enforces `150 req / 15m` globally, `25 req / 15m` on auth endpoints, and `20 req / 15m` on AI endpoints (automatically skipped when `NODE_ENV=test`).
- **LFI / SSRF & PDF Hardening:** Resumes must arrive as strict `data:application/pdf;base64,` payloads, pass `%PDF-` magic-byte checks and a `3 MB` cap, use sanitized filenames, and attach as raw `Buffer` contents. Nodemailer enforces `disableFileAccess: true` and `disableUrlAccess: true`.
- **Auth & Cryptography:** Passwords hashed via Node's native `crypto.scrypt` with random 16-byte salts and verified with `crypto.timingSafeEqual`. Stateless HS256 JWTs signed/verified with `jose@6.3.1`. Timing-safe check for `CRON_SECRET`.
- **Validation & Resilience:** Strict **Zod `4.6.7`** schemas validate every write payload. Express 5 propagates async rejections natively into the centralized error handler.
- **Database & Serverless Lifecycle:** Cached singleton `MongoClient` (`mongodb@8.0.0`) with `encodeURIComponent` URI escaping, startup indexes (unique user email, compound unique saved job, jobs/applications/alerts indexes), and graceful `SIGTERM` shutdown for **Vercel Fluid Compute**.
- **AI Gateway Graceful Fallback:** `ai@7.1.22` (`generateText` + `Output.object`) calls `google/gemini-3.7-flash` with native PDF file-part support when Vercel OIDC / AI Gateway credentials exist, and cleanly falls back to a deterministic keyword/rubric analyzer returning `mode: "smart-analyzer"` when offline.
- **Verified Quality:** `npm audit` → **0 vulnerabilities** · `npm test` → **12/12 Vitest + Supertest tests passing**.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Runtime & Framework** | Node.js `>=22.24.0` (prod `24.x`, ESM), Express `5.3.0`, CORS `2.8.6`, Dotenv `18.0.10` |
| **Database & Storage** | MongoDB Node Driver `8.0.0` (MongoDB Atlas), `@vercel/blob` `3.0.1` (Private Store + MongoDB fallback) |
| **Auth, Security & Validation** | `jose` `6.3.1`, Node `crypto.scrypt`, Helmet `9.0.0`, `express-rate-limit` `8.7.6`, Zod `4.6.7` |
| **AI & Email** | Vercel AI SDK `7.1.22` (`google/gemini-3.7-flash` via AI Gateway), Nodemailer `11.4.1` (Gmail SMTP) |
| **Testing & Dev Tools** | Vitest `5.1.2`, Supertest `7.3.2`, Nodemon `3.1.15` |
| **Hosting, Scheduling & CI** | Vercel Functions (`Fluid Compute`), Vercel Schedules, GitHub Actions |

---

## Project Structure

```text
job-finder-server/
├── .github/
│   └── workflows/
│       └── ci.yml                   # GitHub Actions: npm ci, node --check, npm test
├── scripts/
│   └── cleanup-and-seed.js          # DB cleanup, normalization, indexes & demo seed
├── src/
│   ├── config/
│   │   └── db.js                    # Cached MongoDB singleton, indexes & shutdown
│   ├── middleware/
│   │   ├── auth.js                  # extractBearerToken, optionalAuth, requireAuth, requireRole
│   │   ├── logger.js                # Structured JSON request logger
│   │   └── rateLimit.js             # Tiered API, Auth & AI rate limiters
│   ├── routes/
│   │   ├── ai.js                    # Match score, cover letter & job circular endpoints
│   │   ├── alerts.js                # Newsletter, custom alerts & scheduled digest runner
│   │   ├── analytics.js             # Recruiter KPI & chart aggregations
│   │   ├── applications.js          # Apply, candidate history, ATS updates & PDF stream
│   │   ├── auth.js                  # Register, login & profile endpoints
│   │   ├── categories.js            # Categories with live open-role aggregation
│   │   ├── jobs.js                  # Jobs CRUD, filters, pagination, views & companies
│   │   └── savedJobs.js             # Authenticated job bookmark endpoints
│   ├── services/
│   │   ├── ai.js                    # Vercel AI SDK 7 + smart rubric fallback
│   │   ├── auth.js                  # scrypt hashing & jose HS256 JWT helpers
│   │   ├── email.js                 # Hardened Nodemailer delivery helpers
│   │   └── storage.js               # Private Vercel Blob + MongoDB fallback storage
│   └── utils/
│       └── validation.js            # Zod schemas, PDF/salary/deadline/slug validators
├── tests/
│   └── api.test.js                  # Vitest + Supertest unit & HTTP guard suite
├── .env.example                     # Environment variable template (no real secrets)
├── index.js                         # Express 5 app entrypoint & Vercel export
├── package.json                     # ESM package config & scripts
└── vercel.json                      # Fluid Compute & daily Vercel Schedule config
```

---

## Local Development Setup

### Prerequisites

- **Node.js** `>= 22.24.0` (production runs on `24.x`)
- **npm** `>= 10`
- MongoDB Atlas cluster (or local MongoDB URI)

### Installation & Commands

```bash
# 1. Clone the repository
git clone https://github.com/kamru1i/job-finder-server.git
cd job-finder-server

# 2. Install dependencies
npm install

# 3. Configure environment variables
cp .env.example .env
# Fill in DB_USER, DB_PASS, GMAIL_USER, GMAIL_PASS, AUTH_SECRET, CRON_SECRET

# 4. Run in development mode (with auto-reload)
npm run dev
```

Available scripts:

| Command | Description |
| --- | --- |
| `npm run dev` | Starts server with Nodemon auto-reload |
| `npm start` | Runs `node index.js` directly |
| `npm test` | Runs Vitest + Supertest test suite (`tests/api.test.js`) |
| `npm run seed:cleanup` | Cleans corrupt/test docs, normalizes jobs, ensures indexes & demo accounts |

---

## Environment Variables

Configure these in `.env` locally or in Vercel Project Settings → Environment Variables (see `.env.example`):

| Variable | Description | Example / Default |
| --- | --- | --- |
| `PORT` | Local HTTP listener port | `5000` |
| `DB_USER` | MongoDB Atlas database username | `your_mongodb_username` |
| `DB_PASS` | MongoDB Atlas database password | `your_mongodb_password` |
| `GMAIL_USER` | Gmail sender/recipient address for Nodemailer | `your_gmail_address` |
| `GMAIL_PASS` | Gmail App Password for SMTP auth | `your_gmail_app_password` |
| `AUTH_SECRET` | Secret for HS256 JWT signing/verification (min 16 chars, 32-byte random recommended) | `replace_with_32_byte_random_base64url_secret` |
| `CRON_SECRET` | Bearer secret protecting `POST /api/schedules/job-alerts` | `replace_with_32_byte_random_base64url_secret` |
| `ALLOWED_ORIGINS` | Optional comma-separated allowed frontend origins | *(defaults to `*` when omitted)* |
| `BLOB_READ_WRITE_TOKEN` | Private Vercel Blob token (auto-injected when connected on Vercel; optional locally) | *(auto-provisioned on Vercel)* |
| `AI_GATEWAY_API_KEY` | Optional local key for Vercel AI Gateway (Vercel OIDC handles prod auth automatically) | *(optional locally)* |

---

## CI/CD & Deployment

- **Continuous Integration (`.github/workflows/ci.yml`):** Runs automatically on every push and pull request to `main` using Node.js `24`:
  1. `npm ci`
  2. `node --check index.js`
  3. `npm test`
- **Production Hosting (Vercel):** Connected directly to `kamru1i/job-finder-server` (`main` branch) running on **Express + Fluid Compute** (`Node.js 24.x`, `300s` default timeout).
- **Scheduled Job Alerts (`vercel.json`):** Declares a `daily-job-alerts` Vercel Schedule (`0 9 * * *` UTC) targeting `POST /api/schedules/job-alerts` protected by `CRON_SECRET`.

---

## Author

**Kamrul Islam** — Full-Stack Web Developer

- GitHub: [@kamru1i](https://github.com/kamru1i)
- Live REST API: [job-filder-server.vercel.app](https://job-filder-server.vercel.app)
- Live Client App: [job-finder-one-xi.vercel.app](https://job-finder-one-xi.vercel.app)
- Client Repository: [kamru1i/job-finder-client](https://github.com/kamru1i/job-finder-client)
