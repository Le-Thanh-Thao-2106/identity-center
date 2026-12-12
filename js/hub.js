const hubMessage = document.getElementById("hubMessage");
const loginLink = document.getElementById("loginLink");
const registerLink = document.getElementById("registerLink");
const portalAccount = document.getElementById("portalAccount");
const logoutButton = document.getElementById("logoutButton");
const openBreastCare = document.getElementById("openBreastCare");
const consent = document.getElementById("appConsent");
const consentButtons = [...consent.querySelectorAll("button[data-decision]")];
const openDa1 = document.getElementById("openDa1");
openDa1.href = DA1_WEB + "/auth/launch";
const openDa3 = document.getElementById("openDa3");
openDa3.href = new URL("/auth/launch", openDa3.href).href;
const openDa4 = document.getElementById("openDa4");
openDa4.href = DA4_WEB + "/auth/launch";
let launchPending = false;
let refreshedHandoffState;

function handoffNeedsCredentials(attempt) {
    return attempt?.prompt === "login" && attempt.state !== refreshedHandoffState;
}

function showHubMessage(message, error = false) {
    hubMessage.textContent = message;
    hubMessage.hidden = !message;
    hubMessage.dataset.error = String(error);
}

function clearLaunch() {
    history.replaceState(null, "", "/");
}

function showGuest() {
    portalAccount.hidden = true;
    logoutButton.hidden = true;
    loginLink.hidden = registerLink.hidden = false;
}

function showPortalProfile(profile) {
    const name = profile.full_name || profile.email || "Người dùng";
    document.getElementById("accountName").textContent = name;
    document.getElementById("accountAvatar").textContent =
        Array.from(name)[0].toLocaleUpperCase("vi");
    portalAccount.hidden = false;
    logoutButton.hidden = false;
    loginLink.hidden = registerLink.hidden = true;
}

function showPortalError(error) {
    if (error.status === 401) {
        const attempt = appHandoff();
        void endPortalSession();
        showGuest();
        if (attempt) {
            refreshedHandoffState = undefined;
            if (consent.open) consent.close();
            openProfileAuth("login", loginLink, projectNameForHandoff(attempt));
        } else {
            showHubMessage("Phiên đã hết hạn. Bạn có thể đăng nhập lại để mở dự án.");
        }
        return;
    }

    const message =
        error.name === "TimeoutError"
            ? "Máy chủ chưa phản hồi. Vui lòng thử lại."
            : error.message || "Không thể kết nối với Identity Center.";
    if (consent.open) {
        const errorMessage = document.getElementById("consentError");
        errorMessage.textContent = message;
        errorMessage.hidden = false;
    } else {
        clearLaunch();
        showHubMessage(message, true);
    }
}

async function finishLaunch(attempt, decision) {
    const token = portalToken();
    if (!attempt || !token || launchPending || handoffNeedsCredentials(attempt)) return;
    launchPending = true;
    consentButtons.forEach((button) => (button.disabled = true));
    const isDa1 = attempt.app === "da1";
    const isDa3 = attempt.app === "da3";
    const isDa4 = attempt.app === "da4";
    const isBreastCare = attempt.app === "breastcare";
    const appName = isDa1 ? "Iris-SVM" : isDa3 ? "DA3" : isDa4 ? "MovieMatch" : "BreastCare";
    const launchLink = isDa1 ? openDa1 : isDa3 ? openDa3 : isDa4 ? openDa4 : openBreastCare;
    launchLink.setAttribute("aria-disabled", "true");
    document.getElementById("consentError").hidden = true;
    document.getElementById("consentTitle").textContent = `Cho phép ${appName} truy cập?`;
    document.getElementById("consentDescription").textContent = `${appName} cần mã tài khoản và tên hiển thị của bạn.`;
    document.getElementById("consentProfile").textContent = isBreastCare || isDa4 ? "Tên hiển thị và email" : "Tên hiển thị";
    if (!consent.open) showHubMessage(`Đang mở ${appName}…`);

    try {
        const data = await portalRequest(isBreastCare ? "portal/launch" : "portal/" + attempt.app + "/launch", {
            token,
            body: !isBreastCare
                ? { code_challenge: attempt.codeChallenge, decision }
                : { app: attempt.app, code_challenge: attempt.codeChallenge, decision },
        });
        if (token !== portalToken()) return;

        if (data.allowed === true && HANDOFF_VALUE.test(data.authorization_code)) {
            const profile = isBreastCare ? data.profile || readPortalProfile() : null;
            if (profile) {
                profile.permissions = { ...profile.permissions, breastcare: true };
                savePortalProfile(profile, token);
            }
            const result = new URLSearchParams({
                code: data.authorization_code,
                state: attempt.state,
            });
            const callback = isBreastCare ? BREASTCARE_WEB + "/launch.html" : attempt.origin + "/auth/callback";
            location.replace(`${callback}#${result}`);
            return;
        }
        if (data.allowed !== false) {
            throw new Error("Mã truy cập không hợp lệ. Vui lòng mở lại đồ án.");
        }

        const profile =
            data.profile ||
            readPortalProfile() ||
            (await portalRequest("portal/profile", { token }));
        if (token !== portalToken()) return;
        if (decision === "deny" && isBreastCare) {
            profile.permissions = { ...profile.permissions, breastcare: false };
        }
        savePortalProfile(profile, token);
        showPortalProfile(profile);

        if (decision === "deny") {
            clearLaunch();
            if (consent.open) consent.close();
            showHubMessage(`Bạn đã từ chối quyền truy cập của ${appName}.`);
            launchLink.focus();
        } else {
            showHubMessage("");
            if (!consent.open) consent.showModal();
        }
    } catch (error) {
        if (token === portalToken()) showPortalError(error);
    } finally {
        launchPending = false;
        consentButtons.forEach((button) => (button.disabled = false));
        launchLink.removeAttribute("aria-disabled");
    }
}

function projectNameForHandoff(attempt) {
    return profileProjects[attempt.app === "breastcare" ? "da2" : attempt.app];
}

async function showPortal() {
    const attempt = appHandoff();
    if (attempt?.app === "breastcare" || attempt?.app === "da3") await recoverPortalSession();
    const token = portalToken();
    if (token && attempt?.after && handoffNeedsCredentials(attempt)) {
        showHubMessage("Đang xác minh phiên Identity Center…");
        try {
            const profile = await portalRequest("portal/profile", { token });
            if (token !== portalToken()) return;
            if (!Number.isSafeInteger(profile.authenticated_at_ms)) {
                throw new Error("Chưa xác minh được thời điểm đăng nhập.");
            }
            if (profile.authenticated_at_ms > Number(attempt.after)) {
                refreshedHandoffState = attempt.state;
                savePortalProfile(profile, token);
            }
            showHubMessage("");
        } catch (error) {
            if (token !== portalToken()) return;
            if (error.status === 401) {
                showHubMessage("");
                showPortalError(error);
            } else {
                showHubMessage("Chưa xác minh được phiên. Hãy tải lại trang để thử lại.", true);
            }
            return;
        }
    }
    if (attempt && (!token || handoffNeedsCredentials(attempt))) {
        showGuest();
        openProfileAuth("login", loginLink, projectNameForHandoff(attempt));
        return;
    }
    if (!token) return;

    if (attempt) {
        const cached = readPortalProfile();
        if (cached) showPortalProfile(cached);
        await finishLaunch(attempt);
        return;
    }
    try {
        if (!readPortalProfile()) showHubMessage("Đang xác minh phiên…");
        const profile = readPortalProfile() || (await portalRequest("portal/profile", { token }));
        if (token !== portalToken()) return;
        if (!readPortalProfile()) savePortalProfile(profile, token);
        showPortalProfile(profile);
        showHubMessage("");
    } catch (error) {
        if (token === portalToken()) showPortalError(error);
    }
}

for (const link of [openDa1, openBreastCare, openDa3, openDa4]) {
    link.addEventListener("click", (event) => {
        if (launchPending) event.preventDefault();
    });
}
logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;
    showHubMessage("Đang đăng xuất…");
    await endPortalSession();
    showGuest();
    showHubMessage("Bạn đã đăng xuất.");
    logoutButton.disabled = false;
    loginLink.focus();
});
consentButtons.forEach((button) => {
    button.addEventListener("click", () => finishLaunch(appHandoff(), button.dataset.decision));
});
consent.addEventListener("cancel", (event) => {
    if (launchPending) {
        event.preventDefault();
    } else {
        clearLaunch();
    }
});

showPortal();
