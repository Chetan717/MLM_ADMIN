import { trackActivity } from "../../Utils/adminActivity.js";
import { useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../../Firebase";

const fetchIssues = httpsCallable(functions, "panelPaymentReviewIssues");
const settlementPage = httpsCallable(functions, "panelSettlementReport");
const repairCredit = httpsCallable(functions, "panelRepairVideoCredits");
const when = value => new Date(value).toLocaleString("en-IN", {timeZone:"Asia/Kolkata"});
const reasons = {pending:"Captured, access missing", missingCredits:"Missing video credits",
  refundMismatch:"Refund mismatch", unmatched:"Unmatched payment"};
const input = "border rounded-lg px-2 py-1.5";
const amount = (n,currency) => new Intl.NumberFormat("en-IN",{style:"currency",currency}).format(n/100);

export function RepairCredits({purchaseId,onDone}) {
  const [credits,setCredits] = useState("");
  const [evidence,setEvidence] = useState("");
  const [busy,setBusy] = useState(false), [message,setMessage] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await repairCredit({purchaseId,credits:Number(credits),evidence:evidence.trim()});
      trackActivity("repair", "payments");
      setMessage("Original credit allowance restored.");
      await onDone();
    } catch (err) { setMessage(err.message || "Credit repair failed."); }
    finally { setBusy(false); }
  }
  return <form className="space-y-2 mt-2" onSubmit={submit}>
    <label className="block">Credits promised at purchase <input className={input} type="number" min="1" step="1" required value={credits} onChange={e=>setCredits(e.target.value)}/></label>
    <label className="block">Original offer or support reference <input className={input} minLength={12} maxLength={500} required value={evidence} onChange={e=>setEvidence(e.target.value)}/></label>
    <button className={input} disabled={busy}>Restore missing credits</button>{message && <p role="status">{message}</p>}
  </form>;
}

export default function PaymentReview({review,master,onRefresh,onReconcile}) {
  const [date,setDate] = useState(new Date(Date.now()+19800000).toISOString().slice(0,10));
  const [page,setPage] = useState(null), [busy,setBusy] = useState(false), [error,setError] = useState("");
  const version = useRef(0);
  async function load(skip=0) {
    const v = ++version.current;
    setBusy(true); setError("");
    try {
      const {data} = await settlementPage({date,skip});
      if (version.current === v) setPage(old=>({...data,items:[...(skip && old ? old.items : []),...data.items]}));
    } catch (e) {if (version.current === v) setError(e.message || "Settlement report unavailable.");}
    finally {if (version.current === v) setBusy(false);}
  }
  const [cases,setCases] = useState(review), [caseError,setCaseError] = useState("");
  const issueVersion=useRef(0), [loadingIssues,setLoadingIssues]=useState(false);
  useEffect(()=>{issueVersion.current++;setCases(review);setCaseError("");setLoadingIssues(false);},[review]);
  async function moreCases() {
    if (!cases?.nextIssues || loadingIssues) return;
    const v=++issueVersion.current;
    setLoadingIssues(true);
    try {
      const {data}=await fetchIssues({cursor:cases.nextIssues});
      if (v===issueVersion.current) setCases(old=>({...data,issues:[...new Map([...old.issues,...data.issues].map(row=>[row.paymentId,row])).values()]}));
    } catch(e){if(v===issueVersion.current)setCaseError(e.message);}
    finally{if(v===issueVersion.current)setLoadingIssues(false);}
  }
  const report=review?.report;
  return <section className="space-y-3 rounded-xl border p-4">
    <h2 className="font-bold">Payment recovery</h2>
    {report ? <div className="text-sm">
      <p>Provider payment dates (IST) {when(report.from*1000)} – {when(report.to*1000)}. Last scan {when(report.completedAtMs)}.</p>
      <p>Eligible captures {report.captures} · Benefits delivered {report.delivered} · Missing credits {report.missingCredits} · Refund mismatches {report.refundMismatch}</p>
      <p>Delivered within 2 minutes {report.withinTwoMinutes} / {report.timed} purchases with capture timing. Captures without verified timing {Math.max(0,report.captures-report.timed)}.</p>
    </div> : <p className="text-sm">Awaiting the first completed provider scan.</p>}
    {cases?.issues?.length > 0 && <div><h3 className="font-semibold">Latest cases for review</h3>
      {cases.issues.map(row=><details className="p-2 border-b text-sm" key={row.paymentId}>
        <summary>{reasons[row.kind]} · {row.paymentId} · {amount(row.amountPaise,row.currency || "INR")}</summary>
        <p className="break-all">{row.purchaseId} · {row.orderId}</p>
        {row.providerCreatedAtMs > 0 && <p>Payment created {when(row.providerCreatedAtMs)} IST</p>}
        {master && (row.kind==="missingCredits" ? <RepairCredits purchaseId={row.purchaseId} onDone={onRefresh}/> :
          <button className={input} onClick={()=>onReconcile({id:row.purchaseId,orderId:row.orderId})}>Reconcile purchase</button>)}
      </details>)}{cases.nextIssues && <button className={input} disabled={loadingIssues} onClick={moreCases}>Load older cases</button>}{caseError && <p role="alert">{caseError}</p>}</div>}
    {master && <details><summary className="font-semibold">Razorpay merchant settlement report</summary>
      <p className="text-sm my-2">Compare the settlement UTR with the bank statement. This report includes the whole merchant account.</p>
      <label>Report date (IST) <input className={input} type="date" value={date} onChange={e=>{version.current++;setDate(e.target.value);setPage(null);setBusy(false);setError("");}}/></label>
      <button className={input} disabled={!date || busy} onClick={()=>load()}>Load settlements</button>
      {error && <p role="alert">{error}</p>}
      {page && <div className="overflow-x-auto"><table className="text-sm"><thead><tr>
        {["Type / ID","Credit","Debit","Fee","Tax","Settlement / UTR"].map(v=><th className="p-2" key={v}>{v}</th>)}
      </tr></thead><tbody>{page.items.map((r,i)=><tr key={r.type+r.id+i}>
        <td>{r.type} · {r.id}</td>{[r.credit,r.debit,r.fee,r.tax].map((v,j)=><td className="p-2" key={j}>{amount(v,r.currency)}</td>)}<td>{r.settlementId} · {r.utr}</td>
      </tr>)}</tbody></table>{!page.items.length && <p>No settlement entries for this date.</p>}
      {page.next != null && <button className={input} disabled={busy} onClick={()=>load(page.next)}>Load more settlement entries</button>}</div>}
    </details>}
  </section>;
}
