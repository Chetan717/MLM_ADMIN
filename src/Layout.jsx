import { useState, useEffect } from "react";
import Sidebar from "./components/Sidebar";
import Header from "./components/Header";
import { useLocation } from "react-router";
import { adminNavigationId } from "./Utils/adminPageState.js";

const PAGE_LABELS = {
  dashboard:     "Dashboard",
  analytics:     "Analytics",
  users:         "Users",
  orders:        "Orders",
  payments:      "Payments",
  plans:         "App Plans",
  projects:      "Projects",
  notifications: "Notifications",
  settings:      "Settings",
  taskmanagement: "Task Management",
  templates:     "Templates",
  companies:     "Companies",
  Graphics:      "App Graphics",
  marketing:     "Marketing",
  removebg:      "Remove Background API",
  userdashboard: "Subscription Dashboard",
  leads:         "User Leads",
  templatedata:  "Template Data",
  adminmanagement: "Admin Management",
  expense:       "Expense Manager",
  popups:        "App Popups",
  activity:      "Activity Log",
  security:      "Login Activity",
  delete_requests: "Delete Requests",
  logout:        "Logout",
};

export default function Layout({ children }) {
  const { pathname } = useLocation();
  const [collapsed,   setCollapsed]   = useState(false);
  const [mobileOpen,  setMobileOpen]  = useState(false);
  const [darkMode,    setDarkMode]    = useState(false);
  const active = adminNavigationId(pathname);

  // Toggle dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  // Auto-close mobile sidebar on resize → desktop
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 768) setMobileOpen(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50 dark:bg-[#080b10]">
      <Sidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
        active={active}
      />

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <Header
          collapsed={collapsed}
          setCollapsed={setCollapsed}
          setMobileOpen={setMobileOpen}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          activeLabel={PAGE_LABELS[active] ?? "Dashboard"}
        />
        <div className="flex-1 overflow-y-auto">
          {children}
        </div>
      </div>
    </div>
  );
}
