const express = require("express");
const router = express.Router();
const { all, get, run } = require("../database");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const {
  isPlainObject,
  parsePositiveIntId,
  isValidCalendarDate,
  isValidTimeString,
  isValidHttpUrl,
  isValidImageReference,
  normalizeEventStatus
} = require("../utils/validation");

const REQUIRED_FIELDS = ["title", "club", "date", "time", "location", "description"];

async function validateEventPayload(body) {
  if (!isPlainObject(body)) {
    return { error: "Invalid request body" };
  }

  for (const field of REQUIRED_FIELDS) {
    if (typeof body[field] !== "string" || !body[field].trim()) {
      return {
        error: "title, club, date, time, location and description are required"
      };
    }
  }

  const title = body.title.trim();
  const clubInput = body.club.trim();
  const date = body.date.trim();
  const time = body.time.trim();
  const location = body.location.trim();
  const description = body.description.trim();

  if (title.length > 150) {
    return { error: "Event title must be 150 characters or fewer" };
  }
  if (location.length > 150) {
    return { error: "Location must be 150 characters or fewer" };
  }
  if (description.length > 2000) {
    return { error: "Description must be 2000 characters or fewer" };
  }
  if (!isValidCalendarDate(date)) {
    return { error: "date must be a valid calendar date in YYYY-MM-DD format" };
  }
  if (!isValidTimeString(time)) {
    return { error: "time must be a valid time (e.g. 14:30 or 2:30 PM)" };
  }

  const optionalStringFields = ["category", "rules", "link", "image"];
  for (const field of optionalStringFields) {
    if (body[field] !== undefined && body[field] !== null && typeof body[field] !== "string") {
      return { error: `${field} must be a string` };
    }
  }

  const category = typeof body.category === "string" ? body.category.trim() : "";
  const rules = typeof body.rules === "string" ? body.rules.trim() : "";
  const link = typeof body.link === "string" ? body.link.trim() : "";
  const image = typeof body.image === "string" ? body.image.trim() : "";

  if (category.length > 60) {
    return { error: "category must be 60 characters or fewer" };
  }
  if (rules.length > 2000) {
    return { error: "rules must be 2000 characters or fewer" };
  }
  if (!isValidHttpUrl(link)) {
    return { error: "link must be a valid http or https URL" };
  }
  if (!isValidImageReference(image)) {
    return { error: "image must be a valid relative path or http(s) URL" };
  }

  const status = normalizeEventStatus(body.status);
  if (!status) {
    return { error: "status must be 'upcoming' or 'cancelled'" };
  }

  let capacity = null;
  if (body.capacity !== undefined && body.capacity !== null && String(body.capacity).trim() !== "") {
    const parsedCap = Number(body.capacity);
    if (!Number.isInteger(parsedCap) || parsedCap < 1 || parsedCap > 50000) {
      return { error: "capacity must be an integer between 1 and 50000" };
    }
    capacity = parsedCap;
  }

  const matchingClub = await get(
    "SELECT id, name FROM clubs WHERE LOWER(name) = LOWER(?)",
    [clubInput]
  );
  if (!matchingClub) {
    return { error: `Selected club "${clubInput}" does not exist` };
  }

  return {
    data: {
      title,
      club: matchingClub.name,
      category,
      date,
      time,
      location,
      capacity,
      description,
      rules,
      link,
      image,
      status
    }
  };
}

const EVENT_SELECT = `
  SELECT
    e.*,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.registration_status <> 'Walk-in') AS registration_count,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.attended = 'Yes') AS attendance_count,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id) AS participant_count
  FROM events e
`;

router.get("/", async (req, res, next) => {
  try {
    const { club, category, status } = req.query;
    let sql = EVENT_SELECT;
    const params = [];
    const conditions = [];

    if (typeof club === "string" && club.trim()) {
      conditions.push("LOWER(e.club) = LOWER(?)");
      params.push(club.trim());
    }

    if (typeof category === "string" && category.trim()) {
      conditions.push("LOWER(e.category) = LOWER(?)");
      params.push(category.trim());
    }

    if (typeof status === "string" && status.trim()) {
      const normalizedStatus = normalizeEventStatus(status);
      if (!normalizedStatus) {
        return res.status(400).json({ error: "Invalid status filter" });
      }
      conditions.push("e.status = ?");
      params.push(normalizedStatus);
    }

    if (conditions.length) {
      sql += " WHERE " + conditions.join(" AND ");
    }

    sql += " ORDER BY e.date, e.time, e.id";
    res.json(await all(sql, params));
  } catch (e) {
    next(e);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Invalid event ID" });
    }

    const event = await get(`${EVENT_SELECT} WHERE e.id = ?`, [id]);
    if (!event) {
      return res.status(404).json({ error: "Event not found" });
    }

    res.json(event);
  } catch (e) {
    next(e);
  }
});

router.post("/", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await validateEventPayload(req.body);
    if (error) {
      return res.status(400).json({ error });
    }

    const result = await run(
      `INSERT INTO events
       (title, club, category, date, time, location, capacity, description, rules, link, image, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.title,
        data.club,
        data.category,
        data.date,
        data.time,
        data.location,
        data.capacity,
        data.description,
        data.rules,
        data.link,
        data.image,
        data.status
      ]
    );

    res.status(201).json(await get(`${EVENT_SELECT} WHERE e.id = ?`, [result.id]));
  } catch (e) {
    next(e);
  }
});

router.put("/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Invalid event ID" });
    }

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: "Invalid request body" });
    }

    const existing = await get("SELECT * FROM events WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ error: "Event not found" });
    }

    const merged = {
      title: req.body.title !== undefined ? req.body.title : existing.title,
      club: req.body.club !== undefined ? req.body.club : existing.club,
      category: req.body.category !== undefined ? req.body.category : existing.category,
      date: req.body.date !== undefined ? req.body.date : existing.date,
      time: req.body.time !== undefined ? req.body.time : existing.time,
      location: req.body.location !== undefined ? req.body.location : existing.location,
      capacity: req.body.capacity !== undefined ? req.body.capacity : existing.capacity,
      description: req.body.description !== undefined ? req.body.description : existing.description,
      rules: req.body.rules !== undefined ? req.body.rules : existing.rules,
      link: req.body.link !== undefined ? req.body.link : existing.link,
      image: req.body.image !== undefined ? req.body.image : existing.image,
      status: req.body.status !== undefined ? req.body.status : existing.status
    };

    const { data, error } = await validateEventPayload(merged);
    if (error) {
      return res.status(400).json({ error });
    }

    await run(
      `UPDATE events
       SET title = ?, club = ?, category = ?, date = ?, time = ?, location = ?, capacity = ?,
           description = ?, rules = ?, link = ?, image = ?, status = ?
       WHERE id = ?`,
      [
        data.title,
        data.club,
        data.category,
        data.date,
        data.time,
        data.location,
        data.capacity,
        data.description,
        data.rules,
        data.link,
        data.image,
        data.status,
        id
      ]
    );

    res.json(await get(`${EVENT_SELECT} WHERE e.id = ?`, [id]));
  } catch (e) {
    next(e);
  }
});

router.delete("/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Invalid event ID" });
    }

    const result = await run("DELETE FROM events WHERE id = ?", [id]);
    if (!result.changes) {
      return res.status(404).json({ error: "Event not found" });
    }

    res.json({ message: "Event deleted" });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
