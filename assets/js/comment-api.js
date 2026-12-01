import { auth } from './firebase-session.js';

import { appDataOrigin } from './migration-routing.js';

function commentError(status) {
    const error = new Error('Comments request failed');
    error.code = 'functions/' + status;
    return error;
}

function commentRequest(action, requiresUser = true) {
    return async data => {
        const user = auth.currentUser;
        if (requiresUser && !user) throw commentError('unauthenticated');

        const url = new URL('/api/comments/' + action, appDataOrigin(location, globalThis.HELIUM_APP_DATA_URL));
        if (url.protocol !== 'https:' && url.origin !== location.origin) {
            throw commentError('unavailable');
        }

        const headers = { 'Content-Type': 'application/json' };
        if (user) headers.Authorization = 'Bearer ' + await user.getIdToken();
        if (auth.currentUser !== user) throw commentError('unauthenticated');

        const response = await fetch(url, {
            method: 'POST', headers, body: JSON.stringify({ data }), redirect: 'error',
            cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(70000),
        });
        if (auth.currentUser !== user) throw commentError('unauthenticated');
        if (response.status === 401) throw commentError('unauthenticated');
        if (response.status === 403) throw commentError('permission-denied');
        if (!response.ok) throw commentError('unavailable');
        const body = await response.json();
        if (!body || !Object.hasOwn(body, 'result')) throw commentError('unavailable');
        return body.result;
    };
}

export const listComments = commentRequest('listComments', false);
export const createComment = commentRequest('createComment');
export const editComment = commentRequest('editComment');
export const deleteComment = commentRequest('deleteComment');
export const moderateComment = commentRequest('moderateComment');
