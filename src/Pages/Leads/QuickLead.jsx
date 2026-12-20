import { useState, useRef, useEffect } from "react";
import { collection, query, or, where, limit, getDocsFromServer } from "firebase/firestore";
import { auth, db } from "../../../Firebase";
import { getAdminSession } from "../../Utils/adminSession";
import { COLLECTIONS } from "../../collections";
import { formatLastDownload } from "../../Utils/lastDownload";
import { phoneKeys } from "../../Utils/scaleReads.mjs";

// Deliberately isolated from bulk selections, exports, delete and assignment.
export default function QuickLead() {
  const [mobile,setMobile] = useState("");
  const [result,setResult] = useState(null);
  const seq = useRef(0);
  useEffect(() => () => { seq.current++; }, []);
  async function search(e) {
    e.preventDefault();
    if (result?.loading) return;
    const keys = phoneKeys(mobile);
    if (!keys.length) return setResult({message:"Enter a 10-digit Indian mobile number."});
    const id = ++seq.current, session = getAdminSession(), user = auth.currentUser;
    if (!session || !user) return setResult({message:"Please sign in again."});
    setResult({loading:true});
    const read = async (name, fields, size) => {
      const aliases = or(...fields.map(key => where(key,"in",keys)));
      const snap = await getDocsFromServer(query(collection(db, name), aliases, limit(size)));
      return snap.docs.map(d=>d.data());
    };
    try {
      const [people,profiles] = await Promise.all([
        read(COLLECTIONS.USERS,["mobileNo","mobile","phone"],2),
        read(COLLECTIONS.MLMPROFILES,["mobile","mobileNo"],5)
      ]);
      if (id !== seq.current) return;
      if (user !== auth.currentUser || session !== getAdminSession()) throw Error("session changed");
      if (!people.length && !profiles.length) return setResult({message:"No exact match. Try the full list for older number formats."});
      if (people.length > 1) return setResult({message:"Several records match. Open the full list to verify them."});
      setResult({
        name: people[0]?.name || profiles[0]?.fullName || profiles[0]?.name || keys[0],
        summary: people.length ? "Last download · "+formatLastDownload(people[0].lastDownloadAt) : "Profile only",
        companies: profiles.map(p=>[p.companyName,p.designation].filter(Boolean).join(" · ")).filter(Boolean),
      });
    } catch {
      if (id === seq.current) setResult({message:"Quick search unavailable. Retry or open the full list."});
    }
  }
  return <section className="w-full max-w-md rounded-2xl border border-violet-100 bg-white p-4 text-left shadow-sm">
    <form onSubmit={search}>
      <label htmlFor="lead-mobile" className="text-sm font-semibold text-gray-800">Find one lead</label>
      <div className="mt-2 flex gap-2">
        <input id="lead-mobile" type="tel" inputMode="tel" autoComplete="off" placeholder="Mobile number" value={mobile}
          onChange={e=>{ setMobile(e.target.value); setResult(null); seq.current++; }} maxLength={18}
          disabled={result?.loading} className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2.5 text-base text-gray-900 focus:outline-violet-600" />
        <button type="submit" disabled={result?.loading || !mobile.trim()} className="rounded-xl bg-violet-600 px-4 font-semibold text-white disabled:opacity-50">{result?.loading ? "Searching…" : "Search"}</button>
      </div>
    </form>
    <div role="status" className="mt-3 break-words text-sm text-gray-600">
      {!result ? "Search by phone without loading all users." : result.loading ? "Looking up this number…" :
        result.message || <><strong className="text-gray-900">{result.name}</strong><p>{result.summary}</p>
          {result.companies.map((line,i)=><p key={i}>{line}</p>)}
          {result.companies.length === 5 && <p>Showing the first five profiles.</p>}</>}
    </div>
  </section>;
}
