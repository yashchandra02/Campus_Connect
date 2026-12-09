const express = require("express");
const router = express.Router();
const { all, get, run, withTransaction } = require("../database");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const {
  isPlainObject,
  parsePositiveIntId,
  isValidCalendarDate,
  getTodayDateString,
  isValidStudentId
} = require("../utils/validation");

router.post("/", async (req, res, next) => {
  try {
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: "Invalid request body" });
    }

    const {
      event_id,
      student_name,
      email,
      student_id
    } = req.body;

    const eventId = parsePositiveIntId(event_id);
    if (
      !eventId ||
      ![student_name, email, student_id].every(v => typeof v === "string" && v.trim())
    ) {
      return res.status(400).json({
        error: "Valid event_id, student_name, email and student_id are required"
      });
    }

    if (student_name.trim().length > 100) {
      return res.status(400).json({
        error: "student_name must be 100 characters or fewer"
      });
    }

    if (!isValidStudentId(student_id)) {
      return res.status(400).json({
        error: "student_id must be a valid string of 50 characters or fewer"
      });
    }

    const trimmedEmail = email.trim();
    if (trimmedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return res.status(400).json({
        error: "Enter a valid email address"
      });
    }

    const event = await get(
      "SELECT id, date, status FROM events WHERE id = ?",
      [eventId]
    );

    if (!event) {
      return res.status(404).json({
        error: "Event not found"
      });
    }

    const normalizedStatus = String(event.status || "upcoming").trim().toLowerCase();
    if (normalizedStatus === "cancelled" || normalizedStatus === "canceled") {
      return res.status(400).json({
        error: "Registration is unavailable because this event has been cancelled"
      });
    }

    if (!isValidCalendarDate(event.date)) {
      return res.status(500).json({
        error: "Event has an invalid date configuration"
      });
    }

    const today = getTodayDateString();
    if (event.date < today) {
      return res.status(400).json({
        error: "Registration is closed for past events"
      });
    }

    const normalizedEmail = trimmedEmail.toLowerCase();
    const normalizedStudentId = student_id.trim().toUpperCase();

    const outcome = await withTransaction(async () => {
      const existing = await all(
        `SELECT email, student_id
         FROM registrations
         WHERE event_id = ?
           AND (LOWER(TRIM(email)) = ? OR UPPER(TRIM(student_id)) = ?)`,
        [eventId, normalizedEmail, normalizedStudentId]
      );

      if (existing.length > 0) {
        const emailMatches = existing.some(
          row => String(row.email || "").trim().toLowerCase() === normalizedEmail
        );
        const usnMatches = existing.some(
          row => String(row.student_id || "").trim().toUpperCase() === normalizedStudentId
        );

        let conflictMessage = "You are already registered for this event";
        if (emailMatches && usnMatches) {
          conflictMessage = "A student with this email and USN is already registered for this event";
        } else if (emailMatches) {
          conflictMessage = "This email is already registered for this event";
        } else if (usnMatches) {
          conflictMessage = "This USN is already registered for this event";
        }

        return { conflict: conflictMessage };
      }

      const result = await run(
        `INSERT INTO registrations
         (event_id, student_name, email, student_id)
         VALUES (?, ?, ?, ?)`,
        [
          eventId,
          student_name.trim(),
          normalizedEmail,
          normalizedStudentId
        ]
      );

      return { id: result.id };
    });

    if (outcome.conflict) {
      return res.status(409).json({
        error: outcome.conflict
      });
    }

    res.status(201).json({
      id: outcome.id,
      message: "Registration successful"
    });
  } catch (e) {
    if (e.message && e.message.includes("UNIQUE")) {
      const isUsnConflict = e.message.includes("idx_registrations_event_student_id");
      return res.status(409).json({
        error: isUsnConflict
          ? "This USN is already registered for this event"
          : "This email or USN is already registered for this event"
      });
    }
    next(e);
  }
});

router.get("/", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { event_id } = req.query;
    const baseSelect = `
      SELECT
        r.id,
        r.event_id,
        r.student_name,
        r.email,
        r.student_id,
        r.created_at,
        e.title AS event_title,
        e.date AS event_date,
        e.club AS event_club,
        e.status AS event_status
      FROM registrations r
      JOIN events e ON e.id = r.event_id
    `;

    if (event_id !== undefined && String(event_id).trim() !== "") {
      const parsedEventId = parsePositiveIntId(event_id);
      if (!parsedEventId) {
        return res.status(400).json({ error: "Invalid event_id filter" });
      }

      const rows = await all(
        `${baseSelect} WHERE r.event_id = ? ORDER BY r.created_at DESC, r.id DESC`,
        [parsedEventId]
      );
      return res.json(rows);
    }

    const rows = await all(
      `${baseSelect} ORDER BY r.created_at DESC, r.id DESC`
    );
    res.json(rows);
  } catch (e) {
    next(e);
  }
});

module.exports = router;
