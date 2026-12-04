import { auth, getUserSnapshot } from "./firebase-session.js";

import {
GoogleAuthProvider,
    signInWithPopup
}
from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";






const provider = new GoogleAuthProvider();


const loginBtn =
    document.getElementById(
        "google-login"
    );


let signingIn = false;

loginBtn.addEventListener(
    "click",
    async () => {

        if (signingIn) return;
        signingIn = true;
        loginBtn.disabled = true;

        try {

            const result =
                await signInWithPopup(
                    auth,
                    provider
                );


            const user =
                result.user;


            await getUserSnapshot(user.uid);

            alert(
                "Đăng nhập thành công!"
            );

            const next = new URLSearchParams(location.search).get('next');
            const commentParams = next?.startsWith('/comments/?')
                ? new URLSearchParams(next.slice('/comments/?'.length))
                : null;
            const commentId = commentParams?.get('id');
            const reply = commentParams?.get('reply');
            const comments = commentId
                ? '/comments/?' + new URLSearchParams({ id: commentId, ...(reply ? { reply } : {}) })
                : null;
            window.location.href = comments || (next === '/chat/' ? next : '/');


        } catch(error) {

            console.error(
                "Lỗi đăng nhập:",
                error
            );

            alert(
                "Đăng nhập thất bại!"
            );

        }

        finally {
            signingIn = false;
            loginBtn.disabled = false;
        }
    }
);
