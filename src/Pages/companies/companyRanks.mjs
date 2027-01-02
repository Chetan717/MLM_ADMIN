// Match the WebApp's rank picker. A scalar "designation" is the owner's job title.
function companyRanks(company) {
  const source = [company.profile, company.designation, company.designations, company.ranks]
    .find(Array.isArray) || [];
  const ranks = [];
  for (const item of source) {
    const name = typeof item === "string" ? item.trim() :
      String(item?.profilename || item?.name || item?.designation || item?.rankName || "").trim();
    if (!name) continue;
    const image = String(item?.profileimage || item?.image || item?.rankImage || "").trim();
    ranks.push({ name, image });
  }
  return ranks;
}

const byName = new Intl.Collator("en-IN", { numeric: true, sensitivity: "base" });

export function companyRankWorkbook(XLSX, companies) {
  const book = XLSX.utils.book_new();
  const detail = [["Company No.", "Company Name", "Rank No.", "Rank Name", "Rank Image URL", "Company ID"]];
  const summary = [["Company No.", "Company Name", "Total Ranks", "Status", "Company ID"]];
  const ordered = [...companies].sort((a, b) =>
    byName.compare(a.name || "", b.name || "") || byName.compare(a.id, b.id));

  ordered.forEach((company, index) => {
    const companyNo = index + 1;
    const id = String(company.id ?? "");
    const name = String(company.name || "").trim() || id;
    const ranks = companyRanks(company);
    summary.push([companyNo, name, ranks.length, company.active ? "Active" : "Inactive", id]);
    // Keep the original sequence and any repeated names. Never load rank images.
    ranks.forEach((rank, i) => {
      detail.push([companyNo, name, i + 1, rank.name, rank.image, id]);
    });
  });

  function addSheet(name, rows, widths) {
    // SheetJS turns primitives into typed cells, so user text stays literal.
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = widths.map(wch => ({ wch }));
    if (rows.length > 1) sheet["!autofilter"] = { ref: sheet["!ref"] };
    XLSX.utils.book_append_sheet(book, sheet, name);
  }
  addSheet("Company Ranks", detail, [16, 38, 13, 40, 48, 28]);
  addSheet("Companies", summary, [16, 38, 17, 15, 28]);
  return book;
}
