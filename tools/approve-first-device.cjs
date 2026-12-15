// Run from the trusted Cloudflare account after checking the first master's ID.
// This command cannot approve a sub-user or add a second master browser.
const {spawnSync}=require("node:child_process");
const path=require("node:path");
const id=(process.argv[2]||"").trim().toLowerCase();
if(!/^[a-f0-9]{32}$/.test(id)) {
  console.error("Supply the 32-character Device ID displayed on your Master Admin approval screen.");
  process.exit(1);
}
const query="UPDATE admin_devices SET access='allowed',revision=revision+1 WHERE actor=owner AND role='Master Admin' AND access='pending' AND device='"+id+"' AND NOT EXISTS (SELECT 1 FROM admin_devices WHERE actor=owner AND access='allowed') RETURNING name,label,device,access";
const cmd='npx --yes wrangler d1 execute mlmlive-tasks --remote --command="'+query+'"';
const result=spawnSync(cmd,{cwd:path.resolve(__dirname,"../Cloudflare"),shell:true,stdio:"inherit"});
if(result.error || result.status!==0)process.exit(1);
console.log("Verify that your device ID is returned as allowed. If no row changed, check the request or use an already approved Master Admin browser.");
