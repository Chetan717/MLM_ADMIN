import { useEffect, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router";
import { useAdminAuth } from "../Auth/AdminAuthContext";
import { isMaster } from "../Utils/securityDevice";
import { ChevronRight, ArrowRightFromSquare } from "@gravity-ui/icons";
import "./Sidebar.css";

const sections = [
  { id: "dashboard", label: "Dashboard", link: "/", icon: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" },
  { id: "users", label: "User Management", icon: "M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM16 4a3.7 3.7 0 0 1 0 7M17 14q5 1 5 6", entries: [
    { id: "leads", label: "User Leads" },
    { id: "delete_requests", link: "/delete-requests", label: "Delete Requests", ownerOnly: true },
  ] },
  { id: "content", label: "Content Management", icon: "M3 8h18M9 8v12M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Z", entries: [
    { id: "companies", label: "Companies" },
    { id: "templates", label: "Templates", altIds: ["templates_operation","templates_quality","templates_delete"] },
    { id: "Graphics", link: "/graphics", label: "App Graphics" },
    { id: "templatedata", label: "Template Data" },
  ] },
  { id: "team", label: "Marketing & Team", icon: "M3 20h18M4 15l5-7 5 4 6-9", entries: [
    { id: "marketing", label: "Marketing" },
    { id: "taskmanagement", label: "Task Management" },
  ] },
  { id: "communication", label: "Communication", icon: "M5 11a7 7 0 0 1 14 0v2l2 4H3l2-4zM10 21h4M12 2v2", entries: [
    { id: "popups", label: "App Popups" },
    { id: "notifications", label: "App Notifications" },
    { id: "whatsapp", link: "/notifications/whatsapp", label: "WhatsApp Automation", permissionId:"notifications" },
  ] },
  { id: "billing", label: "Finance & Billing", icon: "M2 9h20M6 15h4M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2Z", entries: [
    { id: "userdashboard", label: "Subscription Dashboard" },
    { id: "plans", label: "App Plans", permissionId: "companies" },
    { id: "payments", label: "Razorpay Payments", permissionId: "userdashboard" },
    { id: "expense", label: "Expense Manager", ownerOnly: true },
  ] },
  { id: "services", label: "Services & API", icon: "M8 6 2 12l6 6m8-12 6 6-6 6M14 3l-4 18", entries: [
    { id: "removebg", label: "Remove Background API" },
    { id: "video-editing", label: "Video Editing Service", ownerOnly: true },
  ] },
  { id: "administration", label: "Administration", icon: "M12 2 3 6v5q0 7 9 11 9-4 9-11V6Z", entries: [
    { id: "security", label: "Login Activity", ownerOnly: true },
    { id: "adminmanagement", label: "Admin Management", ownerOnly: true },
  ] },
];

function permitted(item, session) {
  if (isMaster(session)) return true;
  if (item.ownerOnly) return false;
  const tabs = session?.assigntab || [];
  return session?.role === "Master Admin" || tabs.includes(item.permissionId || item.id)
    || item.altIds?.some(id => tabs.includes(id));
}

export default function Sidebar({collapsed, setCollapsed, mobileOpen, setMobileOpen, active}) {
  const { session, logout } = useAdminAuth();
  const navigate = useNavigate();
  const {pathname} = useLocation();
  const nav = useRef(null);
  const groups = sections.map(group => group.entries ?
    {...group, entries: group.entries.filter(item => permitted(item, session))} : group)
    .filter(group => group.entries ? group.entries.length : permitted(group, session));
  const current = groups.find(g => g.entries?.some(row => row.id === active))?.id || "";
  const storageKey = "mlmlive.menu." + (session?.uid || session?.id);
  const [open, setOpen] = useState(() => {
    try { return sessionStorage.getItem(storageKey + ".path") === pathname
      ? sessionStorage.getItem(storageKey) ?? current : current; } catch { return current; }
  });
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current !== pathname) {
      previous.current = pathname;
      setOpen(current);
      setMobileOpen(false);
    }
  }, [pathname, current, setMobileOpen]);
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, open);
      sessionStorage.setItem(storageKey + ".path", pathname);
    } catch { /* Storage can be disabled. */ }
  }, [open, pathname, storageKey]);
  const compact = collapsed && !mobileOpen;
  useEffect(() => {
    if (!compact && open) nav.current?.querySelector('[aria-expanded="true"] + div')?.scrollIntoView({block:"nearest"});
  }, [open, compact, mobileOpen]);
  useEffect(() => {
    if (!mobileOpen) return;
    const close = e => { if (e.key === "Escape") setMobileOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [mobileOpen, setMobileOpen]);
  const go = async (link) => {
    if (!window.dispatchEvent(new CustomEvent("admin:route-request", {detail:{destination:link}, cancelable:true}))) return;
    if (link === "/login") await logout();
    setMobileOpen(false);
    navigate(link);
  };
  return <>
    {mobileOpen && <button className="fixed inset-0 z-40 bg-black/40 md:hidden" aria-label="Close menu" onClick={()=>setMobileOpen(false)} />}
    <aside className={'mlm-nav' + (compact ? ' mini' : '') + (mobileOpen ? ' shown' : '')}>
      <div className="mlm-brand"><b>M</b><div>MLMLIVE<small>Admin Console</small></div></div>
      <nav ref={nav} aria-label="Main menu">
        <p>MAIN MENU</p>
        {groups.map(g => {
          const expanded = !compact && open === g.id;
          return <div key={g.id}>
            <button type="button" className={'mlm-group' + (expanded || (!open || compact) && g.id === current ? ' lit' : '')}
              aria-label={g.label} title={compact ? g.label : undefined}
              aria-expanded={g.entries ? expanded : undefined} aria-current={g.link && active === g.id ? 'page' : undefined}
              onClick={() => {
                if (g.link) return go(g.link);
                if (compact) setCollapsed(false);
                setOpen(expanded ? '' : g.id);
              }}>
              <svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={g.icon} /></svg>
              <span>{g.label}</span>
              {g.entries && !compact && <ChevronRight className={expanded ? 'rotate-90' : ''} width={14} />}
            </button>
            {g.entries && expanded && <div className="mlm-sub">
              {g.entries.map(item => <button key={item.id} type="button" aria-current={item.id === active ? 'page' : undefined}
                onClick={() => go(item.link || '/' + item.id)}>{item.label}</button>)}
            </div>}
          </div>;
        })}
      </nav>
      <div className="mlm-account">
        <button type="button" aria-label="Logout" title="Logout" onClick={() => go("/login")}><ArrowRightFromSquare /><span>Logout</span></button>
        <div><b>{session?.name?.[0]?.toUpperCase() || "A"}</b><div>{session?.name || "Admin"}<small>{session?.role}</small></div></div>
      </div>
    </aside>
  </>;
}
