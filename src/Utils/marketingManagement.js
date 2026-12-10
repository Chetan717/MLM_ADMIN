import { httpsCallable } from "firebase/functions";
import { functions } from "../../Firebase";

const grouped = import.meta.env.VITE_ADMIN_MARKETING_GROUP === "true";
const group = httpsCallable(functions, "panelMarketingManagement");

export function marketingAction(action, payload = {}) {
  if (grouped) return group({ action, payload });
  return httpsCallable(functions, action)(payload);
}
