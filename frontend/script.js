const API_BASE_URL =
    (window.CAMPUSCONNECT_CONFIG && window.CAMPUSCONNECT_CONFIG.API_BASE_URL) ||
    "http://localhost:5000/api";

const TOKEN_STORAGE_KEY = "campusconnect_admin_token";

const loginPage = document.getElementById("loginPage");
const dashboardPage = document.getElementById("dashboardPage");
const loginForm = document.getElementById("loginForm");
const loginBtn = document.getElementById("loginBtn");
const loginMessage = document.getElementById("loginMessage");
const adminIdentity = document.getElementById("adminIdentity");

const eventForm = document.getElementById("eventForm");
const eventFormSection = document.getElementById("eventFormSection");
const eventsList = document.getElementById("eventsList");
const statusMessage = document.getElementById("statusMessage");

const clubForm = document.getElementById("clubForm");
const clubFormSection = document.getElementById("clubFormSection");
const clubsList = document.getElementById("clubsList");
const clubStatusMessage = document.getElementById("clubStatusMessage");

const registrationsList = document.getElementById("registrationsList");
const registrationStatusMessage = document.getElementById("registrationStatusMessage");
const registrationEventFilter = document.getElementById("registrationEventFilter");
const registrationSearchInput = document.getElementById("registrationSearchInput");
const registrationCount = document.getElementById("registrationCount");
const registrationsPagination = document.getElementById("registrationsPagination");

let events = [];
let clubs = [];
let registrations = [];
let editingEventId = null;
let editingClubId = null;
let showAllRegistrations = false;

/* ---------- AUTH & API HELPERS ---------- */

function getAuthToken() {
    try {
        return sessionStorage.getItem(TOKEN_STORAGE_KEY) || "";
    } catch (_) {
        return "";
    }
}

function setAuthToken(token) {
    try {
        if (token) {
            sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
        } else {
            sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        }
    } catch (_) {
        // Ignore storage errors if disabled
    }
}

function showLoginView(messageText = "") {
    dashboardPage.classList.add("hidden");
    eventFormSection.classList.add("hidden");
    clubFormSection.classList.add("hidden");
    loginPage.classList.remove("hidden");
    adminIdentity.textContent = "";
    events = [];
    clubs = [];
    registrations = [];
    setStatusMessage(statusMessage, "");
    setStatusMessage(clubStatusMessage, "");
    setStatusMessage(registrationStatusMessage, "");
    loginMessage.textContent = messageText;
}

function showDashboardView(admin) {
    loginPage.classList.add("hidden");
    dashboardPage.classList.remove("hidden");
    loginMessage.textContent = "";
    adminIdentity.textContent = admin && admin.username ? `@${admin.username}` : "";
}

async function apiRequest(path, options = {}) {
    const token = getAuthToken();
    const headers = {
        ...(options.headers || {})
    };

    if (options.body !== undefined && !headers["Content-Type"]) {
        headers["Content-Type"] = "application/json";
    }
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers
    });

    let payload = null;
    try {
        payload = await response.json();
    } catch (_) {
        payload = null;
    }

    if (response.status === 401 && !options.skipAuthRedirect) {
        setAuthToken("");
        showLoginView(
            (payload && payload.error) ||
            "Your session has expired. Please log in again."
        );
        throw new Error((payload && payload.error) || "Authentication required");
    }

    if (!response.ok) {
        throw new Error((payload && payload.error) || `Request failed (${response.status})`);
    }

    return payload;
}

function setStatusMessage(targetEl, text, isError = false) {
    if (!targetEl) return;
    targetEl.textContent = text;
    targetEl.classList.toggle("is-error", Boolean(isError));
}

/* ---------- TIME FORMAT CONVERSION ---------- */

function toHtmlTimeValue(rawTime) {
    if (typeof rawTime !== "string") return "";
    const trimmed = rawTime.trim();

    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) {
        return trimmed;
    }

    const match12 = /^(1[0-2]|0?[1-9]):([0-5]\d)\s?(AM|PM)$/i.exec(trimmed);
    if (!match12) return "";

    let hours = Number(match12[1]);
    const minutes = match12[2];
    const period = match12[3].toUpperCase();

    if (period === "PM" && hours !== 12) hours += 12;
    if (period === "AM" && hours === 12) hours = 0;

    return `${String(hours).padStart(2, "0")}:${minutes}`;
}

/* ---------- TABS ---------- */

function setupTabs() {
    const tabButtons = document.querySelectorAll(".tab-btn");
    const sections = document.querySelectorAll(".admin-section");

    tabButtons.forEach(button => {
        button.addEventListener("click", () => {
            const targetId = button.dataset.tab;
            tabButtons.forEach(btn => btn.classList.toggle("active", btn === button));
            sections.forEach(section => {
                section.classList.toggle("hidden", section.id !== targetId);
            });

            if (targetId === "registrationsSection") {
                loadRegistrations();
            }
        });
    });
}

/* ---------- LOGIN & LOGOUT ---------- */

loginForm.addEventListener("submit", async function (e) {
    e.preventDefault();

    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;

    if (!username || !password) {
        loginMessage.textContent = "Please enter both username and password.";
        return;
    }

    loginBtn.disabled = true;
    loginBtn.textContent = "Signing in...";
    loginMessage.textContent = "";

    try {
        const result = await apiRequest("/auth/login", {
            method: "POST",
            body: JSON.stringify({ username, password }),
            skipAuthRedirect: true
        });

        setAuthToken(result.token);
        loginForm.reset();
        showDashboardView(result.admin);
        await loadDashboardData();
    } catch (error) {
        loginMessage.textContent = error.message || "Invalid credentials.";
    } finally {
        loginBtn.disabled = false;
        loginBtn.textContent = "Login";
    }
});

document.getElementById("logoutBtn").addEventListener("click", async function () {
    try {
        if (getAuthToken()) {
            await apiRequest("/auth/logout", {
                method: "POST",
                skipAuthRedirect: true
            });
        }
    } catch (_) {
        // Clear local session regardless of network outcome
    } finally {
        setAuthToken("");
        loginForm.reset();
        showLoginView("");
    }
});

/* ---------- LOAD ALL DASHBOARD DATA ---------- */

async function loadDashboardData() {
    await Promise.all([loadStats(), loadClubs(), loadEvents()]);
    await loadRegistrations();
}

async function loadStats() {
    try {
        const stats = await apiRequest("/stats");
        const c = stats.counts || {};
        const setStat = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.textContent = value ?? "--";
        };
        setStat("statClubs", c.clubs);
        setStat("statEvents", c.events);
        setStat("statStudents", c.students);
        setStat("statRegistrations", c.registrations);
        setStat("statAttended", c.attended);
        setStat("statDbEngine", String(stats.dbClient || "mysql").toUpperCase());
    } catch (_) {
        // Non-critical stats banner
    }
}

/* ---------- CLUBS MANAGEMENT ---------- */

async function loadClubs() {
    try {
        clubs = await apiRequest("/clubs");
        populateClubDropdown();
        renderClubs();
    } catch (error) {
        setStatusMessage(clubStatusMessage, error.message || "Unable to load clubs.", true);
    }
}

function populateClubDropdown() {
    const clubSelect = document.getElementById("eventClub");
    const currentValue = clubSelect.value;

    clubSelect.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = clubs.length ? "Select a club" : "No clubs available";
    clubSelect.appendChild(placeholder);

    clubs.forEach(club => {
        const option = document.createElement("option");
        option.value = club.name;
        option.textContent = club.name;
        clubSelect.appendChild(option);
    });

    if (currentValue && clubs.some(c => c.name === currentValue)) {
        clubSelect.value = currentValue;
    }
}

function renderClubs() {
    clubsList.replaceChildren();

    if (clubs.length === 0) {
        const emptyMessage = document.createElement("p");
        emptyMessage.textContent = "No clubs found. Add your first club!";
        clubsList.appendChild(emptyMessage);
        return;
    }

    clubs.forEach(club => {
        const card = document.createElement("article");
        card.className = "event-card";

        const badges = document.createElement("div");
        badges.className = "card-badges";
        const catPill = document.createElement("span");
        catPill.className = "status-pill category";
        catPill.textContent = club.category || "CLUB";
        badges.appendChild(catPill);

        const title = document.createElement("h4");
        title.textContent = club.name;

        const description = document.createElement("p");
        description.textContent = club.description;

        const metaFacts = [
            club.coordinator ? `Coordinator: ${club.coordinator}` : "",
            club.founded_year ? `Est. ${club.founded_year}` : "",
            Number(club.member_count) > 0 ? `${club.member_count} Members` : ""
        ].filter(Boolean);
        let factsEl = null;
        if (metaFacts.length) {
            factsEl = document.createElement("p");
            factsEl.className = "club-name";
            factsEl.textContent = metaFacts.join(" · ");
        }

        const actions = document.createElement("div");
        actions.className = "event-actions";

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.textContent = "Edit";
        editBtn.className = "edit-btn";
        editBtn.addEventListener("click", () => startEditClub(club.id));

        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.textContent = "Delete";
        deleteBtn.className = "delete-btn";
        deleteBtn.addEventListener("click", () => deleteClub(club.id, club.name));

        actions.append(editBtn, deleteBtn);
        if (factsEl) {
            card.append(badges, title, factsEl, description, actions);
        } else {
            card.append(badges, title, description, actions);
        }
        clubsList.appendChild(card);
    });
}

document.getElementById("addClubBtn").addEventListener("click", () => {
    resetClubForm();
    clubFormSection.classList.remove("hidden");
    document.getElementById("clubFormTitle").textContent = "Add New Club";
    setStatusMessage(clubStatusMessage, "");
});

document.getElementById("cancelClubBtn").addEventListener("click", () => {
    resetClubForm();
});

clubForm.addEventListener("submit", async function (e) {
    e.preventDefault();

    const foundedRaw = document.getElementById("clubFoundedYear").value.trim();
    const clubPayload = {
        name: document.getElementById("clubName").value.trim(),
        category: document.getElementById("clubCategory").value.trim(),
        description: document.getElementById("clubDescription").value.trim(),
        coordinator: document.getElementById("clubCoordinator").value.trim(),
        founded_year: foundedRaw ? Number(foundedRaw) : null,
        image: document.getElementById("clubImage").value.trim() || "images/campus-hero.jpg"
    };

    const saveClubBtn = document.getElementById("saveClubBtn");
    saveClubBtn.disabled = true;
    saveClubBtn.textContent = "Saving...";

    try {
        if (editingClubId === null) {
            await apiRequest("/clubs", {
                method: "POST",
                body: JSON.stringify(clubPayload)
            });
            setStatusMessage(clubStatusMessage, "Club added successfully!");
        } else {
            await apiRequest(`/clubs/${editingClubId}`, {
                method: "PUT",
                body: JSON.stringify(clubPayload)
            });
            setStatusMessage(clubStatusMessage, "Club updated successfully!");
        }

        resetClubForm();
        await loadClubs();
        await loadEvents();
    } catch (error) {
        setStatusMessage(clubStatusMessage, error.message || "Failed to save club.", true);
    } finally {
        saveClubBtn.disabled = false;
        saveClubBtn.textContent = editingClubId === null ? "Save Club" : "Update Club";
    }
});

function startEditClub(id) {
    const club = clubs.find(c => c.id === id);
    if (!club) return;

    editingClubId = id;
    document.getElementById("clubName").value = club.name;
    document.getElementById("clubCategory").value = club.category;
    document.getElementById("clubDescription").value = club.description;
    document.getElementById("clubCoordinator").value = club.coordinator || "";
    document.getElementById("clubFoundedYear").value = club.founded_year || "";
    document.getElementById("clubImage").value = club.image || "";

    document.getElementById("clubFormTitle").textContent = "Edit Club";
    document.getElementById("saveClubBtn").textContent = "Update Club";
    clubFormSection.classList.remove("hidden");
    clubFormSection.scrollIntoView({ behavior: "smooth" });
}

async function deleteClub(id, name) {
    const confirmed = confirm(`Are you sure you want to delete club "${name}"?`);
    if (!confirmed) return;

    try {
        await apiRequest(`/clubs/${id}`, { method: "DELETE" });
        setStatusMessage(clubStatusMessage, "Club deleted successfully!");
        await loadClubs();
    } catch (error) {
        setStatusMessage(clubStatusMessage, error.message || "Failed to delete club.", true);
    }
}

function resetClubForm() {
    clubForm.reset();
    editingClubId = null;
    clubFormSection.classList.add("hidden");
    document.getElementById("clubFormTitle").textContent = "Add New Club";
    document.getElementById("saveClubBtn").textContent = "Save Club";
}

/* ---------- EVENTS MANAGEMENT ---------- */

async function loadEvents() {
    eventsList.replaceChildren();
    const loading = document.createElement("p");
    loading.textContent = "Loading events...";
    eventsList.appendChild(loading);

    try {
        events = await apiRequest("/events");
        renderEvents();
        populateRegistrationEventFilter();
    } catch (error) {
        eventsList.replaceChildren();
        setStatusMessage(statusMessage, error.message || "Unable to load events.", true);
    }
}

document.getElementById("addEventBtn").addEventListener("click", function () {
    resetEventForm();
    eventFormSection.classList.remove("hidden");
    document.getElementById("formTitle").textContent = "Add New Event";
    setStatusMessage(statusMessage, "");
});

document.getElementById("cancelBtn").addEventListener("click", function () {
    resetEventForm();
});

eventForm.addEventListener("submit", async function (e) {
    e.preventDefault();

    const capacityRaw = document.getElementById("eventCapacity").value.trim();
    const eventPayload = {
        title: document.getElementById("eventTitle").value.trim(),
        club: document.getElementById("eventClub").value,
        category: document.getElementById("eventCategory").value.trim(),
        date: document.getElementById("eventDate").value,
        time: document.getElementById("eventTime").value,
        location: document.getElementById("eventVenue").value.trim(),
        capacity: capacityRaw ? Number(capacityRaw) : null,
        status: document.getElementById("eventStatus").value,
        description: document.getElementById("eventDescription").value.trim(),
        rules: document.getElementById("eventRules").value.trim(),
        link: document.getElementById("eventLink").value.trim(),
        image: document.getElementById("eventImage").value.trim() || "images/campus-hero.jpg"
    };

    const saveBtn = document.getElementById("saveBtn");
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving...";

    try {
        if (editingEventId === null) {
            await apiRequest("/events", {
                method: "POST",
                body: JSON.stringify(eventPayload)
            });
            setStatusMessage(statusMessage, "Event added successfully!");
        } else {
            await apiRequest(`/events/${editingEventId}`, {
                method: "PUT",
                body: JSON.stringify(eventPayload)
            });
            setStatusMessage(statusMessage, "Event updated successfully!");
        }

        resetEventForm();
        await loadEvents();
    } catch (error) {
        setStatusMessage(statusMessage, error.message || "Failed to save event.", true);
    } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = editingEventId === null ? "Save Event" : "Update Event";
    }
});

function renderEvents() {
    eventsList.replaceChildren();

    if (events.length === 0) {
        const emptyMessage = document.createElement("p");
        emptyMessage.textContent = "No events available. Add your first event!";
        eventsList.appendChild(emptyMessage);
        return;
    }

    const sortedEvents = [...events].sort((a, b) =>
        String(a.date || "").localeCompare(String(b.date || ""))
    );

    sortedEvents.forEach(event => {
        const card = document.createElement("article");
        card.className = "event-card";

        const badges = document.createElement("div");
        badges.className = "card-badges";

        const normalizedStatus = String(event.status || "upcoming").toLowerCase();
        const statusPill = document.createElement("span");
        statusPill.className = `status-pill ${normalizedStatus === "cancelled" ? "cancelled" : "upcoming"}`;
        statusPill.textContent = normalizedStatus === "cancelled" ? "Cancelled" : "Upcoming";
        badges.appendChild(statusPill);

        if (event.category) {
            const catPill = document.createElement("span");
            catPill.className = "status-pill category";
            catPill.textContent = event.category;
            badges.appendChild(catPill);
        }

        const title = document.createElement("h4");
        title.textContent = event.title;

        const club = document.createElement("p");
        club.className = "club-name";
        club.textContent = event.club;

        const details = document.createElement("p");
        details.textContent = `${event.date} at ${event.time} | ${event.location}`;

        const description = document.createElement("p");
        description.textContent = event.description;

        const actions = document.createElement("div");
        actions.className = "event-actions";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.textContent = "Edit";
        editButton.className = "edit-btn";
        editButton.addEventListener("click", () => editEvent(event.id));

        const toggleStatusBtn = document.createElement("button");
        toggleStatusBtn.type = "button";
        toggleStatusBtn.className = "secondary-btn";
        toggleStatusBtn.textContent = normalizedStatus === "cancelled" ? "Reactivate" : "Cancel Event";
        toggleStatusBtn.addEventListener("click", () => toggleEventCancellation(event));

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "Delete";
        deleteButton.className = "delete-btn";
        deleteButton.addEventListener("click", () => deleteEvent(event.id, event.title));

        actions.append(editButton, toggleStatusBtn, deleteButton);
        card.append(badges, title, club, details, description, actions);
        eventsList.appendChild(card);
    });
}

function editEvent(id) {
    const event = events.find(item => item.id === id);
    if (!event) return;

    editingEventId = id;

    document.getElementById("eventTitle").value = event.title || "";
    document.getElementById("eventClub").value = event.club || "";
    document.getElementById("eventCategory").value = event.category || "";
    document.getElementById("eventDate").value = event.date || "";
    document.getElementById("eventTime").value = toHtmlTimeValue(event.time);
    document.getElementById("eventVenue").value = event.location || "";
    document.getElementById("eventCapacity").value = event.capacity || "";
    document.getElementById("eventStatus").value =
        String(event.status || "upcoming").toLowerCase() === "cancelled" ? "cancelled" : "upcoming";
    document.getElementById("eventDescription").value = event.description || "";
    document.getElementById("eventRules").value = event.rules || "";
    document.getElementById("eventLink").value = event.link || "";
    document.getElementById("eventImage").value = event.image || "";

    document.getElementById("formTitle").textContent = "Edit Event";
    document.getElementById("saveBtn").textContent = "Update Event";

    eventFormSection.classList.remove("hidden");
    eventFormSection.scrollIntoView({ behavior: "smooth" });
}

async function toggleEventCancellation(event) {
    const currentlyCancelled = String(event.status || "").toLowerCase() === "cancelled";
    const nextStatus = currentlyCancelled ? "upcoming" : "cancelled";
    const actionLabel = currentlyCancelled ? "reactivate" : "cancel";

    if (!confirm(`Are you sure you want to ${actionLabel} "${event.title}"?`)) {
        return;
    }

    try {
        await apiRequest(`/events/${event.id}`, {
            method: "PUT",
            body: JSON.stringify({ status: nextStatus })
        });
        setStatusMessage(
            statusMessage,
            `Event "${event.title}" marked as ${nextStatus}.`
        );
        await loadEvents();
    } catch (error) {
        setStatusMessage(statusMessage, error.message || "Unable to update event status.", true);
    }
}

async function deleteEvent(id, title) {
    const confirmed = confirm(
        `Are you sure you want to delete "${title}"? Existing registrations for this event will also be removed.`
    );
    if (!confirmed) return;

    try {
        await apiRequest(`/events/${id}`, { method: "DELETE" });
        setStatusMessage(statusMessage, "Event deleted successfully!");
        await loadEvents();
        await loadRegistrations();
    } catch (error) {
        setStatusMessage(statusMessage, error.message || "Failed to delete event.", true);
    }
}

function resetEventForm() {
    eventForm.reset();
    document.getElementById("eventStatus").value = "upcoming";
    editingEventId = null;
    eventFormSection.classList.add("hidden");
    document.getElementById("formTitle").textContent = "Add New Event";
    document.getElementById("saveBtn").textContent = "Save Event";
}

/* ---------- REGISTRATIONS MANAGEMENT ---------- */

function populateRegistrationEventFilter() {
    const current = registrationEventFilter.value;
    registrationEventFilter.replaceChildren();

    const allOption = document.createElement("option");
    allOption.value = "";
    allOption.textContent = "All Events";
    registrationEventFilter.appendChild(allOption);

    events.forEach(event => {
        const option = document.createElement("option");
        option.value = String(event.id);
        option.textContent = `${event.title} (${event.date})`;
        registrationEventFilter.appendChild(option);
    });

    if (current && events.some(e => String(e.id) === current)) {
        registrationEventFilter.value = current;
    }
}

async function loadRegistrations() {
    if (!getAuthToken()) return;

    const eventId = registrationEventFilter.value;
    const query = eventId ? `?event_id=${encodeURIComponent(eventId)}` : "";
    setStatusMessage(registrationStatusMessage, "");
    showAllRegistrations = false;

    try {
        registrations = await apiRequest(`/registrations${query}`);
        renderRegistrations();
    } catch (error) {
        registrationsList.replaceChildren();
        if (registrationsPagination) registrationsPagination.replaceChildren();
        registrationCount.textContent = "";
        setStatusMessage(
            registrationStatusMessage,
            error.message || "Unable to load registrations.",
            true
        );
    }
}

function renderRegistrations() {
    registrationsList.replaceChildren();
    if (registrationsPagination) registrationsPagination.replaceChildren();

    const searchQuery = registrationSearchInput
        ? registrationSearchInput.value.trim().toLowerCase()
        : "";

    const filtered = searchQuery
        ? registrations.filter(reg =>
            [
                reg.student_name,
                reg.email,
                reg.student_id,
                reg.department,
                reg.event_title,
                reg.registration_status
            ]
                .join(" ")
                .toLowerCase()
                .includes(searchQuery)
        )
        : registrations;

    registrationCount.textContent = `${filtered.length} registration${filtered.length === 1 ? "" : "s"}`;

    if (filtered.length === 0) {
        const empty = document.createElement("p");
        empty.className = "empty-state";
        empty.textContent = "No registrations found for this selection.";
        registrationsList.appendChild(empty);
        return;
    }

    const rowLimit = showAllRegistrations ? filtered.length : 100;
    const visibleRows = filtered.slice(0, rowLimit);

    const table = document.createElement("table");
    table.className = "registrations-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    ["Student Name", "Email", "Student ID", "Dept / Year", "Event", "Status", "Attended", "Recorded"].forEach(label => {
        const th = document.createElement("th");
        th.textContent = label;
        headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);

    const tbody = document.createElement("tbody");
    visibleRows.forEach(reg => {
        const tr = document.createElement("tr");

        const tdName = document.createElement("td");
        tdName.textContent = reg.student_name;

        const tdEmail = document.createElement("td");
        tdEmail.textContent = reg.email;

        const tdStudentId = document.createElement("td");
        tdStudentId.textContent = reg.student_id || "—";

        const tdDeptYear = document.createElement("td");
        const deptPart = reg.department || "";
        const yearPart = reg.year_of_study ? `Yr ${reg.year_of_study}` : "";
        tdDeptYear.textContent = [deptPart, yearPart].filter(Boolean).join(" · ") || "—";

        const tdEvent = document.createElement("td");
        tdEvent.textContent = reg.event_title
            ? `${reg.event_title} (${reg.event_date || ""})`
            : `Event #${reg.event_id}`;

        const tdStatus = document.createElement("td");
        tdStatus.textContent = reg.registration_status || "Confirmed";

        const tdAttended = document.createElement("td");
        tdAttended.textContent = reg.attended === "Yes"
            ? (reg.check_in_time ? `Yes (${reg.check_in_time})` : "Yes")
            : (reg.attended || "No");

        const tdCreated = document.createElement("td");
        tdCreated.textContent = reg.registration_date || reg.created_at || "—";

        tr.append(tdName, tdEmail, tdStudentId, tdDeptYear, tdEvent, tdStatus, tdAttended, tdCreated);
        tbody.appendChild(tr);
    });

    table.append(thead, tbody);
    registrationsList.appendChild(table);

    if (registrationsPagination && filtered.length > 100 && !showAllRegistrations) {
        const note = document.createElement("span");
        note.textContent = `Showing first 100 of ${filtered.length} rows.`;

        const showAllBtn = document.createElement("button");
        showAllBtn.type = "button";
        showAllBtn.className = "secondary-btn";
        showAllBtn.textContent = `Show All ${filtered.length} Rows`;
        showAllBtn.addEventListener("click", () => {
            showAllRegistrations = true;
            renderRegistrations();
        });

        registrationsPagination.append(note, showAllBtn);
    }
}

registrationEventFilter.addEventListener("change", loadRegistrations);
if (registrationSearchInput) {
    registrationSearchInput.addEventListener("input", () => {
        showAllRegistrations = false;
        renderRegistrations();
    });
}
document.getElementById("refreshRegistrationsBtn").addEventListener("click", () => {
    loadStats();
    loadRegistrations();
});

/* ---------- INITIALISE ADMIN PORTAL ---------- */

document.addEventListener("DOMContentLoaded", async () => {
    setupTabs();

    const token = getAuthToken();
    if (!token) {
        showLoginView("");
        return;
    }

    try {
        const session = await apiRequest("/auth/me", { skipAuthRedirect: true });
        showDashboardView(session.admin);
        await loadDashboardData();
    } catch (_) {
        setAuthToken("");
        showLoginView("");
    }
});
