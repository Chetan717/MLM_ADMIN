import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "@gravity-ui/icons";
import "./FiveRows.css";

export const PAGE_SIZE = 5;
export function FiveNav({ index, total, prev, next, busy, message, reset }) {
  return <div className="mlm-pager">
    <span role="status">{busy ? "Loading…" : message || "5 per page"}</span>
    <div>
      {reset && <button type="button" onClick={reset} disabled={busy}>Refresh</button>}
      <button type="button" onClick={prev} disabled={busy || !prev} aria-label="Previous page"><ChevronLeft width={14}/> Back</button>
      <span>Page {index+1}{total ? " / "+total : ""}</span>
      <button type="button" onClick={next} disabled={busy || !next} aria-label="Next page">Next <ChevronRight width={14}/></button>
    </div>
  </div>;
}

// In-memory pages for reports and complete lists already delivered by an API.
export function useFiveRows(rows, scope = "") {
  const [page, setPage] = useState(0);
  const total = Math.ceil(rows.length / PAGE_SIZE);
  const index = Math.max(0, Math.min(page, total - 1));
  const offset = index * PAGE_SIZE;
  useEffect(()=>setPage(0), [scope]);
  useEffect(()=>{ if (page !== index) setPage(index); }, [page,index]);
  return { rows:rows.slice(offset, offset+PAGE_SIZE), offset, setPage,
    nav:total>1 ? <FiveNav index={index} total={total} prev={index ? ()=>setPage(index-1) : null}
      next={index+1 < total ? ()=>setPage(index+1) : null} /> : null };
}
