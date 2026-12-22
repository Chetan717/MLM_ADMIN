const shapes = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
  users:
    '<circle cx="9" cy="8" r="3.7"/><path d="M2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1M16 4.7a3.6 3.6 0 0 1 0 6.7M18.5 14.7a5 5 0 0 1 3.4 4.7V20"/>',
  add: '<circle cx="9" cy="7.8" r="3.9"/><path d="M2 20a7 6 0 0 1 14 0M19 7v6m-3-3h6"/>',
  activity: '<path d="M2 12h5l3-9 4 18 3-9h5"/>',
  live: '<circle cx="12" cy="12" r="1.8" fill="currentColor"/><path d="M8 7.8a5.8 5.8 0 0 0 0 8.4m8-8.4a5.8 5.8 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
  companies:
    '<rect x="5" y="3" width="10" height="18" rx="1"/><path d="M15 9h4a1 1 0 0 1 1 1v11M2 21h20M9 7h2M9 11h2M9 15h2M10 21v-2"/>',
  templates:
    '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M3 10h18M10 10v11"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.4"/><path d="m16 16 5 5"/>',
  payment:
    '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M2 10h20M6 15h4"/>',
  error:
    '<path d="M10.3 4.1a2 2 0 0 1 3.4 0l8.1 14a2 2 0 0 1-1.7 3H3.9a2 2 0 0 1-1.7-3Z"/><path d="M12 10v4M12 17.3h.01"/>',
  report:
    '<path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM13 2v6h6M8 17v-2M11.5 17v-5M15 17v-3"/>',
  panel:
    '<rect x="2.7" y="3.5" width="18.6" height="17" rx="2.4"/><path d="M9 4v16"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  export:
    '<path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4M12 3v12m-5-5 5 5 5-5"/>',
  bell: '<path d="M5.5 10a6.5 6.5 0 0 1 13 0c0 4 1.2 5 2 6a1.1 1.1 0 0 1-.9 1.8H4.4a1.1 1.1 0 0 1-.9-1.8c.8-1 2-2 2-6ZM10 21q2 2 4 0"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="M6 6l12 12M6 18 18 6"/>',
  menu: '<path d="M3 5h18M3 12h18M3 19h18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  up: '<path d="m2 17 7-7 4 4 8-9M15 5h6v6"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h1"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  globe:
    '<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.5" ry="9.5"/><path d="M3 12h18"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
  path: '<circle cx="6" cy="5" r="2.4"/><circle cx="18" cy="19" r="2.4"/><path d="M9 5h7a3.5 3.5 0 0 1 0 7H8a3.5 3.5 0 0 0 0 7h7"/>',
};
const logo =
  '<svg viewBox="0 0 46 42" width="39" height="37" aria-hidden="true"><defs><linearGradient id="metal" x1="0" y1="0" x2=".7" y2="1"><stop stop-color="#ffdf91"/><stop offset="1" stop-color="#f0aa31"/></linearGradient></defs><path fill="url(#metal)" d="M1 38V5l7-3 15 16L38 2l7 3v33l-8-4V15L23 30 9 15v19z"/><path fill="#fff0be" d="m13 25 10 10 10-10v8l-10 9-10-9z"/></svg><b>MLM<span>LIVE</span></b>';
shapes.tune =
  '<path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>';
shapes.target =
  '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>';
shapes.compare = '<path d="M4 19V8m5 11V4m6 15v-7m5 7V6"/>';

shapes.profileDone =
  '<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a6 6 0 0 1 6-6h2a6 6 0 0 1 3 .8m1 4 2.6 2.6L22 15"/>';
shapes.noFile =
  '<path d="M3 3l18 18M12 3v5m0 4v4m-4-4 4 4 2-2M3 16v4a1 1 0 0 0 1 1h13M21 16v1"/>';
export { shapes, logo };
