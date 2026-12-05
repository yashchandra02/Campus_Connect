function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parsePositiveIntId(raw) {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) {
    const parsed = Number(raw.trim());
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function isValidCalendarDate(dateStr) {
  if (typeof dateStr !== "string") return false;
  const trimmed = dateStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function isValidTimeString(timeStr) {
  if (typeof timeStr !== "string") return false;
  const trimmed = timeStr.trim();
  if (!trimmed) return false;

  // 24-hour format HH:MM (HTML time input)
  const match24 = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (match24) return true;

  // 12-hour format H:MM AM/PM (existing seed format)
  const match12 = /^(1[0-2]|0?[1-9]):([0-5]\d)\s?(AM|PM)$/i.test(trimmed);
  return match12;
}

function isValidHttpUrl(urlStr) {
  if (typeof urlStr !== "string") return false;
  const trimmed = urlStr.trim();
  if (!trimmed) return true;

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isValidImageReference(imageStr) {
  if (typeof imageStr !== "string") return false;
  const trimmed = imageStr.trim();
  if (!trimmed) return true;

  if (/^https?:\/\//i.test(trimmed)) {
    return isValidHttpUrl(trimmed);
  }

  // Allow safe relative asset paths such as "images/campus-hero.jpg"
  if (trimmed.includes("..") || /^[a-z]+:/i.test(trimmed)) {
    return false;
  }
  return /^[A-Za-z0-9._\-\/]+$/.test(trimmed);
}

function normalizeEventStatus(status) {
  if (status === undefined || status === null || status === "") {
    return "upcoming";
  }
  if (typeof status !== "string") {
    return null;
  }
  const normalized = status.trim().toLowerCase();
  if (normalized === "upcoming") return "upcoming";
  if (normalized === "cancelled" || normalized === "canceled") return "cancelled";
  return null;
}

function getTodayDateString() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")
  ].join("-");
}

function isValidStudentId(studentId) {
  if (typeof studentId !== "string") return false;
  const trimmed = studentId.trim();
  if (!trimmed) return true;
  if (trimmed.length > 50) return false;
  return /^[A-Za-z0-9._\-\/\s]+$/.test(trimmed);
}

module.exports = {
  isPlainObject,
  parsePositiveIntId,
  isValidCalendarDate,
  isValidTimeString,
  isValidHttpUrl,
  isValidImageReference,
  normalizeEventStatus,
  getTodayDateString,
  isValidStudentId
};
