
const { test } = require("node:test");
const assert = require("node:assert/strict");

const API = "http://localhost:5000";

test("Health endpoint returns OK", async () => {
  const response = await fetch(`${API}/api/health`);
  assert.equal(response.status, 200);

  const data = await response.json();
  assert.equal(data.status, "ok");
});

test("Clubs endpoint returns a list", async () => {
  const response = await fetch(`${API}/api/clubs`);
  assert.equal(response.status, 200);

  const data = await response.json();
  assert.ok(Array.isArray(data));
  assert.ok(data.length > 0);
});

test("Events endpoint returns a list", async () => {
  const response = await fetch(`${API}/api/events`);
  assert.equal(response.status, 200);

  const data = await response.json();
  assert.ok(Array.isArray(data));
});

test("Public access to registrations is blocked", async () => {
  const response = await fetch(`${API}/api/registrations`);
  assert.equal(response.status, 403);
});

test("Registration rejects a missing student name", async () => {
  const response = await fetch(`${API}/api/registrations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event_id: 1,
      email: "test@example.com"
    })
  });

  assert.equal(response.status, 400);
});

test("Registration rejects an invalid email", async () => {
  const response = await fetch(`${API}/api/registrations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event_id: 1,
      student_name: "Test Student",
      email: "invalid-email"
    })
  });

  assert.equal(response.status, 400);
});

test("Registration rejects a non-existent event", async () => {
  const response = await fetch(`${API}/api/registrations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event_id: 9999,
      student_name: "Test Student",
      email: "test@example.com"
    })
  });

  assert.equal(response.status, 404);
});

test("Registration rejects a non-string student ID", async () => {
  const response = await fetch(`${API}/api/registrations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event_id: 1,
      student_name: "Test Student",
      email: "test@example.com",
      student_id: 12345
    })
  });

  assert.equal(response.status, 400);
});

test("Registration rejects a past event", async () => {
  const response = await fetch(`${API}/api/registrations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event_id: 2,
      student_name: "Test Student",
      email: "test@example.com"
    })
  });

  assert.equal(response.status, 400);
});
