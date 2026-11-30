const fs=require('node:fs');
const path=require('node:path');
const file=path.join(__dirname,'functions','index.js');
const source=fs.readFileSync(file,'utf8');
const line='Object.assign(exports, require("./membershipHandoff"));';
if(!source.includes(line)) {
  if(!source.includes('initializeApp()')) throw new Error('Unexpected Firebase entry file; inspect manually.');
  fs.appendFileSync(file,'\n// V17 membership browser handoff\n'+line+'\n');
  console.log('Added membershipHandoff export; existing exports preserved.');
} else console.log('membershipHandoff export already present.');
