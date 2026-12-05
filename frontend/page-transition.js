/* ==========================================================================
   CampusConnect Page Transition
   Smooth editorial curtain + entrance reveal when opening event registration
   ========================================================================== */

(function setupEventPageTransition() {
    const STORAGE_KEY = "cc_event_transition";
    const EXIT_DURATION_MS = 650;
    const ENTER_CLEANUP_MS = 520;
    const reducedMotionQuery = window.matchMedia
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    let isNavigating = false;
    let overlayEl = null;

    function prefersReducedMotion() {
        return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
    }

    function ensureOverlay() {
        if (overlayEl && document.body.contains(overlayEl)) {
            return overlayEl;
        }

        const existing = document.getElementById("cc-page-transition");
        if (existing) {
            overlayEl = existing;
            return overlayEl;
        }

        const el = document.createElement("div");
        el.id = "cc-page-transition";
        el.className = "page-transition-overlay";
        el.setAttribute("aria-hidden", "true");
        el.innerHTML = `
            <div class="page-transition-card">
                <div class="page-transition-emblem" aria-hidden="true">✳</div>
                <p class="page-transition-kicker">BMSCE · CAMPUSCONNECT</p>
                <h2 class="page-transition-title">Opening Event Registration</h2>
                <div class="page-transition-bar">
                    <span class="page-transition-bar-fill"></span>
                </div>
            </div>
        `;
        document.body.appendChild(el);
        overlayEl = el;
        return el;
    }

    function resetOverlayState() {
        isNavigating = false;
        document.body.classList.remove("is-page-exiting");
        if (overlayEl) {
            overlayEl.classList.remove("is-entering", "is-leaving", "is-visible");
        }
    }

    function playArrivalAnimation() {
        let cameFromEventLink = false;
        try {
            cameFromEventLink = sessionStorage.getItem(STORAGE_KEY) === "1";
            sessionStorage.removeItem(STORAGE_KEY);
        } catch {
            cameFromEventLink = false;
        }

        const detailsRoot = document.querySelector(".event-details-page");
        if (detailsRoot && !prefersReducedMotion()) {
            detailsRoot.classList.add("event-page-enter");
        }

        if (!cameFromEventLink || prefersReducedMotion()) {
            return;
        }

        const overlay = ensureOverlay();
        overlay.classList.add("is-visible");

        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                overlay.classList.add("is-leaving");
            });
        });

        window.setTimeout(() => {
            resetOverlayState();
        }, ENTER_CLEANUP_MS);
    }

    function shouldHandleClick(event, anchor) {
        if (!anchor || event.defaultPrevented) return false;
        if (event.button !== 0) return false;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;

        const target = anchor.getAttribute("target");
        if (target && target.toLowerCase() === "_blank") return false;

        return true;
    }

    document.addEventListener("click", event => {
        const anchor = event.target instanceof Element
            ? event.target.closest('a[href*="event-details.html"]')
            : null;

        if (!shouldHandleClick(event, anchor) || isNavigating) {
            return;
        }

        const destination = anchor.href;
        if (!destination) return;

        if (prefersReducedMotion()) {
            return;
        }

        event.preventDefault();
        isNavigating = true;

        try {
            sessionStorage.setItem(STORAGE_KEY, "1");
        } catch {
            // Ignore storage errors in restricted browsing contexts.
        }

        const overlay = ensureOverlay();
        overlay.classList.remove("is-leaving");
        document.body.classList.add("is-page-exiting");

        window.requestAnimationFrame(() => {
            overlay.classList.add("is-entering");
        });

        window.setTimeout(() => {
            window.location.assign(destination);
        }, EXIT_DURATION_MS);
    });

    window.addEventListener("pageshow", event => {
        if (event.persisted) {
            resetOverlayState();
        }
    });

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", playArrivalAnimation);
    } else {
        playArrivalAnimation();
    }
})();
