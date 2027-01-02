import { useDocumentPages } from "../../components/DocumentPages";
import { useState, useCallback } from "react";
import { useNavigate } from "react-router";
import { collection, getDocs, deleteDoc, doc } from "firebase/firestore";
import ListOfCompanie from "./ListOfCompanie";
// import {
//   Plus,
//   ArrowRotateRight,
//   Buildings,
//   TriangleExclamationFill,
// } from "@gravity-ui/icons";
import { auth, db } from "../../../Firebase";
import { ArrowDownToLine } from "@gravity-ui/icons";
import { companyRankWorkbook } from "./companyRanks.mjs";
import { COLLECTIONS } from "../../collections";
import { useAdminDeleteGuard } from "../../Utils/AdminDeleteGuard";
import { useAdminTabUpdates } from "../../Utils/adminTabUpdates.js";

export default function CompaniesHome() {
  const navigate = useNavigate();
  const [full,setFull] = useState(false);
  const docs = useDocumentPages(COLLECTIONS.MLMCOMP,{enabled:!full});
  const [companies, setCompanies] = useState([]);
  const [fetched, setFetched] = useState(false); // has user fetched yet?
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const [exporting, setExporting] = useState(false);
  const [complete, setComplete] = useState(false);

  // ── Fetch (only when user clicks) ───────────────────────────────────────
  const fetchCompanies = useCallback(async () => {
    setLoading(true);
    setComplete(false);
    setError(null);
    try {
      const snap = await getDocs(collection(db, COLLECTIONS.MLMCOMP));
      const data = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setCompanies(data);
      setFull(true);
      setFetched(true);
      // A cached Firestore query may contain just the documents from a previous page.
      if (snap.metadata?.fromCache) return null;
      setComplete(true);
      return data;
    } catch (err) {
      console.error(err);
      setError("Failed to load companies. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);
  useAdminTabUpdates('companies', full ? fetchCompanies : docs.refresh, full || docs.loaded);

  async function downloadRanks() {
    if (loading || exporting || deletingId) return;
    const user = auth.currentUser;
    if (!user) return setError("Sign in again to download company ranks.");
    setExporting(true);
    setError(null);
    try {
      // Always use the full list, before the card grid applies pagination or search.
      const rows = complete ? companies : await fetchCompanies();
      if (user !== auth.currentUser || rows === undefined) return;
      if (rows === null) {
        setError("Only cached companies are available. Reconnect and try the download again.");
        return;
      }
      if (!rows.length) {
        setError("There are no companies to export.");
        return;
      }
      const XLSX = await import("xlsx");
      if (user !== auth.currentUser) return;
      const book = companyRankWorkbook(XLSX, rows);
      const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(new Date());
      XLSX.writeFile(book, `MLMLIVE-Company-Ranks-${date}.xlsx`, { compression: true });
    } catch (err) {
      console.error("Failed to download company ranks", err);
      setError("Could not create the Excel file. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  // ── Delete ───────────────────────────────────────────────────────────────
  const { requestDelete, DeleteAuthModal, BlockedToast } = useAdminDeleteGuard();

  const handleDelete = useCallback((id) => {
    if (!window.confirm("Delete this company? This cannot be undone.")) return;
    const company = (full ? companies : docs.rows).find((item) => item.id === id);
    requestDelete(async () => {
      setDeletingId(id);
      try {
        await deleteDoc(doc(db, "mlmcomp", id));
        if (!full) await docs.refresh();
        setCompanies((prev) => prev.filter((c) => c.id !== id));
      } catch (err) {
        console.error(err);
        alert("Delete failed. Please try again.");
      } finally {
        setDeletingId(null);
      }
    }, null, { resourceType: "company", resourceId: id, resourceLabel: company?.name || id, returnUrl: `/companies/edit/${id}` });
  }, [requestDelete, companies, full, docs]);

  // ── Edit navigate ────────────────────────────────────────────────────────
  const handleEdit = useCallback(
    (id) => navigate(`/companies/edit/${id}`),
    [navigate],
  );

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-6">
      {/* ── Page header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1
            className="text-2xl font-bold text-gray-900 dark:text-white"
            style={{ fontFamily: "'Syne', sans-serif" }}
          >
            Companies
          </h1>
          <p className="text-sm text-gray-400 dark:text-gray-500 mt-0.5">
            Manage your MLM company listings
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={fetchCompanies}
            disabled={loading || exporting}
            className="px-4 py-2 rounded-xl border border-violet-200 text-violet-700 text-sm font-semibold disabled:opacity-50"
          >
            {loading ? "Loading…" : fetched ? "Refresh Companies" : "Load all for search"}
          </button>
          <button
            type="button"
            onClick={downloadRanks}
            disabled={loading || exporting || !!deletingId || (!full && docs.busy)}
            aria-busy={exporting}
            title="Download all companies and their ranks as an Excel workbook"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 dark:hover:bg-emerald-900/50 text-sm font-semibold transition-colors disabled:opacity-50"
          >
            <ArrowDownToLine aria-hidden="true" className="w-4 h-4" />
            {exporting ? "Preparing Excel…" : "Download Company Ranks"}
          </button>
          {/* Add button */}
          <button
            onClick={() => navigate("/companies/add")}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold transition-colors shadow-lg shadow-violet-500/20"
          >
            {/* <Plus className="w-4 h-4" /> */}
            Add Company
          </button>
        </div>
      </div>

      {/* ── Error ── */}
      {error && (
        <div role="alert" className="flex items-center gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 text-red-600 dark:text-red-400 text-sm">
          {/* <TriangleExclamationFill className="w-4 h-4 flex-shrink-0" /> */}
          {error}
        </div>
      )}

      {!full && !loading && <div className="space-y-3">
        {docs.loaded && <ListOfCompanie pageOnly companies={docs.rows} onEdit={handleEdit} onDelete={handleDelete} deletingId={deletingId} />}
        {docs.nav}
      </div>}
      {/* ── Loading skeleton ── */}
      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => (
            <div
              key={i}
              className="rounded-2xl border border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 animate-pulse"
            >
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-xl bg-gray-200 dark:bg-gray-700" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-3/4" />
                  <div className="h-3 bg-gray-100 dark:bg-gray-800 rounded w-1/2" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="h-3 bg-gray-100 dark:bg-gray-800 rounded w-full" />
                <div className="h-3 bg-gray-100 dark:bg-gray-800 rounded w-5/6" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── List ── */}
      {!loading && fetched && (
        <ListOfCompanie
          companies={companies}
          onEdit={handleEdit}
          onDelete={handleDelete}
          deletingId={deletingId}
        />
      )}
      {DeleteAuthModal}
      {BlockedToast}
    </div>
  );
}
