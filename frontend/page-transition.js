/* ==========================================================================
   CampusConnect Page Transition
   Smooth editorial curtain + entrance reveal for event and club details
   ========================================================================== */

(function setupDetailsPageTransition() {
    const STORAGE_KEY = "cc_page_transition";
    const EXIT_DURATION_MS = 650;
    const ENTER_CLEANUP_MS = 520;
    const TARGET_TITLES = {
        event: "Opening Event Registration",
        club: "Opening Club Profile"
    };
    const reducedMotionQuery = window.matchMedia
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    let isNavigating = false;
    let overlayEl = null;

    function prefersReducedMotion() {
        return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
    }

    function ensureOverlay(titleText) {
        if (!overlayEl || !document.body.contains(overlayEl)) {
            const existing = document.getElementById("cc-page-transition");
            if (existing) {
                overlayEl = existing;
            } else {
                const el = document.createElement("div");
                el.id = "cc-page-transition";
                el.className = "page-transition-overlay";
                el.setAttribute("aria-hidden", "true");
                el.innerHTML = `
                    <div class="page-transition-card">
                        <div class="page-transition-emblem" aria-hidden="true">✳</div>
                        <p class="page-transition-kicker">BMSCE · CAMPUSCONNECT</p>
                        <h2 class="page-transition-title"></h2>
                        <div class="page-transition-bar">
                            <span class="page-transition-bar-fill"></span>
                        </div>
                    </div>
                `;
                document.body.appendChild(el);
                overlayEl = el;
            }
        }

        const heading = overlayEl.querySelector(".page-transition-title");
        if (heading) {
            heading.textContent = titleText || TARGET_TITLES.event;
        }
        return overlayEl;
    }

    function resetOverlayState() {
        isNavigating = false;
        document.body.classList.remove("is-page-exiting");
        if (overlayEl) {
            overlayEl.classList.remove("is-entering", "is-leaving", "is-visible");
        }
    }

    function playArrivalAnimation() {
        let transitionKind = "";
        try {
            transitionKind = sessionStorage.getItem(STORAGE_KEY) || "";
            sessionStorage.removeItem(STORAGE_KEY);
        } catch {
            transitionKind = "";
        }

        const detailsRoot = document.querySelector(".event-details-page, .club-details-page");
        if (detailsRoot && !prefersReducedMotion()) {
            detailsRoot.classList.add("event-page-enter");
        }

        if (!TARGET_TITLES[transitionKind] || prefersReducedMotion()) {
            return;
        }

        const overlay = ensureOverlay(TARGET_TITLES[transitionKind]);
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

    function getTransitionKind(anchor) {
        const href = anchor ? anchor.getAttribute("href") || "" : "";
        if (href.includes("club-details.html")) return "club";
        if (href.includes("event-details.html")) return "event";
        return "";
    }

    document.addEventListener("click", event => {
        const anchor = event.target instanceof Element
            ? event.target.closest('a[href*="event-details.html"], a[href*="club-details.html"]')
            : null;

        if (!shouldHandleClick(event, anchor) || isNavigating) {
            return;
        }

        const destination = anchor.href;
        const transitionKind = getTransitionKind(anchor);
        if (!destination || !transitionKind) return;

        if (prefersReducedMotion()) {
            return;
        }

        event.preventDefault();
        isNavigating = true;

        try {
            sessionStorage.setItem(STORAGE_KEY, transitionKind);
        } catch {
            // Ignore storage errors in restricted browsing contexts.
        }

        const overlay = ensureOverlay(TARGET_TITLES[transitionKind]);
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
