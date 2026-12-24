# Charis

A wardrobe operating system. Digitize your closet once — get AI-powered outfit verdicts, generate combinations from your real wardrobe, plan trip packing lists, and track how you actually wear your clothes over time.

Built in public. Every phase documented on [YouTube](https://www.youtube.com/playlist?list=PLSv-9lHajHEs).

---

## HackTheFashion Global'26

**Track:** Styling & Wardrobe

Most try-on tools show you one garment from one shop. Charis dresses you in a whole outfit from clothes you already own, then tells you whether something new is worth buying.

**Try on a whole outfit.** The [Clothsy AI](https://api.clothsyai.fabricvton.com) try-on API renders one garment per call. Charis chains the calls: trousers go on your photo, the shirt goes on that result, then shoes, then a coat.

**Swap one piece without starting over.** Every layer is remembered by your photo plus the clothes under it. Change only the jacket and the shirt, trousers and shoes are reused, so you wait for one render instead of four and spend one credit instead of four.

**Buy it or skip it.** Add a jacket from a shop. Charis checks for near-duplicates in your wardrobe, counts the complete outfits it would make with what you own, and works out cost per wear from how often you really wear that kind of piece. The verdict is arithmetic on your own data, and it shows its reasons.

**Count what you didn't spend.** Decide against something and its price goes on a running total in Analytics. Only things you checked and turned down yourself are counted.

**Try it in one click.** "Try the demo" on the login page opens a private wardrobe of 16 pieces with four months of wear history. No sign-up, and it is wiped after a day.

**From any page.** Outfits ranked by the styling engine, saved outfits and wardrobe pieces all have a "See it on me" button. "Pick the pieces I never wear" builds a look from what has been sitting in your closet.

### How the try-on works

```
photo + consent ─► resized, metadata removed ─► POST /images
                                                    │ person image
        ┌───────────────────────────────────────────┘
        ▼
  next layer ──► rendered before? ── yes ──► reuse it, no wait and no credit
        ▲              │ no
        │              ▼
        │        POST /tryons ─► GET /tryons/{id} until done
        └────────── the result becomes the person image
```

- A look is a small state machine in Postgres (`backend/apps/tryon/services.py`). Each poll from the browser moves it forward, so there is no extra worker to keep running and a dropped connection loses nothing.
- A database lease stops two polls from starting the same render. Retries reuse the same idempotency key.
- If one garment fails, it is skipped and the rest of the outfit still finishes.
- Consent is checked before the photo is read. Charis never stores your photo, and every result is labelled "AI-generated try-on".
- The consent box says what Clothsy does with photos: it keeps them for 90 days and uses them to train its AI.

### What was built for the hackathon

Charis existed before the hackathon: the wardrobe, outfit engine, trip planner, social feed, analytics and style advisor. This branch, `hackthefashion-2026`, adds:

- The fitting room: `backend/apps/tryon/` and `frontend/src/app/fitting-room/`
- The buy-or-skip check: `backend/apps/tryon/decision.py`
- The one-click demo wardrobe: `backend/apps/accounts/demo.py`
- Garment colours read from the garment instead of the floor behind it: `backend/apps/wardrobe/garment_color.py`
- Dresses, bags and seasons in the outfit engine, which previously only handled separates
- Public outfit links, incoming friend requests, a privacy page, and "See it on me" across the app
- Fixes across the older code: expired sessions renew themselves, email addresses are no longer shown to other users, long lists load fully, and placeholder data is gone

The demo clothes are photos from the [clothing dataset](https://github.com/alexeygrigorev/clothing-dataset) by Alexey Grigorev and contributors, released under CC0.

---

## What it does

**Fitting room** — See a full outfit on your own photo, and check a shop item against your wardrobe before you buy it.

**Styling verdict** — Upload outfit images, describe the occasion, and get a Gemini vision verdict on whether the outfit works, what is clashing, and how confident the AI is.

**Outfit generator** — Build full outfits from your existing wardrobe given an occasion and formality level. The styling service uses a backtracking constraint-satisfaction algorithm plus a weighted compatibility graph before the worker reranks the strongest candidates with Gemini vision.

**Trip packing list** — Add a trip with multiple events. The planner builds a formality- and season-aware capsule that assigns complementary pieces per event (dress/top/bottom/shoes/bag/outerwear) and tops it up with daywear for the days the trip spans.

**Social feed** — Share outfits before you leave the house. Friends vote and comment. Saved outfits are persisted server-side and embedded in the share payload, so the full look (slideshow + AI verdict) renders for every viewer — not just the poster.

**Analytics dashboard** — Cost-per-wear, wear frequency over time, color distribution, category breakdown. All computed from real wear logs, not manual counters.

**Complete the look** — RAG-powered suggestions for what to buy when your wardrobe is missing a piece for an occasion.

**Notifications worker** — BullMQ worker that deduplicates reminder notifications with Redis so the same alert is not sent twice inside the one-hour dedupe window.

---

## Architecture

Charis is split into four services:

| Service            | Framework            | Owns                                                           |
| ------------------ | -------------------- | -------------------------------------------------------------- |
| `backend/`         | Django + DRF         | Auth, Wardrobe, Trip Planner, Social, Analytics, Style Advisor, Fitting Room |
| `styling-service/` | DolphJS (Spring OOP) | Occasions, Outfits, Verdict, Combo generation                  |
| `job-worker/`      | Node + BullMQ        | Async jobs: image tagging, verdict, combos, notifications      |
| `frontend/`        | Next.js (React)      | All UI                                                         |

Shared infrastructure: **Postgres** · **Redis**

### Why this split

Django owns the data backbone: wardrobe items, wear logs, trips, social records, analytics summaries, and the style-advisor output that needs to be persisted.

DolphJS owns the outfit intelligence layer: occasions, outfit verdicts, combo generation, and the internal endpoints the worker calls back into.

The job-worker exists because AI calls are slow. Neither Django nor DolphJS blocks on them. They enqueue work to Redis, the worker processes it asynchronously, and then patches the result back into the owning service.

```
frontend
  → POST /styling/verdict/  (DolphJS)
    → creates Outfit record (status: pending)
    → pushes job to Redis
    → returns { outfitId, status: "processing" }

frontend polls GET /styling/outfits/:id/status/

job-worker
  → picks up the job
  → calls AI (Groq / Gemini)
  → PATCH /styling/outfits/:id/complete  (internal)
  → DolphJS updates record

frontend poll resolves → renders verdict
```

The worker side also includes a notifications queue that deduplicates repeated reminders using a Redis key with a one-hour expiry.

---

## Stack

| Layer           | Technology                              |
| --------------- | --------------------------------------- |
| Core backend    | Python · Django · Django REST Framework |
| Styling service | TypeScript · DolphJS · TypeORM          |
| Async jobs      | Node · BullMQ · Redis                   |
| Frontend        | Next.js · React · TypeScript           |
| Animations      | Framer Motion                           |
| Charts          | Recharts                                |
| Database        | PostgreSQL                              |
| Image storage   | Cloudinary                              |
| Virtual try-on  | Clothsy AI                              |
| AI              | Groq / Gemini Vision                    |
| RAG             | Gemini File Store + retrieved style chunks |
| Containers      | Docker · Docker Compose                 |

---

## DSA in the codebase

This project uses real algorithms for real product reasons — not leetcode exercises bolted on for the sake of it.

| Algorithm                         | Location                                                       | Why                                                                                                                     |
| --------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Backtracking + constraint pruning | `styling-service/src/domain/combos/domain-services/combo-backtracking.service.ts` | Generates valid outfit combos from N wardrobe items without brute-forcing every permutation                             |
| Weighted graph scoring            | `styling-service/src/domain/shared/services/style-compatibility.service.ts` | Models color/formality compatibility as weighted edges; combo score = traversal over that graph                         |
| Greedy set-cover approximation    | `backend/apps/tripplanner/algorithms.py`                       | Builds a formality/season-aware capsule: complementary pieces per event plus daywear for the trip duration |
| Sliding window aggregation        | `backend/apps/analytics/aggregations.py`                       | Computes wear frequency within a time window without a full table scan                                                  |

---

## Project structure

```
charis/
├── docker-compose.yml
├── .env.example
├── architecture.md
├── backend/                        # Django
│   ├── config/                     # settings, urls, asgi, wsgi
│   ├── common/                     # queue client, permissions, pagination
│   └── apps/
│       ├── accounts/               # Custom User model
│       ├── wardrobe/               # WardrobeItem, WearLog, Season
│       ├── tripplanner/            # Trip, TripEvent, PackingList (+ algorithms.py)
│       ├── social/                 # OutfitShare, Comment, Vote
│       ├── analytics/              # Aggregations (no new models)
│       ├── styleadvisor/           # RAG: StyleKnowledgeChunk, ShoppingSuggestion
│       ├── tryon/                  # Fitting room: layered try-ons, buy-or-skip check
│       └── outfits/                # Outfit (saved outfit snapshots, CRUD, public links)
├── styling-service/                # DolphJS (Clean Architecture)
│   ├── src/
│   │   ├── server.ts               # bootstrap
│   │   ├── application/            # use-cases, dtos, mappers
│   │   ├── domain/                 # entities, value-objects, aggregates, repositories
│   │   ├── infrastructure/         # TypeORM database, BullMQ queue (redis.ts)
│   │   ├── presentation/http/      # controllers + components (routes)
│   │   └── shared/                 # auth guard, decorators, filters
├── job-worker/                     # BullMQ
│   └── src/
│       ├── index.ts                # starts all workers
│       ├── queues/                 # tagging · verdict · combo
│       ├── processors/             # one processor per queue
│       ├── notifications/          # deduplicated notification delivery
│       └── shared/                 # redis connection + worker options
└── frontend/                       # Next.js (App Router)
    └── src/
        ├── app/                    # pages: page, wardrobe, styling, outfits,
        │                           #       fitting-room, trips, privacy, social, analytics, advisor, settings
        ├── api/                    # client + per-service API modules
        ├── components/             # layout, ui, outfits (shared components)
        └── lib/                    # types, auth + toast contexts
```

---

## Design system

The frontend is styled with Tailwind CSS v4 using a bespoke editorial theme. The two typefaces and core palette are defined once in `frontend/src/app/globals.css` under `@theme`:

| Token            | Value                                    |
| ---------------- | ---------------------------------------- |
| Serif (headings) | **Playfair Display** (`--font-serif`)    |
| Sans (UI text)   | **Hanken Grotesk** (`--font-sans`)       |
| Background       | `#fff8f5` (warm ivory)                   |
| Surface          | `#ffffff` / `#fbf2ed` / `#f5ece7`        |
| Primary          | `#380208` (deep wine)                    |
| Primary dark     | `#54161b`                                |
| On-surface text  | `#1e1b18`                                |
| Muted text       | `#544342` / `#867272`                    |
| Outline          | `#d9c1c0` (blush)                        |

---

## Running locally

You need Docker and Node 20 or newer.

```bash
git clone -b hackthefashion-2026 https://github.com/Michvista/Charis.git
cd Charis
cp .env.example .env
```

Fill in `.env`. The app starts without any API keys, but:

| Key | Needed for |
| --- | --- |
| `CLOTHSY_API_KEY` | The fitting room |
| `DEMO_RENDERS_EACH`, `DEMO_RENDERS_PER_DAY` | Optional. Paid try-on renders one demo visitor (4) and all of them together (8) can use a day |
| `CLOUDINARY_*` | Uploading garment photos and saving looks |
| `GEMINI_API_KEY` | Photo tagging, AI verdicts, style advisor |
| `GROQ_API_KEY` | Wording the daily suggestion |

Then start the backend, styling service, worker, Postgres and Redis:

```bash
docker compose up --build
```

And in a second terminal, the frontend:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000 and create an account. Migrations run on their own.

### Tests

```bash
cd backend && python manage.py test
cd styling-service && npm test
cd job-worker && npm test
```

`node scripts/judge-check.mjs` opens the live demo and checks that every page is filled, working and quick.
It never starts a try-on, so it's free to run.

---

## Environment variables

```env
# Postgres
POSTGRES_DB=charis
POSTGRES_USER=
POSTGRES_PASSWORD=
DATABASE_URL=postgresql://user:password@localhost:5432/charis

# Redis
REDIS_URL=redis://localhost:6379

# Django
SECRET_KEY=
DEBUG=True
ALLOWED_HOSTS=localhost,127.0.0.1
DJANGO_DB_SCHEMA=django
CORS_ALLOWED_ORIGINS=http://localhost:3000

# DolphJS styling service
JWT_SECRET=              # same secret as Django — verified on both sides
STYLING_SERVICE_URL=http://styling-service:3300
STYLING_SERVICE_PORT=3300
DATABASE_SCHEMA=styling_service
INTERNAL_API_KEY=        # shared secret between job-worker and services

# AI
GROQ_API_KEY=
GEMINI_API_KEY=
# Optional: server-side Gemini File Search Store resource name (e.g. fileSearchStores/abc123).
# When unset, the Style Advisor creates one store with display name "charis-style-knowledge" and reuses it.
GEMINI_RAG_STORE=

# Clothsy AI (virtual fitting room)
CLOTHSY_API_KEY=

# Cloudinary
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=

# Google File Store (RAG)
GOOGLE_APPLICATION_CREDENTIALS=
```

---

## Phases

- [x] Phase 0 — Setup, Docker, DolphJS spike
- [x] Phase 1 — Wardrobe context (Django)
- [x] Phase 2 — Styling engine + combo algorithm (DolphJS)
- [x] Phase 3 — Redis + BullMQ job queue
- [x] Phase 4 — Trip planner + greedy packing list
- [x] Phase 5 — Social context
- [x] Phase 6 — Analytics dashboard (Recharts)
- [x] Phase 7 — Complete the look (RAG)
- [x] Phase 8 — Frontend (React + Framer Motion)
- [x] Phase 9 — Deploy

---

## YouTube series

Building this fully in public — one video per completed phase.

[Charis playlist](https://www.youtube.com/playlist?list=PLSv-9lHajHEs)

---

## API docs

- [Backend API](backend/API.md)
- [Styling service API](styling-service/API.md)

---

## Author

Michelle — [@michvista09](https://twitter.com/Michvista09)

## License

[MIT](LICENSE)
