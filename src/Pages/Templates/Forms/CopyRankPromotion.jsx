import SearchableSelect from "../../../components/SearchableSelect.jsx";
import CompanyMultiSelect from "../../../components/CompanyMultiSelect.jsx";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate } from "react-router";
import {
  collection, getDocs, addDoc, serverTimestamp, query, where,
} from "firebase/firestore";
import { db } from "../../../../Firebase";
import { COLLECTIONS } from "../../../collections";
import { readAdminCompanies, readAdminTemplates, rememberTemplateChange } from "../../../Utils/adminTemplateReads";
import {
  ArrowLeft,
  CircleCheck,
  TriangleThunderbolt,
  ChevronDown,
} from "@gravity-ui/icons";

function IconCopy({ className = "w-4 h-4" }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
    </svg>
  );
}
import { selectCls, inputCls, FieldLabel } from "../GraphicsLinkRow";
import { isRankPromotionType } from "../Constant.js";

// ── constants ─────────────────────────────────────────────────────────────────
const ALL_COMPANIES_TARGET = "__ALL_COMPANIES__";

const TEMPLATE_TYPE_NAMES = {
  Rank_Promotion: "Rank Promotion",
  ThankYou_Banner_B: "Thank You Banner B",
};


// These are choices for one copy operation. Never persist them on the template.
const NO_RANK_ART = Object.freeze({ trip: false, rank: false });

function RankArtChoices({ value, onChange, disabled }) {
  return (
    <section aria-label="Rank artwork" className="space-y-3 border-t border-gray-100 pt-4 dark:border-gray-800">
      <div>
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Artwork to copy</h2>
        <p className="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">
          Choose Copy to reuse an image. Leave it on None to add your own later.
        </p>
      </div>
      <div className="divide-y divide-gray-100 rounded-xl border border-gray-200 px-3 dark:divide-gray-800 dark:border-gray-700">
        {[
          ["trip", "Trip Badge", "Includes trip details"],
          ["rank", "Rank Name", "Rank image only"],
        ].map(([key, title, hint]) => (
          <div key={key} className="flex flex-col items-start gap-2 py-3 min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between">
            <div>
              <div className="text-sm font-medium text-gray-900 dark:text-gray-100">{title}</div>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{hint}</p>
            </div>
            <div role="radiogroup" aria-label={title}
              className="inline-flex shrink-0 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-gray-800">
              {[false, true].map(include => (
                <label key={String(include)} className={disabled ? "cursor-wait opacity-60" : "cursor-pointer"}>
                  <input type="radio" className="peer sr-only" name={"copy-art-" + key}
                    value={include ? "copy" : "none"} checked={value[key] === include}
                    disabled={disabled} onChange={() => onChange({ ...value, [key]: include })} />
                  <span className="block min-w-16 rounded-lg px-3 py-2 text-center text-sm font-semibold text-gray-600 transition-colors peer-checked:bg-violet-600 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-violet-400 peer-focus-visible:ring-offset-2 dark:text-gray-300 dark:peer-checked:text-white">
                    {include ? "Copy" : "None"}
                  </span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function rankArtSummary(art) {
  return "Trip Badge · " + (art.trip ? "Copy" : "None") + "   /   Rank Name image · " + (art.rank ? "Copy" : "None");
}

// Prepare the destination without changing the source or its cached graphics.
// Keep every design ID and media row so Bulk Replace can match the copy later.
function prepareCopy(template, finalSubtype, art) {
  const { id: _id, ...fields } = template;
  if (!isRankPromotionType(template.SelectType) || !Array.isArray(template.GraphicsLink)) return fields;
  const original = (template.Subtype || "").trim();
  if (!fields.bulkSourceSubtype && original && original !== finalSubtype &&
      template.GraphicsLink.some(row => row?.bulkDesignId)) {
    fields.bulkSourceSubtype = original;
  }
  fields.GraphicsLink = template.GraphicsLink.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return row;
    const copy = { ...row };
    if (!art.trip) {
      copy.trip_batch_image = "";
      copy.trip_detail_image = "";
    }
    if (!art.rank) copy.rankNameImageUrl = "";
    return copy;
  });
  return fields;
}

// Company Details stores the rank sequence in Job Profiles. A single string
// in designation is the owner's title and must never be used as a rank.
function companyRankNames(company) {
  const list = [company.profile, company.designation, company.designations, company.ranks]
    .find(Array.isArray) || [];
  return list.map(item => String(typeof item === "string" ? item :
    item?.profilename || item?.name || item?.designation || item?.rankName || "").trim()).filter(Boolean);
}

const byLabel = new Intl.Collator("en-IN", { numeric: true, sensitivity: "base" });
function serialOf(item) {
  const n = Number(item?.serial);
  // The template form saves a blank serial as zero.
  return Number.isFinite(n) && n > 0 ? n : Infinity;
}

function orderTemplates(a, b) {
  return serialOf(a) - serialOf(b) ||
    byLabel.compare(a.Subtype || "", b.Subtype || "") || byLabel.compare(a.id || "", b.id || "");
}

function serialLabel(group) {
  return [...new Set(group.map(t => Number.isFinite(serialOf(t)) ? "#" + serialOf(t) : "—"))].join(", ");
}

const rankKey = name => String(name || "").trim().replace(/\s+/g, " ").toLowerCase();

// A previously copied rank kit may already exist under a different display name.
// Use the same kit identifier as Bulk Replace, independent of the destination serial.
function kitKey(t) {
  return rankKey(t.bulkSourceSubtype || t.Subtype);
}

function isExistingKit(template, existing) {
  return kitKey(template) && existing.has(kitKey(template)) &&
    (template.bulkSourceSubtype || template.GraphicsLink?.some?.(g => g?.bulkDesignId));
}

// Map the full list before filtering, so removing #2 never shifts #3 to the second rank.
function matchedNames(company, keys, checked) {
  const names = new Map();
  keys.forEach((key, index) => {
    const name = company.rankNames[index];
    if (name && checked.has(key)) names.set(key, name);
  });
  return names;
}

function FirstSubtypes({ keys, ranks, checked, choose, disabled }) {
  const [value, setValue] = useState(String(Math.min(keys.length, ranks.length)));
  const lastValid = useRef(value);
  const count = Number(value);
  const valid = Number.isInteger(count) && count >= 1 && count <= Math.min(keys.length, ranks.length);
  const matches = valid && checked.size === count && keys.slice(0, count).every(key => checked.has(key));
  return (
    <div className="rounded-xl border border-violet-100 bg-violet-50/60 px-3 py-3 dark:border-violet-900 dark:bg-violet-950/30">
      <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-800 dark:text-gray-100">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" aria-label={"Select first " + value + " subtypes"} className="h-4 w-4 accent-violet-600"
            disabled={disabled || !valid} checked={matches}
            onChange={e => choose(e.target.checked ? keys.slice(0, count) : [])} />
          Select first
        </label>
        <input type="number" min="1" max={Math.min(keys.length, ranks.length)} step="1"
          disabled={disabled} aria-label="Subtype count" value={value}
          className="w-16 rounded-lg border border-violet-200 bg-white py-1.5 pl-2 text-center font-semibold tabular-nums dark:border-violet-800 dark:bg-gray-900"
          onChange={e => {
            const next = e.target.value;
            setValue(next);
            const n = Number(next);
            if (Number.isInteger(n) && n > 0 && n <= Math.min(keys.length, ranks.length)) {
              lastValid.current = next;
              choose(keys.slice(0, n));
            }
          }}
          onBlur={() => { if (!valid) setValue(lastValid.current); }} />
        <span>subtypes</span>
        <span className="ml-auto text-xs font-semibold text-violet-700 dark:text-violet-300">{ranks.length} saved ranks</span>
      </div>
      <p className="mt-1.5 text-xs leading-5 text-gray-600 dark:text-gray-300">
        {valid ? "Ranks follow the full serial order. Unchecking a row keeps the other matches in place."
          : "Enter a number from 1 to " + Math.min(keys.length, ranks.length) + "."}
      </p>
    </div>
  );
}

// Draft names live only for the current single-company copy.
function SubtypeNameDialog({ selected, groups, rankMatches, rankNames, targetName, artworkSummary, copying, onCopy, onCancel }) {
  const dialogRef = useRef(null);
  const submitting = useRef(false);
  const [rows, setRows] = useState(() => Array.from(selected, original => ({
    original, name: rankMatches.get(original) || original, count: groups[original].length,
    skip: rankNames.length > 0 && !rankMatches.has(original),
  })));
  const [taken, setTaken] = useState(new Set());
  const [checkFailed, setCheckFailed] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    dialog.querySelector('input[type="text"]:enabled')?.select();
    return () => dialog.close();
  }, []);

  const nameKey = value => rankNames.length ? rankKey(value) : value;
  const destinations = new Map();
  const usedNames = new Set();
  const problems = new Map();
  let count = 0;
  for (const row of rows) {
    if (row.skip) continue;
    const name = row.name.trim();
    if (!name && (row.original || rankNames.length)) problems.set(row.original, "Enter a subtype name.");
    else if (usedNames.has(nameKey(name))) problems.set(row.original, "Choose a different name for each subtype.");
    else if (name && taken.has(nameKey(name))) problems.set(row.original, "This name already exists in the destination company.");
    destinations.set(row.original, name);
    usedNames.add(nameKey(name));
    count += row.count;
  }

  function edit(original, change) {
    setRows(previous => previous.map(row => row.original === original ? { ...row, ...change } : row));
    setCheckFailed(false);
  }

  async function submit(event) {
    event.preventDefault();
    if (submitting.current || copying || !count || problems.size) return;
    submitting.current = true;
    setCheckFailed(false);
    try {
      const result = await onCopy(destinations);
      if (result?.taken) setTaken(result.taken);
      else if (result?.checkFailed) setCheckFailed(true);
      else onCancel();
    } finally {
      submitting.current = false;
    }
  }

  return (
    <dialog ref={dialogRef} aria-label="Name copied templates"
      onCancel={event => { event.preventDefault(); if (!submitting.current) onCancel(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl backdrop:bg-black/45 dark:bg-gray-900 dark:text-white">
      <form onSubmit={submit} className="flex max-h-[88dvh] flex-col">
        <header className="shrink-0 px-5 pt-5 pb-3">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">Name your {rows.length === 1 ? "copy" : "copies"}</h2>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-300 break-words">
            <strong className="text-violet-700 dark:text-violet-300">{targetName}</strong>
            {rankNames.length ? " · Review the saved rank names. Edit or uncheck any row." : " · Edit the subtype names for this copy."}
          </p>
          {artworkSummary && <p className="mt-2 text-xs font-semibold text-violet-700 dark:text-violet-300">{artworkSummary}</p>}
        </header>
        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 pt-1 pb-5">
          {rankNames.length > 0 && <datalist id="destination-ranks">
            {rankNames.map((name, index) => <option key={index} value={name} />)}
          </datalist>}
          {rows.map(row => {
            const name = row.name.trim();
            const problem = problems.get(row.original);
            return (
              <div key={row.original} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
                  <label className="flex min-w-0 items-center gap-2">
                    {rankNames.length > 0 && (
                      <input type="checkbox" aria-label={"Include " + row.original} checked={!row.skip}
                        className="h-4 w-4 shrink-0 accent-violet-600" disabled={copying}
                        onChange={e => edit(row.original, { skip: !e.target.checked })} />
                    )}
                    <span className="min-w-0 break-words">
                      <strong className="text-violet-700 dark:text-violet-300">{serialLabel(groups[row.original])}</strong>{" "}
                      {row.original || "(no subtype)"} · {row.count} template{row.count === 1 ? "" : "s"}
                      {rankNames.length > 0 && !rankMatches.has(row.original) && " · No matching rank"}
                    </span>
                  </label>
                  {!rankNames.length && rows.length > 1 && (row.skip || taken.has(nameKey(name))) && (
                    <button type="button" disabled={copying} onClick={() => edit(row.original, { skip: !row.skip })}
                      className="shrink-0 py-1 font-semibold text-violet-600 dark:text-violet-300 hover:underline">
                      {row.skip ? "Include" : "Skip"}
                    </button>
                  )}
                </div>
                {!row.skip && (
                  <>
                    <label className="block space-y-1.5">
                      <span className="block text-sm font-medium text-gray-800 dark:text-gray-200">Subtype Name</span>
                      <input type="text" autoComplete="off" disabled={copying} value={row.name}
                        list={rankNames.length ? "destination-ranks" : undefined}
                        placeholder={row.original ? "Enter subtype name" : "Optional for unnamed templates"}
                        onChange={event => edit(row.original, { name: event.target.value })}
                        aria-invalid={Boolean(problem)} className={inputCls} />
                    </label>
                    {problem && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{problem}</p>}
                    {name && taken.has(nameKey(name)) && (
                      <button type="button" disabled={copying} onClick={() => edit(row.original, { name: name + " Copy" })}
                        className="text-left text-xs font-semibold text-violet-600 dark:text-violet-300 hover:underline break-all">
                        Use “{name} Copy”
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
        <footer className="shrink-0 space-y-3 border-t border-gray-100 p-4 dark:border-gray-800">
          {checkFailed && <p role="alert" className="text-sm text-red-600 dark:text-red-300">Could not check destination names. No copies were made. Please retry.</p>}
          {problems.size > 0 && rows.length > 2 && <p className="text-xs text-red-600 dark:text-red-300">Review {problems.size} highlighted field(s) above.</p>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" disabled={copying} onClick={onCancel}
              className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium dark:border-gray-700">Cancel</button>
            <button type="submit" disabled={copying || !count || problems.size > 0}
              className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed">
              {copying ? "Copying…" : `Copy ${count} Template${count === 1 ? "" : "s"}`}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function CopyRankPromotion() {
  const navigate = useNavigate();

  // raw data
  const [companies,  setCompanies]  = useState([]);   // all companies
  const [templates,  setTemplates]  = useState([]);   // all MLM templates
  const [loading,    setLoading]    = useState(true);
  const [fetchError, setFetchError] = useState(null);

  // Source can be any company; types come from the selected source's real templates.
  const [sourceCompany, setSourceCompany] = useState("");
  const [selectedSelectType, setSelectedSelectType] = useState("");

  // selection state
  const [checkedSubtypes, setCheckedSubtypes] = useState(new Set());
  const [targetCompany,   setTargetCompany]   = useState(() =>
    new URLSearchParams(window.location.search).get("target") === "all"
      ? ALL_COMPANIES_TARGET
      : "",
  );
  const [excludedCompanyIds, setExcludedCompanyIds] = useState(new Set());

  // copy state
  const [copying,      setCopying]      = useState(false);
  const [copyResult,   setCopyResult]   = useState(null); // { copied, skipped, error }

  const [showNames, setShowNames] = useState(false);
  const [rankArt, setRankArt] = useState(NO_RANK_ART);
  const [matchAllRanks, setMatchAllRanks] = useState(false);
  const isRank = isRankPromotionType(selectedSelectType);
  const artworkSummary = isRank ? rankArtSummary(rankArt) : "";

  // ── fetch on mount ──────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const companyRows = await readAdminCompanies();

        if (cancelled) return;

        const allCompanies = companyRows.map(row => ({
          id: row.id,
          name: row.name || row.id,
          rankNames: companyRankNames(row),
        }));
        setCompanies(allCompanies);
      } catch (err) {
        console.error(err);
        if (!cancelled) setFetchError("Failed to load data. Please try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setTemplates([]);
    setSelectedSelectType("");
    setCheckedSubtypes(new Set());
    if (!sourceCompany) return;
    setLoading(true);
    setFetchError(null);
    readAdminTemplates({ company: sourceCompany }).then(rows => {
      if (!cancelled) setTemplates(rows);
    }).catch(error => {
      console.error(error);
      if (!cancelled) setFetchError("Failed to load source templates. Please try again.");
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [sourceCompany]);

  // ── derived ─────────────────────────────────────────────────────────────────
  const source = useMemo(
    () => companies.find((c) => c.id === sourceCompany) || null,
    [companies, sourceCompany],
  );

  const sourceTemplates = useMemo(
    () => templates.filter((t) => t.Company === sourceCompany),
    [templates, sourceCompany],
  );

  const availableTypes = useMemo(() =>
    [...new Set(sourceTemplates.map((t) => t.SelectType).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b))
      .map((value) => ({ value, name: TEMPLATE_TYPE_NAMES[value] || value.replaceAll("_", " ") })),
    [sourceTemplates],
  );

  const demoTemplates = useMemo(
    () => sourceTemplates.filter((t) => t.SelectType === selectedSelectType),
    [sourceTemplates, selectedSelectType],
  );

  // group by Subtype → list of templates
  const subtypeMap = useMemo(() => {
    const map = Object.create(null); // subtype → [template, ...]
    [...demoTemplates].sort(orderTemplates).forEach((t) => {
      const key = t.Subtype?.trim() || "";
      (map[key] = map[key] || []).push(t);
    });
    return map;
  }, [demoTemplates]);

  const subtypeKeys = useMemo(
    () => Object.keys(subtypeMap).sort((a, b) => orderTemplates(subtypeMap[a][0], subtypeMap[b][0])),
    [subtypeMap],
  );

  const targetCompanies = useMemo(
    () => companies.filter((c) => c.id !== sourceCompany),
    [companies, sourceCompany],
  );

  const isAllCompaniesTarget = targetCompany === ALL_COMPANIES_TARGET;
  const selectedTargetCompanies = useMemo(
    () => targetCompanies.filter(company => !excludedCompanyIds.has(company.id)),
    [targetCompanies, excludedCompanyIds],
  );
  const destination = targetCompanies.find(c => c.id === targetCompany);
  const rankNames = isRank && destination ? destination.rankNames : [];
  const selectedInOrder = subtypeKeys.filter(sub => checkedSubtypes.has(sub));
  const rankMatches = useMemo(() => isRank && destination
    ? matchedNames(destination, subtypeKeys, new Set(subtypeKeys)) : new Map(),
    [isRank, destination, subtypeKeys]);
  const useCompanyRanks = isRank && isAllCompaniesTarget && matchAllRanks;
  const companyPlans = useMemo(() => selectedTargetCompanies.map(company => {
    const names = useCompanyRanks ? matchedNames(company, subtypeKeys, checkedSubtypes) : new Map();
    const duplicate = new Set(Array.from(names.values(), rankKey)).size !== names.size;
    return { company, names, duplicate };
  }), [useCompanyRanks, selectedTargetCompanies, subtypeKeys, checkedSubtypes]);
  const hasDuplicateRanks = companyPlans.some(plan => plan.duplicate);
  const planCount = companyPlans.filter(plan => plan.names.size).length;
  const plannedTotal = companyPlans.reduce((sum, plan) =>
    sum + Array.from(plan.names.keys()).reduce((n, sub) => n + subtypeMap[sub].length, 0), 0);

  const toggleTargetCompany = useCallback(id => {
    setExcludedCompanyIds(previous => {
      const next = new Set(previous);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
    setCopyResult(null);
  }, []);

  // ── checkbox handlers ────────────────────────────────────────────────────────
  const toggleSubtype = useCallback((key) => {
    setCheckedSubtypes((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
    setCopyResult(null);
  }, []);

  const toggleAll = useCallback(() => {
    setCheckedSubtypes((prev) =>
      prev.size === subtypeKeys.length ? new Set() : new Set(subtypeKeys),
    );
    setCopyResult(null);
  }, [subtypeKeys]);

  // ── copy ─────────────────────────────────────────────────────────────────────
  const runCopy = useCallback(async (subtypesToCopy, destinations) => {
    if (!sourceCompany || !selectedSelectType || !targetCompany || targetCompany === sourceCompany) return;
    if (isAllCompaniesTarget && selectedTargetCompanies.length === 0) return;
    setCopying(true);
    setCopyResult(null);

    let copied = 0;
    let skippedDuplicate = 0;
    let skippedKits = 0;
    const errors = [];

    // Collect all templates for the subtypes being copied once.
    const toBeCopied = [];
    for (const sub of subtypeKeys) {
      if (subtypesToCopy.has(sub)) toBeCopied.push(...subtypeMap[sub]);
    }
    toBeCopied.sort(orderTemplates);

    if (isAllCompaniesTarget) {
      const received = new Set();
      try {
        // One fresh read for this SelectType, then group duplicate keys by company.
        // This keeps the bulk action fresh without running one Firestore query per company.
        const freshSnap = await getDocs(
          query(
            collection(db, COLLECTIONS.MLMTEMPLATE),
            where("SelectType", "==", selectedSelectType),
          ),
        );

        const existingKeysByCompany = new Map();
        const existingRanks = new Map();
        freshSnap.docs.forEach((d) => {
          const data = d.data();
          const companyId = data.Company;
          if (!companyId) return;
          if (useCompanyRanks) {
            if (!existingRanks.has(companyId)) existingRanks.set(companyId, { names: new Set(), kits: new Set() });
            const prior = existingRanks.get(companyId);
            prior.names.add(rankKey(data.Subtype));
            prior.kits.add(kitKey(data));
          }
          if (!existingKeysByCompany.has(companyId)) {
            existingKeysByCompany.set(companyId, new Set());
          }
          existingKeysByCompany.get(companyId).add(
            `${(data.Subtype || "").trim()}__${data.serial ?? ""}`,
          );
        });

        for (const { company, names } of companyPlans) {
          if (useCompanyRanks && !names.size) continue;
          const prior = existingRanks.get(company.id);
          const existingKeys = existingKeysByCompany.get(company.id) || new Set();
          existingKeysByCompany.set(company.id, existingKeys);

          for (const t of toBeCopied) {
            const sourceName = (t.Subtype || "").trim();
            if (useCompanyRanks && !names.has(sourceName)) continue;
            const finalSubtype = useCompanyRanks ? names.get(sourceName) : sourceName;
            if (prior && (prior.names.has(rankKey(finalSubtype)) || isExistingKit(t, prior.kits))) {
              skippedKits++;
              continue;
            }
            const dupKey = `${finalSubtype}__${t.serial ?? ""}`;
            if (existingKeys.has(dupKey)) {
              skippedDuplicate++;
              continue;
            }

            try {
              const rest = prepareCopy(t, finalSubtype, rankArt);
              const created = await addDoc(collection(db, COLLECTIONS.MLMTEMPLATE), {
                ...rest,
                Subtype: finalSubtype,
                Company: company.id,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              rememberTemplateChange(created.id, { ...rest, Subtype: finalSubtype, Company: company.id,
                createdAt: new Date(), updatedAt: new Date() }, "added");
              existingKeys.add(dupKey);
              received.add(company.id);
              copied++;
            } catch (err) {
              console.error("Copy failed for", t.id, "to", company.id, err);
              errors.push(`${company.id}:${t.id}`);
            }
          }
        }
      } catch (err) {
        console.error("Bulk pre-copy query failed", err);
        errors.push("bulk-pre-query-failed");
      }

      if (copied) setRankArt(NO_RANK_ART);
      setCopyResult({
        artworkSummary,
        copied,
        skipped: skippedDuplicate,
        errors,
        skippedKits,
        companies: received.size,
        unmatchedCompanies: useCompanyRanks ? selectedTargetCompanies.length - planCount : 0,
      });
      setCopying(false);
      return;
    }

    try {
      // Fresh query at copy-time so we never rely on stale React state
      const freshSnap = await getDocs(
        query(
          collection(db, COLLECTIONS.MLMTEMPLATE),
          where("Company",    "==", targetCompany),
          where("SelectType", "==", selectedSelectType),
        ),
      );
      // Check the requested names and serials using the same snapshot, before any write.
      const existingNames = new Set();
      const existingKits = new Set();
      const nameKey = name => rankMatches.size ? rankKey(name) : name;
      const existingKeys = new Set();
      for (const doc of freshSnap.docs) {
        const data = doc.data();
        const name = (data.Subtype || "").trim();
        existingNames.add(nameKey(name));
        if (rankMatches.size) existingKits.add(kitKey(data));
        existingKeys.add(JSON.stringify([name, String(data.serial ?? "")]));
      }
      if ([...destinations.values()].some(name => name && existingNames.has(nameKey(name)))) {
        setCopying(false);
        return { taken: existingNames };
      }

      for (const t of toBeCopied) {
        const originalSubtype = (t.Subtype || "").trim();
        const finalSubtype = destinations.get(originalSubtype);
        if (rankMatches.get(originalSubtype) === finalSubtype && isExistingKit(t, existingKits)) {
          skippedKits++;
          continue;
        }

        const dupKey = JSON.stringify([finalSubtype, String(t.serial ?? "")]);
        if (existingKeys.has(dupKey)) {
          skippedDuplicate++;
          continue;
        }
        try {
          const rest = prepareCopy(t, finalSubtype, rankArt);
          const created = await addDoc(collection(db, COLLECTIONS.MLMTEMPLATE), {
            ...rest,
            Subtype: finalSubtype,
            Company: targetCompany,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          rememberTemplateChange(created.id, { ...rest, Subtype: finalSubtype, Company: targetCompany,
            createdAt: new Date(), updatedAt: new Date() }, "added");
          // Mark as inserted so duplicate within same batch is also caught
          existingKeys.add(dupKey);
          copied++;
        } catch (err) {
          console.error("Copy failed for", t.id, err);
          errors.push(t.id);
        }
      }
    } catch (err) {
      console.error("Pre-copy query failed", err);
      setCopying(false);
      return { checkFailed: true };
    }

    if (copied) setRankArt(NO_RANK_ART);
    setCopyResult({ copied, skipped: skippedDuplicate, skippedKits, errors, artworkSummary });
    setCopying(false);
  }, [sourceCompany, targetCompany, subtypeMap, subtypeKeys, selectedSelectType, isAllCompaniesTarget, selectedTargetCompanies, rankArt, artworkSummary, companyPlans, useCompanyRanks, planCount, rankMatches]);

  const handleCopy = useCallback(async () => {
    if (!sourceCompany || !selectedSelectType || !targetCompany || checkedSubtypes.size === 0 || targetCompany === sourceCompany) return;

    if (isAllCompaniesTarget) {
      if (selectedTargetCompanies.length === 0 || hasDuplicateRanks || (useCompanyRanks && !plannedTotal)) return;
      const confirmed = window.confirm(
        (useCompanyRanks
          ? `Copy up to ${plannedTotal} templates to ${planCount} of ${selectedTargetCompanies.length} companies using saved ranks? Positions without a match and existing duplicates will be skipped.`
          : `Copy the selected templates to ${selectedTargetCompanies.length} selected companies? Existing duplicates (same subtype + serial) will be skipped.`) +
        (artworkSummary ? "\n\n" + artworkSummary : ""),
      );
      if (!confirmed) return;
      await runCopy(checkedSubtypes);
      return;
    }

    setCopyResult(null);
    setShowNames(true);
  }, [sourceCompany, targetCompany, checkedSubtypes, selectedSelectType, runCopy, isAllCompaniesTarget, selectedTargetCompanies.length, artworkSummary, hasDuplicateRanks, useCompanyRanks, plannedTotal, planCount]);

  const selectedCount = useMemo(
    () =>
      [...checkedSubtypes].reduce(
        (sum, sub) => sum + (subtypeMap[sub]?.length || 0),
        0,
      ),
    [checkedSubtypes, subtypeMap],
  );

  const targetName = useMemo(
    () =>
      isAllCompaniesTarget
        ? `${selectedTargetCompanies.length} selected companies`
        : companies.find((c) => c.id === targetCompany)?.name || "",
    [companies, targetCompany, isAllCompaniesTarget, selectedTargetCompanies.length],
  );

  // ── render ───────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="h-14 rounded-xl bg-gray-100 dark:bg-gray-800 animate-pulse" />
        ))}
      </div>
    );
  }

  if (fetchError) {
    return (
      <div className="p-4 md:p-6 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 text-red-600 dark:text-red-400 text-sm">
          <TriangleThunderbolt className="w-4 h-4 flex-shrink-0" />
          {fetchError}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-6">

      {/* Header */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => navigate("/templates")}
          className="w-9 h-9 flex items-center justify-center rounded-xl text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1
            className="text-xl font-bold text-gray-900 dark:text-white"
            style={{ fontFamily: "'Syne', sans-serif" }}
          >
            Copy Designs Between Companies
          </h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Copy designs from any source company into a different company
          </p>
        </div>
      </div>

      {/* Source company picker */}
      <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-5 space-y-3">
        <FieldLabel required>Copy From Company</FieldLabel>
        <SearchableSelect
          value={sourceCompany}
          disabled={copying}
          onChange={(e) => {
            const next = e.target.value;
            setSourceCompany(next);
            setMatchAllRanks(false);
            setRankArt(NO_RANK_ART);
            setSelectedSelectType("");
            setCheckedSubtypes(new Set());
            setTargetCompany(previous => previous === ALL_COMPANIES_TARGET ? previous : "");
            setExcludedCompanyIds(new Set());
            setCopyResult(null);
            setShowNames(false);
          }}
          className={selectCls}
        >
          <option value="">Select source company…</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SearchableSelect>
      </div>

      {source && (
        <>
          {/* Actual design types stored for this source company */}
          <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-5 space-y-3">
            <FieldLabel required>Design Type to Copy</FieldLabel>
            {availableTypes.length === 0 ? (
              <p className="text-sm text-gray-500">No MLM designs found in {source.name}.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {availableTypes.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    disabled={copying}
                    onClick={() => {
                      setSelectedSelectType(t.value);
                      setMatchAllRanks(false);
                      setRankArt(NO_RANK_ART);
                      setCheckedSubtypes(new Set());
                      setCopyResult(null);
                      setShowNames(false);
                    }}
                    className={`px-4 py-2 rounded-xl text-sm font-semibold border transition-all ${
                      selectedSelectType === t.value
                        ? "bg-violet-600 text-white border-violet-600 shadow-lg shadow-violet-500/20"
                        : "border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800"
                    }`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {selectedSelectType && (
            <>
              <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-violet-50 dark:bg-violet-500/10 border border-violet-100 dark:border-violet-500/20">
                <IconCopy className="w-5 h-5 text-violet-600 dark:text-violet-400" />
                <div className="text-sm">
                  <p className="font-semibold text-violet-800 dark:text-violet-300">Source: {source.name}</p>
                  <p className="text-violet-600/70 dark:text-violet-400/60 text-xs">
                    {demoTemplates.length} designs · {subtypeKeys.length} subtypes
                  </p>
                </div>
              </div>
              {demoTemplates.length === 0 && (
                <div className="p-6 rounded-2xl border border-gray-100 dark:border-gray-800 text-center text-sm text-gray-400">
                  No designs in this category for {source.name}.
                </div>
              )}
          {/* Target company selector */}
          {subtypeKeys.length > 0 && (
            <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-5 space-y-3">
              <FieldLabel required>Copy To Company</FieldLabel>
              <div className="relative">
                <SearchableSelect
                  value={targetCompany}
                  disabled={copying}
                  onChange={(e) => {
                    const next = e.target.value;
                    const target = targetCompanies.find(c => c.id === next);
                    // If Select All was used before choosing a company, trim the selection to its rank count.
                    if (isRank && target?.rankNames.length && checkedSubtypes.size === subtypeKeys.length) {
                      setCheckedSubtypes(new Set(subtypeKeys.slice(0, target.rankNames.length)));
                    }
                    setTargetCompany(next);
                    setMatchAllRanks(false);
                    setRankArt(NO_RANK_ART);
                    if (e.target.value === ALL_COMPANIES_TARGET) setExcludedCompanyIds(new Set());
                    setCopyResult(null);
                  }}
                  className={selectCls}
                >
                  <option value="">Select target company…</option>
                  <option value={ALL_COMPANIES_TARGET}>
                    Copy to All Companies ({targetCompanies.length})
                  </option>
                  {targetCompanies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </SearchableSelect>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              </div>
              {isRank && targetCompany && (
                <RankArtChoices value={rankArt} disabled={copying}
                  onChange={next => { setRankArt(next); setCopyResult(null); }} />
              )}
              {isRank && isAllCompaniesTarget && (
                <div className="space-y-2 rounded-xl border border-violet-100 bg-violet-50/60 p-3 dark:border-violet-900 dark:bg-violet-950/30">
                  <label className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-gray-100">
                    <input type="checkbox" className="h-4 w-4 accent-violet-600" disabled={copying}
                      checked={matchAllRanks}
                      onChange={e => { setMatchAllRanks(e.target.checked); setCopyResult(null); }} />
                    Use each company’s ranks
                  </label>
                  <p className="text-xs leading-5 text-gray-600 dark:text-gray-300">
                    {useCompanyRanks
                      ? "Only matched positions are copied. Companies with no matching ranks are skipped."
                      : "Turn on to use each company’s saved names and limit copies to its rank count."}
                  </p>
                  {useCompanyRanks && (
                    <details className="text-xs">
                      <summary className="cursor-pointer font-semibold text-violet-700 dark:text-violet-300">
                        {plannedTotal} templates across {planCount} of {selectedTargetCompanies.length} companies · Review matches
                      </summary>
                      <div className="mt-2 max-h-56 space-y-1 overflow-y-auto">
                        {companyPlans.map(({ company, names, duplicate }) => (
                          <details key={company.id} className="rounded-lg bg-white p-2 dark:bg-gray-800">
                            <summary className="cursor-pointer break-words">
                              {company.name} · {duplicate ? "Duplicate rank names" : names.size + " matched of " + company.rankNames.length + " ranks"}
                            </summary>
                            {Array.from(names, ([sub, name]) => (
                              <p key={sub} className="mt-1 break-words">{serialLabel(subtypeMap[sub])} {sub} → {name}</p>
                            ))}
                          </details>
                        ))}
                      </div>
                    </details>
                  )}
                  {hasDuplicateRanks && <p className="text-xs text-red-600 dark:text-red-300" role="alert">
                    {companyPlans.filter(plan => plan.duplicate).map(plan => plan.company.name).join(", ")} · Duplicate rank names. Deselect the company or copy it separately to edit names.
                  </p>}
                </div>
              )}
              {isAllCompaniesTarget && (
                <CompanyMultiSelect companies={targetCompanies} excludedIds={excludedCompanyIds}
                  onToggle={toggleTargetCompany} disabled={copying}
                  onSelectAll={() => { setExcludedCompanyIds(new Set()); setCopyResult(null); }}
                  onDeselectAll={() => { setExcludedCompanyIds(new Set(targetCompanies.map(company => company.id))); setCopyResult(null); }} />
              )}
              {isRank && destination && !rankNames.length && (
                <p className="text-xs text-amber-700 dark:text-amber-300">No saved ranks. You can enter subtype names in the next step.</p>
              )}
              {targetCompany && !useCompanyRanks && (!isRank || isAllCompaniesTarget || rankNames.length > 0) && (
                <p className="text-xs text-gray-400">
                  {isAllCompaniesTarget ? (
                    <>
                      Copies will be created under <span className="font-semibold text-violet-500">{targetName}</span>, excluding the source company. Existing duplicates (same subtype + serial) are skipped automatically.
                    </>
                  ) : (
                    <>
                      You can edit the subtype name for <span className="font-semibold text-violet-500">{targetName}</span> in the next step.
                    </>
                  )}
                </p>
              )}
            </div>
          )}

          {/* Subtype checkboxes */}
          {subtypeKeys.length > 0 && (
            <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-5 space-y-4">
              {/* Section header + select all */}
              <div className="flex items-center justify-between">
                <FieldLabel>Select Subtypes to Copy</FieldLabel>
                <button
                  type="button"
                  onClick={toggleAll}
                  disabled={copying}
                  className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline"
                >
                  {checkedSubtypes.size === subtypeKeys.length
                    ? "Deselect All"
                    : "Select All"}
                </button>
              </div>

              {rankNames.length > 0 && (
                <FirstSubtypes key={JSON.stringify([targetCompany, selectedSelectType])}
                  keys={subtypeKeys} ranks={rankNames} checked={checkedSubtypes} disabled={copying}
                  choose={keys => { setCheckedSubtypes(new Set(keys)); setCopyResult(null); }} />
              )}
              <div className="max-h-[26rem] space-y-2 overflow-y-auto overscroll-contain pr-1">
                {subtypeKeys.map((sub) => {
                  const count   = subtypeMap[sub].length;
                  const checked = checkedSubtypes.has(sub);
                  return (
                    <label
                      key={sub}
                      className={`flex items-center gap-2 px-3 py-3 sm:gap-3 sm:px-4 rounded-xl border cursor-pointer select-none transition-all focus-within:ring-2 focus-within:ring-inset focus-within:ring-violet-400 ${
                        checked
                          ? "bg-violet-50 dark:bg-violet-500/10 border-violet-200 dark:border-violet-500/30"
                          : "border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/60"
                      }`}
                    >
                      {/* custom checkbox */}
                      <span
                        className={`w-5 h-5 rounded-md border-2 flex items-center justify-center flex-shrink-0 transition-all ${
                          checked
                            ? "bg-violet-600 border-violet-600"
                            : "border-gray-300 dark:border-gray-600"
                        }`}
                      >
                        {checked && (
                          <svg
                            className="w-3 h-3 text-white"
                            fill="none"
                            viewBox="0 0 12 12"
                            stroke="currentColor"
                            strokeWidth={2.5}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M2 6l3 3 5-5"
                            />
                          </svg>
                        )}
                      </span>
                      <input
                        type="checkbox"
                        disabled={copying}
                        className="sr-only"
                        checked={checked}
                        onChange={() => toggleSubtype(sub)}
                      />
                      <span className="max-w-[25%] shrink-0 break-words text-xs font-semibold tabular-nums text-violet-700 dark:text-violet-300">
                        {serialLabel(subtypeMap[sub])}
                      </span>
                      <span className="min-w-0 flex-1 break-words text-sm font-medium text-gray-800 dark:text-gray-200">
                        <span>{sub || "(no subtype)"}</span>
                        {rankNames.length > 0 && (
                          <span className="mt-0.5 block text-xs font-normal text-gray-500 dark:text-gray-400">
                            {rankMatches.has(sub) ? "→ " + rankMatches.get(sub) : "No matching rank"}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                        {count}<span className="sr-only sm:not-sr-only"> template{count !== 1 ? "s" : ""}</span>
                      </span>
                    </label>
                  );
                })}
              </div>

              {/* selection summary */}
              {checkedSubtypes.size > 0 && (
                <p className="text-xs text-violet-600 dark:text-violet-400 font-medium">
                  {checkedSubtypes.size} subtype{checkedSubtypes.size !== 1 ? "s" : ""} selected
                  · {selectedCount} template{selectedCount !== 1 ? "s" : ""}
                  {rankNames.length > 0 && selectedInOrder.some(sub => !rankMatches.has(sub)) && (
                    <span className="mt-1 block text-amber-700 dark:text-amber-300">Unmatched rows start unchecked in the name review.</span>
                  )}
                </p>
              )}
            </div>
          )}

          {showNames && !isAllCompaniesTarget && (
            <SubtypeNameDialog
              selected={selectedInOrder}
              rankMatches={rankMatches}
              rankNames={rankNames}
              groups={subtypeMap}
              targetName={targetName}
              artworkSummary={artworkSummary}
              copying={copying}
              onCopy={names => runCopy(new Set(names.keys()), names)}
              onCancel={() => setShowNames(false)}
            />
          )}

          {/* Result banner */}
          {copyResult && (
            <div className={`flex items-start gap-3 p-4 rounded-xl border text-sm ${
              copyResult.errors.length > 0
                ? "bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/20 text-red-600 dark:text-red-400"
                : "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-400"
            }`}>
              {copyResult.errors.length === 0
                ? <CircleCheck className="w-4 h-4 flex-shrink-0 mt-0.5" />
                : <TriangleThunderbolt className="w-4 h-4 flex-shrink-0 mt-0.5" />
              }
              <div className="space-y-1">
                {copyResult.copied > 0 && (
                  <p>
                    ✅ <strong>{copyResult.copied}</strong> template{copyResult.copied !== 1 ? "s" : ""} copied
                    to <strong>{copyResult.companies ? `${copyResult.companies} ${copyResult.companies === 1 ? "company" : "companies"}` : targetName}</strong>.
                  </p>
                )}
                {copyResult.copied > 0 && copyResult.artworkSummary && (
                  <p className="text-xs font-medium">{copyResult.artworkSummary}</p>
                )}
                {copyResult.unmatchedCompanies > 0 && (
                  <p>{copyResult.unmatchedCompanies} companies had no matching ranks.</p>
                )}
                {copyResult.skippedKits > 0 && (
                  <p className="text-amber-700 dark:text-amber-300">
                    {copyResult.skippedKits} skipped because the rank name or original kit already exists.
                  </p>
                )}
                {copyResult.skipped > 0 && (
                  <p className="text-amber-600 dark:text-amber-400">
                    ⚠ {copyResult.skipped} skipped — already exist in {targetName} (same subtype + serial).
                  </p>
                )}
                {copyResult.errors.length > 0 && (
                  <p>
                    ❌ {copyResult.errors.length} failed to copy. Check console for details.
                  </p>
                )}
                {copyResult.copied > 0 && copyResult.errors.length === 0 && (
                  <button
                    onClick={() => navigate("/templates")}
                    className="text-xs font-semibold underline underline-offset-2 mt-1 block"
                  >
                    Go to Templates →
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Action buttons */}
          {subtypeKeys.length > 0 && (
            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => navigate("/templates")}
                className="px-5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCopy}
                disabled={
                  copying ||
                  checkedSubtypes.size === 0 ||
                  !targetCompany ||
                  (isAllCompaniesTarget && selectedTargetCompanies.length === 0) ||
                  (useCompanyRanks && (!plannedTotal || hasDuplicateRanks))
                }
                className="flex min-w-0 items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors shadow-lg shadow-violet-500/20"
              >
                {copying ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Copying…
                  </>
                ) : (
                  <>
                    <IconCopy className="w-4 h-4" />
                    {useCompanyRanks ? `Copy ${plannedTotal} to ${planCount} ${planCount === 1 ? "company" : "companies"}` : isAllCompaniesTarget
                      ? `Copy ${selectedCount > 0 ? `${selectedCount} Template${selectedCount !== 1 ? "s" : ""}` : "Selected"} to All Companies`
                      : `Copy ${selectedCount > 0 ? `${selectedCount} Template${selectedCount !== 1 ? "s" : ""}` : "Selected"}`}
                  </>
                )}
              </button>
            </div>
          )}
            </>
          )}
        </>
      )}
    </div>
  );
}
