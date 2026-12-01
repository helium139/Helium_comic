import { auth } from "./firebase-session.js";

import { appDataOrigin } from "./migration-routing.js";

export async function readerRequest(uid, path, method = "GET", data) {
    const user = auth.currentUser;
    if (!user || user.uid !== uid) throw new Error("Reader session changed");
    const configured = globalThis.HELIUM_APP_DATA_URL;
    const url = new URL(path, appDataOrigin(location, configured));
    if (url.protocol !== "https:" && url.origin !== location.origin) {
        throw new Error("Reader API requires HTTPS");
    }
    const token = await user.getIdToken();
    if (auth.currentUser?.uid !== uid) throw new Error("Reader session changed");
    const result = await fetch(url, {
        method, redirect: "error", cache: "no-store", credentials: "same-origin",
        headers: { Authorization: "Bearer " + token, ...(data === undefined ? {} : {"Content-Type": "application/json"}) },
        body: data === undefined ? undefined : JSON.stringify(data)
    });
    if (auth.currentUser?.uid !== uid) throw new Error("Reader session changed");
    if (!result.ok) throw new Error("Reader API HTTP " + result.status);
    return result.json();
}
