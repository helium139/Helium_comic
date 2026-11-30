import { app } from './firebase.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.1.0/firebase-functions.js';
import { VIEW_FUNCTIONS_REGION } from './view-config.js';
import { MIGRATION_ROUTING } from './migration-routing.js';
import { migrationCallable } from './migration-callable-transport.mjs';
import { validateMigrationRouting } from './migration-routing-policy.mjs';

const functions = getFunctions(app, VIEW_FUNCTIONS_REGION);
export function viewCallable(name, options) {
    validateMigrationRouting(MIGRATION_ROUTING);
    const group=['startChapterViewSession','recordChapterView','getChapterViewAnalytics'].includes(name)?'views':
        ['setUserAccess','getCurrentAccess'].includes(name)?'authority':
            ['getMonthlyViewDashboard','getMonthlyViewReports','generateMonthlyViewReport','retryMonthlyViewReport'].includes(name)?'reports':null;
    if(group&&MIGRATION_ROUTING[group]==='cloudflare') {
        const call=migrationCallable({baseURL:MIGRATION_ROUTING.workerURL,name,timeout:options?.timeout,
            getIdToken:async()=>{const {getAuth}=await import('https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js');const auth=getAuth(app);await auth.authStateReady();const user=auth.currentUser;return {token:await user?.getIdToken()||null,isCurrent:()=>auth.currentUser===user};},
            getAppCheckToken:async()=>null});
        return call;
    }
    const call = httpsCallable(functions, name, options);
    return async data => (await call(data)).data;
}
