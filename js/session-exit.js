async function leaveProject() {
    const params = new URLSearchParams(location.search);
    const mode = params.get("mode");
    const projects = new Map([
        ["da2", { origin: BREASTCARE_WEB, entry: "/login.html", start: "/launch.html" }],
        ["da3", { origin: DA3_WEB, entry: "/", start: "/auth/start" }],
    ]);
    const project = projects.get(params.get("app"));
    if (!project || (mode !== "logout" && mode !== "switch")) {
        location.replace("/");
        return;
    }
    const destination = project.origin + (mode === "switch" ? project.start : project.entry);
    document.getElementById("exit-return").href = destination;
    // An unsolicited URL cannot clear the portal session.
    if (document.referrer.startsWith(project.origin + "/")) await endPortalSession();
    location.replace(destination);
}

void leaveProject();
