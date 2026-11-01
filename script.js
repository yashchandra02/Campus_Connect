
/* ========================================
   CAMPUSCONNECT — MAIN JAVASCRIPT
======================================== */

/* ---------- BACKEND API ---------- */

const API_BASE_URL = "http://localhost:5000/api";

/* ---------- CLUB DATA ---------- */

let clubs = [];

/* ---------- EVENT DATA ---------- */

let events = [];

/* ---------- FETCH DATA FROM BACKEND ---------- */

async function fetchCampusData() {
    try {
        const [clubsResponse, eventsResponse] = await Promise.all([
            fetch(`${API_BASE_URL}/clubs`),
            fetch(`${API_BASE_URL}/events`)
        ]);

        if (!clubsResponse.ok || !eventsResponse.ok) {
            throw new Error("Unable to fetch clubs or events.");
        }

        clubs = await clubsResponse.json();
        events = await eventsResponse.json();

        console.log("Clubs loaded from backend:", clubs);
        console.log("Events loaded from backend:", events);

    } catch (error) {
        console.error("Backend connection error:", error);

        const clubGrid = document.getElementById("club-grid");
        const eventGrid = document.getElementById("event-grid");

        if (clubGrid) {
            clubGrid.innerHTML = `
                <div class="event-empty">
                    <h3>Unable to load clubs</h3>
                    <p>Please make sure the backend server is running.</p>
                </div>
            `;
        }

        if (eventGrid) {
            eventGrid.innerHTML = `
                <div class="event-empty">
                    <h3>Unable to load events</h3>
                    <p>Please make sure the backend server is running.</p>
                </div>
            `;
        }

        return false;
    }

    return true;
}

/* ---------- HELPER FUNCTIONS ---------- */

function formatEventDate(dateString) {
    const date = new Date(dateString + "T12:00:00");

    return {
        day: date.getDate(),
        month: date.toLocaleDateString("en-US", {
            month: "short"
        }),
        full: date.toLocaleDateString("en-US", {
            day: "numeric",
            month: "short",
            year: "numeric"
        })
    };
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function getClubByName(clubName) {
    return clubs.find(club => club.name === clubName);
}

/* ---------- RENDER CLUB CARDS ---------- */

function renderClubs() {
    const clubGrid = document.getElementById("club-grid");

    if (!clubGrid) return;

    clubGrid.innerHTML = clubs.map((club, index) => `
        <article class="club-card">
            <div class="club-image-wrap">
                <img
                    class="club-image"
                    src="${escapeHTML(club.image || "images/campus-hero.jpg")}"
                    alt="${escapeHTML(club.name)}"
                    loading="lazy"
                >

                <span class="club-number">
                    ${String(index + 1).padStart(2, "0")}
                </span>
            </div>

            <div class="club-card-content">
                <span class="club-category">
                    ${escapeHTML(club.category)}
                </span>

                <h3>${escapeHTML(club.name)}</h3>

                <p>${escapeHTML(club.description)}</p>

                <div class="club-card-actions">
                    <a
                        class="club-card-link"
                        href="index.html#events"
                        data-club-filter="${escapeHTML(club.name)}"
                    >
                        Explore events <span aria-hidden="true">↗</span>
                    </a>

                    <a
                        class="club-card-link"
                        href="club-details.html?id=${club.id}"
                    >
                        View Club <span aria-hidden="true">→</span>
                    </a>
                </div>
            </div>
        </article>
    `).join("");

    const clubStat = document.getElementById("club-stat");

    if (clubStat) {
        clubStat.textContent = String(clubs.length).padStart(2, "0");
    }

    const clubFilter = document.getElementById("club-filter");

    if (clubFilter) {
        clubFilter.querySelectorAll("option:not([value='all'])").forEach(option => {
            option.remove();
        });

        clubs.forEach(club => {
            const option = document.createElement("option");
            option.value = club.name;
            option.textContent = club.name;
            clubFilter.appendChild(option);
        });
    }

    // Filter to a specific club when "Explore events" is clicked.
    clubGrid.querySelectorAll("[data-club-filter]").forEach(link => {
        link.addEventListener("click", event => {
            const clubName = link.dataset.clubFilter;

            // If already on the homepage, filter events without reloading.
            if (
                window.location.pathname.endsWith("index.html") ||
                window.location.pathname === "/" ||
                window.location.pathname.endsWith("/")
            ) {
                event.preventDefault();

                const clubFilter = document.getElementById("club-filter");

                if (clubFilter) {
                    clubFilter.value = clubName;
                    filterEvents();
                }

                document.getElementById("events")?.scrollIntoView({
                    behavior: "smooth"
                });

                history.replaceState(null, "", "#events");
            }
        });
    });
}

/* ---------- RENDER EVENT CARDS ---------- */

function renderEvents(eventList) {
    const eventGrid = document.getElementById("event-grid");
    const eventCount = document.getElementById("event-count");

    if (!eventGrid) return;

    if (eventCount) {
        eventCount.textContent =
            `${eventList.length} ${eventList.length === 1 ? "event" : "events"} found`;
    }

    if (eventList.length === 0) {
        eventGrid.innerHTML = `
            <div class="event-empty">
                <h3>No events found</h3>
                <p>Try another search or clear your filters.</p>
            </div>
        `;
        return;
    }

    eventGrid.innerHTML = eventList.map(event => {
        const date = formatEventDate(event.date);
        const organiserClub = getClubByName(event.club);

        const clubLink = organiserClub
            ? `club-details.html?id=${organiserClub.id}`
            : "index.html#clubs";

        return `
            <article class="event-card">
                <div class="event-banner">
                    <img
                        src="${escapeHTML(event.image || "images/campus-hero.jpg")}"
                        alt="${escapeHTML(event.title)}"
                        loading="lazy"
                    >

                    <span class="event-type">
                        ${escapeHTML(event.category)}
                    </span>

                    <div class="event-date-badge">
                        <strong>${date.day}</strong>
                        <span>${date.month}</span>
                    </div>
                </div>

                <div class="event-details">
                    <h3>${escapeHTML(event.title)}</h3>

                    <p class="event-description">
                        ${escapeHTML(event.description)}
                    </p>

                    <div class="event-meta">
                        <span>◷ ${escapeHTML(event.time)}</span>
                        <span>⌖ ${escapeHTML(event.location)}</span>
                    </div>

                    <div class="event-card-actions">
                        <a
                            class="event-card-link"
                            href="${clubLink}"
                        >
                            Organised by ${escapeHTML(event.club)}
                            <span aria-hidden="true">↗</span>
                        </a>

                        <a
                            class="event-card-link"
                            href="event-details.html?id=${event.id}"
                        >
                            View Details <span aria-hidden="true">→</span>
                        </a>
                    </div>
                </div>
            </article>
        `;
    }).join("");
}

/* ---------- SEARCH AND FILTERS ---------- */

function filterEvents() {
    const searchInput = document.getElementById("event-search");
    const clubFilter = document.getElementById("club-filter");
    const dateFilter = document.getElementById("date-filter");

    const searchTerm = searchInput
        ? searchInput.value.trim().toLowerCase()
        : "";

    const selectedClub = clubFilter ? clubFilter.value : "all";
    const selectedDate = dateFilter ? dateFilter.value : "all";

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const filteredEvents = events.filter(event => {
        const searchableText = [
            event.title,
            event.club,
            event.category,
            event.description,
            event.location
        ].join(" ").toLowerCase();

        const matchesSearch = searchableText.includes(searchTerm);

        const matchesClub =
            selectedClub === "all" || event.club === selectedClub;

        const eventDate = new Date(event.date + "T00:00:00");

        const matchesDate =
            selectedDate !== "upcoming" || eventDate >= today;

        return matchesSearch && matchesClub && matchesDate;
    });

    renderEvents(filteredEvents);
}

function setupEventFilters() {
    const searchInput = document.getElementById("event-search");
    const clubFilter = document.getElementById("club-filter");
    const dateFilter = document.getElementById("date-filter");
    const clearButton = document.getElementById("clear-filters");
    const filterForm = document.getElementById("event-filters");

    if (searchInput) {
        searchInput.addEventListener("input", filterEvents);
    }

    if (clubFilter) {
        clubFilter.addEventListener("change", filterEvents);
    }

    if (dateFilter) {
        dateFilter.addEventListener("change", filterEvents);
    }

    if (clearButton) {
        clearButton.addEventListener("click", () => {
            if (searchInput) searchInput.value = "";
            if (clubFilter) clubFilter.value = "all";
            if (dateFilter) dateFilter.value = "all";

            filterEvents();
        });
    }

    if (filterForm) {
        filterForm.addEventListener("submit", event => {
            event.preventDefault();
            filterEvents();
        });

        filterForm.addEventListener("reset", () => {
            setTimeout(filterEvents, 0);
        });
    }
}

/* ---------- MOBILE NAVIGATION ---------- */

function setupMobileNavigation() {
    const menuToggle = document.getElementById("menu-toggle");
    const navLinks = document.getElementById("nav-links");

    if (!menuToggle || !navLinks) return;

    function closeMenu() {
        navLinks.classList.remove("is-open");
        menuToggle.setAttribute("aria-expanded", "false");
    }

    menuToggle.addEventListener("click", () => {
        const isOpen = menuToggle.getAttribute("aria-expanded") === "true";

        menuToggle.setAttribute("aria-expanded", String(!isOpen));
        navLinks.classList.toggle("is-open", !isOpen);
    });

    navLinks.querySelectorAll(".nav-link").forEach(link => {
        link.addEventListener("click", closeMenu);
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") closeMenu();
    });

    document.addEventListener("click", event => {
        if (
            !navLinks.contains(event.target) &&
            !menuToggle.contains(event.target)
        ) {
            closeMenu();
        }
    });
}

/* ---------- NAVIGATION ACTIVE STATE ---------- */

function setupActiveNavigation() {
    const navLinks = document.querySelectorAll(".nav-link");

    function updateActiveLink() {
        const currentSection = window.location.hash || "#home";

        navLinks.forEach(link => {
            if (link.getAttribute("href") === currentSection) {
                link.classList.add("active");
            } else {
                link.classList.remove("active");
            }
        });
    }

    window.addEventListener("hashchange", updateActiveLink);
    updateActiveLink();
}

/* ---------- INITIALISE CAMPUSCONNECT ---------- */

document.addEventListener("DOMContentLoaded", async () => {

    // Fetch clubs and events from the backend first.
    const dataLoaded = await fetchCampusData();

    if (!dataLoaded) return;

    // Render data received from the database.
    renderClubs();
    renderEvents(events);

    // Set up existing frontend functionality.
    setupEventFilters();
    setupMobileNavigation();
    setupActiveNavigation();

    // Update event count.
    const eventStat = document.getElementById("event-stat");

    if (eventStat) {
        eventStat.textContent = String(events.length).padStart(2, "0");
    }
});
