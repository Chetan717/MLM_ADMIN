import { useState, useEffect } from "react";
import Sidebar from "./components/Sidebar";
import Header from "./components/Header";
import { useLocation } from "react-router";
import { adminNavigationId } from "./Utils/adminPageState.js";

const PAGE_LABELS = {
  dashboard:     "Dashboard",
  payments:      "Razorpay Payments",
  plans:         "App Plans",
  notifications: "App Notifications",
  whatsapp: "WhatsApp Automation",
  "video-editing": "Video Editing Service",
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
  security:      "Login Activity",
  delete_requests: "Delete Requests",
};

export default function Layout({ children }) {
  const { pathname } = useLocation();
  const [collapsed,   setCollapsed]   = useState(false);
  const [mobileOpen,  setMobileOpen]  = useState(false);
  
  const active = adminNavigationId(pathname);

  // Auto-close mobile sidebar on resize → desktop
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 768) setMobileOpen(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <div className="flex h-screen h-[100dvh] overflow-hidden bg-gray-50 dark:bg-[#080b10]">
      <Sidebar
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
        active={active}
      />

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <Header
          collapsed={collapsed}
          setCollapsed={setCollapsed}
          setMobileOpen={setMobileOpen}
          activeLabel={PAGE_LABELS[active] ?? "Dashboard"}
        />
        <div className="flex-1 overflow-y-auto">
          {children}
        </div>
      </div>
    </div>
  );
}
