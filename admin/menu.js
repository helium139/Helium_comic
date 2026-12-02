const menuBtn = document.getElementById("menuToggleBtn");

const sidebar = document.querySelector(".sidebar");
const overlay = document.getElementById("adminOverlay");

if(menuBtn){

    menuBtn.onclick = () => {

        sidebar.classList.add("open");
        overlay.classList.add("show");

    };

}

overlay.onclick = () => {

    sidebar.classList.remove("open");
    overlay.classList.remove("show");

};

document.querySelectorAll(".sidebar a").forEach(link => {

    link.onclick = () => {

        if(window.innerWidth <= 768){

            sidebar.classList.remove("open");
            overlay.classList.remove("show");

        }

    };

});
// Navigation visibility only; report callables and report-page guard enforce admin access.
const adminOnlyLinks = document.querySelectorAll('[data-admin-report-link], [data-admin-team-link], [data-admin-chat-link]');
if (adminOnlyLinks.length) {
    Promise.all([import('../assets/js/firebase-session.js'), import('../assets/js/community-config.mjs?v=20261202a')]).then(([{auth, onAuthStateChanged}, {COMMUNITY_ENABLED}]) => {
        onAuthStateChanged(auth, async user => {
            for (const link of adminOnlyLinks) link.hidden = true;
            if (!user) return;
            const result = await user.getIdTokenResult();
            if (auth.currentUser === user) for (const link of adminOnlyLinks) {
                link.hidden = result.claims.role !== 'admin' || (link.hasAttribute('data-admin-chat-link') && !COMMUNITY_ENABLED);
            }
        });
    }).catch(() => {});
}
