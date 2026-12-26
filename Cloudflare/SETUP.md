# Optional · Existing Task Worker only

Direct replacement तभी करें जब आपके deployed Task Worker का source device approval वाले इसी baseline से मेल खाता हो। Dashboard पर live edits हों तो पुराना index overwrite न करें। अपना wrangler.toml और src/devices.js रखें। पुरानी files के SHA256 (CRLF को LF करके) नीचे हैं।

index.js   63d8140f5a50903d05451f2e136dda5c7ecedbe4e86ffe19463d4d2f81fbe3a5

devices.js   e0eb2a8f8e846de5d25f94e5b6cff1287669ac0542d6686e5cc465c6582a3e85

इस folder की src/index.js और src/monitoring.mjs और monitoring-v2.sql को D:\mlmlive\MLM_ADMIN\Cloudflare में उन्हीं relative paths पर रखें। सिर्फ existing mlmlive-task-management Worker और उसके DB binding को इस्तेमाल करें। ऐप के public variables में secrets न डालें। Auth project में कोई बदलाव न करें। नया self-deletion event इस patch से नहीं भेजा जाता।

## 2. Cloudflare

मौजूदा Admin के Cloudflare/wrangler.toml में **उसी [vars]** के अंदर ये तीन entries जोड़ें। मौजूदा WEB_ORIGINS में अपने Admin का exact HTTPS origin देखें। MONITOR_APP_ORIGINS में केवल अपने Web App के वास्तविक origins दें। एक से अधिक हों तो कॉमा से अलग करें और अंत में slash न लगाएँ। किसी secret को यहाँ न लिखें।

```toml
MONITOR_ENABLED = "1"
MONITOR_DAILY_LIMIT = "12000"
MONITOR_APP_ORIGINS = "https://app.mlmlive.in"
```

मौजूदा Worker का नाम mlmlive-task-management और DB binding mlmlive-tasks से मिलाएँ। अगर dashboard से deploy किया Worker local source से आगे है, तो पहले latest source में patch लगाएँ। नीचे remote commands उसी खाते में चलेंगी जिसमें Wrangler लॉगिन है। पहले isolated test पर जाँचें। remote migration सिर्फ़ mon_ tables, indexes और triggers जोड़ती है। कोई नया Worker, D1 database, cron, KV या R2 bucket नहीं बनाना है।

```powershell
cd "D:\mlmlive\MLM_ADMIN\Cloudflare"
npx wrangler whoami
npx wrangler d1 execute mlmlive-tasks --local --file=monitoring-v2.sql
npx wrangler deploy --dry-run
npx wrangler d1 execute mlmlive-tasks --remote --file=monitoring-v2.sql
npx wrangler secret put MONITOR_SECRET
npx wrangler deploy
```

Secret prompt में password manager से बनाई कम से कम 32 random bytes की अलग key (64 hex characters) डालें। इस key की एक ही value Worker और नीचे के Auth function में रखें। VITE_ variable, chat, साझा फ़ाइल या Git में कोई secret न डालें। Task Worker का पहले वाला HTTPS origin ही यूज़ होगा।

## 3. Admin और Web App

Admin के build environment में VITE_TASK_API_URL के पुराने Worker origin की पुष्टि करें। VITE_MONITOR_ENABLED को 1 रखें। Web App में VITE_MONITOR_URL को उसी Worker का HTTPS origin रखें। URL में /monitor/v2 या /tasks न जोड़ें। जहाँ Vercel से build होता है, वहाँ भी variables सेट करें।

दोनों projects में अलग-अलग अपनी मौजूदा build प्रक्रिया से npm run build चलाएँ और अपनी usual deployment branch पर publish करें। clean checkout में पहले npm ci करें। दिए गए Admin lockfile में peer dependency conflict मिले तो npm ci --legacy-peer-deps से मौजूदा versions रखें। package.json बदलने की ज़रूरत नहीं।

## 5. रिपोर्ट की जाँच

- Owner Master Admin से Dashboard खोलें। मॉनिटरिंग का URL /?monitor=1 है। ← Admin से पुराना Home खुलता है। पुराने Home और Leads में सामान्य रूप से लोड हो चुके आँकड़ों से Lifetime बनता है। कभी डाउनलोड न करने का मतलब उपलब्ध lastDownloadAt में तारीख नहीं मिली। पहले के हर डाउनलोड का इतिहास उस field में नहीं है।
- Dashboard → Daily tracking में आज, कल, 7/30 दिन, इसी/पिछले महीने और custom 1–93 दिन हैं। तारीख IST में है। यूज़र पर क्लिक करने से उसके image exports और पोस्टर की पंक्ति से सम्बंधित downloads खुलते हैं। एक ही मोबाइल के अकाउंट को एक यूज़र माना जाता है। अलग अकाउंट के एक जैसे आख़िरी अंक हों तो साथ दी छोटी ID से मिलाएँ।
- Signed-in test account से दो इमेज export करें। करीब एक मिनट बाद Refresh करें। टेस्ट में दो exports और एक downloader दिखना चाहिए। फोन या ब्राउज़र को फ़ाइल सौंपना गिना जाता है। इससे फोटो का गैलरी में सेव होना सत्यापित नहीं होता। वीडियो शामिल नहीं हैं। पुराने clients update के बाद ही events भेजेंगे।
- Visitors में लॉगिन किए हुए अकाउंट आते हैं। Active में interaction, search या editor के चरण हैं। Live में बीते 5 मिनट की गतिविधि है। खाली स्क्रीन खुले रहने पर heartbeat नहीं भेजी जाती। Editor में बैकग्राउंड लोड होने को डिज़ाइन का preview माना जाता है। Search में 1.2 सेकंड बाद अक्षरों वाले शब्द आते हैं। खाली परिणाम का मतलब फ़ोन पर अभी लोड हुए कैटलॉग में match नहीं मिला।
- Sales में Admin के मौजूदा Payments पेज पर देखे हुए orders का snapshot है। पूरी payment ledger से मिलान या पैसा लेना इस रिपोर्ट का काम नहीं है। Paid और partially refunded की शेष रकम order date पर जोड़ी जाती है। कंपनी का नाम चुनी गई app company या order के companyName से आता है। नाम अलग हों तो अलग rows आ सकती हैं।
- Users → Self-deleted accounts में मूल user doc सफलतापूर्वक हटने पर समय, पहला नाम, मोबाइल के आखिरी चार अंक और cleanup का status दिखता है। Password, PIN, payment keys या पूरा मोबाइल इस रिकॉर्ड में नहीं आता। पुरानी deletions, Admin की कार्रवाई और uninstall तीन अलग बातें हैं। असली ग्राहक का खाता परीक्षण में कभी न हटाएँ।
- Reports → Installs & uninstalls में store report को **day,install,uninstall** header और YYYY-MM-DD,गिनती,गिनती के रूप में CSV से import करें। Missing data पर डैश आता है। ऐप की समस्याओं में render, image export, script और offline संकेत हैं। Resolve सिर्फ़ इस सूची का status बदलता है। रिमाइंडर का केवल preview है। कोई संदेश नहीं भेजता।
- CSV मौजूदा सूची के एक पेज या चुनी रिपोर्ट का है। पुरानी अवधि में छूटे events की भरपाई नहीं होती। नेटवर्क बंद होने, ऐप तुरंत बंद होने या logout करने पर pending batch छूट सकता है। ग्राहक के browser events analytics हैं। इन्हें payments या क्रेडिट के फ़ैसले के लिए इस्तेमाल न करें।

## 6. खर्च और डेटा

एक साथ अधिकतम 20 events जाते हैं। एक मिनट या पेज छिपने पर ही pending batch भेजा जाता है। हार्ड रीफ्रेश के अलावा Admin एक ही request को 90 सेकंड तक memory से दिखाता है। Auto refresh अपनी मर्ज़ी से चालू करें। यह सिर्फ़ आज वाले Daily और Live पर हर दो मिनट में चलता है। दूसरे tab में जाने पर रुकता है। लंबी तारीखों पर बड़ा scan हो सकता है।

12,000 events प्रतिदिन IST की शुरुआती सीमा है। यह रुपयों, Worker requests या D1 rows का hard cap नहीं है। एक event के साथ daily counter भी बदलता है। अतिरिक्त summaries, indexes, imports, cleanup, retries, self-delete और tasks के संसाधन भी गिने जाते हैं। साझा D1 का quota भरने पर Tasks पर भी असर पड़ सकता है। पहले Cloudflare dashboard में वास्तविक उपयोग देखकर limit को घटाएँ या बढ़ाएँ। 12,000 पर लगभग 24,000 मुख्य row changes होंगे, दूसरे writes अलग हैं। सीमा भरी तो आगे के सामान्य events छूटेंगे। सीमा बदलने से पहले उस दिन की coverage नोट करें। फ़ायरस्टोर में मौजूदा ऐप का lastDownloadAt और सामान्य Admin page reads वैसे ही चलते हैं। Monitoring report का कोई Firestore fallback नहीं है।

30 दिन बाद deletion identifiers रिपोर्ट में छिपते हैं। पुराने records को disk से साफ करने के लिए अलग scheduler नहीं है। आवश्यकतानुसार निजी रखरखाव में authenticated owner POST /monitor/v2/trim, body {} इस्तेमाल करें। हर call अधिकतम 250 पुराने activity records और 100 पुराने order snapshots हटाती है, 30 दिन से पुराने deletion identifiers खाली करती है और पुराने resolutions हटाती है। Daily counts बचते हैं। Cleanup के लिए D1 writes अलग हैं।

