import { collection, query, documentId, orderBy, limit, startAfter, getDocsFromServer } from "firebase/firestore";
import { auth, db } from "../../Firebase";
import { COLLECTIONS } from "../collections";
import { getAdminSession } from "./adminSession";
import { adminWorkspaceKey } from "./adminPageState";
import { reportWindow, readPages } from "./scaleReads.mjs";

const fields = {
  USERS: "mobileNo mobile phone name referCode referredBy lastDownloadAt",
  MLMPROFILES: "mobile mobileNo fullName name companyName companyId designation referCode referredBy",
  SUBSCRIPTION: "mobile mobileNo UserName userName Active Expire companyId company companyName PurchaseAt expirydate expiryDate startdate plan planType coupon couponCode couponApplied payment PaymentAmount OrderId duration refundedPaise",
  LEADMANAGEMENT: "status notes followupDate",
  MLMCOMP: "name"
};
const leadFields = "createdAt joinDate registeredAt referredByMteam mteamCouponCode couponApplied couponCode password";
function scope() {
  const session = getAdminSession(), user = auth.currentUser;
  if (!session || !user) throw Error("Please sign in to refresh this report.");
  return JSON.stringify([user.uid, adminWorkspaceKey(session)]);
}
export function reportRows(kind, force = false) {
  const owner = scope(), user = auth.currentUser;
  const leads = kind === "LEAD_USERS", name = leads ? "USERS" : kind;
  const columns = (fields[name] + (leads ? " " + leadFields : "")).split(" ");
  const ref = collection(db, COLLECTIONS[name]);
  const project = (id, data) => {
    const row = { _id: id };
    for (const field of columns) if (Object.prototype.hasOwnProperty.call(data, field)) row[field] = data[field];
    return row;
  };
  return reportWindow.get(owner, kind, fresh => readPages(
    async (cursor, size) => {
      const q = query(ref, orderBy(documentId()), ...(cursor ? [startAfter(cursor)] : []), limit(size));
      return (await getDocsFromServer(q)).docs;
    }, () => fresh() && auth.currentUser === user && scope() === owner, project
  ), { force, transient: leads || name === "LEADMANAGEMENT" });
}
