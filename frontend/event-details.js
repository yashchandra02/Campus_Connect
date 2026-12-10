
/* ========================================
   CAMPUSCONNECT — EVENT DETAILS PAGE
======================================== */

const API_BASE_URL =
    (window.CAMPUSCONNECT_CONFIG && window.CAMPUSCONNECT_CONFIG.API_BASE_URL) ||
    "http://localhost:5000/api";

/* ---------- HELPER FUNCTIONS ---------- */

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function parseStrictCalendarDate(dateString) {
    if (typeof dateString !== "string") return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString.trim());
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);

    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return null;
    }

    return date;
}

function formatEventDate(dateString) {
    if (!dateString) return "Date to be announced";

    const parsed = parseStrictCalendarDate(dateString);
    if (!parsed) {
        return escapeHTML(dateString);
    }

    return parsed.toLocaleDateString("en-US", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
    });
}

/* Check whether an event date is valid, past, or upcoming */

function getEventDateStatus(dateString) {
    const eventDate = parseStrictCalendarDate(dateString);
    if (!eventDate) return "invalid";

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return eventDate < today ? "past" : "upcoming";
}

/* Check whether an event has been cancelled */

function isCancelledEvent(eventData) {
    const status = String(eventData.status || "")
        .trim()
        .toLowerCase();

    return status === "cancelled" || status === "canceled";
}

/* Validate external event links */

function getSafeEventLink(link) {
    if (typeof link !== "string" || !link.trim()) {
        return "";
    }

    try {
        const url = new URL(link.trim(), window.location.href);

        if (url.protocol !== "http:" && url.protocol !== "https:") {
            return "";
        }

        return url.href;
    } catch {
        return "";
    }
}

/* ---------- FETCH DATA FROM BACKEND ---------- */

async function fetchEventData(eventId) {
    const [eventResponse, clubsResponse] = await Promise.all([
        fetch(`${API_BASE_URL}/events/${eventId}`),
        fetch(`${API_BASE_URL}/clubs`)
    ]);

    if (!eventResponse.ok) {
        if (eventResponse.status === 404) return null;

        throw new Error("Could not load event details.");
    }

    if (!clubsResponse.ok) {
        throw new Error("Could not load club information.");
    }

    const selectedEvent = await eventResponse.json();
    const clubs = await clubsResponse.json();

    return { selectedEvent, clubs };
}

/* ---------- RENDER EVENT DETAILS ---------- */

async function renderEventDetailsPage() {
    const container = document.getElementById("event-details");

    if (!container) return;

    const params = new URLSearchParams(window.location.search);
    const eventId = Number(params.get("id"));

    if (!Number.isInteger(eventId) || eventId <= 0) {
        showEventNotFound(container);
        return;
    }

    try {
        const data = await fetchEventData(eventId);

        if (!data) {
            showEventNotFound(container);
            return;
        }

        const { selectedEvent, clubs } = data;

        const organisingClub = clubs.find(
            club => String(club.name || "").toLowerCase() === String(selectedEvent.club || "").toLowerCase()
        );

        const clubId = organisingClub ? organisingClub.id : "";

        const eventDateStatus = getEventDateStatus(selectedEvent.date);
        const cancelledEvent = isCancelledEvent(selectedEvent);

        const registrationClosed =
            eventDateStatus !== "upcoming" || cancelledEvent;

        const eventLink = getSafeEventLink(selectedEvent.link);

        let registrationStatus = "";

        if (cancelledEvent) {
            registrationStatus =
                "This event has been cancelled. Registration is unavailable.";
        } else if (eventDateStatus === "past") {
            registrationStatus =
                "This event has already taken place. Registration is closed.";
        } else if (eventDateStatus === "invalid") {
            registrationStatus =
                "Registration is unavailable because the event date is missing or invalid.";
        }

        container.innerHTML = `
            <article class="event-details-card">

                <div class="event-details-banner">
                    <img
                        src="${escapeHTML(selectedEvent.image || "images/campus-hero.jpg")}"
                        alt="${escapeHTML(selectedEvent.title || "Campus event")}"
                    >
                </div>

                <div class="event-details-content">

                    <span class="event-details-category">
                        ${escapeHTML(selectedEvent.category || "EVENT")}
                    </span>

                    <h1>
                        ${escapeHTML(selectedEvent.title || "Untitled Event")}
                    </h1>

                    <p class="event-details-description">
                        ${escapeHTML(selectedEvent.description || "No description available.")}
                    </p>

                    <div class="event-details-meta">

                        <div class="event-meta-item">
                            <strong>Date</strong>
                            <span>
                                ${formatEventDate(selectedEvent.date)}
                            </span>
                        </div>

                        <div class="event-meta-item">
                            <strong>Time</strong>
                            <span>
                                ${escapeHTML(selectedEvent.time || "To be announced")}
                            </span>
                        </div>

                        <div class="event-meta-item">
                            <strong>Location</strong>
                            <span>
                                ${escapeHTML(selectedEvent.location || "To be announced")}
                            </span>
                        </div>

                        <div class="event-meta-item">
                            <strong>Organised by</strong>
                            <span>
                                ${escapeHTML(selectedEvent.club || "Not specified")}
                            </span>
                        </div>

                        ${
                            selectedEvent.capacity || Number(selectedEvent.registration_count) > 0 || Number(selectedEvent.attendance_count) > 0
                                ? `
                                    <div class="event-meta-item">
                                        <strong>Participation</strong>
                                        <span>
                                            ${escapeHTML(
                                                selectedEvent.capacity
                                                    ? `${selectedEvent.registration_count || 0} / ${selectedEvent.capacity} registered`
                                                    : `${selectedEvent.registration_count || 0} registered`
                                            )}${Number(selectedEvent.attendance_count) > 0 ? ` · ${selectedEvent.attendance_count} attended` : ""}
                                        </span>
                                    </div>
                                `
                                : ""
                        }

                    </div>

                    ${
                        selectedEvent.rules
                            ? `
                                <section class="event-rules-section">
                                    <h2>Event Rules</h2>
                                    <p>${escapeHTML(selectedEvent.rules)}</p>
                                </section>
                            `
                            : ""
                    }

                    ${
                        eventLink
                            ? `
                                <div class="event-details-actions">
                                    <a
                                        class="event-details-button"
                                        href="${escapeHTML(eventLink)}"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                    >
                                        Visit Event Link
                                    </a>
                                </div>
                            `
                            : ""
                    }

                    <div class="event-details-actions">

                        ${
                            clubId
                                ? `
                                    <a
                                        class="event-details-button"
                                        href="club-details.html?id=${encodeURIComponent(clubId)}"
                                    >
                                        View Organising Club
                                    </a>
                                `
                                : ""
                        }

                        <a
                            class="event-details-button secondary"
                            href="FEindex.html#events"
                        >
                            Back to All Events
                        </a>

                    </div>

                    <!-- REGISTRATION FORM -->

                    <div class="event-registration-section">

                        <h2>Register for this Event</h2>

                        ${
                            registrationClosed
                                ? `
                                    <p role="status">
                                        ${escapeHTML(registrationStatus)}
                                    </p>
                                `
                                : `
                                    <p>
                                        Enter your details below to reserve your place.
                                    </p>

                                    <form id="event-registration-form">

                                        <div class="registration-field">
                                            <label for="student-name">
                                                Full Name
                                            </label>

                                            <input
                                                type="text"
                                                id="student-name"
                                                name="student_name"
                                                placeholder="Enter your full name"
                                                maxlength="100"
                                                required
                                            >
                                        </div>

                                        <div class="registration-field">
                                            <label for="student-email">
                                                Email Address
                                            </label>

                                            <input
                                                type="email"
                                                id="student-email"
                                                name="email"
                                                placeholder="Enter your email address"
                                                maxlength="254"
                                                required
                                            >
                                        </div>

                                        <div class="registration-field">
                                            <label for="student-id">
                                                Student ID / USN
                                            </label>

                                            <input
                                                type="text"
                                                id="student-id"
                                                name="student_id"
                                                placeholder="Enter your USN (e.g. 1BM23CS001)"
                                                maxlength="50"
                                                required
                                            >
                                        </div>

                                        <div class="registration-field">
                                            <label for="student-department">
                                                Department (optional)
                                            </label>

                                            <input
                                                type="text"
                                                id="student-department"
                                                name="department"
                                                placeholder="e.g. CSE, IT, ECE, Mechanical"
                                                maxlength="80"
                                            >
                                        </div>

                                        <div class="registration-field">
                                            <label for="student-year">
                                                Year of Study (optional)
                                            </label>

                                            <select id="student-year" name="year_of_study">
                                                <option value="">Select year (optional)</option>
                                                <option value="1">1st Year</option>
                                                <option value="2">2nd Year</option>
                                                <option value="3">3rd Year</option>
                                                <option value="4">4th Year</option>
                                            </select>
                                        </div>

                                        <button
                                            type="submit"
                                            class="event-details-button"
                                            id="registration-submit"
                                        >
                                            Register for Event
                                        </button>

                                        <p
                                            id="registration-message"
                                            role="status"
                                            aria-live="polite"
                                        ></p>

                                    </form>

                                    <p class="event-registration-note">
                                        Each student email and USN can register once per event.
                                    </p>

                                    <div
                                        id="registration-success-card"
                                        class="registration-success-card"
                                        hidden
                                        role="status"
                                        aria-live="polite"
                                    ></div>
                                `
                        }

                    </div>

                </div>
            </article>
        `;

        if (!registrationClosed) {
            setupRegistrationForm(selectedEvent);
        }

        console.log(
            "Event details loaded from backend:",
            selectedEvent
        );

    } catch (error) {
        console.error("Error loading event details:", error);

        container.innerHTML = `
            <div class="event-details-message">

                <h1>Unable to load event details</h1>

                <p>
                    Please make sure the backend server is running
                    and try refreshing the page.
                </p>

                <a href="FEindex.html#events">
                    Back to All Events
                </a>

            </div>
        `;
    }
}

/* ---------- EVENT REGISTRATION ---------- */

function showRegistrationSuccessCard(form, noteEl, successCard, selectedEvent, student, result = null) {
    if (!successCard) return;

    const eventDateText = formatEventDate(selectedEvent.date);
    const eventLocation = selectedEvent.location || "BMSCE Campus";
    const emailInfo = result && result.email ? result.email : null;

    let emailNoticeHtml = `A confirmation email notice was prepared for <strong>${escapeHTML(student.email)}</strong>.`;
    if (emailInfo && emailInfo.status === "sent") {
        emailNoticeHtml = `Confirmation email sent to <strong>${escapeHTML(emailInfo.recipient || student.email)}</strong>.`;
    } else if (emailInfo && emailInfo.status === "preview" && emailInfo.previewUrl) {
        const safePreview = getSafeEventLink(emailInfo.previewUrl);
        emailNoticeHtml = safePreview
            ? `Confirmation email prepared for <strong>${escapeHTML(emailInfo.recipient || student.email)}</strong>. <a href="${escapeHTML(safePreview)}" target="_blank" rel="noopener noreferrer" style="color:#f4a261;text-decoration:underline;">View Email Preview ↗</a>`
            : `Confirmation email prepared for <strong>${escapeHTML(emailInfo.recipient || student.email)}</strong>.`;
    } else if (emailInfo && emailInfo.status === "failed") {
        emailNoticeHtml = `Your registration is saved! (Email confirmation could not be delivered right now.)`;
    }

    form.hidden = true;
    if (noteEl) noteEl.hidden = true;

    successCard.innerHTML = `
        <div class="registration-success-badge-wrap" aria-hidden="true">
            <span class="registration-sparkle s1"></span>
            <span class="registration-sparkle s2"></span>
            <span class="registration-sparkle s3"></span>
            <span class="registration-sparkle s4"></span>
            <span class="registration-sparkle s5"></span>
            <span class="registration-sparkle s6"></span>
            <div class="registration-success-ring">
                <svg class="registration-success-check" viewBox="0 0 32 32">
                    <path d="M7 16.5 L13.5 23 L25.5 10"></path>
                </svg>
            </div>
        </div>

        <p class="registration-success-eyebrow">REGISTRATION CONFIRMED</p>
        <h3 class="registration-success-title">
            Thanks for registering, ${escapeHTML(student.studentName)}!
        </h3>
        <p class="registration-success-copy">
            You're all set for <strong>${escapeHTML(selectedEvent.title)}</strong> on
            ${escapeHTML(eventDateText)} at ${escapeHTML(eventLocation)}.
            Best of luck — bring your curiosity and have a great time!
        </p>
        <p class="registration-success-copy" style="margin-top:-6px;font-size:0.9rem;color:#70d69b;">
            ${emailNoticeHtml}
        </p>

        <div class="registration-success-meta">
            <span class="registration-success-pill">
                <strong>USN:</strong> ${escapeHTML(student.studentId)}
            </span>
            <span class="registration-success-pill">
                <strong>Email:</strong> ${escapeHTML(student.email)}
            </span>
        </div>

        <button type="button" class="registration-success-reset" id="register-another-btn">
            Register Another Participant
        </button>
    `;

    successCard.hidden = false;
    successCard.classList.remove("is-visible");
    void successCard.offsetWidth;
    successCard.classList.add("is-visible");

    const resetBtn = document.getElementById("register-another-btn");
    if (resetBtn) {
        resetBtn.addEventListener("click", () => {
            successCard.hidden = true;
            successCard.classList.remove("is-visible");
            form.hidden = false;
            if (noteEl) noteEl.hidden = false;
            const messageEl = document.getElementById("registration-message");
            if (messageEl) messageEl.textContent = "";
        });
    }
}

function setupRegistrationForm(selectedEvent) {
    const eventId = selectedEvent.id;
    const form = document.getElementById("event-registration-form");
    const message = document.getElementById("registration-message");
    const submitButton = document.getElementById("registration-submit");
    const successCard = document.getElementById("registration-success-card");
    const noteEl = document.querySelector(".event-registration-note");

    if (!form || !message || !submitButton) return;

    form.addEventListener("submit", async function (event) {
        event.preventDefault();

        const studentName = document
            .getElementById("student-name")
            .value.trim();

        const email = document
            .getElementById("student-email")
            .value.trim();

        const studentIdInput = document.getElementById("student-id");
        const studentId = studentIdInput
            ? studentIdInput.value.trim().toUpperCase()
            : "";

        const departmentInput = document.getElementById("student-department");
        const department = departmentInput ? departmentInput.value.trim() : "";

        const yearInput = document.getElementById("student-year");
        const yearOfStudy = yearInput && yearInput.value ? Number(yearInput.value) : null;

        if (!studentName || !email || !studentId) {
            message.textContent = "Please fill in all fields.";
            message.style.color = "#ff8585";
            return;
        }

        submitButton.disabled = true;
        submitButton.textContent = "Registering...";

        message.textContent = "Submitting your registration...";
        message.style.color = "#d6b56d";

        try {
            const response = await fetch(
                `${API_BASE_URL}/registrations`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        event_id: eventId,
                        student_name: studentName,
                        email: email,
                        student_id: studentId,
                        department: department,
                        year_of_study: yearOfStudy
                    })
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Registration failed. Please try again."
                );
            }

            message.textContent =
                result.message || "Registration successful!";

            message.style.color = "#70d69b";

            form.reset();

            showRegistrationSuccessCard(form, noteEl, successCard, selectedEvent, {
                studentName,
                email: email.toLowerCase(),
                studentId
            }, result);

        } catch (error) {
            console.error("Registration error:", error);

            message.textContent = error.message;
            message.style.color = "#ff8585";

        } finally {
            submitButton.disabled = false;
            submitButton.textContent = "Register for Event";
        }
    });
}

/* ---------- HANDLE INVALID EVENT ---------- */

function showEventNotFound(container) {
    container.innerHTML = `
        <div class="event-details-message">

            <h1>Event not found</h1>

            <p>
                We couldn't find that event.
                Please return to the events section and try again.
            </p>

            <a href="FEindex.html#events">
                Browse all events
            </a>

        </div>
    `;
}

/* ---------- INITIALISE PAGE ---------- */

document.addEventListener(
    "DOMContentLoaded",
    renderEventDetailsPage
);
