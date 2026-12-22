// Dates are 1–31 of the scheduled IST month. Keep the copy in code once,
// storing only the Admin's edits in the existing Cloudflare schedule.
const morning = [
  "नया दिन, नई शुरुआत। अपनी फोटो से एक प्यारा सा गुड मॉर्निंग पोस्टर बनाइए।",
  "आज किसी ऐसे दोस्त को सुप्रभात कहिए जिससे कई दिनों से बात नहीं हुई।",
  "सुबह की चाय के साथ एक अच्छी बात भी हो जाए। आज का डिज़ाइन देखिए।",
  "टीम के लिए आज की शुरुआत एक मुस्कान से कीजिए। अपना पोस्टर तैयार करें।",
  "बड़ा लक्ष्य चुनिए और आज उसका पहला छोटा कदम उठाइए। सुप्रभात!",
  "किसी का दिन बनाने के लिए दो अच्छे शब्द काफ़ी हैं। सुबह की शुभकामना भेजिए।",
  "थोड़ी धूप, थोड़ी उम्मीद और ढेर सारी मुस्कान। आज का पोस्टर आपका इंतज़ार कर रहा है।",
  "आज अपनी टीम के किसी नए साथी का हौसला बढ़ाइए। एक खास शुभकामना भेजें।",
  "एक पल रुककर सोचिए, आज आप किस बात के लिए शुक्रगुज़ार हैं?",
  "दिन की शुरुआत अपने अंदाज़ में कीजिए। डिज़ाइन खोलें और उसमें अपना नाम लगाएँ।",
  "आज पहले उस काम को थोड़ा समय दीजिए जो आपके सपने के सबसे करीब है।",
  "सुबह की पहली मुस्कान अपनों के नाम। आज का गुड मॉर्निंग कार्ड बनाइए।",
  "एक नया विचार पूरी टीम को प्रेरित कर सकता है। आज आप क्या साझा करेंगे?",
  "किसी ने कल आपकी मदद की थी? आज सुबह एक प्यारे संदेश के साथ धन्यवाद कहिए।",
  "महीने का आधा सफ़र हो चला है। अब तक की छोटी जीत का जश्न मनाइए!",
  "अच्छी सुबह की शुरुआत एक अच्छे इरादे से होती है। आज का इरादा क्या है?",
  "आज किसी साथी की मेहनत की तारीफ़ कीजिए। आपके शब्द उनके लिए मायने रखते हैं।",
  "सुबह की ताज़गी अपने स्टेटस पर भी लाएँ। अपनी फोटो वाला डिज़ाइन बनाइए।",
  "हर सवाल कुछ नया सीखने का मौका है। आज अपनी टीम से एक नई बात सीखिए।",
  "अपने सबसे ज़रूरी काम से दिन शुरू कीजिए। बाकी कामों की बारी भी आएगी।",
  "आज की पहली शुभकामना उस इंसान के लिए जो हमेशा आपका साथ देता है।",
  "रोज़ थोड़ा अभ्यास, रोज़ थोड़ा सुधार। आज की शुरुआत किस आदत से करेंगे?",
  "नए दिन की नई तस्वीर देखिए। उस पर अपनी पहचान जोड़कर अपनों को भेजिए।",
  "जहाँ तक पहुँचे हैं, वहाँ तक आने में भी मेहनत लगी है। खुद को शाबाशी दीजिए।",
  "आज अपनी टीम को याद दिलाइए कि हर साथी की कोशिश कीमती है।",
  "दिल से निकली शुभकामना दूरियाँ कम करती है। किसी दूर के अपने को सुप्रभात कहिए।",
  "सुबह के कुछ मिनट अपने लिए रखिए। आज का दिन सुकून और उत्साह से भरा रहे।",
  "किसी पुराने साथी से फिर जुड़ने का अच्छा दिन है। एक मुस्कान से शुरुआत कीजिए।",
  "आज कोई एक अधूरा काम पूरा करने की ठानिए। दिन आपका है!",
  "इस महीने आपने क्या नया सीखा? एक अच्छी सीख अपनी टीम के साथ बाँटिए।",
  "महीने की आखिरी सुबह, पूरी टीम के नाम। खास पोस्टर के साथ सबको धन्यवाद कहिए।",
];
const night = [
  "आज का दिन जैसा भी रहा हो, अब थोड़ा आराम कीजिए। शुभ रात्रि का पोस्टर तैयार है।",
  "सोने से पहले किसी अपने को याद कीजिए। एक प्यारा सा गुड नाइट कार्ड भेजें।",
  "दिन भर की मेहनत के बाद अब सुकून की बारी है। आपको मीठे सपने आएँ।",
  "टीम को आज के साथ के लिए धन्यवाद कहिए। अपनी फोटो वाला शुभ रात्रि संदेश बनाइए।",
  "आज की एक अच्छी याद साथ रखिए और बाकी बातें कल के लिए छोड़ दीजिए।",
  "चाँदनी सी शांत रात हो और सुबह मुस्कान के साथ आए। आज का डिज़ाइन देखिए।",
  "जो काम आज पूरा हुआ, उसकी खुशी भी मनाइए। अब चैन की नींद लीजिए।",
  "आज किसी ने आपका दिन आसान बनाया? उन्हें एक खास गुड नाइट संदेश भेजिए।",
  "कल की पहली ज़रूरी बात लिख लीजिए। फिर मन को भी छुट्टी दीजिए।",
  "रात की आखिरी मुस्कान अपनों के नाम। अपना गुड नाइट पोस्टर बनाइए।",
  "आज मिली छोटी सी सीख कल आपकी मदद कर सकती है। उसे याद रखिए।",
  "दिन भर सबके लिए समय निकाला। अब कुछ पल अपने लिए भी रखिए।",
  "किसी साथी की कोशिश आज अनदेखी रह गई? रात से पहले उनकी तारीफ़ कर दीजिए।",
  "तारों भरी रात की शुभकामनाएँ। अपनी पसंद का शुभ रात्रि कार्ड साझा करें।",
  "अभी तक के सफ़र में आपका साथ देने वालों को आज दिल से शुक्रिया कहिए।",
  "हर दिन एक जैसी रफ़्तार ज़रूरी नहीं। आज जितना कर पाए, उसकी कद्र कीजिए।",
  "दूर बैठे परिवार को पास होने का एहसास दिलाइए। एक गुड नाइट पोस्टर भेजें।",
  "सुबह के लिए एक छोटा सा लक्ष्य तय कीजिए और आज की रात बेफ़िक्र सोइए।",
  "आज किसकी बात सुनकर आपको हँसी आई? उसी मुस्कान के साथ दिन पूरा कीजिए।",
  "काम की बातें कल भी हो जाएँगी। आज टीम को बस एक प्यारी सी शुभ रात्रि कहिए।",
  "आज की थकान यहीं छोड़ दीजिए। कल फिर ताज़ा मन से शुरुआत करेंगे।",
  "एक शांत शाम, कुछ अच्छे खयाल और अपनों का साथ। आपकी रात खूबसूरत हो।",
  "आज के गुड नाइट डिज़ाइन में अपना नाम जोड़िए और दोस्तों को भेजिए।",
  "कभी-कभी थोड़ी सी खामोशी भी अच्छी लगती है। कुछ पल सुकून के बिताइए।",
  "आज की सबसे अच्छी बात क्या रही? उसे याद करके मुस्कुराइए। शुभ रात्रि!",
  "अपनी टीम के किसी नए साथी को बताइए कि उनकी मेहनत नज़र आ रही है।",
  "दिन का आखिरी संदेश किसी खास के लिए रखिए। आज का पोस्टर खोलें।",
  "जो बात मन में है, उसे कागज़ पर लिख दीजिए। रात आराम के लिए है।",
  "आज सीखी हुई एक बात कल आज़माइएगा। अभी अपने सपनों से मिलने का समय है।",
  "इस महीने की कोई छोटी जीत याद कीजिए। उसके पीछे आपकी लगातार कोशिश है।",
  "महीने की आखिरी रात पर अपनों को शुभकामनाएँ भेजिए। अगली सुबह एक नई शुरुआत है।",
];
const defaults = {
  version: 1,
  Good_Morning: { title: "Good Morning, {name} ☀️", messages: morning },
  Greeting_Wishes: { title: "Good Night, {name} 🌙", messages: night },
};
function series(rule) {
  return rule.kind === "template" &&
    rule.mainType === "General" &&
    ["Good_Morning", "Greeting_Wishes"].includes(rule.type)
    ? defaults[rule.type]
    : null;
}
function resolveDay(rule, day) {
  const base = series(rule);
  if (!base || !rule.greetingPlan?.enabled) return rule;
  const row = rule.greetingPlan.days[day] || {};
  return {
    ...rule,
    title: row.title ?? base.title,
    body: row.body ?? base.messages[day - 1],
    pinned: row.pick,
    picks: row.pick ? [row.pick] : rule.picks,
  };
}
function normalizePlan(value, rule, model) {
  if (
    !series(rule) ||
    value?.version !== 1 ||
    typeof value.enabled !== "boolean" ||
    !value.days ||
    typeof value.days !== "object" ||
    Array.isArray(value.days)
  )
    throw Error("Invalid greeting plan. Refresh and try again.");
  const days = {};
  for (const [key, row] of Object.entries(value.days)) {
    if (!/^([1-9]|[12][0-9]|3[01])$/.test(key) || !row || typeof row !== "object" || Array.isArray(row))
      throw Error("Choose a day from 1 to 31.");
    const edit = {};
    for (const [field, max] of [
      ["title", 100],
      ["body", 300],
    ]) {
      if (row[field] === undefined) continue;
      const text = model.text(row[field], max);
      if (!text || row[field].length > max) throw Error("Day " + key + " needs a valid " + field + ".");
      edit[field] = text;
    }
    if (row.pick !== undefined) {
      if (!model.safeId(row.pick?.template) || !model.safeId(row.pick?.graphic))
        throw Error("Select a published design for day " + key + ".");
      edit.pick = { template: row.pick.template, graphic: row.pick.graphic };
    }
    if (Object.keys(edit).length) days[key] = edit;
  }
  const plan = { version: 1, enabled: value.enabled, days };
  const active = { ...rule, greetingPlan: { ...plan, enabled: true } };
  for (const day of Object.keys(days)) {
    const { title, body } = resolveDay(active, Number(day));
    if (!/\{name\}/i.test(title + " " + body)) throw Error("Add {name} to day " + day + ".");
  }
  return plan;
}
// A deliberate date selection takes precedence over the shared rotation pool.
function remember(rotation, day, choice) {
  const month = day.slice(0, 7);
  const used = rotation?.month === month ? rotation.used || [] : [];
  const last = { bg: choice.background, pic: choice.picture };
  return {
    choice,
    rotation: {
      month,
      last,
      used: [...used.filter((x) => x.bg !== last.bg && x.pic !== last.pic), last].slice(-31),
    },
  };
}
module.exports = { defaults, resolveDay, normalizePlan, remember };
