MLMLIVE Admin  |  Bulk Rank Name Replace

पैच लगाना
यह ZIP Admin के सोर्स कोड के लिए है। इसे Bulk Upload में अपलोड न करें।
यह उस Admin वर्ज़न के लिए है जिसमें Templates → Bulk Upload पहले से है। इसमें 31 दिसंबर वाले Left और Right ग्रुप भी शामिल हैं।

1. Admin के मौजूदा src की एक कॉपी रख लें। इस ZIP को अलग फ़ोल्डर में Extract करें।
2. ZIP का src फ़ोल्डर Admin में package.json के पास पेस्ट करें। Merge और Replace चुनें। पूरा पुराना src न हटाएँ। src के अंदर दूसरा src न बनाएं।
3. अपने सामान्य तरीके से Admin का नया build deploy करें। WebApp, Cloud Functions, Firebase rules और पैकेज में बदलाव की जरूरत नहीं है। tests फ़ोल्डर केवल डेवलपर की जाँच के लिए है।

कंपनी का Rank Name बदलना
1. Copy to Company से Demo Company के Rank Promotion या Rank Promotion B डिज़ाइन पहले अपनी दूसरी कंपनी में कॉपी करें।
2. Templates → Bulk Upload → Bulk Rank Name Replace खोलें।
3. Target company में वह दूसरी कंपनी चुनें। Template type में वही प्रकार चुनें जिसे कॉपी किया है। एक बार में एक कंपनी और एक प्रकार बदलता है।
4. किसी एक रैंक के लिए One image for all दबाएँ। फ़ाइल का नाम कुछ भी हो सकता है। उदाहरण के लिए RANK KIT BRONZE पर कंपनी की नई रैंक की पारदर्शी PNG डालें। यह उस रैंक की सभी सही जोड़ियों पर लगेगी।
5. किसी एक थीम के लिए Choose by design खोलें और उसके सामने Choose image दबाएँ। Clear से उस चयन को हटा सकते हैं।
6. Review changes में कंपनी, नई इमेज और Design ID देख लें। Replace Rank Names दबाने पर ही सेव होगा। Live डिज़ाइन में बदलाव उसी कंपनी को दिखाई देगा।

कई रैंक एक साथ
Choose ZIP or images से एक ZIP या कई इमेज एक बार में चुनें। नए बैच से पिछला चयन बदलता है। ZIP में ऊपर से कंपनी का अतिरिक्त फ़ोल्डर न रखें।

हर रैंक की सभी थीम में एक ही इमेज लगाने का उदाहरण
RANK KIT BRONZE/RankName.webp
RANK KIT SILVER/RankName.png
RANK KIT GOLD/RankName.webp

बिना ZIP भी RANK KIT BRONZE.png और RANK KIT SILVER.png जैसी कई फ़ाइलें साथ चुन सकते हैं।
फ़ाइल या फ़ोल्डर का नाम उस कॉपी की हुई रैंक से मिलाएँ जिसे बदलना है। इमेज के अंदर आपकी नई रैंक का नाम होगा। मिलान के लिए मौजूदा Subtype या पुराना bulkSourceSubtype इस्तेमाल होता है। क्रम से अनुमान नहीं लगाया जाता।

अलग-अलग थीम के लिए ZIP का उदाहरण
RANK KIT BRONZE/BRONZE-001/RankName.webp
RANK KIT BRONZE/BRONZE-002/RankName.webp

स्क्रीन में Choose by design के अंदर दिखने वाली असली Design ID रखें। एक ही जोड़ी के लिए पूरे रैंक और किसी एक थीम की फाइल एक ही ZIP में दो बार न रखें। एक थीम बदलने के लिए बाकी थीम छोड़ सकते हैं।

Left और Right के लिए एक ही फ़ाइल काफी है। पुराने ZIP में Design ID के बाद Left या Right फ़ोल्डर भी चलेगा। अगर दोनों में RankName है तो दोनों फ़ाइलें बिल्कुल एक जैसी होनी चाहिए। PNG, WebP और JPEG मान्य हैं। ट्रांसपेरेंट इमेज के लिए PNG या WebP चुनें।

क्या बदलेगा
हर चुनी जोड़ी में Left और Right की सभी मौजूदा Image और Video एंट्री को एक ही नया Rank Name लिंक मिलेगा। Square और Reel इसी लेयर का उपयोग करते हैं। उदाहरण के लिए 10 थीम में दोनों तरफ Image और Video हों तो 40 एंट्री हैं। सभी के लिए एक इमेज चुनने पर वह एक बार अपलोड होती है।
इससे Subtype का टेक्स्ट, Showcase, Background, MP4, बैज, फुटर, क्रम, Live और Free या Premium सेटिंग नहीं बदलती। इमेज या वीडियो में पहले से छपा हुआ टेक्स्ट इस लेयर से नहीं हटेगा।
चुनी हुई कंपनी के मौजूदा रिकॉर्ड में सिर्फ GraphicsLink की rankNameImageUrl और अपडेट का समय बदलते हैं। पुराने एसेट की फ़ाइल के ऊपर नई फ़ाइल नहीं लिखी जाती। Demo Company को स्वयं चुनने पर उसी के डिज़ाइन बदलेंगे।

अगर कोई दिक्कत आए
बिना Design ID, अधूरी जोड़ी या डुप्लिकेट एंट्री को Skipped में देखें। ऐसी एंट्री के लिए Edit Template खोलें। एक ही नाम की कई कॉपियाँ हों तो सही पंक्ति पर इमेज चुनें।
हर रैंक अलग सेव होती है। कनेक्शन रुकने पर Saved में दर्ज रैंक दोबारा चुनने की ज़रूरत नहीं है। उसी पेज पर बाकी चयन देखकर Review changes फिर खोलें। किसी और ने डिज़ाइन बदल दिया हो तो Refresh ranks से नई लिस्ट लोड करके इमेज दोबारा चुनें।
