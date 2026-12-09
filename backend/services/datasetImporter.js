const fs = require("fs");
const path = require("path");
const {
  getClient,
  all,
  get,
  run,
  withTransaction
} = require("../database");

const DEFAULT_DATASET_CSV_PATH = path.join(
  __dirname,
  "..",
  "database",
  "club_management_master_dataset.csv"
);

const CLUB_IMAGE_MAP = {
  "Coding Club": "images/club-logo-codecraft.svg",
  "Robotics Club": "images/club-logo-bmsce-robotics.png",
  "AI & ML Society": "images/club-logo-bmsce-acm.webp",
  "Cyber Security Club": "images/club-logo-protocol-bmsce.png",
  "Cultural Club": "images/event-creative-showcase.jpg",
  "Dance Club": "images/club-creative-canvas.jpg",
  "Music Club": "images/club-logo-echo-music.svg",
  "Drama Society": "images/event-open-mic.jpg",
  "Sports Club": "images/event-green-drive.jpg",
  "Photography Club": "images/event-design-world.jpg",
  "Literary Club": "images/club-logo-creative-canvas.svg",
  "Entrepreneurship Cell": "images/event-buildathon.jpg",
  "Placement Cell": "images/club-codecraft.jpg",
  "NSS / Social Service": "images/club-logo-impact-collective.svg",
  "Eco Club": "images/club-impact-collective.jpg"
};

function resolveDatasetClubImage(name, category) {
  if (CLUB_IMAGE_MAP[name]) {
    return CLUB_IMAGE_MAP[name];
  }
  const cat = String(category || "").toLowerCase();
  if (cat.includes("tech")) return "images/club-codecraft.jpg";
  if (cat.includes("cultural") || cat.includes("art")) return "images/club-creative-canvas.jpg";
  if (cat.includes("social") || cat.includes("sport")) return "images/club-impact-collective.jpg";
  return "images/campus-hero.jpg";
}

function resolveDatasetEventImage(title, category) {
  const text = `${title || ""} ${category || ""}`.toLowerCase();
  if (text.includes("hackathon") || text.includes("ctf") || text.includes("contest") || text.includes("robotics")) {
    return "images/event-buildathon.jpg";
  }
  if (text.includes("coding") || text.includes("aptitude") || text.includes("tech talk") || text.includes("workshop")) {
    return "images/event-coding-night.jpg";
  }
  if (text.includes("music") || text.includes("open mic") || text.includes("drama") || text.includes("fest")) {
    return "images/event-open-mic.jpg";
  }
  if (text.includes("dance") || text.includes("cultural") || text.includes("exhibition") || text.includes("literary") || text.includes("poetry")) {
    return "images/event-creative-showcase.jpg";
  }
  if (text.includes("photo") || text.includes("design") || text.includes("editing")) {
    return "images/event-design-world.jpg";
  }
  if (text.includes("eco") || text.includes("nss") || text.includes("awareness") || text.includes("sport")) {
    return "images/event-green-drive.jpg";
  }
  return "images/bmsce-hero.jpg";
}

function parseCsvRows(csvText) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (csvText[i + 1] === "\n") {
        i += 1;
      }
      row.push(field);
      field = "";
      if (row.some(cell => cell !== "")) {
        rows.push(row);
      }
      row = [];
    } else if (ch === "\n") {
      row.push(field);
      field = "";
      if (row.some(cell => cell !== "")) {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some(cell => cell !== "")) {
      rows.push(row);
    }
  }

  if (rows.length < 2) {
    return [];
  }

  const headers = rows[0].map(h => h.trim());
  return rows.slice(1).map(cells => {
    const record = {};
    for (let idx = 0; idx < headers.length; idx += 1) {
      record[headers[idx]] = (cells[idx] ?? "").trim();
    }
    return record;
  });
}

function parseOptionalInt(value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return null;
  }
  const n = Number(value);
  return Number.isInteger(n) ? n : null;
}

function defaultEventTimeForCode(eventCode) {
  const num = Number(String(eventCode || "").replace(/\D+/g, "")) || 1;
  const slots = ["10:00 AM", "11:00 AM", "2:00 PM", "3:30 PM", "4:30 PM"];
  return slots[(num - 1) % slots.length];
}

function chunkArray(items, chunkSize) {
  const chunks = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

async function importMasterDataset(options = {}) {
  const csvPath = options.csvPath || DEFAULT_DATASET_CSV_PATH;
  if (!fs.existsSync(csvPath)) {
    throw new Error(`Dataset CSV file not found at ${csvPath}`);
  }

  const rawCsv = fs.readFileSync(csvPath, "utf8");
  const records = parseCsvRows(rawCsv);
  if (!records.length) {
    return {
      clubsUpserted: 0,
      eventsUpserted: 0,
      studentsUpserted: 0,
      membershipsUpserted: 0,
      registrationsUpserted: 0
    };
  }

  const clubsMap = new Map();
  const eventsMap = new Map();
  const studentsMap = new Map();
  const membershipsMap = new Map();
  const registrationsList = [];

  for (const r of records) {
    if (r.organizer_club_id && r.organizer_club_name && !clubsMap.has(r.organizer_club_id)) {
      clubsMap.set(r.organizer_club_id, {
        club_code: r.organizer_club_id,
        name: r.organizer_club_name,
        category: r.club_category || "GENERAL",
        description: r.club_description || `${r.organizer_club_name} student community.`,
        coordinator: r.club_coordinator || "",
        founded_year: parseOptionalInt(r.club_founded_year),
        image: resolveDatasetClubImage(r.organizer_club_name, r.club_category)
      });
    }

    if (r.event_id && r.event_name && !eventsMap.has(r.event_id)) {
      const cap = parseOptionalInt(r.capacity);
      eventsMap.set(r.event_id, {
        event_code: r.event_id,
        title: r.event_name,
        club: r.organizer_club_name,
        category: r.event_category || "Event",
        date: r.event_date,
        time: defaultEventTimeForCode(r.event_id),
        location: r.venue || "BMSCE Campus",
        capacity: cap,
        description: `${r.event_name} organised by ${r.organizer_club_name} (${r.club_coordinator || "Faculty Coordinator"}). Venue: ${r.venue || "Campus"}${cap ? ` · Capacity: ${cap}` : ""}.`,
        rules: "Open to registered students with valid college ID. Check in at the venue registration desk.",
        link: "",
        image: resolveDatasetEventImage(r.event_name, r.event_category),
        status: "upcoming"
      });
    }

    if (r.student_id && r.student_email && !studentsMap.has(r.student_id)) {
      studentsMap.set(r.student_id, {
        student_id: r.student_id.toUpperCase(),
        name: r.student_name,
        email: r.student_email.toLowerCase(),
        department: r.student_department || "",
        year_of_study: parseOptionalInt(r.student_year),
        total_clubs: parseOptionalInt(r.student_total_clubs) ?? 0
      });
    }

    if (
      r.student_id &&
      r.organizer_club_id &&
      String(r.is_member_of_organizing_club).toLowerCase() === "yes"
    ) {
      const memKey = `${r.student_id.toUpperCase()}::${r.organizer_club_id}`;
      if (!membershipsMap.has(memKey)) {
        membershipsMap.set(memKey, {
          student_id: r.student_id.toUpperCase(),
          club_code: r.organizer_club_id,
          club_name: r.organizer_club_name,
          member_role: r.member_role || "Member",
          join_date: r.member_join_date || null
        });
      }
    }

    if (r.record_id && r.event_id && r.student_email) {
      registrationsList.push({
        record_id: r.record_id,
        event_code: r.event_id,
        student_name: r.student_name,
        email: r.student_email.toLowerCase(),
        student_id: r.student_id ? r.student_id.toUpperCase() : null,
        department: r.student_department || "",
        year_of_study: parseOptionalInt(r.student_year),
        registration_code: r.registration_id || null,
        registration_status: r.registration_status || (String(r.registered).toLowerCase() === "yes" ? "Confirmed" : "Walk-in"),
        registration_date: r.registration_date || null,
        days_before_event: parseOptionalInt(r.days_before_event_registered),
        attendance_id: r.attendance_id || null,
        attended: r.attended || "No",
        check_in_time: r.check_in_time || null
      });
    }
  }

  return withTransaction(async () => {
    const isMysql = getClient() === "mysql";
    const clubIdByName = new Map();
    const clubIdByCode = new Map();

    for (const club of clubsMap.values()) {
      const existing = await get(
        "SELECT id FROM clubs WHERE club_code = ? OR LOWER(name) = LOWER(?)",
        [club.club_code, club.name]
      );
      if (existing) {
        await run(
          `UPDATE clubs
           SET club_code = ?, category = ?, description = ?, coordinator = ?, founded_year = ?, image = ?
           WHERE id = ?`,
          [
            club.club_code,
            club.category,
            club.description,
            club.coordinator,
            club.founded_year,
            club.image,
            existing.id
          ]
        );
        clubIdByCode.set(club.club_code, existing.id);
        clubIdByName.set(club.name.toLowerCase(), existing.id);
      } else {
        const res = await run(
          `INSERT INTO clubs(club_code, name, category, description, coordinator, founded_year, image)
           VALUES(?, ?, ?, ?, ?, ?, ?)`,
          [
            club.club_code,
            club.name,
            club.category,
            club.description,
            club.coordinator,
            club.founded_year,
            club.image
          ]
        );
        clubIdByCode.set(club.club_code, res.id);
        clubIdByName.set(club.name.toLowerCase(), res.id);
      }
    }

    const eventIdByCode = new Map();
    for (const ev of eventsMap.values()) {
      const existing = await get(
        "SELECT id FROM events WHERE event_code = ? OR (LOWER(title) = LOWER(?) AND date = ?)",
        [ev.event_code, ev.title, ev.date]
      );
      if (existing) {
        await run(
          `UPDATE events
           SET event_code = ?, club = ?, category = ?, location = ?, capacity = ?, description = ?, image = ?
           WHERE id = ?`,
          [
            ev.event_code,
            ev.club,
            ev.category,
            ev.location,
            ev.capacity,
            ev.description,
            ev.image,
            existing.id
          ]
        );
        eventIdByCode.set(ev.event_code, existing.id);
      } else {
        const res = await run(
          `INSERT INTO events
           (event_code, title, club, category, date, time, location, capacity, description, rules, link, image, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            ev.event_code,
            ev.title,
            ev.club,
            ev.category,
            ev.date,
            ev.time,
            ev.location,
            ev.capacity,
            ev.description,
            ev.rules,
            ev.link,
            ev.image,
            ev.status
          ]
        );
        eventIdByCode.set(ev.event_code, res.id);
      }
    }

    // Batch upsert students
    const studentList = Array.from(studentsMap.values());
    for (const chunk of chunkArray(studentList, 200)) {
      const placeholders = chunk.map(() => "(?, ?, ?, ?, ?, ?)").join(", ");
      const params = [];
      for (const s of chunk) {
        params.push(s.student_id, s.name, s.email, s.department, s.year_of_study, s.total_clubs);
      }
      if (isMysql) {
        await run(
          `INSERT INTO students (student_id, name, email, department, year_of_study, total_clubs)
           VALUES ${placeholders}
           ON DUPLICATE KEY UPDATE
             name = VALUES(name),
             email = VALUES(email),
             department = VALUES(department),
             year_of_study = VALUES(year_of_study),
             total_clubs = VALUES(total_clubs)`,
          params
        );
      } else {
        await run(
          `INSERT INTO students (student_id, name, email, department, year_of_study, total_clubs)
           VALUES ${placeholders}
           ON CONFLICT(student_id) DO UPDATE SET
             name = excluded.name,
             email = excluded.email,
             department = excluded.department,
             year_of_study = excluded.year_of_study,
             total_clubs = excluded.total_clubs`,
          params
        );
      }
    }

    // Batch upsert club memberships
    const membershipRows = [];
    for (const mem of membershipsMap.values()) {
      const clubId = clubIdByCode.get(mem.club_code) || clubIdByName.get(mem.club_name.toLowerCase());
      if (clubId) {
        membershipRows.push([mem.student_id, clubId, mem.member_role, mem.join_date]);
      }
    }
    for (const chunk of chunkArray(membershipRows, 250)) {
      const placeholders = chunk.map(() => "(?, ?, ?, ?)").join(", ");
      const params = chunk.flat();
      if (isMysql) {
        await run(
          `INSERT INTO club_memberships (student_id, club_id, member_role, join_date)
           VALUES ${placeholders}
           ON DUPLICATE KEY UPDATE
             member_role = VALUES(member_role),
             join_date = VALUES(join_date)`,
          params
        );
      } else {
        await run(
          `INSERT INTO club_memberships (student_id, club_id, member_role, join_date)
           VALUES ${placeholders}
           ON CONFLICT(student_id, club_id) DO UPDATE SET
             member_role = excluded.member_role,
             join_date = excluded.join_date`,
          params
        );
      }
    }

    // Batch upsert event registrations/attendance rows
    const regRows = [];
    for (const reg of registrationsList) {
      const eventId = eventIdByCode.get(reg.event_code);
      if (!eventId) continue;
      regRows.push([
        reg.record_id,
        eventId,
        reg.student_name,
        reg.email,
        reg.student_id,
        reg.department,
        reg.year_of_study,
        reg.registration_code,
        reg.registration_status,
        reg.registration_date,
        reg.days_before_event,
        reg.attendance_id,
        reg.attended,
        reg.check_in_time
      ]);
    }
    for (const chunk of chunkArray(regRows, 200)) {
      const placeholders = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
      const params = chunk.flat();
      if (isMysql) {
        await run(
          `INSERT INTO registrations
           (record_id, event_id, student_name, email, student_id, department, year_of_study,
            registration_code, registration_status, registration_date, days_before_event,
            attendance_id, attended, check_in_time)
           VALUES ${placeholders}
           ON DUPLICATE KEY UPDATE
             record_id = VALUES(record_id),
             student_name = VALUES(student_name),
             department = VALUES(department),
             year_of_study = VALUES(year_of_study),
             registration_code = VALUES(registration_code),
             registration_status = VALUES(registration_status),
             registration_date = VALUES(registration_date),
             days_before_event = VALUES(days_before_event),
             attendance_id = VALUES(attendance_id),
             attended = VALUES(attended),
             check_in_time = VALUES(check_in_time)`,
          params
        );
      } else {
        for (const r of chunk) {
          const existing = await get(
            "SELECT id FROM registrations WHERE record_id = ? OR (event_id = ? AND (LOWER(TRIM(email)) = ? OR UPPER(TRIM(student_id)) = ?))",
            [r[0], r[1], r[3], r[4]]
          );
          if (existing) {
            await run(
              `UPDATE registrations
               SET record_id = ?, student_name = ?, department = ?, year_of_study = ?,
                   registration_code = ?, registration_status = ?, registration_date = ?,
                   days_before_event = ?, attendance_id = ?, attended = ?, check_in_time = ?
               WHERE id = ?`,
              [r[0], r[2], r[5], r[6], r[7], r[8], r[9], r[10], r[11], r[12], r[13], existing.id]
            );
          } else {
            await run(
              `INSERT INTO registrations
               (record_id, event_id, student_name, email, student_id, department, year_of_study,
                registration_code, registration_status, registration_date, days_before_event,
                attendance_id, attended, check_in_time)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              r
            );
          }
        }
      }
    }

    const totalImported = await all("SELECT COUNT(*) AS count FROM registrations WHERE record_id IS NOT NULL");
    return {
      clubsUpserted: clubsMap.size,
      eventsUpserted: eventsMap.size,
      studentsUpserted: studentList.length,
      membershipsUpserted: membershipRows.length,
      registrationsUpserted: totalImported[0]?.count ?? regRows.length
    };
  });
}

async function importMasterDatasetIfEmpty(options = {}) {
  const csvPath = options.csvPath || DEFAULT_DATASET_CSV_PATH;
  if (!fs.existsSync(csvPath)) {
    return null;
  }

  const existing = await get("SELECT COUNT(*) AS count FROM registrations WHERE record_id IS NOT NULL");
  if (existing && existing.count > 0) {
    return null;
  }

  const stats = await importMasterDataset({ csvPath });
  console.log(
    `Imported master dataset: ${stats.clubsUpserted} clubs, ${stats.eventsUpserted} events, ` +
    `${stats.studentsUpserted} students, ${stats.membershipsUpserted} memberships, ` +
    `${stats.registrationsUpserted} registration/attendance rows.`
  );
  return stats;
}

module.exports = {
  DEFAULT_DATASET_CSV_PATH,
  parseCsvRows,
  importMasterDataset,
  importMasterDatasetIfEmpty
};
