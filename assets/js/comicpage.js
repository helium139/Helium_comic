import { getTeamDisplayName } from "./teams.js";
import { auth, onAuthStateChanged, getUserSnapshot } from "./firebase-session.js";
import { chapterUrl, getRouteParams } from "./routes.js";
import { readerRequest } from "./reader-api.js";
import { getMangaStats } from "./popularity.js";


import { getReadingProgress, isChapterRead, showProgressError } from "./reading-progress.js";

let chapterManga = null;
let progressVersion = 0;
async function refreshReadChapters() {
    const version = ++progressVersion;
    const user = currentUser;
    const container = document.getElementById("chapters-list");
    container.querySelectorAll(".chapter-read").forEach(item => item.classList.remove("chapter-read"));
    container.querySelector(".reading-progress-status")?.remove();
    if (!user || !chapterManga) return;
    try {
        const progress = await getReadingProgress(user.uid, mangaId);
        if (version !== progressVersion || user !== currentUser) return;
        container.querySelectorAll(".chapter-item").forEach(item => {
            const chapterId = decodeURIComponent(item.dataset.chapterId);
            item.classList.toggle("chapter-read", isChapterRead(chapterManga, chapterId, progress));
        });
    } catch (error) {
        if (version === progressVersion && user === currentUser) {
            showProgressError(container, "Không thể tải tiến độ đọc. Vui lòng tải lại trang.");
        }
    }
}
window.addEventListener("pageshow", event => {
    if (event.persisted) refreshReadChapters();
});

let currentUser = null;

let likeBusy = false;
let followBusy = false;

let liked = false;
let followed = false;


onAuthStateChanged(
    auth,
    async (user) => {

        currentUser = user;
        refreshReadChapters();

        if(user){

            const profile = await getUserSnapshot(user.uid);
            if (currentUser !== user) return;
            await setupLikeButton(profile);
            await setupFollowButton(profile);

        } else {
            setupLikeButton();
            setupFollowButton();
        }

    }
);


const params =
    getRouteParams();

const mangaId =
    params.get("id");

const commentsLink = document.getElementById("open-comments");
if (commentsLink && mangaId) {
    commentsLink.href = "/comments/?" + new URLSearchParams({ id: mangaId });
    commentsLink.hidden = false;
}

async function loadStats() {

    const stats = await getMangaStats(mangaId);
    if (!stats) return;

    document.getElementById(
        "view-count"
    ).textContent =
        `👁️ ${stats.views || 0}`;

    document.getElementById(
        "like-count"
    ).textContent =
        `❤️ ${stats.likes || 0}`;

    document.getElementById(
        "follow-count"
    ).textContent =
        `💖 ${stats.follows || 0}`;

}

async function setupLikeButton(snap){

    const likeBtn = document.getElementById("likeBtn");

    if(!likeBtn) return;

    if(!currentUser){

        likeBtn.onclick = () => {

            alert("Vui lòng đăng nhập");

        };

        return;
    }


    const userData = snap.data() || {};

    liked = userData.likes?.includes(mangaId);

    updateLikeButton();

    likeBtn.onclick = toggleLike;

}

function updateLikeButton(){

    const likeBtn =
        document.getElementById("likeBtn");

    likeBtn.textContent =
        liked
        ? "🤍 Bỏ thích"
        : "💜 Thích";

}

async function toggleLike(){
    if (likeBusy || !currentUser) return;
    const user = currentUser;
    const button = document.getElementById("likeBtn");
    likeBusy = button.disabled = true;
    try {
        const next = !liked;
        await readerRequest(user.uid, "/api/me/preferences/like/" + encodeURIComponent(mangaId), next ? "PUT" : "DELETE");
        if (currentUser !== user) return;
        liked = next;
        updateLikeButton();
        await loadStats();
    } finally {
        likeBusy = button.disabled = false;
    }
}

async function setupFollowButton(snap){

    const btn =
        document.getElementById("followBtn");

    if(!btn) return;

    if(!currentUser){

        btn.onclick = ()=>{

            alert("Vui lòng đăng nhập");

        };

        return;

    }


    followed =
        (snap.data() || {}).follows?.includes(mangaId);

    updateFollowButton();

    btn.onclick = toggleFollow;

}

function updateFollowButton(){

    const btn =
        document.getElementById("followBtn");

    btn.textContent =
        followed
        ? "💔 Bỏ theo dõi"
        : "💖 Theo dõi";

}

async function toggleFollow(){
    if (followBusy || !currentUser) return;
    const user = currentUser;
    const button = document.getElementById("followBtn");
    followBusy = button.disabled = true;
    try {
        const next = !followed;
        await readerRequest(user.uid, "/api/me/preferences/follow/" + encodeURIComponent(mangaId), next ? "PUT" : "DELETE");
        if (currentUser !== user) return;
        followed = next;
        updateFollowButton();
        await loadStats();
    } finally {
        followBusy = button.disabled = false;
    }
}

    fetch("/assets/data/data.json", {cache:"no-store"})
.then(res => res.json())
.then(data => {

    loadStats();

    const manga =
        data[mangaId];

    document.getElementById("page-title"
    ).innerText =
        `${manga.title} | Helium Team - Kho Truyện BL Nhà Helium`;

    function setMeta(name, content){

    let meta = document.querySelector(
        `meta[name="${name}"]`
    );

    if(!meta){

        meta = document.createElement("meta");

        meta.setAttribute("name", name);

        document.head.appendChild(meta);

    }

    meta.content = content;

}

setMeta(

"description",

`Đọc ${manga.title} bản dịch tiếng Việt tại HeliumTG. ${manga.description}`

);

setMeta(

"title",

`${manga.title} | Đọc Manhwa BL Tiếng Việt - HeliumTG`

);

function setProperty(property,content){

    let meta=document.querySelector(

        `meta[property="${property}"]`

    );

    if(!meta){

        meta=document.createElement("meta");

        meta.setAttribute(

            "property",

            property

        );

        document.head.appendChild(meta);

    }

    meta.content=content;

}

setProperty(

"og:title",

manga.title

);

setProperty(

"og:description",

manga.description

);

setProperty(

"og:image",

location.origin + "/" + manga.cover

);

setProperty(

"og:type",

"book"

);

setProperty(

"og:url",

location.href

);

const schema = {

"@context":"https://schema.org",

"@type":"Book",

"name":manga.title,

"author":{

    "@type":"Person",

    "name":manga.author

},

"description":manga.description,

"image":location.origin+"/"+manga.cover,

"url":location.href,

"inLanguage":"vi",

"genre":manga.tags,

"publisher":{

    "@type":"Organization",

    "name":"HeliumTG"

}

};

const script=document.createElement("script");

script.type="application/ld+json";

script.text=JSON.stringify(schema);

document.head.appendChild(script);

document.querySelector(

'link[rel="canonical"]'

).href = location.href;

    const chapters = Array.isArray(manga.chapters) ? manga.chapters : [];
    const firstChapter = chapters[0];
    const readFirst = document.getElementById("read-first-btn");
    if (firstChapter) {
        readFirst.hidden = false;
        readFirst.disabled = false;
        readFirst.onclick = () => { location.href = chapterUrl(mangaId, firstChapter.id); };
    } else {
        readFirst.hidden = true;
        readFirst.disabled = true;
        readFirst.removeAttribute("href");
        readFirst.onclick = null;
    }

    document.getElementById(
        "comic-title"
    ).textContent =
        manga.title;

    document.getElementById("comic-original-title").textContent =
        manga.original_title;

    document.getElementById(
        "comic-cover"
    ).src =
        manga.cover;

    document.getElementById(
        "comic-author"
    ).textContent =
        manga.author;

    const teamLabel = document.getElementById("comic-team");
    if (Object.hasOwn(manga, "teamId")) {
        teamLabel.textContent = "…";
        getTeamDisplayName(manga.teamId).then(name => {
            teamLabel.textContent = name;
        }).catch(error => {
            teamLabel.textContent = "Không thể tải thông tin nhóm";
            console.error("Team ownership lookup failed", error);
        });
    } else {
        teamLabel.textContent = manga.team;
    }

    document.getElementById(
        "comic-status"
    ).textContent =
        manga.status;

    document.getElementById(
        "comic-description"
    ).textContent =
        manga.description;

    
const tagsContainer =
    document.getElementById(
        "comic-tags"
    );

    (Array.isArray(manga.tags) ? manga.tags : []).forEach(tag => {

    tagsContainer.innerHTML += `
        <span class="tag">
            ${tag}
        </span>
    `;

});

const chapterContainer =
    document.getElementById(
        "chapters-list"
    );

    if (!chapters.length) {
        chapterContainer.innerHTML = '<p class="chapter-empty">Chưa có chương nào. Vui lòng quay lại sau để đọc chương mới nhất.</p>';
    } else chapters.slice().reverse().forEach(chap => {
        if (!chap || chap.id === undefined || chap.id === null) return;
        const validDate = typeof chap.createAt === "string" && Number.isFinite(Date.parse(chap.createAt))
            ? chap.createAt.split("T")[0] : "Chưa cập nhật";

    chapterContainer.innerHTML += `
        <div class="chapter-item" data-chapter-id="${encodeURIComponent(chap.id)}">

            <a href="
                ${chapterUrl(mangaId, chap.id)}">
                ${chap.title || "Chương " + chap.id}
            </a>

            <span class="chapter-date">
                ${validDate}
            </span>

        </div>
    `;


});

chapterManga = manga;
refreshReadChapters();

});


const menuToggleBtn = document.getElementById("menuToggleBtn");
const menuCloseBtn = document.getElementById("menuCloseBtn");
const sideMenu = document.getElementById("sideMenu");
const menuOverlay = document.getElementById("menuOverlay");

const themeLightBtn = document.getElementById("themeLightBtn");
const themeDarkBtn = document.getElementById("themeDarkBtn");

// ================= SYNC ĐÓNG / MỞ MENU =================
menuToggleBtn.addEventListener("click", () => {
  sideMenu.classList.add("open");
  menuOverlay.classList.add("show");
});

function closeMenu() {
  sideMenu.classList.remove("open");
  menuOverlay.classList.remove("show");
}

menuCloseBtn.addEventListener("click", closeMenu);
menuOverlay.addEventListener("click", closeMenu);


// ================= XỬ LÝ ĐỔI THEME VÀ LƯU LOCALSTORAGE =================

// 1. Hàm áp dụng theme lên thẻ <html> hoặc <body>
function setTheme(themeName) {
  if (themeName === "dark") {
    document.documentElement.setAttribute("data-theme", "dark");
    themeDarkBtn.classList.add("active");
    themeLightBtn.classList.remove("active");
  } else {
    document.documentElement.removeAttribute("data-theme");
    themeLightBtn.classList.add("active");
    themeDarkBtn.classList.remove("active");
  }
  // Lưu lại lựa chọn vào máy người dùng
  localStorage.setItem("userWebTheme", themeName);
}

// 2. Khi vừa tải trang: Kiểm tra xem trước đó người dùng chọn gì chưa
const savedTheme = localStorage.getItem("userWebTheme") || "light";
setTheme(savedTheme);

// 3. Lắng nghe sự kiện click nút đổi theme
themeLightBtn.addEventListener("click", () => setTheme("light"));
themeDarkBtn.addEventListener("click", () => setTheme("dark"));
