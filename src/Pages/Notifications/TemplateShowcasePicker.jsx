import { useEffect, useMemo, useState } from "react";
import { readAdminTemplates } from "../../Utils/adminTemplateReads";
import { GENERAL_SELECT_TYPES, MLM_SELECT_TYPES } from "../Templates/Constant";
import { normalizeNotificationImageUrl } from "./notificationImage";

const typeLabels = new Map(
  [...GENERAL_SELECT_TYPES, ...MLM_SELECT_TYPES].map(({ value, name }) => [value, name]),
);
const typeLabel = (value) => typeLabels.get(value) || String(value || "").replaceAll("_", " ");
const searchText = (value) => String(value ?? "").toLowerCase().replaceAll("_", " ");
const PAGE_SIZE = 18;
const control = "w-full rounded-lg border p-2 text-sm dark:border-gray-700 dark:bg-gray-950";

function showcaseRows(templates) {
  const rows = [];
  for (const template of templates) {
    let imageUrl;
    try {
      imageUrl = normalizeNotificationImageUrl(template.Showcase_url);
    } catch {
      continue;
    }
    if (!imageUrl) continue;

    const { id, MainType, SelectType, Subtype, serial, Company } = template;
    const label = Subtype || typeLabel(SelectType) || id;
    const detail = [MainType, typeLabel(SelectType), serial != null && serial !== "" ? `#${serial}` : ""]
      .filter(Boolean).join(" · ");
    rows.push({
      id, imageUrl, label, detail, mainType: MainType, selectType: SelectType,
      search: searchText([label, detail, SelectType, Company, id].join(" ")),
    });
  }
  return rows;
}

export default function TemplateShowcasePicker({ onSelect }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [mainType, setMainType] = useState("");
  const [selectType, setSelectType] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);

  useEffect(() => {
    let active = true;
    readAdminTemplates().then((templates) => {
      if (active) setRows(showcaseRows(templates));
    }).catch(() => {
      if (active) setError("Could not load the template showcases.");
    });
    return () => { active = false; };
  }, [attempt]);

  const mainTypes = useMemo(() =>
    [...new Set((rows || []).map((row) => row.mainType).filter(Boolean))].sort(), [rows]);
  const category = useMemo(() =>
    (rows || []).filter((row) => !mainType || row.mainType === mainType), [rows, mainType]);
  const types = useMemo(() =>
    [...new Set(category.map((row) => row.selectType).filter(Boolean))]
      .sort((a, b) => typeLabel(a).localeCompare(typeLabel(b))), [category]);
  const matches = useMemo(() => {
    const terms = searchText(query).trim().split(/\s+/).filter(Boolean);
    return category.filter((row) =>
      (!selectType || row.selectType === selectType) && terms.every((term) => row.search.includes(term)));
  }, [category, query, selectType]);

  return (
    <section aria-label="Template showcases" className="space-y-3 rounded-xl border p-3 dark:border-gray-700">
      {error ? (
        <div role="alert" className="text-sm">
          {error} <button type="button" className="font-semibold text-violet-600"
            onClick={() => { setError(""); setAttempt((n) => n + 1); }}>Retry</button>
        </div>
      ) : rows === null ? (
        <p role="status" className="text-sm text-gray-500">Loading showcases…</p>
      ) : (
        <>
          <input type="search" aria-label="Search template showcases" className={control}
            placeholder="Search by subtype, type, serial or template ID" value={query}
            onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
            onChange={(event) => { setQuery(event.target.value); setLimit(PAGE_SIZE); }} />
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-medium">Main type
              <select className={control} value={mainType} onChange={(event) => {
                setMainType(event.target.value); setSelectType(""); setLimit(PAGE_SIZE);
              }}>
                <option value="">All main types</option>
                {mainTypes.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium">Template type
              <select className={control} value={selectType} onChange={(event) => {
                setSelectType(event.target.value); setLimit(PAGE_SIZE);
              }}>
                <option value="">All template types</option>
                {types.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
              </select>
            </label>
          </div>
          {matches.length ? (
            <>
              <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
                {matches.slice(0, limit).map((item) => (
                  <button key={item.id} type="button" onClick={() => onSelect(item.imageUrl)}
                    className="min-w-0 rounded-lg border p-2 text-left hover:border-violet-500 focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-gray-700">
                    <img src={item.imageUrl} alt="" loading="lazy" className="h-20 w-full rounded bg-gray-100 object-contain dark:bg-gray-950" />
                    <span className="mt-1 block break-words text-xs font-semibold">{item.label}</span>
                    <span className="block text-xs text-gray-500">{item.detail}</span>
                  </button>
                ))}
              </div>
              {matches.length > limit && (
                <button type="button" className="text-sm font-semibold text-violet-600"
                  onClick={() => setLimit((n) => n + PAGE_SIZE)}>Show more ({matches.length - limit})</button>
              )}
            </>
          ) : (
            <p role="status" className="text-sm text-gray-500">
              {rows.length ? "No showcases match your search or filters." : "No templates have a usable showcase image."}
            </p>
          )}
        </>
      )}
    </section>
  );
}
