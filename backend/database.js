const sqlite3 = require("sqlite3").verbose();
const fs = require("fs");
const path = require("path");
const { hashPassword } = require("./utils/auth");

const DEFAULT_DB_PATH = path.join(__dirname, "database", "campus_connect.db");

let activeDbPath = null;
let db = null;
let txQueue = Promise.resolve();

function resolveDbPath(customPath) {
  if (customPath) {
    return customPath;
  }
  if (process.env.DB_PATH && process.env.DB_PATH.trim()) {
    return process.env.DB_PATH.trim();
  }
  return DEFAULT_DB_PATH;
}

function getDb() {
  const targetPath = resolveDbPath();
  if (!db || activeDbPath !== targetPath) {
    if (db) {
      db.close();
    }
    if (targetPath !== ":memory:") {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    }
    activeDbPath = targetPath;
    db = new sqlite3.Database(targetPath);
  }
  return db;
}

function openDatabaseAt(targetPath) {
  if (db && activeDbPath === targetPath) {
    return Promise.resolve(db);
  }

  return closeDatabase().then(() => {
    if (targetPath !== ":memory:") {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    }
    activeDbPath = targetPath;
    db = new sqlite3.Database(targetPath);
    return db;
  });
}

function closeDatabase() {
  return new Promise((resolve, reject) => {
    if (!db) {
      activeDbPath = null;
      return resolve();
    }
    const closing = db;
    db = null;
    activeDbPath = null;
    closing.close(err => (err ? reject(err) : resolve()));
  });
}

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    getDb().run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    getDb().all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    getDb().get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });
}

/**
 * Execute an async callback inside a serialized SQLite transaction.
 */
function withTransaction(work) {
  const next = txQueue.then(async () => {
    await run("BEGIN IMMEDIATE TRANSACTION");
    try {
      const result = await work();
      await run("COMMIT");
      return result;
    } catch (err) {
      try {
        await run("ROLLBACK");
      } catch (_) {
        // Ignore rollback error if transaction was already closed
      }
      throw err;
    }
  });

  txQueue = next.catch(() => {});
  return next;
}

const MIGRATIONS = [
  {
    id: "001_initial_schema",
    up: async () => {
      await run(`CREATE TABLE IF NOT EXISTS clubs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL,
        description TEXT NOT NULL,
        image TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`);

      await run(`CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        club TEXT NOT NULL,
        category TEXT DEFAULT '',
        date TEXT NOT NULL,
        time TEXT NOT NULL,
        location TEXT NOT NULL,
        description TEXT NOT NULL,
        rules TEXT DEFAULT '',
        link TEXT DEFAULT '',
        image TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`);

      await run(`CREATE TABLE IF NOT EXISTS registrations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id INTEGER NOT NULL,
        student_name TEXT NOT NULL,
        email TEXT NOT NULL,
        student_id TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,
        UNIQUE(event_id, email)
      )`);
    }
  },
  {
    id: "002_event_status_and_admin_auth",
    up: async () => {
      const eventColumns = await all("PRAGMA table_info(events)");
      const hasStatus = eventColumns.some(col => col.name === "status");
      if (!hasStatus) {
        await run("ALTER TABLE events ADD COLUMN status TEXT NOT NULL DEFAULT 'upcoming'");
      }

      await run(`CREATE TABLE IF NOT EXISTS admin_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        email TEXT UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`);

      await run(`CREATE TABLE IF NOT EXISTS admin_sessions (
        jti TEXT PRIMARY KEY,
        admin_id INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(admin_id) REFERENCES admin_users(id) ON DELETE CASCADE
      )`);
    }
  },
  {
    id: "003_refresh_past_sample_events",
    up: async () => {
      const sampleDateUpdates = [
        ["Buildathon 2026", "2026-10-24", "2026-12-19"],
        ["Design Your World", "2026-10-26", "2026-12-22"],
        ["Campus Open Mic", "2026-10-28", "2027-01-09"],
        ["Green Campus Drive", "2026-10-30", "2027-01-16"],
        ["Coding Night", "2026-11-02", "2027-01-23"],
        ["Creative Showcase", "2026-11-05", "2027-01-30"]
      ];

      for (const [title, oldDate, newDate] of sampleDateUpdates) {
        await run(
          "UPDATE events SET date = ? WHERE title = ? AND date = ?",
          [newDate, title, oldDate]
        );
      }
    }
  },
  {
    id: "004_seed_sample_event_rules",
    up: async () => {
      const sampleRules = [
        ["Buildathon 2026", "Bring your laptop and student ID. Teams of up to 4 participants are welcome."],
        ["Design Your World", "Open to beginners and experienced designers. All sketching materials provided."],
        ["Campus Open Mic", "Performers should check in 20 minutes early at the backstage desk."],
        ["Green Campus Drive", "Wear comfortable outdoor clothing. Gloves and collection bags will be supplied."],
        ["Coding Night", "Open to all departments. Bring a project or join a practice pair."],
        ["Creative Showcase", "Exhibitors must set up displays by 11:15 AM."]
      ];

      for (const [title, rules] of sampleRules) {
        await run(
          "UPDATE events SET rules = ? WHERE title = ? AND (rules IS NULL OR TRIM(rules) = '')",
          [rules, title]
        );
      }
    }
  },
  {
    id: "005_update_sample_images",
    up: async () => {
      const clubImages = [
        ["CodeCraft", "images/club-codecraft.jpg"],
        ["Creative Canvas", "images/club-creative-canvas.jpg"],
        ["Echo Music Society", "images/club-echo-music.jpg"],
        ["Impact Collective", "images/club-impact-collective.jpg"]
      ];

      for (const [name, img] of clubImages) {
        await run(
          "UPDATE clubs SET image = ? WHERE name = ? AND (image IS NULL OR TRIM(image) = '' OR image = 'images/campus-hero.jpg')",
          [img, name]
        );
      }

      const eventImages = [
        ["Buildathon 2026", "images/event-buildathon.jpg"],
        ["Design Your World", "images/event-design-world.jpg"],
        ["Campus Open Mic", "images/event-open-mic.jpg"],
        ["Green Campus Drive", "images/event-green-drive.jpg"],
        ["Coding Night", "images/event-coding-night.jpg"],
        ["Creative Showcase", "images/event-creative-showcase.jpg"]
      ];

      for (const [title, img] of eventImages) {
        await run(
          "UPDATE events SET image = ? WHERE title = ? AND (image IS NULL OR TRIM(image) = '' OR image = 'images/campus-hero.jpg')",
          [img, title]
        );
      }
    }
  },
  {
    id: "006_add_bmsce_clubs_and_events",
    up: async () => {
      // On a fresh database, seedInitialData() seeds all 8 clubs and 12 events.
      // Only upgrade databases that already had pre-existing clubs.
      const clubCount = await get("SELECT COUNT(*) AS count FROM clubs");
      if (clubCount.count === 0) {
        return;
      }

      const bmsceClubs = [
        [
          "BMSCE IEEE",
          "ENGINEERING & TECH",
          "Official IEEE Student Branch at BMSCE hosting hardware workshops, IoT labs, and PhaseShift technical tracks.",
          "images/club-bmsce-ieee.jpg"
        ],
        [
          "Protocol BMSCE",
          "COMPUTER SCIENCE",
          "The CSE department technical society at BMSCE driving hackathons, open-source sprints, and developer talks.",
          "images/event-coding-night.jpg"
        ],
        [
          "BMSCE ACM",
          "COMPUTING & AI",
          "Student chapter exploring algorithms, competitive programming, and applied machine learning at BMSCE.",
          "images/event-buildathon.jpg"
        ],
        [
          "BMSCE Robotics Club",
          "ROBOTICS & HARDWARE",
          "Hands-on autonomous bots, embedded systems, and inter-collegiate robotics competitions built on campus.",
          "images/club-codecraft.jpg"
        ]
      ];

      for (const [name, category, description, image] of bmsceClubs) {
        const existing = await get("SELECT id FROM clubs WHERE LOWER(name) = LOWER(?)", [name]);
        if (!existing) {
          await run(
            "INSERT INTO clubs(name, category, description, image) VALUES(?, ?, ?, ?)",
            [name, category, description, image]
          );
        }
      }

      const bmsceEvents = [
        [
          "BMSCE Utsav Tech Pre-Hack",
          "Protocol BMSCE",
          "Hackathon",
          "2026-12-27",
          "9:30 AM",
          "Platinum Jubilee Auditorium",
          "24-hour student build sprint tackling campus and civic tech problem statements ahead of Utsav.",
          "Teams of 2-4 BMSCE students. Bring college ID and laptops.",
          "",
          "images/event-buildathon.jpg",
          "upcoming"
        ],
        [
          "IEEE Embedded & IoT Bootcamp",
          "BMSCE IEEE",
          "Workshop",
          "2027-01-05",
          "2:00 PM",
          "ECE Innovation Lab",
          "Hands-on microcontroller interfacing, sensor telemetry, and real-time firmware debugging session.",
          "Hardware kits provided at the lab bench. Basic C programming recommended.",
          "",
          "images/club-bmsce-ieee.jpg",
          "upcoming"
        ],
        [
          "ACM Winter AlgoArena",
          "BMSCE ACM",
          "Competition",
          "2027-01-12",
          "10:30 AM",
          "CSE Seminar Hall",
          "Timed algorithmic problem-solving contest across data structures, graphs, and dynamic programming.",
          "Individual participation. College ID required for entry.",
          "",
          "images/event-coding-night.jpg",
          "upcoming"
        ],
        [
          "Autonomous Bot Derby",
          "BMSCE Robotics Club",
          "Showcase",
          "2027-01-19",
          "3:00 PM",
          "BMSCE Main Quad",
          "Live line-follower, obstacle-avoidance, and rover navigation trials built by student engineering teams.",
          "Safety check and battery inspection at 2:15 PM.",
          "",
          "images/club-codecraft.jpg",
          "upcoming"
        ],
        [
          "PhaseShift Tech Colloquium",
          "BMSCE IEEE",
          "Seminar",
          "2027-01-26",
          "11:00 AM",
          "Melinda Hall",
          "Alumni engineers and industry speakers share insights on cloud systems, AI safety, and semiconductor design.",
          "Open to all BMSCE branches. Seats allocated first-come, first-served.",
          "",
          "images/bmsce-hero.jpg",
          "upcoming"
        ],
        [
          "Open Source Contribution Sprint",
          "Protocol BMSCE",
          "Meetup",
          "2027-02-02",
          "4:00 PM",
          "CSE Lab 3",
          "Guided Git workflow workshop helping first- and second-year students ship their first pull requests.",
          "Create a GitHub account before attending and bring your laptop.",
          "",
          "images/event-design-world.jpg",
          "upcoming"
        ]
      ];

      for (const e of bmsceEvents) {
        const existing = await get(
          "SELECT id FROM events WHERE LOWER(title) = LOWER(?) AND date = ?",
          [e[0], e[3]]
        );
        if (!existing) {
          await run(
            "INSERT INTO events(title, club, category, date, time, location, description, rules, link, image, status) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            e
          );
        }
      }
    }
  },
  {
    id: "007_update_bmsce_event_locations",
    up: async () => {
      const bmsceLocations = [
        ["Buildathon 2026", "CIIE Idea Lab, PJA Block"],
        ["Design Your World", "ISE Seminar Hall, PJA Block"],
        ["Campus Open Mic", "Auditorium 1, PJA Block"],
        ["Green Campus Drive", "Sports Complex & Campus Grounds"],
        ["Coding Night", "Data Center Lab, PG Block"],
        ["Creative Showcase", "Auditorium 2, PJA Block"],
        ["BMSCE Utsav Tech Pre-Hack", "Indoor Stadium, BMSCE"],
        ["IEEE Embedded & IoT Bootcamp", "ECE Seminar Hall, ECE Block"],
        ["ACM Winter AlgoArena", "MEL Seminar Hall (7th Floor, PJA Block)"],
        ["Autonomous Bot Derby", "Mechanical Seminar Hall, Workshop Complex"],
        ["PhaseShift Tech Colloquium", "MV Hall, BMSCE"],
        ["Open Source Contribution Sprint", "MESH Hall, PG Block"]
      ];

      for (const [title, location] of bmsceLocations) {
        await run(
          "UPDATE events SET location = ? WHERE LOWER(title) = LOWER(?)",
          [location, title]
        );
      }
    }
  },
  {
    id: "008_update_club_logos",
    up: async () => {
      const clubLogos = [
        ["CodeCraft", "images/club-logo-codecraft.svg"],
        ["Creative Canvas", "images/club-logo-creative-canvas.svg"],
        ["Echo Music Society", "images/club-logo-echo-music.svg"],
        ["Impact Collective", "images/club-logo-impact-collective.svg"],
        ["BMSCE IEEE", "images/club-logo-bmsce-ieee.png"],
        ["Protocol BMSCE", "images/club-logo-protocol-bmsce.png"],
        ["BMSCE ACM", "images/club-logo-bmsce-acm.webp"],
        ["BMSCE Robotics Club", "images/club-logo-bmsce-robotics.png"]
      ];

      for (const [name, logoPath] of clubLogos) {
        await run(
          "UPDATE clubs SET image = ? WHERE LOWER(name) = LOWER(?)",
          [logoPath, name]
        );
      }
    }
  },
  {
    id: "009_unique_event_student_id",
    up: async () => {
      await run(`
        DELETE FROM registrations
        WHERE TRIM(student_id) <> ''
          AND id NOT IN (
            SELECT MIN(id)
            FROM registrations
            WHERE TRIM(student_id) <> ''
            GROUP BY event_id, UPPER(TRIM(student_id))
          )
      `);

      await run(`
        UPDATE registrations
        SET student_id = UPPER(TRIM(student_id))
        WHERE TRIM(student_id) <> ''
          AND student_id <> UPPER(TRIM(student_id))
      `);

      await run(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_registrations_event_student_id
        ON registrations (event_id, UPPER(TRIM(student_id)))
        WHERE TRIM(student_id) <> ''
      `);

      await run(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_registrations_event_email
        ON registrations (event_id, LOWER(TRIM(email)))
      `);
    }
  }
];

async function runMigrations() {
  await run(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    applied_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  const appliedRows = await all("SELECT id FROM schema_migrations");
  const appliedIds = new Set(appliedRows.map(r => r.id));

  for (const migration of MIGRATIONS) {
    if (appliedIds.has(migration.id)) {
      continue;
    }

    await withTransaction(async () => {
      await migration.up();
      await run("INSERT INTO schema_migrations (id) VALUES (?)", [migration.id]);
    });
  }
}

async function seedInitialData() {
  const clubCount = await get("SELECT COUNT(*) AS count FROM clubs");

  if (clubCount.count === 0) {
    const clubs = [
      [
        "CodeCraft",
        "TECHNOLOGY",
        "Build projects, explore new technologies, and grow your coding skills together.",
        "images/club-logo-codecraft.svg"
      ],
      [
        "Creative Canvas",
        "ART & DESIGN",
        "Explore your creativity through design, illustration, photography, and art.",
        "images/club-logo-creative-canvas.svg"
      ],
      [
        "Echo Music Society",
        "MUSIC",
        "Connect with fellow music lovers, jam together, and perform on campus.",
        "images/club-logo-echo-music.svg"
      ],
      [
        "Impact Collective",
        "SOCIAL IMPACT",
        "Make a difference through volunteering, community projects, and campus initiatives.",
        "images/club-logo-impact-collective.svg"
      ],
      [
        "BMSCE IEEE",
        "ENGINEERING & TECH",
        "Official IEEE Student Branch at BMSCE hosting hardware workshops, IoT labs, and PhaseShift technical tracks.",
        "images/club-logo-bmsce-ieee.png"
      ],
      [
        "Protocol BMSCE",
        "COMPUTER SCIENCE",
        "The CSE department technical society at BMSCE driving hackathons, open-source sprints, and developer talks.",
        "images/club-logo-protocol-bmsce.png"
      ],
      [
        "BMSCE ACM",
        "COMPUTING & AI",
        "Student chapter exploring algorithms, competitive programming, and applied machine learning at BMSCE.",
        "images/club-logo-bmsce-acm.webp"
      ],
      [
        "BMSCE Robotics Club",
        "ROBOTICS & HARDWARE",
        "Hands-on autonomous bots, embedded systems, and inter-collegiate robotics competitions built on campus.",
        "images/club-logo-bmsce-robotics.png"
      ]
    ];

    for (const c of clubs) {
      await run(
        "INSERT INTO clubs(name, category, description, image) VALUES(?, ?, ?, ?)",
        c
      );
    }
  }

  const eventCount = await get("SELECT COUNT(*) AS count FROM events");

  if (eventCount.count === 0) {
    const events = [
      [
        "Buildathon 2026",
        "CodeCraft",
        "Workshop",
        "2026-12-19",
        "10:00 AM",
        "CIIE Idea Lab, PJA Block",
        "Team up with fellow students to build creative solutions to real-world problems.",
        "Bring your laptop and student ID. Teams of up to 4 participants are welcome.",
        "",
        "images/event-buildathon.jpg",
        "upcoming"
      ],
      [
        "Design Your World",
        "Creative Canvas",
        "Workshop",
        "2026-12-22",
        "2:00 PM",
        "ISE Seminar Hall, PJA Block",
        "Explore visual storytelling, creative thinking, and the fundamentals of design.",
        "Open to beginners and experienced designers. All sketching materials provided.",
        "",
        "images/event-design-world.jpg",
        "upcoming"
      ],
      [
        "Campus Open Mic",
        "Echo Music Society",
        "Performance",
        "2027-01-09",
        "5:00 PM",
        "Auditorium 1, PJA Block",
        "Enjoy an evening of live music, singing, and performances by fellow students.",
        "Performers should check in 20 minutes early at the backstage desk.",
        "",
        "images/event-open-mic.jpg",
        "upcoming"
      ],
      [
        "Green Campus Drive",
        "Impact Collective",
        "Community",
        "2027-01-16",
        "9:00 AM",
        "Sports Complex & Campus Grounds",
        "Join fellow volunteers for a campus clean-up and sustainability initiative.",
        "Wear comfortable outdoor clothing. Gloves and collection bags will be supplied.",
        "",
        "images/event-green-drive.jpg",
        "upcoming"
      ],
      [
        "Coding Night",
        "CodeCraft",
        "Meetup",
        "2027-01-23",
        "4:00 PM",
        "Data Center Lab, PG Block",
        "Share ideas, solve coding challenges, and learn from other student developers.",
        "Open to all departments. Bring a project or join a practice pair.",
        "",
        "images/event-coding-night.jpg",
        "upcoming"
      ],
      [
        "Creative Showcase",
        "Creative Canvas",
        "Exhibition",
        "2027-01-30",
        "12:00 PM",
        "Auditorium 2, PJA Block",
        "Discover original student artwork, photography, illustrations, and design projects.",
        "Exhibitors must set up displays by 11:15 AM.",
        "",
        "images/event-creative-showcase.jpg",
        "upcoming"
      ],
      [
        "BMSCE Utsav Tech Pre-Hack",
        "Protocol BMSCE",
        "Hackathon",
        "2026-12-27",
        "9:30 AM",
        "Indoor Stadium, BMSCE",
        "24-hour student build sprint tackling campus and civic tech problem statements ahead of Utsav.",
        "Teams of 2-4 BMSCE students. Bring college ID and laptops.",
        "",
        "images/event-buildathon.jpg",
        "upcoming"
      ],
      [
        "IEEE Embedded & IoT Bootcamp",
        "BMSCE IEEE",
        "Workshop",
        "2027-01-05",
        "2:00 PM",
        "ECE Seminar Hall, ECE Block",
        "Hands-on microcontroller interfacing, sensor telemetry, and real-time firmware debugging session.",
        "Hardware kits provided at the lab bench. Basic C programming recommended.",
        "",
        "images/club-bmsce-ieee.jpg",
        "upcoming"
      ],
      [
        "ACM Winter AlgoArena",
        "BMSCE ACM",
        "Competition",
        "2027-01-12",
        "10:30 AM",
        "MEL Seminar Hall (7th Floor, PJA Block)",
        "Timed algorithmic problem-solving contest across data structures, graphs, and dynamic programming.",
        "Individual participation. College ID required for entry.",
        "",
        "images/event-coding-night.jpg",
        "upcoming"
      ],
      [
        "Autonomous Bot Derby",
        "BMSCE Robotics Club",
        "Showcase",
        "2027-01-19",
        "3:00 PM",
        "Mechanical Seminar Hall, Workshop Complex",
        "Live line-follower, obstacle-avoidance, and rover navigation trials built by student engineering teams.",
        "Safety check and battery inspection at 2:15 PM.",
        "",
        "images/club-codecraft.jpg",
        "upcoming"
      ],
      [
        "PhaseShift Tech Colloquium",
        "BMSCE IEEE",
        "Seminar",
        "2027-01-26",
        "11:00 AM",
        "MV Hall, BMSCE",
        "Alumni engineers and industry speakers share insights on cloud systems, AI safety, and semiconductor design.",
        "Open to all BMSCE branches. Seats allocated first-come, first-served.",
        "",
        "images/bmsce-hero.jpg",
        "upcoming"
      ],
      [
        "Open Source Contribution Sprint",
        "Protocol BMSCE",
        "Meetup",
        "2027-02-02",
        "4:00 PM",
        "MESH Hall, PG Block",
        "Guided Git workflow workshop helping first- and second-year students ship their first pull requests.",
        "Create a GitHub account before attending and bring your laptop.",
        "",
        "images/event-design-world.jpg",
        "upcoming"
      ]
    ];

    for (const e of events) {
      await run(
        "INSERT INTO events(title, club, category, date, time, location, description, rules, link, image, status) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        e
      );
    }
  }
}

async function createAdminUser({ username, email = null, password, role = "admin" }) {
  const cleanUsername = typeof username === "string" ? username.trim() : "";
  const cleanEmail = typeof email === "string" && email.trim()
    ? email.trim().toLowerCase()
    : null;

  if (!cleanUsername || cleanUsername.length < 3) {
    throw new Error("Username must be at least 3 characters");
  }
  if (!["admin", "viewer"].includes(role)) {
    throw new Error("Role must be 'admin' or 'viewer'");
  }

  const passwordHash = await hashPassword(password);
  const result = await run(
    "INSERT INTO admin_users(username, email, password_hash, role) VALUES(?, ?, ?, ?)",
    [cleanUsername, cleanEmail, passwordHash, role]
  );

  return get(
    "SELECT id, username, email, role, created_at FROM admin_users WHERE id = ?",
    [result.id]
  );
}

async function bootstrapEnvAdminIfConfigured() {
  const envUser = typeof process.env.ADMIN_USERNAME === "string"
    ? process.env.ADMIN_USERNAME.trim()
    : "";
  const envPassword = typeof process.env.ADMIN_PASSWORD === "string"
    ? process.env.ADMIN_PASSWORD
    : "";
  const envEmail = typeof process.env.ADMIN_EMAIL === "string"
    ? process.env.ADMIN_EMAIL.trim()
    : null;

  if (!envUser || !envPassword) {
    return;
  }

  const countRow = await get("SELECT COUNT(*) AS count FROM admin_users");
  if (countRow.count === 0) {
    await createAdminUser({
      username: envUser,
      email: envEmail,
      password: envPassword,
      role: "admin"
    });
  }
}

async function initializeDatabase(options = {}) {
  const targetPath = resolveDbPath(options.dbPath);
  await openDatabaseAt(targetPath);

  await run("PRAGMA foreign_keys = ON");
  await run("PRAGMA busy_timeout = 5000");

  await runMigrations();

  if (!options.skipSeed) {
    await seedInitialData();
  }

  await bootstrapEnvAdminIfConfigured();
}

module.exports = {
  get db() {
    return getDb();
  },
  getDbPath: () => activeDbPath || resolveDbPath(),
  run,
  all,
  get,
  withTransaction,
  initializeDatabase,
  closeDatabase,
  createAdminUser
};
