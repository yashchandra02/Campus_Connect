const { AsyncLocalStorage } = require("node:async_hooks");
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
const sqlite3 = require("sqlite3").verbose();
const { hashPassword } = require("./utils/auth");

const DEFAULT_DB_PATH = path.join(__dirname, "database", "campus_connect.db");
const DEFAULT_MYSQL_HOST = "127.0.0.1";
const DEFAULT_MYSQL_PORT = 3306;
const DEFAULT_MYSQL_USER = "root";
const DEFAULT_MYSQL_DATABASE = "campus_connect";

const txStorage = new AsyncLocalStorage();

let activeClient = null;
let activeDbPath = null;
let sqliteDb = null;
let mysqlPool = null;
let activeMysqlConfig = null;
let txQueue = Promise.resolve();

function resolveClient(options = {}) {
  if (options.client) {
    return String(options.client).trim().toLowerCase();
  }
  if (options.dbPath) {
    return "sqlite";
  }
  const envClient = typeof process.env.DB_CLIENT === "string"
    ? process.env.DB_CLIENT.trim().toLowerCase()
    : "";
  if (envClient === "mysql" || envClient === "sqlite") {
    return envClient;
  }
  if (process.env.NODE_ENV === "test") {
    return process.env.TEST_DB_CLIENT === "mysql" ? "mysql" : "sqlite";
  }
  return "mysql";
}

function getClient() {
  return activeClient || resolveClient();
}

function resolveDbPath(customPath) {
  if (customPath) {
    return customPath;
  }
  if (process.env.DB_PATH && process.env.DB_PATH.trim()) {
    return process.env.DB_PATH.trim();
  }
  return DEFAULT_DB_PATH;
}

function resolveMysqlConfig(options = {}) {
  const portRaw = Number(options.port || process.env.MYSQL_PORT || DEFAULT_MYSQL_PORT);
  return {
    host: (options.host || process.env.MYSQL_HOST || DEFAULT_MYSQL_HOST).trim(),
    port: Number.isInteger(portRaw) && portRaw > 0 ? portRaw : DEFAULT_MYSQL_PORT,
    user: (options.user || process.env.MYSQL_USER || DEFAULT_MYSQL_USER).trim(),
    password: options.password !== undefined
      ? String(options.password)
      : (process.env.MYSQL_PASSWORD !== undefined ? String(process.env.MYSQL_PASSWORD) : ""),
    database: (options.database || process.env.MYSQL_DATABASE || DEFAULT_MYSQL_DATABASE).trim()
  };
}

function assertSafeIdentifier(name, label) {
  if (!/^[A-Za-z0-9_]+$/.test(name)) {
    throw new Error(`Invalid ${label} "${name}": only letters, digits, and underscores are allowed`);
  }
  return name;
}

function getSqliteDb() {
  const targetPath = resolveDbPath();
  if (!sqliteDb || activeDbPath !== targetPath) {
    if (sqliteDb) {
      sqliteDb.close();
    }
    if (targetPath !== ":memory:") {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    }
    activeDbPath = targetPath;
    sqliteDb = new sqlite3.Database(targetPath);
  }
  return sqliteDb;
}

function openSqliteAt(targetPath) {
  if (sqliteDb && activeDbPath === targetPath && activeClient === "sqlite") {
    return Promise.resolve(sqliteDb);
  }

  return closeDatabase().then(() => {
    if (targetPath !== ":memory:") {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    }
    activeClient = "sqlite";
    activeDbPath = targetPath;
    sqliteDb = new sqlite3.Database(targetPath);
    return sqliteDb;
  });
}

async function openMysqlPool(options = {}) {
  const cfg = resolveMysqlConfig(options);
  assertSafeIdentifier(cfg.database, "MYSQL_DATABASE");

  if (
    mysqlPool &&
    activeClient === "mysql" &&
    activeMysqlConfig &&
    activeMysqlConfig.host === cfg.host &&
    activeMysqlConfig.port === cfg.port &&
    activeMysqlConfig.user === cfg.user &&
    activeMysqlConfig.password === cfg.password &&
    activeMysqlConfig.database === cfg.database
  ) {
    return mysqlPool;
  }

  await closeDatabase();

  const allowPublicKeyRetrieval =
    process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL !== undefined
      ? process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL === "true"
      : ["127.0.0.1", "localhost", "::1"].includes(cfg.host.toLowerCase());

  let setupConn;
  try {
    setupConn = await mysql.createConnection({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      allowPublicKeyRetrieval,
      connectTimeout: 8000
    });
    await setupConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${cfg.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    if (setupConn) {
      await setupConn.end().catch(() => {});
    }
  }

  mysqlPool = mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    allowPublicKeyRetrieval,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    charset: "utf8mb4",
    dateStrings: true
  });

  // Verify pool connectivity immediately
  const conn = await mysqlPool.getConnection();
  conn.release();

  activeClient = "mysql";
  activeMysqlConfig = cfg;
  activeDbPath = `mysql://${cfg.user}@${cfg.host}:${cfg.port}/${cfg.database}`;
  return mysqlPool;
}

function getMysqlPool() {
  if (!mysqlPool) {
    throw new Error("MySQL connection pool is not initialized. Call initializeDatabase() first.");
  }
  return mysqlPool;
}

async function closeDatabase() {
  if (mysqlPool) {
    const closingPool = mysqlPool;
    mysqlPool = null;
    activeMysqlConfig = null;
    await closingPool.end();
  }

  if (sqliteDb) {
    await new Promise((resolve, reject) => {
      const closing = sqliteDb;
      sqliteDb = null;
      closing.close(err => (err ? reject(err) : resolve()));
    });
  }

  activeDbPath = null;
  activeClient = null;
}

function normalizeSqlParams(params) {
  return params.map(v => (v === undefined ? null : v));
}

function run(sql, params = []) {
  const client = getClient();
  const cleanParams = normalizeSqlParams(params);

  if (client === "mysql") {
    const executor = txStorage.getStore() || getMysqlPool();
    return executor.query(sql, cleanParams).then(([result]) => ({
      id: result && result.insertId ? result.insertId : 0,
      changes: result && result.affectedRows ? result.affectedRows : 0
    }));
  }

  return new Promise((resolve, reject) => {
    getSqliteDb().run(sql, cleanParams, function (err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function all(sql, params = []) {
  const client = getClient();
  const cleanParams = normalizeSqlParams(params);

  if (client === "mysql") {
    const executor = txStorage.getStore() || getMysqlPool();
    return executor.query(sql, cleanParams).then(([rows]) => rows);
  }

  return new Promise((resolve, reject) => {
    getSqliteDb().all(sql, cleanParams, (err, rows) => (err ? reject(err) : resolve(rows)));
  });
}

function get(sql, params = []) {
  const client = getClient();
  const cleanParams = normalizeSqlParams(params);

  if (client === "mysql") {
    const executor = txStorage.getStore() || getMysqlPool();
    return executor.query(sql, cleanParams).then(([rows]) => rows[0]);
  }

  return new Promise((resolve, reject) => {
    getSqliteDb().get(sql, cleanParams, (err, row) => (err ? reject(err) : resolve(row)));
  });
}

/**
 * Execute an async callback inside a database transaction (MySQL connection-scoped via ALS, SQLite serialized).
 */
async function withTransaction(work) {
  if (getClient() === "mysql") {
    const existingConn = txStorage.getStore();
    if (existingConn) {
      return work();
    }

    const conn = await getMysqlPool().getConnection();
    await conn.beginTransaction();
    try {
      const result = await txStorage.run(conn, work);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  }

  const next = txQueue.then(async () => {
    await run("BEGIN IMMEDIATE TRANSACTION");
    try {
      const result = await work();
      await run("COMMIT");
      return result;
    } catch (err) {
      await run("ROLLBACK").catch(() => {});
      throw err;
    }
  });

  txQueue = next.catch(() => {});
  return next;
}

function isDuplicateKeyError(err) {
  if (!err) return false;
  if (err.code === "ER_DUP_ENTRY" || err.errno === 1062) return true;
  if (err.code === "SQLITE_CONSTRAINT" && err.message && err.message.includes("UNIQUE")) return true;
  return Boolean(err.message && (err.message.includes("UNIQUE") || err.message.includes("Duplicate entry")));
}

async function columnExists(tableName, columnName) {
  if (getClient() === "mysql") {
    const row = await get(
      `SELECT COLUMN_NAME AS name
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [tableName, columnName]
    );
    return Boolean(row);
  }
  const cols = await all(`PRAGMA table_info(${tableName})`);
  return cols.some(col => col.name === columnName);
}

async function indexExists(tableName, indexName) {
  if (getClient() === "mysql") {
    const row = await get(
      `SELECT INDEX_NAME AS name
       FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
      [tableName, indexName]
    );
    return Boolean(row);
  }
  const row = await get(
    "SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?",
    [indexName]
  );
  return Boolean(row);
}

const MIGRATIONS = [
  {
    id: "001_initial_schema",
    up: async () => {
      if (getClient() === "mysql") {
        await run(`CREATE TABLE IF NOT EXISTS clubs (
          id INT AUTO_INCREMENT PRIMARY KEY,
          name VARCHAR(100) NOT NULL,
          category VARCHAR(60) NOT NULL,
          description TEXT NOT NULL,
          image VARCHAR(500) NOT NULL DEFAULT '',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_clubs_name (name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

        await run(`CREATE TABLE IF NOT EXISTS events (
          id INT AUTO_INCREMENT PRIMARY KEY,
          title VARCHAR(150) NOT NULL,
          club VARCHAR(100) NOT NULL,
          category VARCHAR(60) NOT NULL DEFAULT '',
          date VARCHAR(20) NOT NULL,
          time VARCHAR(40) NOT NULL,
          location VARCHAR(150) NOT NULL,
          description TEXT NOT NULL,
          rules TEXT NOT NULL,
          link VARCHAR(500) NOT NULL DEFAULT '',
          image VARCHAR(500) NOT NULL DEFAULT '',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

        await run(`CREATE TABLE IF NOT EXISTS registrations (
          id INT AUTO_INCREMENT PRIMARY KEY,
          event_id INT NOT NULL,
          student_name VARCHAR(120) NOT NULL,
          email VARCHAR(190) NOT NULL,
          student_id VARCHAR(50) NULL DEFAULT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT fk_registrations_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
          UNIQUE KEY uq_registrations_event_email (event_id, email)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
        return;
      }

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
      const hasStatus = await columnExists("events", "status");
      if (!hasStatus) {
        if (getClient() === "mysql") {
          await run("ALTER TABLE events ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'upcoming'");
        } else {
          await run("ALTER TABLE events ADD COLUMN status TEXT NOT NULL DEFAULT 'upcoming'");
        }
      }

      if (getClient() === "mysql") {
        await run(`CREATE TABLE IF NOT EXISTS admin_users (
          id INT AUTO_INCREMENT PRIMARY KEY,
          username VARCHAR(100) NOT NULL,
          email VARCHAR(190) NULL,
          password_hash VARCHAR(255) NOT NULL,
          role VARCHAR(40) NOT NULL DEFAULT 'admin',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_admin_users_username (username),
          UNIQUE KEY uq_admin_users_email (email)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

        await run(`CREATE TABLE IF NOT EXISTS admin_sessions (
          jti VARCHAR(64) PRIMARY KEY,
          admin_id INT NOT NULL,
          expires_at BIGINT NOT NULL,
          revoked TINYINT(1) NOT NULL DEFAULT 0,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT fk_admin_sessions_user FOREIGN KEY (admin_id) REFERENCES admin_users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
        return;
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
      if (getClient() === "mysql") {
        // Deduplicate on non-empty student_id while keeping the earliest registration id
        const dupRows = await all(`
          SELECT r.id
          FROM registrations r
          JOIN (
            SELECT event_id, UPPER(TRIM(student_id)) AS norm_sid, MIN(id) AS keep_id
            FROM registrations
            WHERE student_id IS NOT NULL AND TRIM(student_id) <> ''
            GROUP BY event_id, UPPER(TRIM(student_id))
          ) k ON k.event_id = r.event_id AND k.norm_sid = UPPER(TRIM(r.student_id))
          WHERE r.student_id IS NOT NULL AND TRIM(r.student_id) <> '' AND r.id <> k.keep_id
        `);
        for (const dup of dupRows) {
          await run("DELETE FROM registrations WHERE id = ?", [dup.id]);
        }

        await run(`
          UPDATE registrations
          SET student_id = CASE
            WHEN student_id IS NULL OR TRIM(student_id) = '' THEN NULL
            ELSE UPPER(TRIM(student_id))
          END
        `);

        if (!(await indexExists("registrations", "uq_registrations_event_student_id"))) {
          await run(
            "CREATE UNIQUE INDEX uq_registrations_event_student_id ON registrations (event_id, student_id)"
          );
        }
        return;
      }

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
  },
  {
    id: "010_dataset_integration_schema",
    up: async () => {
      const isMysql = getClient() === "mysql";

      if (!(await columnExists("clubs", "club_code"))) {
        await run(isMysql
          ? "ALTER TABLE clubs ADD COLUMN club_code VARCHAR(32) NULL UNIQUE AFTER id"
          : "ALTER TABLE clubs ADD COLUMN club_code TEXT");
      }
      if (!(await columnExists("clubs", "coordinator"))) {
        await run(isMysql
          ? "ALTER TABLE clubs ADD COLUMN coordinator VARCHAR(120) NOT NULL DEFAULT '' AFTER description"
          : "ALTER TABLE clubs ADD COLUMN coordinator TEXT NOT NULL DEFAULT ''");
      }
      if (!(await columnExists("clubs", "founded_year"))) {
        await run(isMysql
          ? "ALTER TABLE clubs ADD COLUMN founded_year INT NULL AFTER coordinator"
          : "ALTER TABLE clubs ADD COLUMN founded_year INTEGER");
      }
      if (!isMysql && !(await indexExists("clubs", "idx_clubs_club_code"))) {
        await run("CREATE UNIQUE INDEX IF NOT EXISTS idx_clubs_club_code ON clubs (club_code) WHERE club_code IS NOT NULL");
      }

      if (!(await columnExists("events", "event_code"))) {
        await run(isMysql
          ? "ALTER TABLE events ADD COLUMN event_code VARCHAR(32) NULL UNIQUE AFTER id"
          : "ALTER TABLE events ADD COLUMN event_code TEXT");
      }
      if (!(await columnExists("events", "capacity"))) {
        await run(isMysql
          ? "ALTER TABLE events ADD COLUMN capacity INT NULL AFTER location"
          : "ALTER TABLE events ADD COLUMN capacity INTEGER");
      }
      if (!isMysql && !(await indexExists("events", "idx_events_event_code"))) {
        await run("CREATE UNIQUE INDEX IF NOT EXISTS idx_events_event_code ON events (event_code) WHERE event_code IS NOT NULL");
      }

      const regColumns = [
        ["record_id", isMysql ? "VARCHAR(32) NULL UNIQUE AFTER id" : "TEXT"],
        ["department", isMysql ? "VARCHAR(80) NOT NULL DEFAULT '' AFTER student_id" : "TEXT NOT NULL DEFAULT ''"],
        ["year_of_study", isMysql ? "INT NULL AFTER department" : "INTEGER"],
        ["registration_code", isMysql ? "VARCHAR(32) NULL AFTER year_of_study" : "TEXT"],
        ["registration_status", isMysql ? "VARCHAR(30) NOT NULL DEFAULT 'Confirmed' AFTER registration_code" : "TEXT NOT NULL DEFAULT 'Confirmed'"],
        ["registration_date", isMysql ? "VARCHAR(20) NULL AFTER registration_status" : "TEXT"],
        ["days_before_event", isMysql ? "INT NULL AFTER registration_date" : "INTEGER"],
        ["attendance_id", isMysql ? "VARCHAR(32) NULL AFTER days_before_event" : "TEXT"],
        ["attended", isMysql ? "VARCHAR(10) NOT NULL DEFAULT 'No' AFTER attendance_id" : "TEXT NOT NULL DEFAULT 'No'"],
        ["check_in_time", isMysql ? "VARCHAR(20) NULL AFTER attended" : "TEXT"]
      ];
      for (const [col, def] of regColumns) {
        if (!(await columnExists("registrations", col))) {
          await run(`ALTER TABLE registrations ADD COLUMN ${col} ${def}`);
        }
      }
      if (!isMysql && !(await indexExists("registrations", "idx_registrations_record_id"))) {
        await run("CREATE UNIQUE INDEX IF NOT EXISTS idx_registrations_record_id ON registrations (record_id) WHERE record_id IS NOT NULL");
      }

      if (isMysql) {
        await run(`CREATE TABLE IF NOT EXISTS students (
          id INT AUTO_INCREMENT PRIMARY KEY,
          student_id VARCHAR(40) NOT NULL,
          name VARCHAR(120) NOT NULL,
          email VARCHAR(190) NOT NULL,
          department VARCHAR(80) NOT NULL DEFAULT '',
          year_of_study INT NULL,
          total_clubs INT NOT NULL DEFAULT 0,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_students_student_id (student_id),
          UNIQUE KEY uq_students_email (email)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

        await run(`CREATE TABLE IF NOT EXISTS club_memberships (
          id INT AUTO_INCREMENT PRIMARY KEY,
          student_id VARCHAR(40) NOT NULL,
          club_id INT NOT NULL,
          member_role VARCHAR(40) NOT NULL DEFAULT 'Member',
          join_date VARCHAR(20) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_club_membership (student_id, club_id),
          CONSTRAINT fk_memberships_club FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      } else {
        await run(`CREATE TABLE IF NOT EXISTS students (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          student_id TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          department TEXT NOT NULL DEFAULT '',
          year_of_study INTEGER,
          total_clubs INTEGER NOT NULL DEFAULT 0,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )`);

        await run(`CREATE TABLE IF NOT EXISTS club_memberships (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          student_id TEXT NOT NULL,
          club_id INTEGER NOT NULL,
          member_role TEXT NOT NULL DEFAULT 'Member',
          join_date TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(club_id) REFERENCES clubs(id) ON DELETE CASCADE,
          UNIQUE(student_id, club_id)
        )`);
      }
    }
  }
];

async function runMigrations() {
  if (getClient() === "mysql") {
    await run(`CREATE TABLE IF NOT EXISTS schema_migrations (
      id VARCHAR(120) PRIMARY KEY,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  } else {
    await run(`CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
  }

  const appliedRows = await all("SELECT id FROM schema_migrations");
  const appliedIds = new Set(appliedRows.map(r => r.id));

  for (const migration of MIGRATIONS) {
    if (appliedIds.has(migration.id)) {
      continue;
    }

    await migration.up();
    await run("INSERT INTO schema_migrations(id) VALUES(?)", [migration.id]);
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
      await run("INSERT INTO clubs(name, category, description, image) VALUES(?, ?, ?, ?)", c);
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
  const cleanEmail = typeof email === "string" && email.trim() ? email.trim() : null;

  if (!cleanUsername) {
    throw new Error("Username is required");
  }
  if (typeof password !== "string" || password.length < 8) {
    throw new Error("Password must be at least 8 characters long");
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
  const client = resolveClient(options);

  if (client === "mysql") {
    await openMysqlPool(options);
  } else {
    const targetPath = resolveDbPath(options.dbPath);
    await openSqliteAt(targetPath);
    await run("PRAGMA foreign_keys = ON");
    await run("PRAGMA busy_timeout = 5000");
  }

  await runMigrations();

  if (!options.skipSeed) {
    await seedInitialData();
  }

  if (
    !options.skipSeed &&
    !options.skipDataset &&
    process.env.NODE_ENV !== "test" &&
    process.env.SKIP_DATASET_IMPORT !== "1"
  ) {
    const { importMasterDatasetIfEmpty } = require("./services/datasetImporter");
    await importMasterDatasetIfEmpty();
  }

  await bootstrapEnvAdminIfConfigured();
}

module.exports = {
  getClient,
  getDbPath: () => activeDbPath || (getClient() === "mysql"
    ? `mysql://${resolveMysqlConfig().user}@${resolveMysqlConfig().host}:${resolveMysqlConfig().port}/${resolveMysqlConfig().database}`
    : resolveDbPath()),
  run,
  all,
  get,
  withTransaction,
  isDuplicateKeyError,
  initializeDatabase,
  closeDatabase,
  createAdminUser
};
