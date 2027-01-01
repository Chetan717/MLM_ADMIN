import { byName, fold, maskedMobile, metricLabels, millis, percentOf, phoneOf, registeredPeople } from "./companyReport.mjs";

export const activityOptions = {
  plan: ["Active plan", "चालू प्लान"],
  week: ["Download in 7 days", "7 दिन में डाउनलोड"],
  month: ["Download in 30 days", "30 दिन में डाउनलोड"],
};
export const summaryFields = ["total", "active", "created", "downloaded", "never"];
export const labels = { ...metricLabels, active:["Active users", "सक्रिय यूज़र"] };
const text = value => typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
const title = (g, tr) => g.key === "all" ? tr("All marketing members","सभी मार्केटिंग सदस्य")
  : g.key === "unassigned" ? tr("Unassigned","बिना सदस्य के")
  : g.key === "review" ? tr("Check assignment","असाइनमेंट जाँचें") : g.key === "unknown" ? tr("Company not recorded","कंपनी दर्ज नहीं") : g.name;
export { title as memberTitle };

function bucket(key, name = "", code = "") {
  return { key, name, code, total:0, active:0, created:0, pending:0, downloaded:0, never:0, invalid:0, users:[] };
}
function add(group, row) {
  group.users.push(row);
  group.total++;
  group[row.profile ? "created" : "pending"]++;
  group[row.status]++;
  if (row.active) group.active++;
}

// Keep the same active-plan rule as the User Dashboard. Multiple plans still
// contribute a single user. All date bounds use the same report snapshot.
function validPlan(s, now) {
  const start = millis(s.startdate ?? s.startDate);
  const expiry = millis(s.expirydate) || millis(s.expiryDate);
  return s.Active === true && (!start || start <= now) && (!expiry || expiry > now);
}
export function marketingReport({users=[], profiles=[], plans=[], members=[], now=Date.now(), activity="plan"}) {
  const roster = new Map(), subscribers = new Set();
  const all = bucket("all"), unassigned = bucket("unassigned"), review = bucket("review");
  for (const m of members) {
    const id = text(m.id);
    if (!id || roster.has(id)) continue;
    const group = bucket("member/"+id, text(m.name) || text(m.referCode) || id, text(m.referCode));
    group.disabled = m.active === false;
    roster.set(id, group);
  }
  if (activity === "plan") for (const s of plans) {
    const phone = phoneOf(s);
    if (phone && validPlan(s,now)) subscribers.add(phone);
  }
  const threshold = now - (activity === "week" ? 7 : 30)*86400000;
  for (const {row, mobile, profileCompany, companyKey, member, conflict} of registeredPeople({users,profiles,plans})) {
    // Only the direct assignment counts. Coupons and parent teams do not transfer leads.
    const group = conflict ? review : !member ? unassigned : roster.get(member) || review;
    row.owner = group.name;
    row.code = group.code;
    row.companyKey = companyKey;
    // Keep the supplied profile spelling in personal exports after canonical grouping.
    if (profileCompany && fold(profileCompany) === fold(row.company)) row.profileCompany = text(profileCompany);
    row.active = activity==="plan" ? subscribers.has(mobile) : !!row.last && row.last>=threshold && row.last<=now;
    add(group,row);
    if (group!==review && group!==unassigned) add(all,row);
  }
  const groups = Array.from(roster.values()).sort((a,b)=>b.total-a.total || byName.compare(a.name,b.name) || a.key.localeCompare(b.key));
  groups.forEach((g,i)=>{g.rank=i+1});
  return { all, members:groups, unassigned, review, registered:all.total+unassigned.total+review.total, now, activity };
}

// Aggregate just the member being opened. Never load a separate directory or
// count one user's profile or multiple plans as separate company visits.
export function memberCompanies(member) {
  const companies = new Map();
  for (const row of member.users) {
    let group = companies.get(row.companyKey);
    if (!group) {
      group = bucket(row.companyKey, row.company, member.code);
      group.memberName = member.name;
      group.memberTotal = member.total;
      companies.set(row.companyKey,group);
    }
    add(group,row);
  }
  const ordered = [...companies.values()].sort((a,b)=>
    Number(a.key==="unknown") - Number(b.key==="unknown") ||
    b.total-a.total || byName.compare(a.name,b.name) || a.key.localeCompare(b.key));
  ordered.forEach((g,i)=>{g.rank=i+1});
  return ordered;
}

export function memberUsers(group, metric, query) {
  const term = fold(query);
  return group.users.filter(r=>{
    const matches = metric==="total" || (metric==="active" ? r.active : metric==="created" ? r.profile :
      metric==="pending" ? !r.profile : r.status===metric);
    return matches && (!term || [r.name,r.owner,r.code,r.company,r.suffix].some(v=>fold(v).includes(term)));
  }).sort((a,b)=>(b.last||0)-(a.last||0) || byName.compare(a.name,b.name));
}

const stamp = new Intl.DateTimeFormat("en-IN",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Asia/Kolkata"});
function csvCell(value) {
  const str = String(value ?? "");
  const safe = /^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(str) ? "'"+str : str;
  return '"'+safe.replace(/"/g,'""')+'"';
}
// Export the entire filtered set, independent of the current page. No raw
// account objects or full phone numbers are written into the file.
export function memberCsv(report, tr, selection) {
  const fields = [...summaryFields, "pending", "invalid"];
  const label = k => tr(...labels[k]);
  const lines = [[tr("Active users","सक्रिय यूज़र"),tr(...activityOptions[report.activity]),"IST",stamp.format(report.now)]];
  const columns = fields.flatMap(k=>[label(k),label(k)+" %"]);
  const metrics = g => fields.flatMap(k=>[g[k],percentOf(g[k],g.total)]);
  const companies = selection?.companies || (selection?.group?.memberTotal != null ? [selection.group] : null);
  if (companies) {
    lines.push([tr("Member","सदस्य"),tr("Referral code","रेफरल कोड"),tr("Company","कंपनी"),...columns,
      tr("Share of member users %","सदस्य के यूज़र में हिस्सा %")]);
    if (selection.companies) {
      const member = selection.group;
      lines.push([member.name,member.code,tr("All companies","सभी कंपनियाँ"),...metrics(member),percentOf(member.total,member.total)]);
    }
    for (const g of companies) lines.push([g.memberName,g.code,title(g,tr),...metrics(g),percentOf(g.total,g.memberTotal)]);
  } else {
    lines.push([tr("Member","सदस्य"),tr("Referral code","रेफरल कोड"),...columns,tr("Team share %","टीम में हिस्सा %")]);
    const groups = selection ? [selection.group] : [report.all, ...report.members];
    for(const g of groups) {
      const share = g === report.unassigned || g === report.review ? "" : percentOf(g.total,report.all.total);
      lines.push([title(g,tr),g.code,...metrics(g),share]);
    }
  }
  if (selection) {
    lines.push([], [label(selection.metric),selection.rows.length], [tr("User","यूज़र"),tr("Mobile","मोबाइल"),tr("Member","सदस्य"),
      tr("Referral code","रेफरल कोड"),tr("Company","कंपनी"),label("active"),label("created"),tr("Last download (IST)","आखिरी डाउनलोड (IST)")]);
    const yn = value=>value?tr("Yes","हाँ"):tr("No","नहीं");
    for (const r of selection.rows) lines.push([r.name,maskedMobile(r),r.owner,r.code,r.profileCompany || r.company,yn(r.active),yn(r.profile),
      r.last?stamp.format(r.last):label(r.status)]);
  } else {
    lines.push([], [tr("Outside team totals","टीम की गिनती से बाहर")],
      [title(report.unassigned,tr),report.unassigned.total],[title(report.review,tr),report.review.total]);
  }
  return "\uFEFF"+lines.map(row=>row.map(csvCell).join(",")).join("\r\n");
}
