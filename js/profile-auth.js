const profileAuth = document.getElementById("access-gate");
const profileForm = document.getElementById("auth-form");
const profileAuthTitle = document.getElementById("gate-title");
const profileAuthDescription = document.getElementById("gate-description");
const profileName = document.getElementById("auth-name");
const profileEmail = document.getElementById("auth-email");
const profilePassword = document.getElementById("auth-password");
const profileConfirmation = document.getElementById("auth-confirmation");
const profilePasswordToggle = document.getElementById("auth-password-toggle");
const profileConfirmationToggle = document.getElementById("auth-confirmation-toggle");
const profileSubmit = document.getElementById("auth-submit");
const profileSubmitLabel = document.getElementById("auth-submit-label");
const profileRecovery = document.getElementById("auth-recovery");
const profileAuthStatus = document.getElementById("auth-result");
const profileModes = [...profileAuth.querySelectorAll("[data-auth-mode]")];
const profileProjects = {
    da1: "Iris-SVM", da2: "BreastCare SVM", da3: "Dự báo PM2.5" };
let profileMode;
let profileOpener;
let profileProjectName;
let profileRequest;

function setProfilePasswordVisible(input, button, visible, label) {
    input.type = visible ? "text" : "password";
    button.setAttribute("aria-pressed", String(visible));
    button.setAttribute("aria-label", (visible ? "Ẩn " : "Hiện ") + label);
}

const profilePasswordFields = [
    [profilePassword, profilePasswordToggle, "mật khẩu"],
    [profileConfirmation, profileConfirmationToggle, "ô nhập lại mật khẩu"],
];
for (const [input, button, label] of profilePasswordFields) {
    button.addEventListener("click", () => {
        setProfilePasswordVisible(input, button, input.type === "password", label);
    });
}

function clearProfilePasswords() {
    for (const [input, button, label] of profilePasswordFields) {
        input.value = "";
        setProfilePasswordVisible(input, button, false, label);
    }
}

function showProfileAuthStatus(text = "", isError = false) {
    profileAuthStatus.textContent = text;
    profileAuthStatus.hidden = !text;
    profileAuthStatus.dataset.error = String(isError);
}

function setProfileAuthBusy(busy) {
    profileSubmit.disabled = busy;
    for (const button of profileModes) button.disabled = busy;
    profileForm.setAttribute("aria-busy", String(busy));
}

function setProfileAuthMode(mode) {
    profileMode = mode;
    const registering = mode === "register";
    const label = registering ? "Đăng ký" : "Đăng nhập";
    profileAuthTitle.textContent = profileSubmitLabel.textContent = label;
    if (profileProjectName) {
        profileAuthDescription.textContent = "Bạn đang mở " + profileProjectName + " bằng Identity Center.";
    } else {
        profileAuthDescription.textContent = registering
            ? "Tạo tài khoản chung cho các dự án của Thanh Thảo."
            : "Dùng tài khoản chung để truy cập các dự án của Thanh Thảo.";
    }
    for (const [field, input] of [
        [document.getElementById("auth-name-field"), profileName],
        [document.getElementById("auth-confirm-field"), profileConfirmation],
    ]) {
        field.hidden = input.disabled = !registering;
        input.required = registering;
    }
    profileRecovery.hidden = registering;
    profilePassword.minLength = registering ? 8 : 1;
    profilePassword.autocomplete = registering ? "new-password" : "current-password";
    profilePassword.placeholder = registering ? "Ít nhất 8 ký tự" : "Nhập mật khẩu";
    clearProfilePasswords();
    showProfileAuthStatus();
    for (const button of profileModes) {
        button.setAttribute("aria-pressed", String(button.dataset.authMode === mode));
    }
}

function openProfileAuth(mode, opener, projectName) {
    if (profileAuth.open) return;
    profileOpener = opener;
    profileProjectName = projectName;
    profileForm.reset();
    setProfileAuthMode(mode);
    profileAuth.showModal();
    (mode === "register" ? profileName : profileEmail).focus();
}

for (const trigger of document.querySelectorAll("[data-auth]")) {
    trigger.addEventListener("click", () => openProfileAuth(trigger.dataset.auth, trigger));
}
for (const link of document.querySelectorAll(".launch")) {
    link.addEventListener("click", (event) => {
        if (portalToken() || event.defaultPrevented) return;
        event.preventDefault();
        openProfileAuth("login", link, profileProjects[link.dataset.project]);
    });
}
for (const button of profileModes) {
    button.addEventListener("click", () => {
        if (button.dataset.authMode !== profileMode) setProfileAuthMode(button.dataset.authMode);
    });
}

profileAuth.addEventListener("close", () => {
    profileRequest?.abort();
    profileRequest = null;
    profileForm.reset();
    clearProfilePasswords();
    setProfileAuthBusy(false);
    if (!portalToken() && appHandoff()) clearLaunch();
    if (!document.getElementById("appConsent").open) {
        const focusTarget = profileOpener?.hidden
            ? document.getElementById("logoutButton")
            : profileOpener;
        focusTarget?.focus();
    }
});

profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (profileRequest || !profileAuth.open) return;

    const mode = profileMode;
    const body = { email: profileEmail.value.trim(), password: profilePassword.value };
    if (mode === "register") {
        body.full_name = profileName.value.trim();
        if (!body.full_name) {
            showProfileAuthStatus("Vui lòng nhập họ và tên.", true);
            profileName.focus();
            return;
        }
        if (profilePassword.value !== profileConfirmation.value) {
            showProfileAuthStatus("Hai ô mật khẩu chưa khớp.", true);
            profileConfirmation.focus();
            return;
        }
    }

    const request = new AbortController();
    profileRequest = request;
    setProfileAuthBusy(true);
    clearProfilePasswords();
    showProfileAuthStatus("Đang xử lý…");
    const timeout = AbortSignal.timeout(PORTAL_REQUEST_TIMEOUT_MS);
    const slow = setTimeout(() => {
        if (profileRequest === request) {
            showProfileAuthStatus("Máy chủ phản hồi chậm. Bạn có thể chờ hoặc đóng hộp thoại để hủy.");
        }
    }, 4000);

    let token;
    try {
        const data = await portalRequest(mode, {
            body,
            token: null,
            signal: AbortSignal.any([request.signal, timeout]),
        });
        if (profileRequest !== request || !profileAuth.open) return;
        if (mode === "register") {
            setProfileAuthMode("login");
            showProfileAuthStatus("Tạo tài khoản thành công. Bạn có thể đăng nhập.");
            profilePassword.focus();
            return;
        }
        token = data?.portal_token;
        if (!HANDOFF_VALUE.test(token)) throw new Error("Dịch vụ chưa cấp phiên Identity Center.");
        sessionStorage.setItem(PORTAL_SESSION_KEY, token);
        savePortalProfile(data.profile, token);
    } catch (error) {
        token = null;
        if (profileRequest === request) {
            showProfileAuthStatus(
                timeout.aborted
                    ? "Máy chủ chưa phản hồi. Vui lòng thử lại."
                    : error.message || "Không thể kết nối với dịch vụ tài khoản.",
                true,
            );
        }
    } finally {
        clearTimeout(slow);
        if (profileRequest === request) {
            profileRequest = null;
            setProfileAuthBusy(false);
        }
    }

    if (!token) return;
    const handoff = appHandoff();
    const destination = profileOpener?.matches(".launch") ? profileOpener : null;
    profileAuth.close();
    await showPortal();
    if (!handoff && destination && portalToken() === token) destination.click();
});
