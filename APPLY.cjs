/* Local patch installer. No external modules, network access or deployment. */
const fs = require("node:fs");
const path = require("node:path");
const sha = s => require("node:crypto").createHash("sha256").update(s).digest("hex");
const [project, ...args] = process.argv.slice(2);
function fail(message) { throw new Error(message); }
function run() {
  if (!["Admin", "WebApp", "Expo"].includes(project) || args.some(a => a !== "--check"))
    fail("From the project root run node PATH_TO/APPLY.cjs Admin or WebApp or Expo. Add --check for a dry run.");
  const changes = [];
  const patch = fs.readFileSync(path.join(__dirname, project+".patch"), "utf8").replaceAll("\r\n", "\n");
  const signatures = require("./checksums.json")[project];
  if (sha(patch) !== signatures.patch) fail("Patch checksum mismatch. Extract the original ZIP again.");
  for (const part of patch.split(/^diff --git /m).slice(1)) {
    const rel = part.split("\n")[0].split(" b/")[1];
    if (!rel || !Object.hasOwn(signatures.files, rel) || !/^[\w./-]+$/.test(rel) || path.isAbsolute(rel) || rel.includes(".."))
      fail("Unexpected source path.");
    const file = path.resolve(rel);
    const create = part.includes("\n--- /dev/null\n");
    const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (!create && before === null) fail("Missing "+rel+". Check your project root.");
    const clean = (before || "").replaceAll("\r\n","\n");
    if (sha(clean) === signatures.files[rel]) continue;
    if (create && before !== null) fail("Local version of "+rel+" differs. No files written.");
    const lines = clean ? clean.split("\n") : [];
    if (clean.endsWith("\n")) lines.pop();
    for (const hunk of part.split(/^@@ -/m).slice(1).reverse()) {
      const [header,...body] = hunk.split("\n");
      const original = body.filter(s => s.startsWith("-") || s.startsWith(" ")).map(s => s.slice(1));
      const replacement = body.filter(s => s.startsWith("+") || s.startsWith(" ")).map(s => s.slice(1));
      let at = Math.max(0, parseInt(header,10)-1);
      if (!create) {
        const same = i => original.every((s,k) => lines[i+k] === s);
        if (!same(at)) {
          const matches = lines.map((s,i) => s===original[0] && same(i) ? i : -1).filter(i => i>=0);
          if (matches.length !== 1) fail("Cannot safely merge "+rel+" near line "+(at+1)+". No files written. Review the matching .patch file.");
          at=matches[0];
        }
      }
      lines.splice(at,original.length,...replacement);
    }
    const updated = lines.join("\n")+(create || clean.endsWith("\n") ? "\n" : "");
    if (create && sha(updated) !== signatures.files[rel]) fail("New file checksum mismatch for "+rel);
    const result = before?.includes("\r\n") ? updated.replaceAll("\n","\r\n") : updated;
    changes.push({rel,file,before,result});
    console.log((create?"Add    ":"Update ")+rel);
  }
  if (!changes.length) return console.log("Already installed.");
  if (args.includes("--check")) return console.log("Check passed. No files written.");
  const backup = path.join(__dirname,"backups",project+"-"+Date.now());
  for (const c of changes) if (c.before !== null) {
    const dest=path.join(backup,c.rel);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,c.before,{flag:"wx"});
  }
  const written=[];
  try {
    for (const c of changes) {
      fs.mkdirSync(path.dirname(c.file),{recursive:true});
      if (c.before !== null && fs.readFileSync(c.file,"utf8")!==c.before) fail("Concurrent update in "+c.rel);
      fs.writeFileSync(c.file,c.result,{flag:c.before===null?"wx":"w"});
      written.push(c);
    }
  } catch (e) {
    for (const c of written.reverse()) {
      if (c.before===null) fs.unlinkSync(c.file);
      else fs.writeFileSync(c.file,c.before);
    }
    throw e;
  }
  console.log("Installed "+changes.length+" files locally. Originals saved in "+backup);
}
try {run()} catch(error) {console.error(error.message);process.exitCode=1;}
