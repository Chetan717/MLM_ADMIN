// One-time setup. No shared secret is written to source files or shown on screen.
const {spawnSync}=require("node:child_process");
const {randomBytes}=require("node:crypto");
const path=require("node:path");
const fs=require("node:fs");
const root=path.resolve(__dirname,"..");
const cf=path.join(root,"Cloudflare");
const env=path.join(root,"functions",".env.mlmbooster-a4887");
const win=process.platform==="win32";
const url=(process.argv[2]||"").trim().replace(/\/$/,"");
if(!/^https:\/\/mlmlive-task-management\.[a-z0-9-]+\.workers\.dev$/i.test(url)){
  console.error("Pass the deployed mlmlive-task-management Worker URL, including https:// and no path.");
  process.exit(1);
}
const old=fs.existsSync(env)?fs.readFileSync(env,"utf8"):"";
if(/^\s*ADMIN_DEVICE_WORKER_URL\s*=/m.test(old) && process.argv[3]!=="--retry"){
  console.error("Already configured. To deliberately rotate both secrets, use --retry then redeploy the Firebase functions.");
  process.exit(1);
}
function run(command,cwd,value) {
  const result=spawnSync(command,{cwd,shell:true,input:value,stdio:["pipe","inherit","inherit"]});
  if(result.error||result.status!==0)throw Error("Setup stopped. Check CLI account and permissions before retrying.");
}
const key=randomBytes(32).toString("hex");
run("npx --yes wrangler secret put DEVICE_GATE_KEY",cf,key);
run("npx --yes --package=firebase-tools "+(win?"firebase.cmd":"firebase")+" functions:secrets:set DEVICE_GATE_KEY --project mlmbooster-a4887 --data-file=- --non-interactive",root,key);
const line="ADMIN_DEVICE_WORKER_URL="+url;
const value=/^\s*ADMIN_DEVICE_WORKER_URL\s*=/m.test(old) ? old.replace(/^[ \t]*ADMIN_DEVICE_WORKER_URL[ \t]*=.*$/m,line) : old.trimEnd()+"\n"+line+"\n";
fs.writeFileSync(env,value);
console.log("Server configuration saved. Deploy the six Admin session functions next.");
