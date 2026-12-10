const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

// Isolate test environment before loading backend modules
const isMysqlTest = process.env.TEST_DB_CLIENT === "mysql";
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "campusconnect-test-"));
const testDbPath = path.join(tempDir, "test_campus_connect.db");
const mysqlTestDbName = `campus_connect_test_${crypto.randomBytes(4).toString("hex")}`;

process.env.NODE_ENV = "test";
if (isMysqlTest) {
  process.env.DB_CLIENT = "mysql";
  process.env.MYSQL_DATABASE = mysqlTestDbName;
  process.env.MYSQL_HOST = process.env.MYSQL_HOST || "127.0.0.1";
  process.env.MYSQL_PORT = process.env.MYSQL_PORT || "3306";
  process.env.MYSQL_USER = process.env.MYSQL_USER || "root";
  process.env.MYSQL_PASSWORD = process.env.MYSQL_PASSWORD !== undefined ? process.env.MYSQL_PASSWORD : "";
} else {
  process.env.DB_CLIENT = "sqlite";
  process.env.DB_PATH = testDbPath;
}
process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");

const { app } = require("../server");
const {
  initializeDatabase,
  closeDatabase,
  createAdminUser,
  run
} = require("../database");
const { signToken } = require("../utils/auth");

let server;
let baseUrl;
let adminToken;
let viewerToken;
const testAdminCreds = {
  username: "test_admin",
  email: "admin@test.edu",
  password: "TestAdminPassword!9"
};
const testViewerCreds = {
  username: "test_viewer",
  email: "viewer@test.edu",
  password: "TestViewerPassword!9"
};

function offsetDateDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0")
  ].join("-");
}

async function api(route, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${baseUrl}${route}`, {
    method: options.method || "GET",
    headers,
    body: typeof options.body === "string"
      ? options.body
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  return { status: response.status, data };
}

describe("CampusConnect Backend API", () => {
  before(async () => {
    const initOpts = isMysqlTest
      ? { client: "mysql", database: mysqlTestDbName, skipDataset: true }
      : { dbPath: testDbPath };
    await initializeDatabase(initOpts);
    // Verify idempotent re-initialization does not fail or duplicate seed data
    await initializeDatabase(initOpts);

    await createAdminUser({ ...testAdminCreds, role: "admin" });
    await createAdminUser({ ...testViewerCreds, role: "viewer" });

    await new Promise(resolve => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const loginRes = await api("/api/auth/login", {
      method: "POST",
      body: {
        username: testAdminCreds.username,
        password: testAdminCreds.password
      }
    });
    assert.equal(loginRes.status, 200);
    adminToken = loginRes.data.token;

    const viewerLogin = await api("/api/auth/login", {
      method: "POST",
      body: {
        username: testViewerCreds.username,
        password: testViewerCreds.password
      }
    });
    assert.equal(viewerLogin.status, 200);
    viewerToken = viewerLogin.data.token;
  });

  after(async () => {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    if (isMysqlTest) {
      await run(`DROP DATABASE IF EXISTS \`${mysqlTestDbName}\``).catch(() => {});
    }
    await closeDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe("Health & Core Error Handling", () => {
    it("GET /api/health returns ok", async () => {
      const res = await api("/api/health");
      assert.equal(res.status, 200);
      assert.equal(res.data.status, "ok");
    });

    it("unknown endpoint returns 404", async () => {
      const res = await api("/api/unknown-route");
      assert.equal(res.status, 404);
    });

    it("malformed JSON body returns 400", async () => {
      const res = await api("/api/auth/login", {
        method: "POST",
        body: "{bad-json"
      });
      assert.equal(res.status, 400);
    });
  });

  describe("Authentication & Authorization", () => {
    it("rejects missing credentials with 400", async () => {
      const res = await api("/api/auth/login", {
        method: "POST",
        body: { username: testAdminCreds.username }
      });
      assert.equal(res.status, 400);
    });

    it("rejects incorrect credentials with 401", async () => {
      const res = await api("/api/auth/login", {
        method: "POST",
        body: { username: testAdminCreds.username, password: "WrongPassword!" }
      });
      assert.equal(res.status, 401);
    });

    it("rejects missing token on protected route with 401", async () => {
      const res = await api("/api/registrations");
      assert.equal(res.status, 401);
    });

    it("rejects invalid token with 401", async () => {
      const res = await api("/api/registrations", { token: "not.a.valid.token" });
      assert.equal(res.status, 401);
    });

    it("rejects expired token with 401", async () => {
      const expired = signToken({ sub: 1, username: testAdminCreds.username, role: "admin" }, -60);
      const res = await api("/api/registrations", { token: expired.token });
      assert.equal(res.status, 401);
    });

    it("rejects authenticated non-admin role with 403", async () => {
      const res = await api("/api/registrations", { token: viewerToken });
      assert.equal(res.status, 403);
    });

    it("authenticated admin can access /api/auth/me", async () => {
      const res = await api("/api/auth/me", { token: adminToken });
      assert.equal(res.status, 200);
      assert.equal(res.data.admin.username, testAdminCreds.username);
    });

    it("logout revokes token so subsequent access fails with 401", async () => {
      const loginRes = await api("/api/auth/login", {
        method: "POST",
        body: {
          username: testAdminCreds.username,
          password: testAdminCreds.password
        }
      });
      assert.equal(loginRes.status, 200);
      const tempToken = loginRes.data.token;

      const logoutRes = await api("/api/auth/logout", {
        method: "POST",
        token: tempToken
      });
      assert.equal(logoutRes.status, 200);

      const afterLogout = await api("/api/auth/me", { token: tempToken });
      assert.equal(afterLogout.status, 401);
    });
  });

  describe("Clubs CRUD", () => {
    let createdClubId;

    it("GET /api/clubs lists seeded clubs without duplicates", async () => {
      const res = await api("/api/clubs");
      assert.equal(res.status, 200);
      assert.equal(res.data.length, 8);
    });

    it("GET /api/clubs/:id returns club details and handles invalid/missing IDs", async () => {
      const listRes = await api("/api/clubs");
      const firstId = listRes.data[0].id;

      const detailRes = await api(`/api/clubs/${firstId}`);
      assert.equal(detailRes.status, 200);
      assert.equal(detailRes.data.id, firstId);

      const invalidRes = await api("/api/clubs/abc");
      assert.equal(invalidRes.status, 400);

      const missingRes = await api("/api/clubs/99999");
      assert.equal(missingRes.status, 404);
    });

    it("requires authentication to create, update, or delete clubs", async () => {
      const postRes = await api("/api/clubs", {
        method: "POST",
        body: { name: "Unauth Club", category: "TECH", description: "Test" }
      });
      assert.equal(postRes.status, 401);
    });

    it("creates a club and rejects invalid or duplicate club names", async () => {
      const invalidRes = await api("/api/clubs", {
        method: "POST",
        token: adminToken,
        body: { name: "Missing Desc", category: "TECH" }
      });
      assert.equal(invalidRes.status, 400);

      const createRes = await api("/api/clubs", {
        method: "POST",
        token: adminToken,
        body: {
          name: "Robotics Guild",
          category: "ENGINEERING",
          description: "Build autonomous robots."
        }
      });
      assert.equal(createRes.status, 201);
      createdClubId = createRes.data.id;

      const dupRes = await api("/api/clubs", {
        method: "POST",
        token: adminToken,
        body: {
          name: "robotics guild",
          category: "ENGINEERING",
          description: "Duplicate check"
        }
      });
      assert.equal(dupRes.status, 409);
    });

    it("updates a club and handles missing club update", async () => {
      const updateRes = await api(`/api/clubs/${createdClubId}`, {
        method: "PUT",
        token: adminToken,
        body: { description: "Updated robotics description." }
      });
      assert.equal(updateRes.status, 200);
      assert.equal(updateRes.data.description, "Updated robotics description.");

      const missingRes = await api("/api/clubs/99999", {
        method: "PUT",
        token: adminToken,
        body: { name: "Ghost Club" }
      });
      assert.equal(missingRes.status, 404);
    });

    it("deletes an unused club and rejects missing club deletion", async () => {
      const delRes = await api(`/api/clubs/${createdClubId}`, {
        method: "DELETE",
        token: adminToken
      });
      assert.equal(delRes.status, 200);

      const missingRes = await api(`/api/clubs/${createdClubId}`, {
        method: "DELETE",
        token: adminToken
      });
      assert.equal(missingRes.status, 404);
    });
  });

  describe("Events CRUD, Validation & Integration", () => {
    let createdEventId;

    it("GET /api/events lists and filters events by club and category", async () => {
      const allRes = await api("/api/events");
      assert.equal(allRes.status, 200);
      assert.ok(allRes.data.length >= 6);

      const byClub = await api("/api/events?club=CodeCraft");
      assert.equal(byClub.status, 200);
      assert.ok(byClub.data.length > 0);
      assert.ok(byClub.data.every(e => e.club === "CodeCraft"));

      const byCat = await api("/api/events?category=Workshop");
      assert.equal(byCat.status, 200);
      assert.ok(byCat.data.length > 0);
      assert.ok(byCat.data.every(e => e.category === "Workshop"));
    });

    it("rejects invalid event payloads, impossible dates, and unknown clubs", async () => {
      const missingField = await api("/api/events", {
        method: "POST",
        token: adminToken,
        body: { title: "Incomplete" }
      });
      assert.equal(missingField.status, 400);

      const invalidDate = await api("/api/events", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Bad Date Event",
          club: "CodeCraft",
          date: "2026-99-99",
          time: "14:00",
          location: "Hall A",
          description: "Invalid calendar date."
        }
      });
      assert.equal(invalidDate.status, 400);

      const feb30 = await api("/api/events", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Feb 30 Event",
          club: "CodeCraft",
          date: "2026-02-30",
          time: "14:00",
          location: "Hall A",
          description: "Impossible date."
        }
      });
      assert.equal(feb30.status, 400);

      const unknownClub = await api("/api/events", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Unknown Club Event",
          club: "NonExistentClub",
          date: offsetDateDays(10),
          time: "14:00",
          location: "Hall A",
          description: "Club does not exist."
        }
      });
      assert.equal(unknownClub.status, 400);
    });

    it("creates, retrieves, updates, and deletes an event end-to-end", async () => {
      const futureDate = offsetDateDays(14);
      const createRes = await api("/api/events", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Integration Test Summit",
          club: "CodeCraft",
          category: "Seminar",
          date: futureDate,
          time: "15:30",
          location: "Auditorium B",
          description: "Testing full lifecycle.",
          rules: "Bring student ID.",
          link: "https://example.com/summit"
        }
      });
      assert.equal(createRes.status, 201);
      createdEventId = createRes.data.id;
      assert.equal(createRes.data.status, "upcoming");

      // Visible in GET /api/events and GET /api/events/:id
      const listRes = await api("/api/events");
      assert.ok(listRes.data.some(e => e.id === createdEventId));

      const getRes = await api(`/api/events/${createdEventId}`);
      assert.equal(getRes.status, 200);
      assert.equal(getRes.data.title, "Integration Test Summit");

      // Update event
      const updateRes = await api(`/api/events/${createdEventId}`, {
        method: "PUT",
        token: adminToken,
        body: { title: "Updated Test Summit", location: "Room 301" }
      });
      assert.equal(updateRes.status, 200);
      assert.equal(updateRes.data.title, "Updated Test Summit");
      assert.equal(updateRes.data.location, "Room 301");

      // Delete event and confirm 404 afterwards
      const delRes = await api(`/api/events/${createdEventId}`, {
        method: "DELETE",
        token: adminToken
      });
      assert.equal(delRes.status, 200);

      const afterDelete = await api(`/api/events/${createdEventId}`);
      assert.equal(afterDelete.status, 404);
    });

    it("handles missing events on GET, PUT, DELETE", async () => {
      assert.equal((await api("/api/events/99999")).status, 404);
      assert.equal(
        (await api("/api/events/99999", {
          method: "PUT",
          token: adminToken,
          body: { title: "Missing" }
        })).status,
        404
      );
      assert.equal(
        (await api("/api/events/99999", {
          method: "DELETE",
          token: adminToken
        })).status,
        404
      );
    });
  });

  describe("Registrations & Admin Retrieval", () => {
    let upcomingEventId;
    let pastEventId;
    let cancelledEventId;

    before(async () => {
      const upcoming = await api("/api/events", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Open Registration Event",
          club: "CodeCraft",
          category: "Workshop",
          date: offsetDateDays(7),
          time: "11:00",
          location: "Lab 1",
          description: "Upcoming test event."
        }
      });
      assert.equal(upcoming.status, 201);
      upcomingEventId = upcoming.data.id;

      const past = await api("/api/events", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Past Test Event",
          club: "Creative Canvas",
          category: "Workshop",
          date: offsetDateDays(-5),
          time: "10:00",
          location: "Studio 1",
          description: "Past test event."
        }
      });
      assert.equal(past.status, 201);
      pastEventId = past.data.id;

      const cancelled = await api("/api/events", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Cancelled Test Event",
          club: "Echo Music Society",
          category: "Performance",
          date: offsetDateDays(10),
          time: "18:00",
          location: "Stage",
          description: "Cancelled test event.",
          status: "cancelled"
        }
      });
      assert.equal(cancelled.status, 201);
      cancelledEventId = cancelled.data.id;
    });

    it("allows valid student registration with student_id and persists it", async () => {
      const { getSentEmailsForTest, clearSentEmailsForTest } = require("../services/emailService");
      clearSentEmailsForTest();

      const res1 = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: upcomingEventId,
          student_name: "Alice Student",
          email: "Alice@College.edu",
          student_id: "1BM23CS001",
          department: "CSE",
          year_of_study: 2
        }
      });
      assert.equal(res1.status, 201);
      assert.equal(res1.data.email.status, "mocked");
      assert.equal(res1.data.email.recipient, "alice@college.edu");

      const sentEmails = getSentEmailsForTest();
      assert.equal(sentEmails.length, 1);
      assert.equal(sentEmails[0].to, "alice@college.edu");
      assert.ok(sentEmails[0].subject.includes("Open Registration Event"));
      assert.ok(sentEmails[0].html.includes("1BM23CS001"));
      assert.ok(sentEmails[0].html.includes("CSE"));
      assert.ok(sentEmails[0].text.includes("Thanks for registering"));

      const listRes = await api(`/api/registrations?event_id=${upcomingEventId}`, {
        token: adminToken
      });
      assert.equal(listRes.status, 200);
      assert.equal(listRes.data.length, 1);
      assert.ok(listRes.data.some(r => r.email === "alice@college.edu" && r.student_id === "1BM23CS001"));
    });

    it("rejects duplicate registration by email or USN for the same event with 409, while allowing another event", async () => {
      // Same email and same USN
      const dupBoth = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: upcomingEventId,
          student_name: "Alice Again",
          email: "alice@college.edu",
          student_id: "1BM23CS001"
        }
      });
      assert.equal(dupBoth.status, 409);

      // Same email with a different USN
      const dupEmail = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: upcomingEventId,
          student_name: "Alice Alt USN",
          email: "ALICE@college.edu",
          student_id: "1BM23CS999"
        }
      });
      assert.equal(dupEmail.status, 409);

      // Different email with the same USN (case-insensitive)
      const dupUsn = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: upcomingEventId,
          student_name: "Alice Alt Email",
          email: "alice.second@college.edu",
          student_id: "1bm23cs001"
        }
      });
      assert.equal(dupUsn.status, 409);

      // Same email and USN can still register for a different upcoming event
      const otherEventRes = await api("/api/events", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Second Open Registration Event",
          club: "CodeCraft",
          category: "Workshop",
          date: offsetDateDays(9),
          time: "14:00",
          location: "Lab 2",
          description: "Second upcoming test event."
        }
      });
      assert.equal(otherEventRes.status, 201);

      const crossEventReg = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: otherEventRes.data.id,
          student_name: "Alice Student",
          email: "alice@college.edu",
          student_id: "1BM23CS001"
        }
      });
      assert.equal(crossEventReg.status, 201);
    });

    it("rejects missing student name, missing student_id, invalid email, invalid event ID, non-existent event, and invalid student ID", async () => {
      const missingName = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: upcomingEventId,
          email: "noname@college.edu",
          student_id: "1BM23CS002"
        }
      });
      assert.equal(missingName.status, 400);

      const missingStudentId = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: upcomingEventId,
          student_name: "No ID Student",
          email: "noid@college.edu"
        }
      });
      assert.equal(missingStudentId.status, 400);

      const emptyStudentId = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: upcomingEventId,
          student_name: "Blank ID Student",
          email: "blankid@college.edu",
          student_id: "   "
        }
      });
      assert.equal(emptyStudentId.status, 400);

      const badEmail = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: upcomingEventId,
          student_name: "Test",
          email: "not-an-email",
          student_id: "1BM23CS003"
        }
      });
      assert.equal(badEmail.status, 400);

      const badEventId = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: "abc",
          student_name: "Test",
          email: "ok@college.edu",
          student_id: "1BM23CS004"
        }
      });
      assert.equal(badEventId.status, 400);

      const missingEvent = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: 999999,
          student_name: "Test",
          email: "ok@college.edu",
          student_id: "1BM23CS005"
        }
      });
      assert.equal(missingEvent.status, 404);

      const badStudentIdType = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: upcomingEventId,
          student_name: "Test",
          email: "badid1@college.edu",
          student_id: 12345
        }
      });
      assert.equal(badStudentIdType.status, 400);

      const badStudentIdChars = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: upcomingEventId,
          student_name: "Test",
          email: "badid2@college.edu",
          student_id: "<script>alert(1)</script>"
        }
      });
      assert.equal(badStudentIdChars.status, 400);
    });

    it("rejects registration for past and cancelled events", async () => {
      const pastRes = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: pastEventId,
          student_name: "Late Student",
          email: "late@college.edu",
          student_id: "1BM23CS006"
        }
      });
      assert.equal(pastRes.status, 400);

      const cancelledRes = await api("/api/registrations", {
        method: "POST",
        body: {
          event_id: cancelledEventId,
          student_name: "Unlucky Student",
          email: "cancel@college.edu",
          student_id: "1BM23CS007"
        }
      });
      assert.equal(cancelledRes.status, 400);
    });

    it("blocks unauthenticated registration listing", async () => {
      const unauth = await api("/api/registrations");
      assert.equal(unauth.status, 401);
    });
  });

  describe("Club Rename Cascade & Delete Guard", () => {
    it("renaming a club cascades to its events, and deleting a club with events returns 409", async () => {
      const clubRes = await api("/api/clubs", {
        method: "POST",
        token: adminToken,
        body: {
          name: "Temp Club A",
          category: "SCIENCE",
          description: "Cascade test club."
        }
      });
      assert.equal(clubRes.status, 201);
      const clubId = clubRes.data.id;

      const evRes = await api("/api/events", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Cascade Event",
          club: "Temp Club A",
          date: offsetDateDays(5),
          time: "12:00",
          location: "Hall 2",
          description: "Testing cascade."
        }
      });
      assert.equal(evRes.status, 201);
      const eventId = evRes.data.id;

      // Deleting club while event exists -> 409
      const blockedDelete = await api(`/api/clubs/${clubId}`, {
        method: "DELETE",
        token: adminToken
      });
      assert.equal(blockedDelete.status, 409);

      // Rename club -> event updates automatically
      const renameRes = await api(`/api/clubs/${clubId}`, {
        method: "PUT",
        token: adminToken,
        body: { name: "Temp Club B" }
      });
      assert.equal(renameRes.status, 200);

      const updatedEvent = await api(`/api/events/${eventId}`);
      assert.equal(updatedEvent.status, 200);
      assert.equal(updatedEvent.data.club, "Temp Club B");

      // Clean up
      assert.equal((await api(`/api/events/${eventId}`, { method: "DELETE", token: adminToken })).status, 200);
      assert.equal((await api(`/api/clubs/${clubId}`, { method: "DELETE", token: adminToken })).status, 200);
    });
  });

  describe("Dataset Importer & Stats API", () => {
    it("GET /api/stats returns database counts and engine metadata", async () => {
      const res = await api("/api/stats");
      assert.equal(res.status, 200);
      assert.ok(res.data.dbClient);
      assert.equal(typeof res.data.counts.clubs, "number");
      assert.equal(typeof res.data.counts.events, "number");
      assert.equal(typeof res.data.counts.registrations, "number");
    });

    it("imports club_management_master_dataset.csv idempotently without duplicates", async () => {
      const { importMasterDataset, DEFAULT_DATASET_CSV_PATH } = require("../services/datasetImporter");
      assert.equal(fs.existsSync(DEFAULT_DATASET_CSV_PATH), true);

      const beforeStats = await api("/api/stats");
      assert.equal(beforeStats.status, 200);

      const firstRun = await importMasterDataset();
      assert.equal(firstRun.clubsUpserted, 15);
      assert.equal(firstRun.eventsUpserted, 40);
      assert.equal(firstRun.studentsUpserted, 483);
      assert.equal(firstRun.membershipsUpserted, 598);
      assert.equal(firstRun.registrationsUpserted, 2433);

      const secondRun = await importMasterDataset();
      assert.equal(secondRun.registrationsUpserted, 2433);

      const statsRes = await api("/api/stats");
      assert.equal(statsRes.status, 200);
      assert.equal(statsRes.data.counts.clubs, beforeStats.data.counts.clubs + 15);
      assert.equal(statsRes.data.counts.events, beforeStats.data.counts.events + 40);
      assert.equal(statsRes.data.counts.students, 483);
      assert.equal(statsRes.data.counts.memberships, 598);

      const regRes = await api("/api/registrations", { token: adminToken });
      assert.equal(regRes.status, 200);
      assert.ok(regRes.data.length >= 2433);
    });
  });
});
