import {rankGraphicCount} from "../Pages/Templates/rankGraphicGroups.js";
import {useCallback, useEffect, useRef, useState} from "react";
import {collection, documentId, getDocs, limit, orderBy, query, startAfter, where} from "firebase/firestore";
import {auth, db} from "../../Firebase";
import {COLLECTIONS} from "../collections";
import {useActiveAdminTab} from "../Context/AdminTabContext";
import {adminSavedChanges} from "../Utils/adminSavedChanges";
import {FiveNav, PAGE_SIZE} from "./FiveRows";

const initial = () => ({index:0, rows:[], end:false, loaded:false, error:"", busy:true});
const rowOf = doc => ({...doc.data(),id:doc.id});

// No offsets, collection counts or lookahead reads. Keep only a few pages of full records.
// For exactly 5*N records, Next may issue one final empty query and stay on the last page.
export function useDocumentPages(name, { enabled=true, kind="", newest=false, project=rowOf } = {}) {
  const [page, setPage] = useState(initial);
  const cache = useRef(new Map());
  const starts = useRef([null]);
  const sequence = useRef(0);
  const loading = useRef(false);
  const read = useCallback(async (index, clear=false) => {
    if (!enabled || (loading.current && !clear)) return;
    if (clear) { cache.current.clear(); starts.current=[null]; }
    const id=++sequence.current, user=auth.currentUser;
    const known=cache.current.get(index);
    if (known) { setPage(known); return; }
    loading.current=true;
    setPage(p=>({...clear ? initial() : p, busy:true, error:""}));
    try {
      if (!user || !name) throw Error("Account or collection unavailable");
      const after=starts.current[index];
      const q=query(collection(db,name), ...(kind ? [where("MainType","==",kind)] : []),
        newest ? orderBy("createdAt","desc") : orderBy(documentId()),
        ...(after ? [startAfter(after)] : []), limit(PAGE_SIZE));
      const {docs}=await getDocs(q);
      if (id!==sequence.current || user!==auth.currentUser) return;
      if (index && !docs.length) {
        setPage(p=>{
          const last={...p,end:true,busy:false};
          cache.current.set(p.index,last);
          return last;
        });
        return;
      }
      const result={index, rows:docs.map(project), end:docs.length<PAGE_SIZE, loaded:true, busy:false,error:""};
      if (docs.length) starts.current[index+1]=newest ? docs.at(-1) : docs.at(-1).id;
      cache.current.set(index,result);
      if (cache.current.size>8) cache.current.delete(cache.current.keys().next().value);
      setPage(result);
    } catch {
      if(id===sequence.current) setPage(p=>({...p,busy:false,error:"Could not load records. Check access and retry."}));
    } finally {
      if(id===sequence.current) loading.current=false;
    }
  },[name,enabled,kind,newest,project]);
  const refresh = useCallback(()=>read(0,true),[read]);
  useEffect(()=>{
    const timer=enabled ? setTimeout(refresh,0) : null;
    return ()=>{clearTimeout(timer); sequence.current++; loading.current=false;};
  },[enabled,refresh]);
  const change = useCallback(updater => {
    // A delayed edit or failed optimistic toggle belongs to its original page.
    const record=cache.current.get(page.index);
    if (!record) return;
    const rows=updater(record.rows);
    cache.current.set(page.index,{...record,rows});
    setPage(current=>current.index === page.index ? {...current,rows} : current);
  }, [page.index]);
  const nav=<>
    {page.error && <p className="p-3 text-sm text-red-600" role="alert">{page.error}</p>}
    <FiveNav index={page.index} busy={page.busy} message={page.end ? "End of list" : "5 per page"}
      prev={page.index ? ()=>read(page.index-1) : null} next={page.loaded && !page.end ? ()=>read(page.index+1) : null} reset={refresh}/>
  </>;
  return {...page,refresh,change,nav};
}

// Cache just the fields displayed here. User records can contain sensitive/private fields.
function summary(doc) {
  const t=doc.data();
  return {id:doc.id, name:t.name || t.UserName || t.userName, mobile:t.mobileNo || t.mobile || t.phone,
    main:t.MainType,type:t.SelectType, title:t.Subtype, company:t.companyName || (typeof t.company==="string" ? t.company : ""), plan:t.plan || t.planType,
    graphicCount:rankGraphicCount(t), image:t.Showcase_url, live:t.Active && t.Launched};
}
export function BrowseRecords({mode, onEdit, heading}) {
  const template=mode==="templates", lead=mode==="leads";
  const name=template ? COLLECTIONS.MLMTEMPLATE : lead ? COLLECTIONS.USERS : COLLECTIONS.SUBSCRIPTION;
  const [kind, setKind]=useState("");
  const visible=useActiveAdminTab();
  const [dirty,setDirty]=useState(false);
  const list=useDocumentPages(name,{kind,project:summary});
  const {refresh}=list;
  useEffect(()=>adminSavedChanges.subscribe(auth.currentUser?.uid,change=>{
    if(change.collection===name) setDirty(true);
  }),[name]);
  useEffect(()=>{if(dirty && visible){setDirty(false);void refresh();}},[visible,dirty,refresh]);
  return <section className="mlm-list" aria-label={heading}>
    <div className="mlm-list-head"><strong>{heading}</strong>
      {template && <div className="flex gap-2">{["","MLM","General"].map(k=>
        <button key={k} disabled={list.busy} type="button" aria-pressed={k===kind} onClick={()=>setKind(k)}>{k||"All"}</button>)}</div>}
    </div>
    {!list.busy && !list.error && !list.rows.length && <p className="p-6 text-sm">No records found.</p>}
    {list.rows.map(row=><div key={row.id} className="mlm-list-item">
      {template && row.image && <img onContextMenu={e=>e.preventDefault()} data-design-preview="" src={row.image} alt="" draggable={false} loading="lazy"/>}
      {template ? <div>{row.title || row.type || "Untitled template"}
        <small>{[row.main,row.type,row.company,row.graphicCount+" graphics",row.live?"Visible":"Hidden"].filter(Boolean).join(" · ")}</small>
      </div> : <div>{row.name || row.mobile || "Unnamed customer"}
        <small>{[row.mobile, !lead && row.company, !lead && typeof row.plan==="string" && row.plan].filter(Boolean).join(" · ")}</small>
      </div>}
      {onEdit && <button type="button" onClick={()=>onEdit(row.id)}>Edit</button>}
    </div>)}
    {list.nav}
  </section>;
}
