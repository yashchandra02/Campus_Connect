const express = require("express");
const router = express.Router();
const { get, run } = require("../database");
const { verifyPassword, signToken } = require("../utils/auth");
const { requireAuth } = require("../middleware/auth");
const { isPlainObject } = require("../utils/validation");

router.post("/login", async (req, res, next) => {
  try {
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: "Invalid request body" });
    }

    const { username, password } = req.body;
    if (
      typeof username !== "string" ||
      !username.trim() ||
      typeof password !== "string" ||
      !password
    ) {
      return res.status(400).json({ error: "Username and password are required" });
    }

    const user = await get(
      "SELECT id, username, email, password_hash, role FROM admin_users WHERE LOWER(username) = LOWER(?)",
      [username.trim()]
    );

    if (!user) {
      return res.status(401).json({ error: "Invalid username or password" });
    }

    const matches = await verifyPassword(password, user.password_hash);
    if (!matches) {
      return res.status(401).json({ error: "Invalid username or password" });
    }

    const { token, jti, exp, expiresIn } = signToken({
      sub: user.id,
      username: user.username,
      role: user.role
    });

    await run(
      "INSERT INTO admin_sessions(jti, admin_id, expires_at, revoked) VALUES(?, ?, ?, 0)",
      [jti, user.id, exp]
    );

    res.json({
      token,
      expiresIn,
      admin: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role
      }
    });
  } catch (err) {
    next(err);
  }
});

router.post("/logout", requireAuth, async (req, res, next) => {
  try {
    await run("UPDATE admin_sessions SET revoked = 1 WHERE jti = ?", [req.tokenJti]);
    res.json({ message: "Logged out successfully" });
  } catch (err) {
    next(err);
  }
});

router.get("/me", requireAuth, (req, res) => {
  res.json({ admin: req.admin });
});

module.exports = router;
