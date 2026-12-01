export function resolveStaffContext(uid, profile, claims) {
    const staffRoles = ["admin", "team_leader"];
    const role = claims?.role || "user";
    const deny = (code, message) => {
        const error = new Error(message);
        error.code = code;
        throw error;
    };
    // The online D1 authority has already verified the claims; Firestore profile fields may lag.
    if (!staffRoles.includes(role)) deny("staff/forbidden", "Staff access required");
    if (role === "team_leader") {
        if (typeof claims.teamId !== "string" || !claims.teamId.trim()) {
            deny("staff/team-required", "Team leader chưa được gán teamId. Vui lòng liên hệ quản trị viên.");
        }
    }
    return Object.freeze({ uid, role, teamId: typeof claims.teamId === "string" ? claims.teamId : null });
}

export function createDefaultProfile(user) {
    return {
        name: user.displayName || "Reader",
        email: user.email || "",
        avatar: user.photoURL || "/assets/images/helium_logo.webp",
        createdAt: serverTimestamp(),
        role: "user",
        likes: [],
        follows: [],
        history: []
    };
}
