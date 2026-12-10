# CampusConnect — College Clubs & Events Portal (BMSCE)

**CampusConnect** is a full-stack web application built for **B.M.S. College of Engineering (BMSCE)** where students discover campus clubs, search and filter upcoming events across real BMSCE venues, explore club and event details with animated page transitions, and register with compulsory Student ID validation — while club administrators securely manage clubs, events, cancellations, and student registration rosters.

---

## Key Features

### Student Portal (`frontend/FEindex.html`, `club-details.html`, `event-details.html`)
- **Warm Editorial Slate & Sunset Coral Theme:** Alternating dark slate (`#111315`) and warm editorial cream (`#f7f4ed`) surfaces with coral (`#e76f51`) and amber (`#f4a261`) accents, pairing *Playfair Display* headings with *DM Sans* UI controls.
- **BMSCE Campus Identity:** Features an HD hero landmark of BMSCE's **B. S. Narayan Platinum Jubilee Academic (PJA) Block**, **8 active campus clubs** (*BMSCE ACM*, *BMSCE IEEE*, *BMSCE Robotics Club*, *Protocol BMSCE*, *CodeCraft*, *Creative Canvas*, *Echo Music Society*, and *Impact Collective*) with official and custom SVG logos, and **12 upcoming events** mapped to real BMSCE venues (PJA Block, PG Block, Bull Temple Seminar Hall 1, Indoor Stadium, etc.).
- **Live Search & Multi-Criteria Filtering:** Filter events in real time by keyword, organising club, category, and date window (*Today*, *This Week*, *This Month*) without page reloads.
- **Animated Page Transitions (`page-transition.js`):** Smooth editorial curtain transitions (`"Opening Club Profile"` and `"Opening Event Registration"`) with upward arrival reveals, `bfcache` (`pageshow`) reset support, and `prefers-reduced-motion` accessibility.
- **Validated Student Registration & Email Confirmation:** Enforces compulsory `student_id` (e.g., `1BM23CS001`), valid email formatting, duplicate signup prevention (`HTTP 409`), automatic locking on past or cancelled events, and automatic confirmation emails via `nodemailer` (SMTP or Ethereal dev preview).

### Admin Portal (`frontend/index.html`)
- **Protected Authentication:** Salted `crypto.scrypt` password verification (`timingSafeEqual`) issuing revocable HS256 JWT sessions tracked in SQLite (`admin_sessions`).
- **Clubs, Events & Registrations Management:** Inline creation, editing, cancellation/restoration, and deletion of events; club management with transactional event-name cascades and delete protection (`HTTP 409`); and event-filtered student registration rosters.

---

## Technologies

- **Frontend (Student & Admin Portals):** HTML5, CSS3, Vanilla JavaScript (ES6+), Fetch API, Google Fonts (*Playfair Display* & *DM Sans*)
- **Backend:** Node.js, Express.js (`^4.21.2`), `cors` (`^2.8.5`), `dotenv` (`^16.4.7`)
- **Database:** **MySQL 8.0 (`mysql2 ^3.x`)** by default with connection pooling, InnoDB foreign keys, transactional operations, and idempotent migrations (`001`–`010`) covering `clubs`, `events`, `students`, `club_memberships`, `registrations`, `admin_users`, and `admin_sessions` (plus an optional `DB_CLIENT=sqlite` fallback mode for isolated offline testing)
- **Master Dataset Integration:** `backend/database/club_management_master_dataset.csv` (`15` clubs, `40` events, `483` students, `598` club memberships, and `2,433` registration/attendance records) imported idempotently via `backend/services/datasetImporter.js` and `npm run import-dataset`
- **Testing & CI:** Node.js built-in test runner (`node:test`), `node:assert/strict`, and GitHub Actions (`.github/workflows/backend-tests.yml`) running both SQLite and MySQL 8.0 suites

---

## Repository Structure

```text
CampusConnect/
├── frontend/                   # Student & Admin static frontend
│   ├── FEindex.html            # Student homepage (PJA Block hero, Our Clubs, Events, About)
│   ├── FEscript.js             # Homepage API loader, DOM rendering & live multi-filters
│   ├── club-details.html       # Club profile & associated events page
│   ├── club-details.js         # Club metadata & chronological events loader
│   ├── event-details.html      # Event detail, rules & student registration page
│   ├── event-details.js        # Event details, registration validation & signup handler
│   ├── page-transition.js      # Editorial transition curtain & reveal animations
│   ├── IndexStyle/             # Modular stylesheets (main, header-hero, clubs-events, footer-about, responsive)
│   ├── images/                 # PJA Block hero photo, official/SVG club logos & event images
│   ├── index.html              # Protected Admin Portal (login & dashboard tabs)
│   ├── script.js               # Admin portal API integration & session handling
│   ├── style.css               # Admin portal stylesheet
│   └── config.js               # Configurable frontend API_BASE_URL
├── backend/                    # Express.js + MySQL backend API
│   ├── server.js               # Express app, CORS allowlist, security headers & error handlers
│   ├── database.js             # Dual MySQL 8.0 / SQLite layer, migrations 001–010 & seed data
│   ├── database/
│   │   └── club_management_master_dataset.csv  # 2,433-row club, event & attendance dataset
│   ├── services/
│   │   ├── datasetImporter.js  # Transactional CSV parser & idempotent dataset importer
│   │   └── emailService.js     # Confirmation email builder & Nodemailer SMTP/Ethereal transport
│   ├── middleware/
│   │   └── auth.js             # Bearer JWT & active admin_sessions verification middleware
│   ├── routes/
│   │   ├── auth.js             # Admin login, logout & /me profile routes
│   │   ├── clubs.js            # Club CRUD routes with coordinator, member count & cascade
│   │   ├── events.js           # Event CRUD, capacity, participation count & filtering
│   │   ├── registrations.js    # Public registration submission & admin roster listing
│   │   └── stats.js            # Aggregate database metrics & department breakdown (/api/stats)
│   ├── scripts/
│   │   ├── create-admin.js     # Interactive CLI helper to create local admin accounts
│   │   └── import-dataset.js   # CLI script to import/re-sync club_management_master_dataset.csv
│   ├── utils/
│   │   ├── auth.js             # scrypt hashing & HS256 JWT signing/verification
│   │   └── validation.js       # Calendar date, time format, HTTP(S) URL & payload validators
│   ├── tests/
│   │   └── api.test.js         # 29 automated integration tests across 8 suites
│   ├── .env.example            # Sample environment configuration (PORT, JWT, MySQL)
│   ├── package.json
│   └── package-lock.json
├── .github/workflows/
│   └── backend-tests.yml       # GitHub Actions CI workflow running backend tests on push/PR
├── .gitignore
└── README.md
```

---

## Requirements

- **Node.js 18+** (CI runs on Node `20`)
- **npm**
- **MySQL 8.0** running locally (e.g. `MySQL80` on `127.0.0.1:3306`) or accessible over TCP
- Any local static HTTP server for `frontend/` (for example VS Code **Live Server** on port `5500`, `npx serve frontend -l 5500`, or `python -m http.server 5500`)

---

## Setup & Installation

### 1. Install backend dependencies

```powershell
cd backend
npm install
```

### 2. Configure environment variables

Copy `backend/.env.example` to `backend/.env`:

```powershell
Copy-Item .env.example .env
```

Edit `backend/.env`:

```env
PORT=5000
CLIENT_ORIGIN=http://localhost:5500,http://127.0.0.1:5500
JWT_SECRET=replace_with_a_secure_random_secret

DB_CLIENT=mysql
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=your_mysql_password_here
MYSQL_DATABASE=campus_connect

# Optional SMTP email confirmations
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM=CampusConnect BMSCE <no-reply@campusconnect.edu>
```

- `PORT`: Express API port (default `5000`).
- `CLIENT_ORIGIN`: Comma-separated list of allowed frontend origins for CORS.
- `JWT_SECRET`: Random secret for signing admin JWTs (generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). Never commit `.env` to Git.
- `DB_CLIENT`: Database driver (`mysql` by default; `sqlite` for isolated file-based mode).
- `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`: Connection details for your MySQL server. The `campus_connect` database is created automatically on first startup if your MySQL user has `CREATE DATABASE` privileges.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`: Optional SMTP credentials (such as Gmail App Password or Outlook SMTP) for sending real confirmation emails to registered students. When left blank outside tests, CampusConnect automatically generates an Ethereal Email preview URL without blocking registration.

### 3. Create an initial admin account

No default admin credentials exist in source code or seed data. Create a local admin account from `backend/`:

```powershell
npm run create-admin
```

Follow the interactive prompts (or pass `--username`, `--email`, and `--password` flags, or set `ADMIN_USERNAME` and `ADMIN_PASSWORD` during first startup).

### 4. Start the backend server & import dataset

From `backend/`:

```powershell
npm start
```

On first startup with MySQL configured, CampusConnect automatically creates the `campus_connect` schema, runs migrations `001`–`010`, seeds default BMSCE clubs/events, and imports all `2,433` records from `backend/database/club_management_master_dataset.csv`. You can also trigger or re-sync the dataset manually at any time:

```powershell
npm run import-dataset
```

Verify health at `http://localhost:5000/api/health` (`{"status":"ok","dbClient":"mysql"}`).

### 5. Start the frontend

Serve `frontend/` over HTTP (for example using VS Code **Live Server** on port `5500` or `python -m http.server 5500`):

```powershell
cd frontend
python -m http.server 5500
```

- **Student Portal:** `http://localhost:5500/FEindex.html` (or `http://localhost:5500/frontend/FEindex.html` when Live Server opens the repository root)
- **Admin Portal:** `http://localhost:5500/index.html` (or `http://localhost:5500/frontend/index.html` when Live Server opens the repository root)

To point the frontend at a non-default backend URL, update `frontend/config.js`, add `<meta name="api-base-url" content="https://your-api/api">`, or set `localStorage.setItem("campusconnect_api_base_url", "...")`.

---

## API Endpoints

### Public Endpoints

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/health` | Backend health check (`{"status":"ok","dbClient":"mysql"}`) |
| `GET` | `/api/stats` | Database overview counts and department breakdown |
| `GET` | `/api/clubs` | List all clubs with coordinator, founded year, event and member counts |
| `GET` | `/api/clubs/:id` | Get a single club by ID |
| `GET` | `/api/events` | List events (supports `?club=`, `?category=`, `?status=`) |
| `GET` | `/api/events/:id` | Get a single event by ID |
| `POST` | `/api/registrations` | Register a student for an upcoming, non-cancelled event |

#### Example `POST /api/registrations` body

```json
{
  "event_id": 1,
  "student_name": "Student Name",
  "email": "student@example.com",
  "student_id": "1BM23CS001"
}
```

### Authentication & Protected Admin Endpoints

Protected routes require `Authorization: Bearer <token>` issued by `POST /api/auth/login` for a user with role `admin`.

| Method | Route | Access | Purpose |
|---|---|---|---|
| `POST` | `/api/auth/login` | Public | Verify credentials and issue a session JWT |
| `POST` | `/api/auth/logout` | Authenticated | Revoke the current session token (`jti`) |
| `GET` | `/api/auth/me` | Authenticated | Return authenticated admin profile |
| `POST` | `/api/clubs` | Admin | Create a new club |
| `PUT` | `/api/clubs/:id` | Admin | Update a club (renames cascade atomically to associated events) |
| `DELETE` | `/api/clubs/:id` | Admin | Delete a club (blocked with `409` if events reference it) |
| `POST` | `/api/events` | Admin | Create an event (validates date, time, URL, and club existence) |
| `PUT` | `/api/events/:id` | Admin | Update, cancel, or reactivate an event |
| `DELETE` | `/api/events/:id` | Admin | Delete an event and cascade-delete its registrations |
| `GET` | `/api/registrations` | Admin | List registrations (optional `?event_id=`) with event metadata |

---

## Automated Testing

From `backend/`:

```powershell
npm test
```

All **29 integration tests across 8 suites** run in isolated test databases (using SQLite in temporary directories by default, or MySQL when `TEST_DB_CLIENT=mysql` is configured), verifying health/error handling, admin authentication/RBAC/logout revocation, Clubs & Events CRUD, strict validation, student registration constraints, club rename cascades, `/api/stats`, and idempotent master dataset import (`club_management_master_dataset.csv`).
