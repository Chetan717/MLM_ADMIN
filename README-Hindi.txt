MLMLIVE Admin   |   Download Company Ranks

अपने Admin में Companies पेज पहली बार खोलने पर अगर “Load all for search” बटन आता है
तो यही पैच लगाएँ। एक ही पैच लगाना है।

1. Admin के src/Pages/companies/CompaniesHome.jsx का बैकअप रखें।
2. ZIP खोलकर src को Admin के package.json के पास पेस्ट करें।
   फ़ोल्डर मर्ज करें। पुराना src डिलीट न करें। ये दो फ़ाइलें होनी चाहिए
   src/Pages/companies/CompaniesHome.jsx
   src/Pages/companies/companyRanks.mjs
3. Admin को अपने सामान्य तरीके से बिल्ड और डिप्लॉय करें।
   WebApp, Cloud Functions, Firestore rules और .env में कोई बदलाव नहीं है।
   कोई नई पैकेज इंस्टॉलेशन या Sync CDN ज़रूरी नहीं है।

Content Management → Companies → Download Company Ranks

• Excel की Company Ranks शीट में हर रैंक की अलग पंक्ति है। रैंक नंबर कंपनी के
  Job Profiles में सेव किए गए क्रम से बनता है। इमेज का URL हो तो वह भी मिलेगा।
• Companies शीट में सभी कंपनियाँ, उनकी कुल रैंक, Active/Inactive स्टेटस और ID हैं।
  जिनकी कोई रैंक नहीं है, उनकी गिनती 0 होगी। 
• सर्च और खुले पेज से डाउनलोड की सूची नहीं बदलती। सेव किए हुए समान नामों वाली
  रैंक नहीं हटाई गई हैं। यूज़र की मैन्युअल एंट्री और टेम्पलेट के सबटाइप शामिल नहीं हैं।
• अगर पूरी सूची पहले से लोड नहीं है तो पहले क्लिक पर Companies की पूरी सूची
  एक बार लोड होगी। इसके लिए मौजूदा Firestore रीड्स लगेंगे। उसी लोड की गई
  सूची से अगली फ़ाइल बनाने पर कोई अतिरिक्त रीड नहीं लगता। नवीनतम डेटा के
  लिए Refresh Companies दबाएँ। ऑफलाइन अधूरी कैश लिस्ट एक्सपोर्ट नहीं होगी।
• पैच में लाइव डेटा नहीं है। डाउनलोड आपके Admin में लॉगिन करने पर वहीं बनेगा।
