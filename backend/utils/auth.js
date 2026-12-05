const crypto = require("crypto");
const { promisify } = require("util");

const scryptAsync = promisify(crypto.scrypt);

let ephemeralJwtSecret = null;
let warnedMissingSecret = false;

/**
 * Return the JWT signing secret from environment configuration, or a
 * per-process cryptographically random secret if none is configured.
 */
function getJwtSecret() {
  const configured = typeof process.env.JWT_SECRET === "string"
    ? process.env.JWT_SECRET.trim()
    : "";

  if (configured) {
    return configured;
  }

  if (!ephemeralJwtSecret) {
    ephemeralJwtSecret = crypto.randomBytes(32).toString("hex");
  }

  if (!warnedMissingSecret && process.env.NODE_ENV !== "test") {
    warnedMissingSecret = true;
    console.warn(
      "[auth] JWT_SECRET is not set in environment; using an ephemeral secret for this process. Set JWT_SECRET in backend/.env so sessions survive restarts."
    );
  }

  return ephemeralJwtSecret;
}

/**
 * Hash a plaintext password with a random 16-byte salt using Node's scrypt KDF.
 */
async function hashPassword(password) {
  if (typeof password !== "string" || password.length < 8) {
    throw new Error("Password must be a string of at least 8 characters");
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = await scryptAsync(password, salt, 64);
  return `scrypt$${salt}$${Buffer.from(derivedKey).toString("hex")}`;
}

/**
 * Verify a plaintext password against a stored scrypt hash in constant time.
 */
async function verifyPassword(password, storedHash) {
  if (typeof password !== "string" || typeof storedHash !== "string") {
    return false;
  }

  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }

  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) {
    return false;
  }

  const expectedKey = Buffer.from(keyHex, "hex");
  const derivedKey = Buffer.from(await scryptAsync(password, salt, 64));

  if (expectedKey.length !== derivedKey.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedKey, derivedKey);
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(input) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLength = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLength), "base64").toString("utf8");
}

/**
 * Sign an HS256 JWT token for an authenticated admin user.
 */
function signToken(payload, expiresInSeconds = 8 * 60 * 60) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const jti = crypto.randomUUID();
  const exp = nowSeconds + expiresInSeconds;

  const headerSegment = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadSegment = base64UrlEncode(
    JSON.stringify({
      ...payload,
      jti,
      iat: nowSeconds,
      exp
    })
  );

  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signature = crypto
    .createHmac("sha256", getJwtSecret())
    .update(signingInput)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  return {
    token: `${signingInput}.${signature}`,
    jti,
    exp,
    expiresIn: expiresInSeconds
  };
}

/**
 * Verify an HS256 JWT token signature and expiration.
 * Returns the decoded payload, or null if invalid or expired.
 */
function verifyToken(token) {
  if (typeof token !== "string") {
    return null;
  }

  const segments = token.split(".");
  if (segments.length !== 3) {
    return null;
  }

  const [headerSegment, payloadSegment, signatureSegment] = segments;
  if (!headerSegment || !payloadSegment || !signatureSegment) {
    return null;
  }

  const signingInput = `${headerSegment}.${payloadSegment}`;
  const expectedSig = crypto
    .createHmac("sha256", getJwtSecret())
    .update(signingInput)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  const sigBuf = Buffer.from(signatureSegment, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const header = JSON.parse(base64UrlDecode(headerSegment));
    if (header.alg !== "HS256" || header.typ !== "JWT") {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(payloadSegment));
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== "number" || nowSeconds >= payload.exp) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

module.exports = {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken
};
