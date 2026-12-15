import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { onIdTokenChanged, signOut } from "firebase/auth";
import { auth, functions } from "../../Firebase";
import { httpsCallable } from "firebase/functions";
import { clearAdminSession, setAdminSession } from "../Utils/adminSession";
import { browserIdentity, deviceProof, monitorDevice } from "../Utils/securityDevice";

const AuthContext = createContext(null);
export function AdminAuthProvider({children}) {
  const [loading,setLoading]=useState(true),[session,setSession]=useState(null),[unlocked,setUnlocked]=useState(false);
  useEffect(()=>{
    let version=0;
    const off=onIdTokenChanged(auth,async user=>{
      const request=++version;
      const active=()=>version===request && auth.currentUser===user;
      if(!user) {
        clearAdminSession();setSession(null);setUnlocked(false);setLoading(false);return;
      }
      try {
        const token=await user.getIdTokenResult();
        const claims=token.claims;
        if(claims.panel!=="admin" || !claims.adminDevice || claims.adminDevice!==(await browserIdentity()).id)
          throw Error("This session needs device approval.");
        const {data}=await httpsCallable(functions,"panelSessionStatus")({});
        if(!active())return;
        const next={uid:user.uid,id:claims.adminId,ownerAdminId:claims.ownerAdminId,
          name:claims.name||"Admin",role:claims.role,actorType:claims.actorType,
          assigntab:Array.isArray(token.claims.tabs)?token.claims.tabs:[],device:claims.adminDevice,
          expires:data.expiresAt,worker:data.deviceWorker};
        setAdminSession(next);setSession(next);setLoading(false);
      } catch {
        if(!active())return;
        clearAdminSession();setSession(null);setUnlocked(false);setLoading(false);
        await signOut(auth).catch(()=>null);
      }
    });
    return ()=>{version++;off();};
  },[]);
  useEffect(()=>{
    const user=auth.currentUser;
    if(!unlocked || !session || user?.uid!==session.uid)return;
    return monitorDevice(user,session.expires,()=>{
      if(auth.currentUser!==user)return;
      clearAdminSession();setSession(null);setUnlocked(false);
      void signOut(auth).catch(()=>null);
    },session.worker);
  },[unlocked,session]);
  const value=useMemo(()=>({loading,session,unlocked,markUnlocked:()=>setUnlocked(true),
    unlock:async password=>{
      await httpsCallable(functions,"panelUnlockSession")({password,proof:await deviceProof(["unlock",session.uid])});
      setUnlocked(true);
    },
    logout:async()=>{
      setUnlocked(false);
      await httpsCallable(functions,"panelLogout")({}).catch(()=>null);
      clearAdminSession();await signOut(auth);setSession(null);
    }
  }),[loading,session,unlocked]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAdminAuth(){return useContext(AuthContext);}
