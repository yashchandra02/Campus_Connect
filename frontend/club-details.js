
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

function formatEventDate(dateString) {
    if (!dateString) return "Date to be announced";

    const date = new Date(dateString + "T12:00:00");

    if (Number.isNaN(date.getTime())) {
        return escapeHTML(dateString);
    }

    return date.toLocaleDateString("en-US", {
        day: "numeric",
        month: "short",
        year: "numeric"
    });
}

function showMessage(container, message) {
    container.innerHTML = `
        <div class="club-details-message">
            ${escapeHTML(message)}
        </div>
    `;
}

/* ---------- FETCH BACKEND DATA ---------- */

async function fetchClubData(clubId) {
    const [clubResponse, eventsResponse] = await Promise.all([
        fetch(`${API_BASE_URL}/clubs/${clubId}`),
        fetch(`${API_BASE_URL}/events`)
    ]);

    if (!clubResponse.ok) {
        throw new Error(
            clubResponse.status === 404
                ? "Club not found."
                : "Unable to load club information."
        );
    }

    if (!eventsResponse.ok) {
        throw new Error("Unable to load club events.");
    }

    const club = await clubResponse.json();
    const events = await eventsResponse.json();

    return { club, events };
}

/* ---------- RENDER CLUB DETAILS ---------- */

function renderClubDetails(club) {
    const detailsContainer = document.getElementById("club-details");

    const clubImage = club.image || "images/campus-hero.jpg";

    detailsContainer.innerHTML = `
        <article class="club-details-card">

            <div class="club-details-banner">
                <img
                    src="${escapeHTML(clubImage)}"
                    alt="${escapeHTML(club.name)}"
                >
            </div>

            <div class="club-details-content">

                <span class="club-details-category">
                    ${escapeHTML(club.category || "STUDENT CLUB")}
                </span>

                <h1>${escapeHTML(club.name)}</h1>

                ${
                    club.coordinator || club.founded_year || Number(club.member_count) > 0
                        ? `<p class="club-details-meta">
                            ${[
                                club.coordinator ? `Coordinator: <strong>${escapeHTML(club.coordinator)}</strong>` : "",
                                club.founded_year ? `Founded: <strong>${escapeHTML(club.founded_year)}</strong>` : "",
                                Number(club.member_count) > 0 ? `Members: <strong>${escapeHTML(club.member_count)}</strong>` : ""
                            ].filter(Boolean).join(" &nbsp;·&nbsp; ")}
                           </p>`
                        : ""
                }

                <p class="club-details-description">
                    ${escapeHTML(club.description || "No description available.")}
                </p>

                <div class="club-details-actions">

                    <a
                        class="club-details-button"
                        href="FEindex.html#events"
                    >
                        Explore All Events
                    </a>

                    <a
                        class="club-details-button secondary"
                        href="FEindex.html#clubs"
                    >
                        Back to Clubs
                    </a>

                </div>
            </div>

        </article>
    `;
}

/* ---------- RENDER CLUB EVENTS ---------- */

function renderClubEvents(events, club) {
    const clubEventsContainer = document.getElementById("club-events");

    const clubEvents = events
        .filter(event =>
            String(event.club || "").toLowerCase() ===
            String(club.name || "").toLowerCase()
        )
        .sort((a, b) => {
            const dateA = new Date(a.date + "T00:00:00");
            const dateB = new Date(b.date + "T00:00:00");

            const invalidA = Number.isNaN(dateA.getTime());
            const invalidB = Number.isNaN(dateB.getTime());

            if (invalidA && invalidB) return 0;
            if (invalidA) return 1;
            if (invalidB) return -1;

            return dateA - dateB;
        });

    if (clubEvents.length === 0) {
        showMessage(
            clubEventsContainer,
            "No events are currently listed for this club. Please check back later."
        );
        return;
    }

    clubEventsContainer.innerHTML = clubEvents.map(event => {
        const isCancelled = String(event.status || "").trim().toLowerCase() === "cancelled";
        return `
        <a
            href="event-details.html?id=${encodeURIComponent(event.id)}"
            class="club-detail-event-link"
            aria-label="View details for ${escapeHTML(event.title)}"
        >

            <h3>${escapeHTML(event.title)}${isCancelled ? " (Cancelled)" : ""}</h3>

            <p>
                ${escapeHTML(event.description || "No description available.")}
            </p>

            <p>
                <strong>Date:</strong>
                ${formatEventDate(event.date)}
            </p>

            <p>
                <strong>Time:</strong>
                ${escapeHTML(event.time || "To be announced")}
            </p>

            <p>
                <strong>Location:</strong>
                ${escapeHTML(event.location || event.venue || "To be announced")}
            </p>

            <span class="club-detail-event-cta">
                View Event Details →
            </span>

        </a>
    `;
    }).join("");
}

/* ---------- INITIALISE PAGE ---------- */

async function renderClubDetailsPage() {
    const detailsContainer = document.getElementById("club-details");
    const clubEventsContainer = document.getElementById("club-events");

    if (!detailsContainer || !clubEventsContainer) {
        return;
    }

    const params = new URLSearchParams(window.location.search);
    const clubId = params.get("id");

    if (!clubId || !/^\d+$/.test(clubId)) {
        showMessage(detailsContainer, "Invalid club selected.");

        clubEventsContainer.innerHTML = `
            <p>Please return to the clubs section and select a club.</p>
        `;
        return;
    }

    try {
        const { club, events } = await fetchClubData(clubId);

        if (!club || !club.id) {
            throw new Error("Club not found.");
        }

        renderClubDetails(club);
        renderClubEvents(events, club);

    } catch (error) {
        console.error("Error loading club details:", error);

        showMessage(
            detailsContainer,
            error.message || "Something went wrong while loading club details."
        );

        clubEventsContainer.innerHTML = `
            <p>
                Please check that the backend server is running
                and try again.
            </p>
        `;
    }
}

/* ---------- INITIALISE WHEN PAGE LOADS ---------- */

document.addEventListener("DOMContentLoaded", renderClubDetailsPage);
