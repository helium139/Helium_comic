import { initializeApp } from
"https://www.gstatic.com/firebasejs/12.1.0/firebase-app.js";

import "./firebase-config.js";

const app = initializeApp(globalThis.HELIUM_FIREBASE_CONFIG);

export { app };