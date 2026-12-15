import { useEffect } from "react";
import "./PreviewGuard.css";


// Capture before React handlers. Covers portals as well as dynamically loaded
// thumbnails. A click on a separate button, URL input or label is unaffected.
function protectPreviews() {
  document.body.classList.add("admin-preview-guard");
  const types = ["contextmenu","dragstart","click","dblclick","auxclick"];

  const guard = e => {
    const target = e.target;
    if (!target?.closest || target.closest("aside img[alt=logo], [data-allow-media-actions]")) return;
    const media = target.closest("img,video,canvas,[data-design-preview]");
    if (!media) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  for (const type of types) window.addEventListener(type,guard,true);
  return () => {
    for (const type of types) window.removeEventListener(type,guard,true);
    document.body.classList.remove("admin-preview-guard");
  };
}

export default function PreviewGuard() {
  useEffect(protectPreviews, []);
  return null;
}
