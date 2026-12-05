
const express = require("express");
const router = express.Router();
const { get, run } = require("../database");

router.post("/", async (req, res, next) => {
  try {
    const {
      event_id,
      student_name,
      email,
      student_id = ""
    } = req.body || {};

    // Validate required fields
    if (
      !Number.isInteger(Number(event_id)) ||
      Number(event_id) <= 0 ||
      ![student_name, email].every(
        value => typeof value === "string" && value.trim()
      )
    ) {
      return res.status(400).json({
        error: "Valid event_id, student_name and email are required"
      });
    }

    // Validate optional student ID
    if (typeof student_id !== "string") {
      return res.status(400).json({
        error: "student_id must be a string"
      });
    }

    // Validate email
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({
        error: "Enter a valid email address"
      });
    }

    // Find event and retrieve its date
    const event = await get(
      "SELECT id, date FROM events WHERE id = ?",
      [Number(event_id)]
    );

    if (!event) {
      return res.status(404).json({
        error: "Event not found"
      });
    }

    // Validate event date
    if (
      typeof event.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(event.date)
    ) {
      return res.status(500).json({
        error: "Event has an invalid date configuration"
      });
    }

    // Get today's date using the server's local calendar
    const now = new Date();
    const today = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0")
    ].join("-");

    // Reject registrations for past events
    if (event.date < today) {
      return res.status(400).json({
        error: "Registration is closed for past events"
      });
    }

    // Save registration
    const result = await run(
      `INSERT INTO registrations
       (event_id, student_name, email, student_id)
       VALUES (?, ?, ?, ?)`,
      [
        Number(event_id),
        student_name.trim(),
        email.trim().toLowerCase(),
        student_id.trim()
      ]
    );

    res.status(201).json({
      id: result.id,
      message: "Registration successful"
    });

  } catch (e) {
    if (e.message && e.message.includes("UNIQUE")) {
      return res.status(409).json({
        error: "This email is already registered for the event"
      });
    }

    next(e);
  }
});

// Block public access to registration records
router.get("/", async (req, res) => {
  return res.status(403).json({
    error: "Access denied. Authentication is required to view registrations."
  });
});

module.exports = router;
