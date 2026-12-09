const express = require("express");
const router = express.Router();
const { all, get, run, withTransaction, isDuplicateKeyError } = require("../database");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const {
  isPlainObject,
  parsePositiveIntId,
  isValidImageReference
} = require("../utils/validation");

function validateClubPayload(body) {
  if (!isPlainObject(body)) {
    return { error: "Invalid request body" };
  }

  const { name, category, description, image = "", coordinator = "", founded_year = null } = body;

  if (![name, category, description].every(v => typeof v === "string" && v.trim())) {
    return { error: "name, category and description are required" };
  }

  if (name.trim().length > 100) {
    return { error: "Club name must be 100 characters or fewer" };
  }
  if (category.trim().length > 60) {
    return { error: "Category must be 60 characters or fewer" };
  }
  if (description.trim().length > 1000) {
    return { error: "Description must be 1000 characters or fewer" };
  }
  if (typeof image !== "string" || !isValidImageReference(image)) {
    return { error: "image must be a valid relative path or http(s) URL" };
  }
  if (coordinator !== null && coordinator !== undefined && typeof coordinator !== "string") {
    return { error: "coordinator must be a string" };
  }
  const cleanCoordinator = typeof coordinator === "string" ? coordinator.trim() : "";
  if (cleanCoordinator.length > 120) {
    return { error: "Coordinator must be 120 characters or fewer" };
  }

  let parsedFoundedYear = null;
  if (founded_year !== null && founded_year !== undefined && String(founded_year).trim() !== "") {
    const yearNum = Number(founded_year);
    if (!Number.isInteger(yearNum) || yearNum < 1900 || yearNum > 2100) {
      return { error: "founded_year must be a valid year between 1900 and 2100" };
    }
    parsedFoundedYear = yearNum;
  }

  return {
    data: {
      name: name.trim(),
      category: category.trim(),
      description: description.trim(),
      coordinator: cleanCoordinator,
      founded_year: parsedFoundedYear,
      image: image.trim()
    }
  };
}

const CLUB_SELECT = `
  SELECT
    c.*,
    (SELECT COUNT(*) FROM events e WHERE LOWER(e.club) = LOWER(c.name)) AS event_count,
    (SELECT COUNT(*) FROM club_memberships m WHERE m.club_id = c.id) AS member_count
  FROM clubs c
`;

router.get("/", async (_req, res, next) => {
  try {
    res.json(await all(`${CLUB_SELECT} ORDER BY c.name`));
  } catch (e) {
    next(e);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Invalid club ID" });
    }

    const club = await get(`${CLUB_SELECT} WHERE c.id = ?`, [id]);
    if (!club) {
      return res.status(404).json({ error: "Club not found" });
    }

    res.json(club);
  } catch (e) {
    next(e);
  }
});

router.post("/", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = validateClubPayload(req.body);
    if (error) {
      return res.status(400).json({ error });
    }

    const duplicate = await get(
      "SELECT id FROM clubs WHERE LOWER(name) = LOWER(?)",
      [data.name]
    );
    if (duplicate) {
      return res.status(409).json({ error: "Club name already exists" });
    }

    const result = await run(
      "INSERT INTO clubs(name, category, description, coordinator, founded_year, image) VALUES(?, ?, ?, ?, ?, ?)",
      [data.name, data.category, data.description, data.coordinator, data.founded_year, data.image]
    );

    res.status(201).json(await get(`${CLUB_SELECT} WHERE c.id = ?`, [result.id]));
  } catch (e) {
    if (isDuplicateKeyError(e)) {
      return res.status(409).json({ error: "Club name already exists" });
    }
    next(e);
  }
});

router.put("/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Invalid club ID" });
    }

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: "Invalid request body" });
    }

    const existing = await get("SELECT * FROM clubs WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ error: "Club not found" });
    }

    const merged = {
      name: req.body.name !== undefined ? req.body.name : existing.name,
      category: req.body.category !== undefined ? req.body.category : existing.category,
      description: req.body.description !== undefined ? req.body.description : existing.description,
      coordinator: req.body.coordinator !== undefined ? req.body.coordinator : existing.coordinator,
      founded_year: req.body.founded_year !== undefined ? req.body.founded_year : existing.founded_year,
      image: req.body.image !== undefined ? req.body.image : existing.image
    };

    const { data, error } = validateClubPayload(merged);
    if (error) {
      return res.status(400).json({ error });
    }

    const duplicate = await get(
      "SELECT id FROM clubs WHERE LOWER(name) = LOWER(?) AND id != ?",
      [data.name, id]
    );
    if (duplicate) {
      return res.status(409).json({ error: "Club name already exists" });
    }

    await withTransaction(async () => {
      await run(
        "UPDATE clubs SET name = ?, category = ?, description = ?, coordinator = ?, founded_year = ?, image = ? WHERE id = ?",
        [data.name, data.category, data.description, data.coordinator, data.founded_year, data.image, id]
      );

      if (existing.name !== data.name) {
        await run(
          "UPDATE events SET club = ? WHERE LOWER(club) = LOWER(?)",
          [data.name, existing.name]
        );
      }
    });

    res.json(await get(`${CLUB_SELECT} WHERE c.id = ?`, [id]));
  } catch (e) {
    if (isDuplicateKeyError(e)) {
      return res.status(409).json({ error: "Club name already exists" });
    }
    next(e);
  }
});

router.delete("/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Invalid club ID" });
    }

    const existing = await get("SELECT * FROM clubs WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ error: "Club not found" });
    }

    const eventRef = await get(
      "SELECT COUNT(*) AS count FROM events WHERE LOWER(club) = LOWER(?)",
      [existing.name]
    );
    if (eventRef && eventRef.count > 0) {
      return res.status(409).json({
        error: "Cannot delete club while events are associated with it. Delete or reassign those events first."
      });
    }

    await run("DELETE FROM clubs WHERE id = ?", [id]);
    res.json({ message: "Club deleted" });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
