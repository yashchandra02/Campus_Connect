(function (global) {
    const metaTag = typeof document !== "undefined"
        ? document.querySelector('meta[name="api-base-url"]')
        : null;
    const metaUrl = metaTag && metaTag.getAttribute("content")
        ? metaTag.getAttribute("content").trim()
        : "";

    let storedUrl = "";
    try {
        storedUrl = global.localStorage
            ? (global.localStorage.getItem("campusconnect_api_base_url") || "").trim()
            : "";
    } catch (_) {
        storedUrl = "";
    }

    const configuredUrl =
        (global.CAMPUSCONNECT_API_URL && String(global.CAMPUSCONNECT_API_URL).trim()) ||
        metaUrl ||
        storedUrl ||
        "http://localhost:5000/api";

    global.CAMPUSCONNECT_CONFIG = {
        API_BASE_URL: configuredUrl.replace(/\/+$/, "")
    };
})(window);
