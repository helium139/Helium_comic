import { clearStaffNavigation, updateStaffNavigation } from "./staff-navigation.js";
import { escapeHTML, imageURL } from "./manga-card.js";
import "./retire-chapter-push.js";
import { auth, onAuthStateChanged, getUserSnapshot } from "./firebase-session.js";

import {
    signOut
}
from
"https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";





let authVersion = 0;

const userBox =
    document.getElementById(
        "user-box"
    );


onAuthStateChanged(
    auth,
    async (user) => {
        const version = ++authVersion;
        clearStaffNavigation();

        if(user){

            let userData;
            try {
                userData = (await getUserSnapshot(user.uid)).data();
            } catch {
                userData = {name: user.displayName, avatar: user.photoURL};
            }
            if (version !== authVersion || auth.currentUser !== user) return;
            userBox.innerHTML = `
            
            <div class="user-profile">
            <a href="/user/" class="user-link">

                <img 
                    src="${escapeHTML(imageURL(userData.avatar || user.photoURL) || "/assets/images/helium_logo.webp")}"
                    class="user-avatar"
                    alt="avatar"
                >

                <span>
                    ${escapeHTML(userData.name || user.displayName)}
                </span>
                </a>
                <button id="logout-btn">
                    Đăng xuất
                </button>
            
            </div>
            
            `;



            document
            .getElementById("logout-btn")
            .addEventListener(
                "click",
                async () => {

                    await signOut(auth);

                    location.reload();

                }
            );

            await updateStaffNavigation(user, userData);

        }
        else{

            userBox.innerHTML = `
            
            <a href="/login/">

                <i class="bx bx-user"></i>

                Đăng nhập

            </a>
            
            `;

        }

    }
);
