
/* ========================================
   CAMPUSCONNECT — MAIN JAVASCRIPT
   Backend-connected student homepage
======================================== */

const API_BASE_URL =
    (window.CAMPUSCONNECT_CONFIG && window.CAMPUSCONNECT_CONFIG.API_BASE_URL) ||
    "http://localhost:5000/api";

let clubs = [];
let events = [];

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
    if (!dateString) {
        return { day: "--", month: "TBA", full: "Date to be announced" };
    }

    const date = new Date(dateString + "T12:00:00");

    if (Number.isNaN(date.getTime())) {
        return { day: "--", month: "TBA", full: "Date to be announced" };
    }

    return {
        day: date.getDate(),
        month: date.toLocaleDateString("en-US", { month: "short" }),
        full: date.toLocaleDateString("en-US", {
            day: "numeric",
            month: "short",
            year: "numeric"
        })
    };
}

function getClubByName(clubName) {
    return clubs.find(
        club => club.name?.toLowerCase() === String(clubName ?? "").toLowerCase()
    );
}

/* ---------- FETCH BACKEND DATA ---------- */

async function fetchCampusData() {
    try {
        const [clubsResponse, eventsResponse] = await Promise.all([
            fetch(`${API_BASE_URL}/clubs`),
            fetch(`${API_BASE_URL}/events`)
        ]);

        if (!clubsResponse.ok || !eventsResponse.ok) {
            throw new Error("Unable to retrieve campus data.");
        }

        clubs = await clubsResponse.json();
        events = await eventsResponse.json();

        if (!Array.isArray(clubs) || !Array.isArray(events)) {
            throw new Error("The backend returned an unexpected response.");
        }

        return true;

    } catch (error) {
        console.error("Backend connection error:", error);

        const clubGrid = document.getElementById("club-grid");
        const eventGrid = document.getElementById("event-grid");

        if (clubGrid) {
            clubGrid.innerHTML = `
                <p>Unable to load clubs. Please check that the backend is running.</p>
            `;
        }

        if (eventGrid) {
            eventGrid.innerHTML = `
                <p>Unable to load events. Please try refreshing the page.</p>
            `;
        }

        return false;
    }
}

/* ---------- RENDER CLUB CARDS ---------- */

function renderClubs() {
    const clubGrid = document.getElementById("club-grid");

    if (!clubGrid) return;

    if (clubs.length === 0) {
        clubGrid.innerHTML = "<p>No clubs available currently.</p>";
        return;
    }

    clubGrid.innerHTML = clubs.map((club, index) => {
        const clubEventCount = events.filter(
            e => String(e.club || "").toLowerCase() === String(club.name || "").toLowerCase()
        ).length;

        const clubFacts = [
            club.coordinator ? `Coord: ${club.coordinator}` : "",
            club.founded_year ? `Est. ${club.founded_year}` : "",
            Number(club.member_count) > 0 ? `${club.member_count} Members` : ""
        ].filter(Boolean);

        return `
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
                <div class="club-card-meta-row">
                    <span class="club-category">
                        ${escapeHTML(club.category)}
                    </span>
                    <span class="club-event-badge">
                        ${clubEventCount} Event${clubEventCount === 1 ? "" : "s"}
                    </span>
                </div>

                <h3>${escapeHTML(club.name)}</h3>

                <p>${escapeHTML(club.description)}</p>

                ${clubFacts.length ? `<div class="club-card-facts">${escapeHTML(clubFacts.join(" · "))}</div>` : ""}

                <div class="club-card-actions">
                    <a
                        class="club-card-link"
                        href="#events"
                        data-club-filter="${escapeHTML(club.name)}"
                    >
                        Explore events <span aria-hidden="true">↗</span>
                    </a>

                    <a
                        class="club-card-link"
                        href="club-details.html?id=${encodeURIComponent(club.id)}"
                    >
                        View Club <span aria-hidden="true">→</span>
                    </a>
                </div>
            </div>
        </article>
    `;
    }).join("");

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

    clubGrid.querySelectorAll("[data-club-filter]").forEach(link => {
        link.addEventListener("click", event => {
            event.preventDefault();

            const clubName = link.dataset.clubFilter;
            const filter = document.getElementById("club-filter");

            if (filter) {
                filter.value = clubName;
                filterEvents();
            }

            document.getElementById("events")?.scrollIntoView({
                behavior: "smooth"
            });

            history.replaceState(null, "", "#events");
        });
    });
}

/* ---------- RENDER EVENT CARDS ---------- */

function renderEvents(eventsToRender = events) {
    const eventGrid = document.getElementById("event-grid");

    if (!eventGrid) return;

    const eventCount = document.getElementById("event-count");

    if (eventCount) {
        eventCount.textContent =
            `Showing ${eventsToRender.length} of ${events.length} event${events.length === 1 ? "" : "s"}`;
    }

    if (eventsToRender.length === 0) {
        const activeDateFilter = document.getElementById("date-filter")?.value || "upcoming";
        const emptyHint = activeDateFilter === "upcoming"
            ? "No upcoming events match your selection. Switch the date filter to Completed / Past or Any Date to view historical events."
            : "No events match your search. Try changing your filters.";
        eventGrid.innerHTML = `
            <div class="event-empty no-events-message">
                <h3>No matching events</h3>
                <p>${escapeHTML(emptyHint)}</p>
            </div>
        `;
        return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    eventGrid.innerHTML = eventsToRender.map(event => {
        const date = formatEventDate(event.date);
        const organiserClub = getClubByName(event.club);
        const isCancelled = String(event.status || "").trim().toLowerCase() === "cancelled";
        const parsedDate = event.date ? new Date(event.date + "T00:00:00") : null;
        const isPast = parsedDate && !Number.isNaN(parsedDate.getTime()) && parsedDate < today;
        const regCount = Number(event.registration_count) || 0;
        const capacity = Number(event.capacity) || 0;
        const capacityLabel = capacity > 0
            ? `${regCount} / ${capacity} registered`
            : regCount > 0
                ? `${regCount} registered`
                : "";

        const clubLink = organiserClub
            ? `club-details.html?id=${encodeURIComponent(organiserClub.id)}`
            : "FEindex.html#clubs";

        return `
            <article class="event-card">
                <div class="event-banner">
                    <img
                        src="${escapeHTML(event.image || "images/campus-hero.jpg")}"
                        alt="${escapeHTML(event.title)}"
                        loading="lazy"
                    >

                    <span class="event-type">
                        ${isCancelled ? "CANCELLED · " : isPast ? "COMPLETED · " : ""}${escapeHTML(event.category || "Event")}
                    </span>

                    <div class="event-date-badge">
                        <strong>${date.day}</strong>
                        <span>${escapeHTML(date.month)}</span>
                    </div>
                </div>

                <div class="event-details">
                    <h3>${escapeHTML(event.title)}</h3>

                    <p class="event-description">
                        ${escapeHTML(event.description)}
                    </p>

                    <div class="event-meta">
                        <span>◷ ${escapeHTML(event.time || "Time TBA")}</span>
                        <span>⌖ ${escapeHTML(event.location || "Location TBA")}</span>
                        ${capacityLabel ? `<span>👥 ${escapeHTML(capacityLabel)}</span>` : ""}
                    </div>

                    <div class="event-card-actions">
                        <a class="event-card-link" href="${clubLink}">
                            Organised by ${escapeHTML(event.club)}
                            <span aria-hidden="true">↗</span>
                        </a>

                        <a
                            class="event-card-link"
                            href="event-details.html?id=${encodeURIComponent(event.id)}"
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

function populateCategoryFilter() {
    const categoryFilter = document.getElementById("category-filter");
    if (!categoryFilter) return;

    categoryFilter.querySelectorAll("option:not([value='all'])").forEach(option => {
        option.remove();
    });

    const categories = Array.from(
        new Set(
            events
                .map(event => String(event.category || "").trim())
                .filter(Boolean)
        )
    ).sort((a, b) => a.localeCompare(b));

    categories.forEach(category => {
        const option = document.createElement("option");
        option.value = category;
        option.textContent = category;
        categoryFilter.appendChild(option);
    });
}

function filterEvents() {
    const searchInput = document.getElementById("event-search");
    const clubFilter = document.getElementById("club-filter");
    const categoryFilter = document.getElementById("category-filter");
    const dateFilter = document.getElementById("date-filter");

    const searchTerm = searchInput
        ? searchInput.value.trim().toLowerCase()
        : "";

    const selectedClub = clubFilter ? clubFilter.value : "all";
    const selectedCategory = categoryFilter ? categoryFilter.value : "all";
    const selectedDate = dateFilter ? dateFilter.value : "upcoming";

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
            selectedClub === "all" ||
            String(event.club || "").toLowerCase() === String(selectedClub).toLowerCase();

        const matchesCategory =
            selectedCategory === "all" ||
            String(event.category || "").toLowerCase() === String(selectedCategory).toLowerCase();

        const eventDate = new Date(event.date + "T00:00:00");
        const isValidEventDate = !Number.isNaN(eventDate.getTime());

        let matchesDate = true;
        if (selectedDate === "upcoming") {
            matchesDate = isValidEventDate && eventDate >= today;
        } else if (selectedDate === "past") {
            matchesDate = isValidEventDate && eventDate < today;
        }

        return matchesSearch && matchesClub && matchesCategory && matchesDate;
    });

    renderEvents(filteredEvents);
}

function setupEventFilters() {
    const searchInput = document.getElementById("event-search");
    const clubFilter = document.getElementById("club-filter");
    const categoryFilter = document.getElementById("category-filter");
    const dateFilter = document.getElementById("date-filter");
    const clearButton = document.getElementById("clear-filters");
    const filterForm = document.getElementById("event-filters");

    if (searchInput) {
        searchInput.addEventListener("input", filterEvents);
    }

    if (clubFilter) {
        clubFilter.addEventListener("change", filterEvents);
    }

    if (categoryFilter) {
        categoryFilter.addEventListener("change", filterEvents);
    }

    if (dateFilter) {
        dateFilter.addEventListener("change", filterEvents);
    }

    if (clearButton) {
        clearButton.addEventListener("click", event => {
            event.preventDefault();
            if (searchInput) searchInput.value = "";
            if (clubFilter) clubFilter.value = "all";
            if (categoryFilter) categoryFilter.value = "all";
            if (dateFilter) dateFilter.value = "upcoming";

            filterEvents();
        });
    }

    if (filterForm) {
        filterForm.addEventListener("submit", event => {
            event.preventDefault();
            filterEvents();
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

    function setActiveHref(targetHref) {
        navLinks.forEach(link => {
            if (link.getAttribute("href") === targetHref) {
                link.classList.add("active");
            } else {
                link.classList.remove("active");
            }
        });
    }

    function updateActiveLink() {
        setActiveHref(window.location.hash || "#home");
    }

    if ("IntersectionObserver" in window) {
        const sectionObserver = new IntersectionObserver(entries => {
            const visible = entries
                .filter(entry => entry.isIntersecting)
                .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];

            if (visible && visible.target.id) {
                setActiveHref(`#${visible.target.id}`);
            }
        }, { rootMargin: "-25% 0px -55% 0px", threshold: [0.1, 0.35] });

        ["home", "clubs", "events", "about"].forEach(id => {
            const el = document.getElementById(id);
            if (el) sectionObserver.observe(el);
        });
    }

    window.addEventListener("hashchange", updateActiveLink);
    updateActiveLink();
}

/* ---------- INITIALISE CAMPUSCONNECT ---------- */

document.addEventListener("DOMContentLoaded", async () => {
    setupMobileNavigation();
    setupActiveNavigation();

    const dataLoaded = await fetchCampusData();

    if (!dataLoaded) return;

    renderClubs();
    populateCategoryFilter();
    setupEventFilters();

    const dateFilter = document.getElementById("date-filter");
    if (dateFilter) {
        dateFilter.value = "upcoming";
    }
    filterEvents();

    const eventStat = document.getElementById("event-stat");

    if (eventStat) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const upcomingCount = events.filter(ev => {
            const d = new Date(ev.date + "T00:00:00");
            const notCancelled = String(ev.status || "").trim().toLowerCase() !== "cancelled";
            return notCancelled && !Number.isNaN(d.getTime()) && d >= today;
        }).length;
        eventStat.textContent = String(upcomingCount).padStart(2, "0");
    }
});
