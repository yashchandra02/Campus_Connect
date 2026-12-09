require("dotenv").config();
const express = require("express");
const cors = require("cors");
const authRouter = require("./routes/auth");
const clubsRouter = require("./routes/clubs");
const eventsRouter = require("./routes/events");
const registrationsRouter = require("./routes/registrations");
const statsRouter = require("./routes/stats");
const { initializeDatabase, getClient } = require("./database");

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5500",
  "http://127.0.0.1:5500",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:8080",
  "http://127.0.0.1:8080"
];

function getAllowedOrigins() {
  const raw = process.env.CLIENT_ORIGIN;
  if (typeof raw === "string" && raw.trim()) {
    return raw
      .split(",")
      .map(origin => origin.trim())
      .filter(Boolean);
  }
  return DEFAULT_ALLOWED_ORIGINS;
}

function createApp() {
  const app = express();
  const allowedOrigins = getAllowedOrigins();

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    next();
  });

  app.use(cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    }
  }));

  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.json({ name: "Campus Connect API", status: "running", version: "1.0.0" });
  });

  app.get("/api/health", (_req, res) => res.json({ status: "ok", dbClient: getClient() }));

  app.use("/api/auth", authRouter);
  app.use("/api/clubs", clubsRouter);
  app.use("/api/events", eventsRouter);
  app.use("/api/registrations", registrationsRouter);
  app.use("/api/stats", statsRouter);

  app.use((_req, res) => res.status(404).json({ error: "Endpoint not found" }));

  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
      return res.status(400).json({ error: "Invalid JSON request body" });
    }
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}

const app = createApp();
const PORT = process.env.PORT || 5000;

if (require.main === module) {
  initializeDatabase()
    .then(() => {
      app.listen(PORT, () => console.log(`Campus Connect API running on port ${PORT}`));
    })
    .catch(err => {
      console.error("Database initialization failed:", err.message || err);
      if (err && (err.code === "ER_ACCESS_DENIED_ERROR" || err.code === "ECONNREFUSED" || err.code === "ENOTFOUND")) {
        console.error(
          "Hint: Verify DB_CLIENT, MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, and MYSQL_DATABASE in backend/.env."
        );
      }
      process.exit(1);
    });
}

module.exports = { app, createApp, initializeDatabase };
