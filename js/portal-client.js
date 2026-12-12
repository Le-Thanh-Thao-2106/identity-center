const DA4_WEB = "http://127.0.0.1:8000";
const DA4_LOCAL_WEB = "http://127.0.0.1:8000";
const BREASTCARE_WEB = "https://breast-cancer-da2.onrender.com";
const BREASTCARE_API = "https://breast-cancer-da2-api.onrender.com";
const DA1_WEB = "https://iris-svm-final-1.onrender.com";
const DA1_LOCAL_WEB = "http://localhost:3000";
const DA3_WEB = "https://da3-beijing-forecast.onrender.com";
const DA3_LOCAL_WEB = "http://127.0.0.1:8100";
const PORTAL_SESSION_KEY = "identity_portal_token";
const PORTAL_PROFILE_KEY = "identity_verified_profile";
const PORTAL_REQUEST_TIMEOUT_MS = 65000;
const PORTAL_PROFILE_MAX_AGE_MS = 5 * 60 * 1000;
const HANDOFF_VALUE = /^[A-Za-z0-9_-]{43}$/;

function appHandoff() {
    const params = new URLSearchParams(location.search);
    const app = params.get("app");
    const state = params.get("state");
    const codeChallenge = params.get("code_challenge");
    if (!state || !codeChallenge || !HANDOFF_VALUE.test(state) || !HANDOFF_VALUE.test(codeChallenge)) return null;
    const prompt = params.get("prompt") === "login" ? "login" : undefined;

    const reauthAfter = params.get("reauth_after");
    const after = prompt && /^[0-9]{13}$/.test(reauthAfter ?? "") ? reauthAfter : undefined;
    if (app === "breastcare") return { app, state, codeChallenge, prompt, after };
    const origin = params.get("origin");
    if (app === "da1" && [DA1_WEB, DA1_LOCAL_WEB].includes(origin)) {
        return { app, state, codeChallenge, origin, prompt: params.get("prompt") === "login" ? "login" : undefined };
    }
    if (app === "da3" && [DA3_WEB, DA3_LOCAL_WEB].includes(origin)) return { app, state, codeChallenge, origin, prompt, after };
    if (app === "da4" && [DA4_WEB, DA4_LOCAL_WEB].includes(origin)) return { app, state, codeChallenge, origin, prompt, after };
    return null;
}

function handoffQuery(attempt) {
    if (!attempt) return "";
    return `?${new URLSearchParams({
        app: attempt.app,
        state: attempt.state,
        code_challenge: attempt.codeChallenge,
        ...(attempt.origin ? { origin: attempt.origin } : {}),
        ...(attempt.prompt ? { prompt: attempt.prompt } : {}),
        ...(attempt.after ? { reauth_after: attempt.after } : {}),
    })}`;
}

function portalToken() {
    return sessionStorage.getItem(PORTAL_SESSION_KEY);
}

const portalTabs = typeof BroadcastChannel === "function" ? new BroadcastChannel("identity-session") : null;
portalTabs?.addEventListener("message", ({ data }) => {
    const token = portalToken();
    if (data?.type === "request" && typeof data.id === "string" && token) {
        portalTabs.postMessage({ type: "response", id: data.id, token });
    }
});

function recoverPortalSession() {
    if (!portalTabs || portalToken()) return Promise.resolve();
    const id = crypto.randomUUID();
    return new Promise(resolve => {
        function finish() {
            portalTabs.removeEventListener("message", receive);
            clearTimeout(timeout);
            resolve();
        }
        function receive({ data }) {
            if (data?.type !== "response" || data.id !== id || !HANDOFF_VALUE.test(data.token ?? "")) return;
            if (!portalToken()) sessionStorage.setItem(PORTAL_SESSION_KEY, data.token);
            finish();
        }
        const timeout = setTimeout(finish, 400);
        portalTabs.addEventListener("message", receive);
        portalTabs.postMessage({ type: "request", id });
    });
}

function readPortalProfile() {
    try {
        const cached = JSON.parse(sessionStorage.getItem(PORTAL_PROFILE_KEY));
        const age = Date.now() - cached?.checkedAt;
        if (cached?.token === portalToken() && age >= 0 && age < PORTAL_PROFILE_MAX_AGE_MS) {
            return cached.profile;
        }
    } catch {
        // The portal can retrieve the profile from the API again.
    }
    return null;
}

function savePortalProfile(profile, token) {
    if (!profile || !token || token !== portalToken()) return;
    sessionStorage.setItem(
        PORTAL_PROFILE_KEY,
        JSON.stringify({
            token,
            profile,
            checkedAt: Date.now(),
        }),
    );
}

async function portalRequest(
    path,
    {
        body,
        token = portalToken(),
        signal = AbortSignal.timeout(PORTAL_REQUEST_TIMEOUT_MS),
        keepalive = false,
    } = {},
) {
    const headers = new Headers();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (body !== undefined) headers.set("Content-Type", "application/json");

    const response = await fetch(`${BREASTCARE_API}/account/${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        signal,
        keepalive,
    });
    if (response.status === 204) return null;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(data.detail || "Dịch vụ tài khoản tạm thời không khả dụng.");
        error.status = response.status;
        throw error;
    }
    return data;
}

async function endPortalSession() {
    const token = portalToken();
    sessionStorage.removeItem(PORTAL_SESSION_KEY);
    sessionStorage.removeItem(PORTAL_PROFILE_KEY);
    if (!token) return;

    try {
        await portalRequest("portal/logout", {
            body: {},
            token,
            signal: AbortSignal.timeout(5000),
            keepalive: true,
        });
    } catch {
        // The browser session is already cleared. A server token will expire automatically.
    }
}

window.addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload();
});
