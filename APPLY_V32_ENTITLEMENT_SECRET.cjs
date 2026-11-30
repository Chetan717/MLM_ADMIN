// Run from the Admin project root. Preserve all existing exports and settings.
const fs=require('node:fs');const path=require('node:path');
const file=path.join(__dirname,'functions','paymentFunctions.js');
const source=fs.readFileSync(file,'utf8');
const old=/\bpaymentEntitlement:\s*onCall\(\s*base\s*,/;
const updated=/\bpaymentEntitlement:\s*onCall\(\s*\{\s*\.\.\.base\s*,\s*secrets\s*\}\s*,/;
if(updated.test(source)){console.log('paymentEntitlement already has Razorpay secret bindings.');process.exit(0);}
if(!old.test(source))throw new Error('Cannot safely find paymentEntitlement onCall(base, ...). Bind existing secrets manually: { ...base, secrets }. No file was changed.');
fs.writeFileSync(file,source.replace(old,'paymentEntitlement: onCall(\n      { ...base, secrets },'));
console.log('Added existing Razorpay secret bindings to paymentEntitlement. Other exports preserved.');
