import { RetainedAdminPanels } from "../../components/RetainedAdminViews.jsx";
import { useActiveAdminTab } from "../../Context/AdminTabContext.js";
import SearchableSelect from "../../components/SearchableSelect.jsx";
import { lazy, Suspense, useState, useCallback, useMemo, useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { httpsCallable } from "firebase/functions";
import { doc, serverTimestamp, writeBatch } from "firebase/firestore";
import { auth, db, functions } from "../../../Firebase";
import {
  CirclePlus,
  ArrowRotateRight,
  TriangleThunderbolt,
  Folder,
  Magnifier,
  ChevronDown,
} from "@gravity-ui/icons";
import { MLM_SELECT_TYPES, GENERAL_SELECT_TYPES } from "./Constant";
import TemplateTable from "./TemplateTable";
import TemplateDetailPopup from "./TemplateDetailPopup";
import QualityCheck from "./QualityCheck";
import {
  getTemplateQualityCounts,
  isSubtypeQualityDoc,
  normalizeQualityFlag,
  reconcileQualityChecks,
} from "./qualityUtils";
import { getAdminSession } from "../../Utils/adminSession";
import IssueFollowup from "./IssueFollowup";
import { readAdminTemplates, readAdminCompanies, readAdminQuality, rememberTemplateAccess } from "../../Utils/adminTemplateReads";
import { COLLECTIONS } from "../../collections";
import { adminSavedChanges } from "../../Utils/adminSavedChanges.js";
import { useAdminSavedRows, useRecentTemplateChanges } from "../../Utils/useAdminSavedRows.js";

const TEMPLATE_FILTER_STORAGE_KEY = "mlmlive.admin.template-filters.v1";

function readStoredFilters() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(TEMPLATE_FILTER_STORAGE_KEY) || "{}");
    return {
      activeTab: parsed.activeTab === "General" ? "General" : "MLM",
      mlmFilterSelectType: typeof parsed.mlmFilterSelectType === "string" ? parsed.mlmFilterSelectType : "",
      mlmFilterCompany: typeof parsed.mlmFilterCompany === "string" ? parsed.mlmFilterCompany : "",
      generalFilterSelectType: typeof parsed.generalFilterSelectType === "string" ? parsed.generalFilterSelectType : "",
      search: typeof parsed.search === "string" ? parsed.search : "",
    };
  } catch {
    return { activeTab: "MLM", mlmFilterSelectType: "", mlmFilterCompany: "", generalFilterSelectType: "", search: "" };
  }
}

// ── Permission helper ─────────────────────────────────────────────────────
function getAdminUser() {
  return getAdminSession() || {};
}
function hasPermission(admin, ...perms) {
  if (!admin || !admin.role) return false;
  if (admin.role === "Master Admin") return true;
  const tabs = Array.isArray(admin.assigntab) ? admin.assigntab : [];
  if (tabs.includes("templates")) return true; // full access
  return perms.some(p => tabs.includes(p));
}

function IconDownload() {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
    </svg>
  );
}

function CountCard({ label, count, color }) {
  const styles = {
    violet: "bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-400 border-violet-100 dark:border-violet-500/20",
    sky:    "bg-sky-50    dark:bg-sky-500/10    text-sky-700    dark:text-sky-400    border-sky-100    dark:border-sky-500/20",
    gray:   "bg-gray-50   dark:bg-gray-800/60   text-gray-700   dark:text-gray-300   border-gray-200   dark:border-gray-700",
    red:    "bg-red-50    dark:bg-red-500/10    text-red-700    dark:text-red-400    border-red-200    dark:border-red-500/20",
  };
  return (
    <div className={`flex flex-col items-center justify-center px-5 py-4 rounded-2xl border ${styles[color]} flex-shrink-0`}>
      <span className="text-2xl font-bold" style={{ fontFamily: "'Syne', sans-serif" }}>{count}</span>
      <span className="text-xs font-medium mt-0.5 opacity-80">{label}</span>
    </div>
  );
}

// Reuse the existing paginated browser where installed. Older Admin builds
// retain their manual load action and do not fetch the entire catalog on mount.
const optionalBrowser = import.meta.glob("../../components/DocumentPages.{jsx,js}", {
  eager: true, import: "BrowseRecords",
});
const BrowseRecords = optionalBrowser["../../components/DocumentPages.jsx"]
  ?? optionalBrowser["../../components/DocumentPages.js"];
const BulkUpload = lazy(() => import("./Bulk/BulkUpload.jsx"));

export default function TemplateHome() {
  const { search } = useLocation();
  const active = useActiveAdminTab();
  const showBulk = new URLSearchParams(search).get("bulk") === "1";

  // Retain the current list and filters. A direct upload URL does not load
  // the list. Leaving the upload screen unmounts it and runs its cleanup.
  return (
    <>
      <RetainedAdminPanels
        activeId={showBulk ? "bulk" : "list"}
        panels={[{ id: "list", element: <TemplateList /> }]}
      />
      {active && showBulk && (
        <Suspense fallback={<p className="p-6" role="status">Loading bulk upload…</p>}>
          <BulkUpload />
        </Suspense>
      )}
    </>
  );
}

function TemplateList() {
  const navigate = useNavigate();
  const admin    = getAdminUser();
  const initialFilters = useMemo(() => readStoredFilters(), []);

  const canOperation   = hasPermission(admin, "templates_operation");
  const canQuality     = hasPermission(admin, "templates_quality");
  const canDelete      = hasPermission(admin, "templates_delete");

  // ── Template data ────────────────────────────────────────────────────────
  const [allTemplates, setAllTemplates] = useState([]);
  const [fetched,      setFetched]      = useState(false);
  const [loading,      setLoading]      = useState(false);
  const [error,        setError]        = useState(null);
  const [cdnSyncing,   setCdnSyncing]   = useState(false);
  const [cdnStatus,    setCdnStatus]    = useState(null);

  // ── Quality / issues data ────────────────────────────────────────────────
  const [qualityDocs,    setQualityDocs]    = useState([]);
  const [qualityLoading, setQualityLoading] = useState(false);
  useAdminSavedRows(COLLECTIONS.MLMTEMPLATE, setAllTemplates);
  useAdminSavedRows(COLLECTIONS.TEMPLATEQUALITY, setQualityDocs);
  const recentChanges = useRecentTemplateChanges();
  const [recentRequest, setRecentRequest] = useState(0);
  const recentSavedRows = useMemo(() => allTemplates.filter(row => recentChanges[row.id])
    .sort((a, b) => recentChanges[b.id].revision - recentChanges[a.id].revision), [allTemplates, recentChanges]);

  // ── Active tab (MLM / General) — controls filters ────────────────────────
  const [activeTab, setActiveTab] = useState(initialFilters.activeTab);

  // ── Filters: separate per tab ────────────────────────────────────────────
  const [mlmFilterSelectType,     setMlmFilterSelectType]     = useState(initialFilters.mlmFilterSelectType);
  const [mlmFilterCompany,        setMlmFilterCompany]        = useState(initialFilters.mlmFilterCompany);
  const [generalFilterSelectType, setGeneralFilterSelectType] = useState(initialFilters.generalFilterSelectType);
  const [search,                  setSearch]                  = useState(initialFilters.search);

  const [subtypes, setSubtypes] = useState([]);

  // Current tab's filter values
  const filterSelectType = activeTab === "MLM" ? mlmFilterSelectType     : generalFilterSelectType;
  const filterCompany    = activeTab === "MLM" ? mlmFilterCompany        : "";
  const setFilterSelectType = activeTab === "MLM" ? setMlmFilterSelectType : setGeneralFilterSelectType;

  // ── Companies ─────────────────────────────────────────────────────────────
  const [companies,        setCompanies]        = useState([]);
  const [companiesLoading, setCompaniesLoading] = useState(false);

  // ── Popup state ───────────────────────────────────────────────────────────
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [qualityTemplate,  setQualityTemplate]  = useState(null);

  // Keep dashboard state while Add/Edit/Copy pages temporarily unmount it.
  useEffect(() => {
    try { window.localStorage.setItem(TEMPLATE_FILTER_STORAGE_KEY, JSON.stringify({
      activeTab,
      mlmFilterSelectType,
      mlmFilterCompany,
      generalFilterSelectType,
      search,
    })); } catch { /* Filters still work when browser storage is disabled. */ }
  }, [activeTab, mlmFilterSelectType, mlmFilterCompany, generalFilterSelectType, search]);

  // ── companiesMap for child components ─────────────────────────────────────
  const companiesMap = useMemo(() => {
    const m = {};
    companies.forEach(c => { m[c.id] = c.name; });
    return m;
  }, [companies]);

  // ── Fetch quality docs ────────────────────────────────────────────────────
  const fetchQuality = useCallback(async ({ force = false } = {}) => {
    const uid = auth.currentUser?.uid;
    const revision = adminSavedChanges.revision(uid);
    setQualityLoading(true);
    try {
      const rows = await readAdminQuality({ force });
      setQualityDocs(adminSavedChanges.mergeSince(uid, COLLECTIONS.TEMPLATEQUALITY, rows, revision));
    } catch (err) {
      console.error("Quality fetch error:", err);
    } finally {
      setQualityLoading(false);
    }
  }, []);

  // ── Fetch templates ───────────────────────────────────────────────────────
  const fetchTemplates = useCallback(async ({ force = false } = {}) => {
    const uid = auth.currentUser?.uid;
    const revision = adminSavedChanges.revision(uid);
    setLoading(true);
    setError(null);
    try {
      setCompaniesLoading(true);
      const [data, companyRows] = await Promise.all([
        readAdminTemplates({ force }),
        readAdminCompanies({ force }),
      ]);
      setAllTemplates(adminSavedChanges.mergeSince(uid, COLLECTIONS.MLMTEMPLATE, data, revision));
      setCompanies(companyRows.map(row => ({ id: row.id, name: row.name || row.id })));
      setFetched(true);
      return true;
    } catch (err) {
      console.error(err);
      setError("Failed to load templates. Please try again.");
      return false;
    } finally {
      setLoading(false);
      setCompaniesLoading(false);
    }
  }, []);

  const handleQualityClose = useCallback(() => {
    setQualityTemplate(null);
  }, []);

  // ── Quality status map: templateId → current OK / Issue counts ────────────
  const qualityStatusMap = useMemo(() => {
    const qualityDocMap = {};
    qualityDocs.forEach((qDoc) => {
      if (!isSubtypeQualityDoc(qDoc)) qualityDocMap[qDoc.id] = qDoc;
    });

    const statusMap = {};
    allTemplates.forEach((template) => {
      statusMap[template.id] = getTemplateQualityCounts(
        template,
        qualityDocMap[template.id],
      );
    });
    return statusMap;
  }, [allTemplates, qualityDocs]);

  // ── Build issue follow-up list ────────────────────────────────────────────
  const issueItems = useMemo(() => {
    if (!allTemplates.length || !qualityDocs.length) return [];
    const templateMap = {};
    allTemplates.forEach((t) => { templateMap[t.id] = t; });
    const items = [];
    qualityDocs.forEach((qDoc) => {
      if (isSubtypeQualityDoc(qDoc)) return;
      const template = templateMap[qDoc.id];
      if (!template) return;
      const checks = reconcileQualityChecks(
        template.GraphicsLink,
        qDoc.checks || {},
      );
      const issueEntries = Object.entries(checks).filter(([, v]) => normalizeQualityFlag(v.flag) === "issue");
      if (issueEntries.length === 0) return;
      items.push({
        template,
        issueCount: issueEntries.length,
        issueNotes: issueEntries.map(([, v]) => v.note || "").filter(Boolean),
      });
    });
    return items.sort((a, b) => b.issueCount - a.issueCount || (a.template.serial ?? 0) - (b.template.serial ?? 0));
  }, [allTemplates, qualityDocs]);

  const totalIssueCount = useMemo(() => issueItems.reduce((s, i) => s + i.issueCount, 0), [issueItems]);

  // ── Counts ────────────────────────────────────────────────────────────────
  const counts = useMemo(() => ({
    total:   allTemplates.length,
    mlm:     allTemplates.filter((t) => t.MainType === "MLM").length,
    general: allTemplates.filter((t) => t.MainType === "General").length,
    issues:  totalIssueCount,
  }), [allTemplates, totalIssueCount]);

  // ── SelectType options based on active tab ────────────────────────────────
  const selectTypeOptions = useMemo(() =>
    activeTab === "MLM" ? MLM_SELECT_TYPES : GENERAL_SELECT_TYPES,
  [activeTab]);

  // Subtype labels are exact. Keep the selected options even if all their
  // records disappear, so a deletion never broadens the filter.
  const subtypeOptions = useMemo(() => {
    const names = new Set(subtypes);
    for (const row of allTemplates) {
      if (row.MainType !== activeTab || (filterSelectType && row.SelectType !== filterSelectType) ||
          (filterCompany && row.Company !== filterCompany)) continue;
      names.add(String(row.Subtype ?? ""));
    }
    return [...names];
  }, [activeTab, filterCompany, filterSelectType, allTemplates, subtypes]);

  // ── Filtered list ─────────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    let list = allTemplates;
    if (filterSelectType) list = list.filter((t) => t.SelectType === filterSelectType);
    if (filterCompany)    list = list.filter((t) => t.Company    === filterCompany);
    if (subtypes.length) {
      const names = new Set(subtypes);
      list = list.filter(t => names.has(String(t.Subtype ?? "")));
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (t) =>
          (t.SelectType || "").toLowerCase().includes(q) ||
          (t.MainType   || "").toLowerCase().includes(q) ||
          (t.Subtype    || "").toLowerCase().includes(q) ||
          String(t.serial || "").includes(q)
      );
    }
    return list;
  }, [allTemplates, filterSelectType, filterCompany, search, subtypes]);

  const isFiltered = !!(filterSelectType || filterCompany || search.trim() || subtypes.length);

  // Templates actually shown in the table for the active tab (matches TemplateTable's split)
  const shownTemplates = useMemo(
    () => filtered.filter((t) => t.MainType === activeTab),
    [filtered, activeTab]
  );

  // ── Export filtered templates (full Firestore doc data + id) as JSON ─────
  const saveTemplateAccess = async (ids, access, onCommitted) => {
    if (!canOperation || !["free", "premium"].includes(access)) throw new Error("Template access cannot be updated.");
    const uid = auth.currentUser?.uid;
    for (let offset = 0; offset < ids.length; offset += 400) {
      if (!uid || auth.currentUser?.uid !== uid) throw new Error("Admin session changed.");
      const group = ids.slice(offset, offset + 400);
      const batch = writeBatch(db);
      for (const id of group) {
        batch.update(doc(db, COLLECTIONS.MLMTEMPLATE, id), { templateAccess: access, updatedAt: serverTimestamp() });
      }
      await batch.commit();
      rememberTemplateAccess(uid, group, access);
      onCommitted(group);
    }
  };

  const handleExportJSON = useCallback(() => {
    if (shownTemplates.length === 0) return;
    const dataStr = JSON.stringify(shownTemplates, null, 2);
    const blob = new Blob([dataStr], { type: "application/json" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    const date = new Date().toISOString().slice(0, 10);
    const tag  = activeTab === "MLM" ? "mlm" : "general";
    a.href = url;
    a.download = `templates_${tag}_${date}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [shownTemplates, activeTab]);

  const handleSearch           = useCallback((e)   => setSearch(e.target.value), []);
  const handleFilterSelectType = useCallback((val) => { setFilterSelectType(val); }, [setFilterSelectType]);
  const handleFilterCompany    = useCallback((val) => setMlmFilterCompany(val), []);

  const handleTabChange = useCallback((tab) => {
    if (tab !== activeTab) setSubtypes([]);
    setActiveTab(tab);
  }, [activeTab]);

  const handleSelect = useCallback((tpl) => setSelectedTemplate(tpl), []);

  const handleEdit = useCallback(() => {
    if (selectedTemplate) {
      setSelectedTemplate(null);
      navigate(`/templates/edit/${selectedTemplate.id}`);
    }
  }, [selectedTemplate, navigate]);

  const handleOpenQuality = useCallback(() => {
    setQualityTemplate(selectedTemplate);
    setSelectedTemplate(null);
  }, [selectedTemplate]);

  // ── Fix Issue → navigate to EditTemplate with from=issues flag ────────────
  const handleFixIssue = useCallback((template) => {
    navigate(`/templates/edit/${template.id}?from=issues`);
  }, [navigate]);

  const handleRefresh = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    const revision = adminSavedChanges.revision(uid);
    const loaded = await fetchTemplates({ force: fetched });
    if (loaded) adminSavedChanges.clearRecent(uid, revision);
    await fetchQuality({ force: fetched });
  }, [fetchTemplates, fetchQuality, fetched]);

  const handleRebuildCdn = useCallback(async () => {
    if (!canOperation || cdnSyncing) return;
    setCdnSyncing(true);
    setCdnStatus(null);
    try {
      const result = await httpsCallable(functions, "panelRebuildTemplateCatalog", { timeout: 15 * 60 * 1000 })({});
      setCdnStatus({
        type: "ok",
        text: `CDN catalog synced: ${result.data?.published ?? 0} active templates.`,
      });
    } catch (err) {
      console.error("CDN catalog rebuild failed", err);
      setCdnStatus({
        type: "error",
        text: err?.message || "CDN catalog sync failed. Check R2 configuration.",
      });
    } finally {
      setCdnSyncing(false);
    }
  }, [canOperation, cdnSyncing]);

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-6">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white" style={{ fontFamily: "'Syne', sans-serif" }}>
              Templates
            </h1>
            {totalIssueCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-red-500 text-white text-xs font-bold animate-pulse">
                {totalIssueCount} issue{totalIssueCount !== 1 ? "s" : ""}
              </span>
            )}
          </div>
          <p className="text-sm text-gray-400 mt-0.5">Manage MLM & General templates</p>
        </div>

        <div className="flex items-center gap-2 min-w-0 flex-wrap sm:flex-1 sm:justify-end [&_button]:px-3">
          <button
            onClick={handleRefresh}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-700 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <ArrowRotateRight className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Loading…" : fetched ? "Refresh" : "Load full list"}
          </button>

          {fetched && (
            <button
              onClick={handleExportJSON}
              disabled={shownTemplates.length === 0}
              title={`Export the ${shownTemplates.length} currently filtered ${activeTab === "MLM" ? "MLM" : "General"} template(s) as JSON`}
              className="flex items-center gap-2 px-4 py-2 rounded-xl border border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-sm font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <IconDownload />
              Export JSON ({shownTemplates.length})
            </button>
          )}

          {canOperation && (
            <>
              <button
                onClick={handleRebuildCdn}
                disabled={cdnSyncing}
                title="One-time/full sync: Firestore template metadata → Cloudflare R2 JSON catalog"
                className="flex items-center gap-2 px-4 py-2 rounded-xl border border-sky-200 dark:border-sky-500/40 bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 text-sm font-semibold hover:bg-sky-100 dark:hover:bg-sky-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ArrowRotateRight className={`w-4 h-4 ${cdnSyncing ? "animate-spin" : ""}`} />
                {cdnSyncing ? "Syncing CDN…" : "Sync CDN"}
              </button>
              <button
                onClick={() => navigate("/templates/copy-rank-promotion")}
                className="flex items-center gap-2 px-4 py-2 rounded-xl border border-violet-200 dark:border-violet-500/40 bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300 text-sm font-semibold hover:bg-violet-100 dark:hover:bg-violet-500/20 transition-colors"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                Copy to Company
              </button>
              <button
                onClick={() => navigate("/templates/copy-rank-promotion?target=all")}
                className="flex items-center gap-2 px-4 py-2 rounded-xl border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-sm font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-500/20 transition-colors"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                Copy to All Companies
              </button>
              <div data-mlmlive-template-actions="" className="flex flex-wrap items-center gap-2 sm:justify-end">
                <button type="button"
                  onClick={() => navigate("/templates?bulk=1")}
                  className="inline-flex items-center justify-center gap-2 whitespace-nowrap px-4 py-2 rounded-xl border border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 dark:bg-violet-500/10 dark:border-violet-500/40 dark:text-violet-300 text-sm font-semibold transition-colors"
                >
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4" /></svg>
                  Bulk Upload
                </button>
                <button
                  onClick={() => navigate("/templates/add")}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold transition-colors shadow-lg shadow-violet-500/20"
                >
                  <CirclePlus className="w-4 h-4" />
                  Add Template
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {cdnStatus && (
        <div className={`flex items-center gap-3 p-4 rounded-xl border text-sm ${cdnStatus.type === "ok" ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-400" : "bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/20 text-red-600 dark:text-red-400"}`}>
          {cdnStatus.text}
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 text-red-600 dark:text-red-400 text-sm">
          <TriangleThunderbolt className="w-4 h-4 flex-shrink-0" />
          {error}
          <button onClick={handleRefresh} className="ml-auto text-xs font-semibold underline underline-offset-2">Retry</button>
        </div>
      )}

      {!loading && !fetched && !error && !BrowseRecords && (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <div className="w-16 h-16 rounded-2xl bg-violet-50 dark:bg-violet-500/10 flex items-center justify-center mb-4">
            <Folder className="w-8 h-8 text-violet-400" />
          </div>
          <h3 className="text-base font-semibold text-gray-700 dark:text-gray-300 mb-1">No data loaded yet</h3>
          <p className="text-sm text-gray-400 max-w-xs">
            Click <span className="font-semibold text-violet-500">Load full list</span> to load templates from Firestore.
          </p>
        </div>
      )}

      {!loading && !fetched && !error && BrowseRecords && <>
        <BrowseRecords mode="templates" heading="Browse templates"
          onEdit={canOperation ? id=>navigate("/templates/edit/"+id) : undefined} />
        <p className="text-sm text-gray-500">Load the full list for company filters, quality checks, sorting, bulk actions and export.</p>
      </>}

      {fetched && (
        <>
          {/* Issue follow-up panel */}
          <IssueFollowup
            items={issueItems}
            onFix={handleFixIssue}
            loading={qualityLoading}
            companies={companiesMap}
          />

          {/* Count cards */}
          <div className="flex items-center gap-3 flex-wrap">
            <CountCard label="Total"   count={counts.total}   color="gray"   />
            <CountCard label="MLM"     count={counts.mlm}     color="violet" />
            <CountCard label="General" count={counts.general} color="sky"    />
            {counts.issues > 0 && (
              <CountCard label="Issues" count={counts.issues} color="red" />
            )}
          </div>

          {/* Filter bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-wrap">
            {/* Search */}
            <div className="relative flex-1 max-w-sm">
              <Magnifier className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={handleSearch}
                placeholder="Search by type, subtype, serial…"
                className="w-full pl-9 pr-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-700 dark:text-gray-300 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-violet-400/30 focus:border-violet-400 transition-all"
              />
            </div>

            {/* SelectType filter — changes based on active tab */}
            <div className="relative">
              <SearchableSelect
                value={filterSelectType}
                onChange={(e) => handleFilterSelectType(e.target.value)}
                className="pl-4 pr-9 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-2 focus:ring-violet-400/30 focus:border-violet-400 transition-all appearance-none cursor-pointer"
              >
                <option value="">
                  All {activeTab === "MLM" ? "MLM" : "General"} Types
                </option>
                {selectTypeOptions.map((t) => (
                  <option key={t.value} value={t.value}>{t.name}</option>
                ))}
              </SearchableSelect>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            </div>

            {/* Company filter — MLM tab only */}
            {activeTab === "MLM" && (
              <div className="relative">
                <SearchableSelect
                  value={filterCompany}
                  onChange={(e) => handleFilterCompany(e.target.value)}
                  disabled={companiesLoading}
                  className="pl-4 pr-9 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-2 focus:ring-violet-400/30 focus:border-violet-400 transition-all appearance-none cursor-pointer disabled:opacity-60"
                >
                  <option value="">{companiesLoading ? "Loading…" : "All Companies"}</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </SearchableSelect>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              </div>
            )}

            <div className="w-full min-w-0 sm:w-52">
              <SearchableSelect multiple aria-label="Filter by subtype" value={subtypes.map(name => "=" + name)}
                searchPlaceholder="Search subtypes…"
                onChange={e => {
                  const values = Array.from(e.target.selectedOptions, option => option.value);
                  setSubtypes(values.includes("") ? [] : values.map(value => value.slice(1)));
                }}
                className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
                <option value="">All subtypes</option>
                {subtypeOptions.map(name => (
                  <option key={name} value={"=" + name}>{name || "(No subtype)"}</option>
                ))}
              </SearchableSelect>
            </div>

            {/* Active filter chips */}
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
              {subtypes.map(name => (
                <button key={name} type="button" aria-label={"Clear subtype " + (name || "(No subtype)")}
                  onClick={() => setSubtypes(previous => previous.filter(value => value !== name))}
                  className="min-w-0 max-w-full [overflow-wrap:anywhere] rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-700 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-300">
                  {name || "(No subtype)"} ×
                </button>
              ))}
              {subtypes.length > 1 && <button type="button" onClick={() => setSubtypes([])}
                className="text-xs font-medium text-violet-700 hover:underline dark:text-violet-300">Clear subtypes</button>}
              {filterSelectType && (
                <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-400 text-xs font-medium border border-sky-100 dark:border-sky-500/20">
                  {selectTypeOptions.find((o) => o.value === filterSelectType)?.name || filterSelectType}
                  <button onClick={() => handleFilterSelectType("")} className="hover:opacity-70 font-bold leading-none">×</button>
                </span>
              )}
              {filterCompany && activeTab === "MLM" && (
                <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-medium border border-emerald-100 dark:border-emerald-500/20">
                  {companies.find((c) => c.id === filterCompany)?.name || filterCompany}
                  <button onClick={() => handleFilterCompany("")} className="hover:opacity-70 font-bold leading-none">×</button>
                </span>
              )}
            </div>

            <span className="text-sm text-gray-400 dark:text-gray-500 flex-shrink-0 sm:ml-auto">
              {shownTemplates.length} result{shownTemplates.length !== 1 ? "s" : ""}
            </span>
          </div>

          <p className="text-xs text-gray-400 dark:text-gray-500 -mt-2">
            💡 Click any row to open template options
          </p>
        </>
      )}

      {loading && (
        <div className="space-y-2">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="h-12 rounded-xl bg-gray-100 dark:bg-gray-800 animate-pulse" />
          ))}
        </div>
      )}

      {!loading && fetched && recentSavedRows.length > 0 && (
        <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-3 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 text-sm">
          <span>{recentSavedRows.length} template{recentSavedRows.length !== 1 ? "s" : ""} recently added or updated.</span>
          <button type="button" className="font-semibold underline underline-offset-2" onClick={() => {
            setSubtypes([]); setSearch(""); setMlmFilterCompany(""); setMlmFilterSelectType(""); setGeneralFilterSelectType("");
            setActiveTab(recentSavedRows[0].MainType === "General" ? "General" : "MLM");
            setRecentRequest(value => value + 1);
          }}>Show recent changes</button>
        </div>
      )}

      {!loading && fetched && (
        <TemplateTable
          onSaveAccess={canOperation ? saveTemplateAccess : null}
          canBulkDelete={canDelete && admin.role === "Master Admin"}
          filterKey={JSON.stringify([filterCompany, filterSelectType, subtypes, search])}
          templates={filtered}
          allTemplates={allTemplates}
          onSelect={handleSelect}
          filtered={isFiltered}
          companiesMap={companiesMap}
          qualityStatusMap={qualityStatusMap}
          recentChanges={recentChanges}
          recentRequest={recentRequest}
          storageScope={JSON.stringify([admin.uid || auth.currentUser?.uid, admin.id, admin.ownerAdminId, admin.actorType])}
          activeTab={activeTab}
          onTabChange={handleTabChange}
        />
      )}

      {selectedTemplate && (
        <TemplateDetailPopup
          template={selectedTemplate}
          onClose={() => setSelectedTemplate(null)}
          onEdit={handleEdit}
          onQualityCheck={handleOpenQuality}
          canOperation={canOperation}
          canDelete={canDelete}
          canQuality={canQuality}
        />
      )}

      {qualityTemplate && (
        <QualityCheck
          template={qualityTemplate}
          onClose={handleQualityClose}
        />
      )}
    </div>
  );
}
