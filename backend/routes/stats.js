const express = require("express");
const router = express.Router();
const { all, get, getClient } = require("../database");
const { getTodayDateString } = require("../utils/validation");

router.get("/", async (_req, res, next) => {
  try {
    const today = getTodayDateString();
    const [
      clubsRow,
      eventsRow,
      upcomingRow,
      studentsRow,
      membershipsRow,
      registrationsRow,
      attendedRow,
      departments
    ] = await Promise.all([
      get("SELECT COUNT(*) AS count FROM clubs"),
      get("SELECT COUNT(*) AS count FROM events"),
      get("SELECT COUNT(*) AS count FROM events WHERE date >= ? AND status <> 'cancelled'", [today]),
      get("SELECT COUNT(*) AS count FROM students"),
      get("SELECT COUNT(*) AS count FROM club_memberships"),
      get("SELECT COUNT(*) AS count FROM registrations"),
      get("SELECT COUNT(*) AS count FROM registrations WHERE attended = 'Yes'"),
      all(
        `SELECT department, COUNT(*) AS count
         FROM students
         WHERE department <> ''
         GROUP BY department
         ORDER BY count DESC`
      )
    ]);

    const totalEvents = eventsRow?.count || 0;
    const upcomingEvents = upcomingRow?.count || 0;

    res.json({
      dbClient: getClient(),
      counts: {
        clubs: clubsRow?.count || 0,
        events: totalEvents,
        upcomingEvents,
        pastEvents: Math.max(0, totalEvents - upcomingEvents),
        students: studentsRow?.count || 0,
        memberships: membershipsRow?.count || 0,
        registrations: registrationsRow?.count || 0,
        attended: attendedRow?.count || 0
      },
      departments
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
