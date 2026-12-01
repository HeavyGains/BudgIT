// Shared by the server layout and the client prefs store, so it carries no
// "use client" directive.
export const THEME_KEY = "budgit.theme";
export const PRIVACY_KEY = "budgit.privacy";

/** Runs in <head> before React loads. Keep it tiny and dependency-free. */
export const PREFS_BOOT_SCRIPT = `(function(){try{var d=document.documentElement;var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")d.setAttribute("data-theme",t);d.setAttribute("data-privacy",localStorage.getItem("${PRIVACY_KEY}")==="on"?"on":"off");}catch(e){}})();`;
