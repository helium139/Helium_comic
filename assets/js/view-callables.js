import { auth } from './firebase-session.js';
import { MIGRATION_ROUTING } from './migration-routing.js';
import { migrationCallable } from './migration-callable-transport.mjs';

export function viewCallable(name, options) {
    const nativePath = {startChapterViewSession: 'start', recordChapterView: 'record'}[name];
    if (nativePath && globalThis.HELIUM_NATIVE_VIEW_STAGING === true &&
        location.hostname === 'helium-app-integration-staging.mylengoctra06.workers.dev') {
        return async data => {
            await auth.authStateReady();
            const user = auth.currentUser;
            const token = await user?.getIdToken();
            if (auth.currentUser !== user) throw new Error('Reader session changed');
            const response = await fetch('/api/views/' + nativePath, {
                method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
                headers: {'Content-Type': 'application/json', ...(token ? {Authorization: 'Bearer ' + token} : {})},
                body: JSON.stringify(data),
            });
            const result = await response.json();
            if (!response.ok) {
                const error = new Error('Native view request failed');
                error.code = 'functions/' + (result.error === 'disabled' ? 'unavailable' : result.error);
                throw error;
            }
            if (auth.currentUser !== user) throw new Error('Reader session changed');
            return result;
        };
    }
    return migrationCallable({
        baseURL: globalThis.HELIUM_VIEW_API_URL ||
            (['heliumtg.com', 'www.heliumtg.com'].includes(location.hostname)
                ? MIGRATION_ROUTING.workerURL : location.origin),
        name,
        timeout: options?.timeout,
        getIdToken: async () => {
            await auth.authStateReady();
            const user = auth.currentUser;
            return {
                token: await user?.getIdToken() || null,
                isCurrent: () => auth.currentUser === user,
            };
        },
        getAppCheckToken: async () => null,
    });
}
