import PreviewGuard from "./components/ActivityTracker.jsx";
import {isMaster} from "./Utils/securityDevice";
import Home from "./Pages/Home";
import { SecureLogin as Login } from "./Auth/SecureLogin";
import ProtectedRoute from "./Auth/ProtectedR";
import { Routes, Route, Navigate } from "react-router";
import Layout from "./Layout";
import CompaniesHome from "./Pages/companies/CompaniesHome";
import AddCompanies from "./Pages/companies/Forms/AddCompanies";
import EditCompanies from "./Pages/companies/Forms/EditCompanies";
import AddTemplate from "./Pages/Templates/Forms/AddTemplate";
import EditTemplate from "./Pages/Templates/Forms/EditTemplate";
import CopyRankPromotion from "./Pages/Templates/Forms/CopyRankPromotion";
import TemplateHome from "./Pages/Templates/TemplateHome";
import GraphiHome from "./Pages/Graphics/GraphiHome";
import AddGraphics from "./Pages/Graphics/Form/AddGraphics";
import EditGraphics from "./Pages/Graphics/Form/EditGraphics";
import MainTeam from "./Pages/Mteam/MainTeam";
import Removebg from "./Pages/Removebg/Removebg";
import UserDashboard from "./Pages/UserDashboard/UserDashboard";
import AdminManagement from "./Pages/AdminManagement/AdminManagement";
import Leads from "./Pages/Leads/Leads";
import TemplateData from "./Pages/Templates/TemplateData";
import SecuritySessions from "./Pages/SecuritySessions";
import TaskManagement from "./Pages/TaskManagement/TaskManagement";
import Notifications from "./Pages/Notifications/Notifications";
import DeleteRequests from "./Pages/DeleteRequests";
import { lazy, Suspense } from "react";

const WhatsAppAutomation = lazy(() => import("./Pages/Notifications/WhatsAppAutomation"));
const ExpenseManager = lazy(() => import("./Pages/ExpenseManager/ExpenseManager"));
const PopupManagement = lazy(() => import("./Pages/Popups/PopupManagement"));
const Payments = lazy(() => import("./Pages/Payments/Payments"));
const VideoTeam = lazy(() => import("./Pages/Video/VideoTeam"));
const AppPlans = lazy(() => import("./Pages/Plans/AppPlans"));

import { useAdminAuth } from "./Auth/AdminAuthContext";
import { adminWorkspaceKey } from "./Utils/adminPageState.js";
import { RetainedAdminRoutes } from "./components/RetainedAdminViews.jsx";

function WhatsAppPage() {
  const { session } = useAdminAuth();
  if (!isMaster(session)) return <Navigate to="/" replace />;
  return <main className="mx-auto max-w-6xl p-4 md:p-8">
    <h1 className="mb-5 text-2xl font-bold dark:text-white">WhatsApp Messaging</h1>
    <WhatsAppAutomation />
  </main>;
}

const ADMIN_PAGES = [
  { path: "/notifications/whatsapp", element: <WhatsAppPage /> },
  { path: "/video-editing", element: <VideoTeam admin /> },
  { path: "/plans", element: <AppPlans /> },
  { path: "/payments", element: <Payments /> },
  { path: "/", element: <Home /> },
  { path: "/companies", element: <CompaniesHome /> },
  { path: "/templates", aliases: ["/dashboard"], element: <TemplateHome /> },
  { path: "/graphics", element: <GraphiHome /> },
  { path: "/marketing", element: <MainTeam /> },
  { path: "/removebg", element: <Removebg /> },
  { path: "/userdashboard", element: <UserDashboard /> },
  { path: "/leads", element: <Leads /> },
  { path: "/templatedata", element: <TemplateData /> },
  { path: "/adminmanagement", element: <AdminManagement /> },
  { path: "/taskmanagement", element: <TaskManagement /> },
  { path: "/notifications", element: <Notifications /> },
  { path: "/delete-requests", element: <DeleteRequests /> },
  { path: "/expense", element: <ExpenseManager /> },
  { path: "/popups", element: <PopupManagement /> },
];

function AdminWorkspace() {
  const {session}=useAdminAuth();
  return <Layout><PreviewGuard /><RetainedAdminRoutes pages={ADMIN_PAGES}>
    <Routes>
      <Route path="/security" element={isMaster(session) ? <SecuritySessions /> : <Navigate to="/" replace />} />
      <Route path="/activity" element={<Navigate to={isMaster(session) ? "/security" : "/"} replace />} />
      <Route path="/companies/add" element={<AddCompanies />} />
      <Route path="/companies/edit/:id" element={<EditCompanies />} />
      <Route path="/templates/add" element={<AddTemplate />} />
      <Route path="/templates/edit/:id" element={<EditTemplate />} />
      <Route path="/templates/copy-rank-promotion" element={<CopyRankPromotion />} />
      <Route path="/graphics/add" element={<AddGraphics />} />
      <Route path="/graphics/edit/:id" element={<EditGraphics />} />
    </Routes>
  </RetainedAdminRoutes></Layout>;
}

function AuthenticatedWorkspace() {
  const { session } = useAdminAuth();
  return <ProtectedRoute><AdminWorkspace key={adminWorkspaceKey(session)} /></ProtectedRoute>;
}

export default function App() {
  return <Routes>
    <Route path="/video-team/*" element={<Suspense fallback={<p>Loading video team…</p>}><VideoTeam /></Suspense>} />
    <Route path="/login" element={<Login />} />
    <Route path="/signup" element={<Navigate to="/login" replace />} />
    <Route path="/forgetpin" element={<Navigate to="/login" replace />} />
    <Route path="/*" element={<AuthenticatedWorkspace />} />
  </Routes>;
}
