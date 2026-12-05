const { get } = require("../database");
const { verifyToken } = require("../utils/auth");

/**
 * Verify Bearer JWT and active, non-revoked session in SQLite.
 */
async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const payload = verifyToken(token);
    if (!payload || !payload.jti || !payload.sub) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    const session = await get(
      `SELECT s.jti, s.expires_at, s.revoked, u.id, u.username, u.email, u.role
       FROM admin_sessions s
       JOIN admin_users u ON u.id = s.admin_id
       WHERE s.jti = ?`,
      [payload.jti]
    );

    if (!session || session.revoked || session.expires_at <= nowSeconds) {
      return res.status(401).json({ error: "Session has expired or been logged out" });
    }

    req.admin = {
      id: session.id,
      username: session.username,
      email: session.email,
      role: session.role
    };
    req.tokenJti = session.jti;

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Ensure the authenticated account holds administrator privileges.
 */
function requireAdmin(req, res, next) {
  if (!req.admin) {
    return res.status(401).json({ error: "Authentication required" });
  }

  if (req.admin.role !== "admin") {
    return res.status(403).json({ error: "Forbidden: administrator privileges required" });
  }

  next();
}

module.exports = {
  requireAuth,
  requireAdmin
};
