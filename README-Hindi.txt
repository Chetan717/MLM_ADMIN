MLMLIVE  •  Admin  |  Rank Promotion और Rank Promotion B
31 दिसंबर 2026

1. इस ZIP को अलग फ़ोल्डर में Extract करें। अपने Admin प्रोजेक्ट का बैकअप रखें।
2. Admin में जहाँ package.json है वहीं इस ZIP का src फ़ोल्डर कॉपी करें। Merge और Replace चुनें। पुराने src को हटाएँ नहीं। src के अंदर दूसरा src न बनाएँ।
3. Templates → Edit → RANK KIT BRONZE खोलें। एक डिज़ाइन चुनें। उसके नीचे Image और Video में से जो एंट्री बदलनी हो, उसे चुनें। हर एंट्री में Square और Reel के अपने फ़ील्ड हैं। बदलाव केवल चुनी हुई एंट्री पर होगा।
4. Image और Video के # नंबर Quality Check के मूल नंबर हैं। 20 डिज़ाइन के 40 रिकॉर्ड वहाँ सही हैं। उन्हें न हटाएँ। अगर एक ही ID और साइड पर एक ही मीडिया टाइप की कई एंट्री पहले से हैं, तो उन्हें समीक्षा के लिए अलग रखा है।

यह पैच 30 दिसंबर के Admin और Rank Media वाले Bulk Upload संस्करण के लिए है। पिछली Admin Rank Direct Replace ZIP की छह फ़ाइलें इसमें हैं। Browse templates की पेज वाली लिस्ट में सही गिनती के लिए DocumentPages.jsx भी शामिल है। इसके बाद उसी पुराने पैच को अलग से लगाने की ज़रूरत नहीं है।

जाँच कैसे करें
RANK KIT BRONZE में 10 थीम हों और हर थीम में Left और Right दोनों अपलोड हों तो 20 डिज़ाइन दिखेंगे। वीडियो का पोस्टर उसी डिज़ाइन का हो सकता है। इसी वजह से पहले एक ही तरफ़ के दो थंबनेल दिखते थे। मिलान उसी टेम्पलेट में bulkDesignId और Left या Right से होता है। बिना इस ID के मैनुअल एंट्री को अलग रखा है।

इन ZIP को Templates → Bulk Upload में न डालें। इन्हें अपने प्रोजेक्ट की फ़ाइलों में कॉपी करना है। डिज़ाइन दोबारा अपलोड या डिलीट करने की ज़रूरत नहीं है। कोई नया पैकेज, .env, Cloud Function, डेटा माइग्रेशन या Firebase नियम नहीं चाहिए। लोकल जाँच के बाद अपने मौजूदा तरीके से संबंधित ऐप का नया build deploy करें। ऑनलाइन साइट पर बदलाव नया build आने पर दिखेगा।

वापस जाने के लिए पहले से रखे सही backup या पिछली काम करने वाली revision की फ़ाइलें वापस लगाएँ।

शामिल फ़ाइलें
src/Pages/Templates/Bulk/BulkWorkspace.jsx
src/Pages/Templates/Forms/EditTemplate.jsx
src/Pages/Templates/GraphicsLinkRow.jsx
src/Pages/Templates/TemplateDetailPopup.jsx
src/Pages/Templates/TemplateTable.jsx
src/Pages/Templates/rankGraphicGroups.js
src/components/DocumentPages.jsx
