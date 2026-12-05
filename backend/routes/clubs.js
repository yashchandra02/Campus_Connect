const express = require("express");
const router = express.Router();
const { all, get, run, withTransaction } = require("../database");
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

  const { name, category, description, image = "" } = body;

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

  return {
    data: {
      name: name.trim(),
      category: category.trim(),
      description: description.trim(),
      image: image.trim()
    }
  };
}

router.get("/", async (_req, res, next) => {
  try {
    res.json(await all("SELECT * FROM clubs ORDER BY name"));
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

    const club = await get("SELECT * FROM clubs WHERE id = ?", [id]);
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
      "INSERT INTO clubs(name, category, description, image) VALUES(?, ?, ?, ?)",
      [data.name, data.category, data.description, data.image]
    );

    res.status(201).json(await get("SELECT * FROM clubs WHERE id = ?", [result.id]));
  } catch (e) {
    if (e.message && e.message.includes("UNIQUE")) {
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
        "UPDATE clubs SET name = ?, category = ?, description = ?, image = ? WHERE id = ?",
        [data.name, data.category, data.description, data.image, id]
      );

      if (existing.name !== data.name) {
        await run(
          "UPDATE events SET club = ? WHERE LOWER(club) = LOWER(?)",
          [data.name, existing.name]
        );
      }
    });

    res.json(await get("SELECT * FROM clubs WHERE id = ?", [id]));
  } catch (e) {
    if (e.message && e.message.includes("UNIQUE")) {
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
