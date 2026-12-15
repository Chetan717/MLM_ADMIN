import { useEffect } from "react";
import { useLocation } from "react-router";
import { auth } from "../../Firebase";
import { startActivity, trackActivity, currentSection as area } from "../Utils/adminActivity.js";
import { pages } from "../../Cloudflare/src/activityCatalog.js";
import "./PreviewGuard.css";


// Capture before React handlers. Covers portals as well as dynamically loaded
// thumbnails. A click on a separate button, URL input or label is unaffected.
function protectPreviews() {
  document.body.classList.add("admin-preview-guard");
  const types = ["contextmenu","dragstart","click","dblclick","auxclick"];
  let lastAttempt = -Infinity;
  const guard = e => {
    const target = e.target;
    if (!target?.closest || target.closest("aside img[alt=logo], [data-allow-media-actions]")) return;
    const media = target.closest("img,video,canvas,[data-design-preview]");
    if (!media) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if ((e.type === "contextmenu" || e.type === "dragstart") && Date.now()-lastAttempt > 5000) {
      lastAttempt = Date.now();
      trackActivity("blocked", area(window.location.pathname));
    }
  };
  for (const type of types) window.addEventListener(type,guard,true);
  return () => {
    for (const type of types) window.removeEventListener(type,guard,true);
    document.body.classList.remove("admin-preview-guard");
  };
}

export default function ActivityTracker() {
  const {pathname} = useLocation();
  useEffect(() => startActivity(auth.currentUser), []);
  useEffect(protectPreviews, []);
  useEffect(() => {
    const section = area(pathname);
    if (!Object.hasOwn(pages,section) || section === "activity") return;
    const operation = pathname.split("/")[2];
    const event = operation === "edit" ? "edit" : operation === "add" ? "add" :
      operation === "copy-rank-promotion" ? "copy" : "view";
    const timer = setTimeout(() => trackActivity(event, section), 0);
    return () => clearTimeout(timer);
  }, [pathname]);
  return null;
}
