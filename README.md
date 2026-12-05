# CampusConnect — College Clubs & Events Portal

CampusConnect is a full-stack college portal where students can discover campus clubs, browse and filter upcoming events, view club/event details, and register for events—while club administrators securely manage clubs, events, cancellations, and student registrations.

## Technologies

- **Frontend (Student Portal & Admin Portal):** HTML, CSS, Vanilla JavaScript, Fetch API
- **Backend:** Node.js, Express.js
- **Database:** SQLite (`sqlite3`)
- **Testing:** Node.js built-in test runner (`node:test`) and `node:assert/strict`

## Repository Structure

```text
CampusConnect/
├── frontend/                  # Student & Admin static frontend
│   ├── FEindex.html           # Student homepage
│   ├── FEscript.js            # Student homepage Fetch API integration & filters
│   ├── club-details.html      # Student club detail page
│   ├── club-details.js        # Club & associated events loader
│   ├── event-details.html     # Student event detail & registration page
│   ├── event-details.js       # Event details, validation & registration submission
│   ├── IndexStyle/            # Student portal stylesheets
│   ├── images/                # Static image assets
│   ├── index.html             # Admin portal (login & dashboard)
│   ├── script.js              # Admin portal API integration
│   ├── style.css              # Admin portal stylesheet
│   └── config.js              # Configurable frontend API_BASE_URL
├── backend/                   # Canonical Express + SQLite backend
│   ├── server.js              # Express app setup, CORS, security headers, error handling
│   ├── database.js            # SQLite connection, migrations, seed data, admin helpers
│   ├── middleware/
│   │   └── auth.js            # Bearer JWT & active session verification middleware
│   ├── routes/
│   │   ├── auth.js            # Admin login, logout, session check
│   │   ├── clubs.js           # Club CRUD endpoints
│   │   ├── events.js          # Event CRUD, filtering & status endpoints
│   │   └── registrations.js   # Student registration & admin listing endpoints
│   ├── scripts/
│   │   └── create-admin.js    # CLI helper to create an admin account
│   ├── utils/
│   │   ├── auth.js            # scrypt password hashing & HS256 JWT signing/verification
│   │   └── validation.js      # Shared date, time, URL, and payload validators
│   ├── tests/
│   │   └── api.test.js        # Automated backend integration tests (isolated test DB)
│   ├── .env.example           # Example environment configuration
│   └── package.json
├── .github/workflows/
│   └── backend-tests.yml      # CI workflow for backend tests
├── .gitignore
└── README.md
```

## Requirements

- Node.js 18 or newer (tested on Node 26)
- npm
- A local static HTTP server for serving the frontend HTML pages (for example VS Code Live Server on port `5500`, `npx serve`, or `python -m http.server 5500`)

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
```

- `PORT`: Port for the Express API (default `5000`).
- `CLIENT_ORIGIN`: Comma-separated list of allowed frontend origins for CORS.
- `JWT_SECRET`: Secret used to sign admin session tokens. Generate a strong random string (for example with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). Never commit `.env` to Git.

### 3. Create an initial admin account

No default admin password is stored in source code or seed data. Create your local admin account from `backend/`:

```powershell
npm run create-admin
```

Follow the interactive prompts for username (min 3 characters), optional email, and password (min 8 characters). You can also pass `--username`, `--email`, and `--password` flags, or set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in your environment during first startup.

### 4. Start the backend server

From `backend/`:

```powershell
npm start
```

The SQLite database is created automatically at `backend/database/campus_connect.db`, migrations are applied safely, and initial clubs and upcoming events are seeded if empty.

Verify the server is running by opening `http://localhost:5000/api/health` (`{"status":"ok"}`).

### 5. Start the frontend

Serve the `frontend/` directory over HTTP (for example using VS Code Live Server on port `5500`, `npx serve frontend -l 5500`, or `python -m http.server 5500` inside `frontend/`):

```powershell
cd frontend
python -m http.server 5500
```

- **Student Portal:** `http://localhost:5500/FEindex.html`
- **Admin Portal:** `http://localhost:5500/index.html`

If your backend runs on a different URL or port than `http://localhost:5000/api`, configure it via `config.js`, a `<meta name="api-base-url" content="https://your-api/api">` tag, or `localStorage.setItem("campusconnect_api_base_url", "...")`.

## API Endpoints

### Public Endpoints

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/health` | Backend health check |
| `GET` | `/api/clubs` | List all clubs |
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
| `POST` | `/api/auth/logout` | Authenticated | Revoke the current session token |
| `GET` | `/api/auth/me` | Authenticated | Return current authenticated admin profile |
| `POST` | `/api/clubs` | Admin | Create a new club |
| `PUT` | `/api/clubs/:id` | Admin | Update a club (renames cascade to associated events) |
| `DELETE` | `/api/clubs/:id` | Admin | Delete a club (blocked with `409` if events reference it) |
| `POST` | `/api/events` | Admin | Create an event (validates date, time, URL, and club existence) |
| `PUT` | `/api/events/:id` | Admin | Update, cancel, or reactivate an event |
| `DELETE` | `/api/events/:id` | Admin | Delete an event and cascade-delete its registrations |
| `GET` | `/api/registrations` | Admin | List registrations (optional `?event_id=`) with event metadata |

## Automated Testing

From `backend/`:

```powershell
npm test
```

Tests automatically create an isolated temporary SQLite database in the OS temp directory, start an ephemeral Express server on port `0`, run all suites (health, auth, clubs CRUD, events CRUD/validation, registrations, club rename cascade, and integration checks), and clean up afterwards—never modifying `backend/database/campus_connect.db`.

## Implementation Notes

- Both the student portal (`FEscript.js`, `club-details.js`, `event-details.js`) and the admin portal (`script.js`) are fully connected to the Express + SQLite backend via the Fetch API.
- Passwords are hashed using Node.js `crypto.scrypt` with random 16-byte salts and verified with `crypto.timingSafeEqual`.
- Sessions are backed by HS256 JWTs tracked in `admin_sessions` so server-side logout immediately revokes active tokens.
- Duplicate root backend prototype files (`server.js`, `database.js`, `clubs.js`, `events.js`, `registrations.js`, `package.json`) were removed; `backend/` is the single canonical backend.
