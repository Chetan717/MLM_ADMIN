import {shapes,logo} from './art.mjs';
import {dateKey,start,range,prior} from './stats.mjs';

const escapeText=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const count=n=>n==null?'—':Number(n).toLocaleString('en-IN',{maximumFractionDigits:1});
const money=n=>n==null?'—':'₹'+(n/100).toLocaleString('en-IN',{maximumFractionDigits:2});
const pct=(n,d)=>!d||n==null?'—':count(n/d*100)+'%';
const diff=(a,b)=>a==null||!b?'—':(a>b?'+':'')+count(100*(a-b)/b)+'%';
const stamp=n=>n?new Date(n).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'})+' IST':'—';
const svg=key=>`<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${shapes[key]||shapes.grid}</svg>`;
const dates=([a,b])=>({from:dateKey(a),to:dateKey(b-1)});
const band=({from,to})=>from===to?from:from+' → '+to;
const button=(a,t,cls='mbtn',attrs='')=>`<button class="${cls}" data-act="${escapeText(a)}" ${attrs}>${t}</button>`;
const go=(view,t)=>button('go/'+view,t,'mlink');
const note=t=>`<p class="note">${t}</p>`;
const box=(title,body,action='')=>`<section class="card listCard"><div class="mhead"><h2>${title}</h2>${action}</div>${body}</section>`;
const pair=(title,v)=>`<div class="pair"><span>${title}</span><strong>${v}</strong></div>`;
const cols=(a,b)=>`<div class="twocol">${a}${b}</div>`;
const opts=(rows,cur)=>rows.map(([k,t])=>`<option value="${escapeText(k)}" ${cur===k?'selected':''}>${escapeText(t)}</option>`).join('');
const colors=['#365cdd','#0aa289','#f1ab28','#8d6ef3','#5bacc7','#e57873'];
const keyLabel=r=>[r.label,r.actor?.slice(-6)].filter(Boolean).join(' · ')||'—';
const day=86400000;
export function csvCell(v){
  const s=String(v??'').replace(/[\r\n\t]/g,' ');
  return '"'+(/^\s*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
}
export function platformRows(text){
  const [head,...body]=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  if(head!=='day,install,uninstall'||!body.length||body.length>93)throw Error('Expected day,install,uninstall • 1–93 rows');
  const seen=new Set();
  return body.map((line,i)=>{
    const [day,install,uninstall,...extra]=line.split(',');
    if(extra.length||!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(start(day))||dateKey(start(day))!==day||day>dateKey(Date.now())||seen.has(day)||
      ![install,uninstall].every(n=>/^\d{1,10}$/.test(n)))throw Error('Invalid CSV row '+(i+2));
    seen.add(day);
    return {day,install:Number(install),uninstall:Number(uninstall)};
  });
}
function grid(rows){
  return '<div class="stats">'+rows.map(([icon,label,val,detail,link],i)=>{
    const inside=`<div class="metricname"><span class="tile">${svg(icon)}</span>${label}</div><div class="num"><b>${val}</b></div><div class="compare">${detail||'&nbsp;'}</div>`;
    const cls='card metric m'+i%4;
    return link?button('go/'+link,inside,cls):`<article class="${cls}">${inside}</article>`;
  }).join('')+'</div>';
}
export function mount(doc,api,close){
  const root=doc.getElementById('shell'),win=doc.defaultView;
  let hi=false,view='lifetime',mode='today',custom=dates(range('today',Date.now())),company='',page=0,stage='',q='',design='',topic='visitors',group='all',
    seq=0,ended=false,data,records,top,recent,previous,period,prevPeriod,tableRows=[],notice='',auto=false,timer;
  const t=(en,hindi)=>hi?hindi:en;
  const labels=()=>({
    lifetime:t('Lifetime overview','लाइफ़टाइम'),daily:t('Daily tracking','डेली ट्रैकिंग'),users:t('Users','यूज़र'),live:t('Live now','अभी सक्रिय'),companies:t('Companies','कंपनियाँ'),
    removed:t('Self-deleted accounts','खुद हटाए अकाउंट'),posters:t('Top posters','टॉप पोस्टर'),funnel:t('Poster journey','पोस्टर के चरण'),downloads:t('Download history','डाउनलोड रिकॉर्ड'),
    search:t('Search demand','सर्च की माँग'),plans:t('Sales by plan','प्लान की बिक्री'),payments:t('Payments','पेमेंट'),charts:t('Charts','चार्ट'),compare:t('Compare periods','तुलना'),
    issues:t('App issues','ऐप की समस्याएँ'),platform:t('Installs & uninstalls','इंस्टॉल और अनइंस्टॉल'),
    visitors:t('Unique visitors','अलग विज़िटर'),signups:t('New users','नए यूज़र'),active:t('Active users','सक्रिय यूज़र'),started:t('Started','शुरू किया'),
    made:t('Design loaded','डिज़ाइन लोड हुआ'),created:t('Design loads','डिज़ाइन लोड'),people:t('Downloaders','डाउनलोड करने वाले'),missing:t('No results','खाली सर्च'),
    revenue:t('Net sales','शुद्ध बिक्री'),paid:t('Paid orders','सफल ऑर्डर'),pending:t('Pending','लंबित'),failed:t('Failed / expired','असफल या एक्सपायर'),install:t('Installs','इंस्टॉल'),uninstall:t('Uninstalls','अनइंस्टॉल')
  });
  const menu=()=>[
    ['grid',t('Dashboard','डैशबोर्ड'),['lifetime','daily']],['users',t('Users','यूज़र'),['users','live','companies','removed']],
    ['layers',t('Posters','पोस्टर'),['posters','funnel','downloads','search']],['payment',t('Sales','बिक्री'),['plans','payments']],
    ['activity',t('Reports','रिपोर्ट'),['charts','compare','platform']],['error',labels().issues,['issues']]
  ];
  const isToday=()=>period?.to===dateKey(Date.now());
  const empty=()=>note(t('No records for this selection.','इस चयन के लिए रिकॉर्ड नहीं मिले।'));
  const salesInfo=()=>note(t('Only order pages already opened in Admin are included. Grouped by order date. Last synced ','Admin में पहले खोले गए ऑर्डर पेज ही शामिल हैं। तारीख ऑर्डर की है। अंतिम अपडेट ')+stamp(data.info.orders?.stamp));
  const titles=()=>({...labels(),downloads:t('Downloads','डाउनलोड')});
  function drawShell(){
    const groups=menu(),selected=groups.find(r=>r[2].includes(view));
    const nav=groups.map(([icon,text,views])=>button('go/'+views[0],svg(icon)+'<span>'+text+'</span>','navitem'+(views.includes(view)?' selected':''),'title="'+text+'"')).join('');
    const tabs=selected[2].map(k=>button('go/'+k,labels()[k],'',view===k?'aria-current="page"':'')).join('');
    root.innerHTML=`<button id="navShade" aria-label="Close" data-act="menu"></button><aside><div class="brand">${logo}<b>MLM<span>LIVE</span></b></div><nav><div class="navtitle">${t('Monitoring','मॉनिटरिंग')}</div>${nav}</nav><div class="waves"></div>${button('exit',svg('panel')+'<span>Admin console</span>','asidefoot')}</aside>
      <div id="main"><header><div class="row">${button('menu',svg('menu'),'icon','aria-label="Menu"')}<b class="adminlabel">MLMLIVE &nbsp; / &nbsp; ${selected[1]}</b></div>
      <div class="row tools">${button('lang',svg('globe')+t('हिन्दी','English'),'mbtn lang')}${button('refresh',t('Refresh','रिफ्रेश'))}${button('exit','← Admin','mbtn exit')}</div></header>
      <main><div class="heading"><h1>${labels()[view]}</h1><div class="mfilters" id="filters"></div></div>
      <div class="sectionmenu row"><div class="row">${tabs}</div></div><div id="content" class="clearHome" aria-live="polite">${note(t('Reading Cloudflare…','Cloudflare से डेटा आ रहा है…'))}</div></main></div>`;
    doc.documentElement.lang=hi?'hi':'en';
  }
  function filters(){
    const names=[['today',t('Today','आज')],['yesterday',t('Yesterday','कल')],['7',t('Last 7 days','पिछले 7 दिन')],['30',t('Last 30 days','पिछले 30 दिन')],['month',t('This month','इस महीने')],['past',t('Previous month','पिछले महीने')],['custom',t('Custom dates','तारीख चुनें')]];
    const co=[...new Set([...data.companies,company])].filter(Boolean);
    const tools=`<select aria-label="Period" id="mode">${opts(names,mode)}</select>${mode==='custom'?`<input aria-label="From" id="from" type="date" max="${dateKey(Date.now())}" value="${custom.from}"><input aria-label="To" id="to" type="date" max="${dateKey(Date.now())}" value="${custom.to}">${button('apply',t('Apply','लगाएँ'))}`:''}
    ${['removed','platform'].includes(view)?'':`<select id="company" aria-label="Company">${opts([['',t('All companies','सभी कंपनियाँ')],...co.map(k=>[k,k])],company)}</select>`}`;
    doc.getElementById('filters').innerHTML=(view==='lifetime'?'':tools)+button('csv',svg('export')+' CSV')+button('copy',svg('copy')+t('Copy','कॉपी'));
  }
  function totals(){
    const l=titles(),r=data.totals;
    return grid([
      ['users',l.visitors,count(r.visitors),t('Signed-in accounts','लॉगिन अकाउंट'),'users'],
      ['add',l.signups,count(r.signups),t('Completed signup','साइनअप पूरा हुआ'),'users/signup'],
      ['activity',l.active,count(r.active),pct(r.active,r.visitors)+' · '+l.visitors,'users/active'],
      ['live',l.live,isToday()?count(data.live.reduce((s,v)=>s+v.n,0)):'—',t('Activity in last 5 min','पिछले 5 मिनट की गतिविधि'),'live']
    ]);
  }
  function posterTotals(){
    const r=data.totals,l=titles();
    return grid([['layers',l.created,count(r.created),t('Editor background loaded','एडिटर बैकग्राउंड लोड'),'funnel'],['users',l.people,count(r.people),pct(r.people,r.visitors)+' · '+l.visitors,'users/download'],
      ['export',l.downloads,count(r.downloads),t('Image exports','इमेज एक्सपोर्ट'),'downloads'],['search',l.missing,count(r.missing),t('Searches','सर्च'),'search']]);
  }
  function sales(){
    const r=data.totals,l=titles();
    return grid([['payment',l.revenue,money(r.revenue),t('Recorded orders','दर्ज ऑर्डर'),'plans'],['check',l.paid,count(r.paid),'','payments/paid'],['clock',l.pending,count(r.pending),'','payments/pending_group'],['error',l.failed,count(r.failed),'','payments/failed_group']]);
  }
  function lifetime(){
    const h=data.info.home||{},u=data.info.leads||{},life=data.life;
    const info=t('Since tracking began','ट्रैकिंग शुरू होने से');
    const profiles=u.profile??h.totalProfiles,total=u.listed??h.totalUsers;
    const pending=profiles!=null&&total>=profiles&&total!=null?total-profiles:null;
    const list=[
      ['users',t('Total users','कुल यूज़र'),h.totalUsers,t('Admin overview','Admin का सारांश')],
      ['profileDone',t('Profiles created','बनी प्रोफाइल'),profiles,pct(profiles,total)],
      ['clock',t('Profile pending','अधूरी प्रोफाइल'),pending,pct(pending,total)],
      ['export',t('Ever downloaded','डाउनलोड किया'),u.downloaded,pct(u.downloaded,u.listed)],
      ['noFile',t('No recorded download','डाउनलोड दर्ज नहीं'),u.never,pct(u.never,u.listed)],
      ['layers',titles().downloads,life.downloads,info],
      ['users',labels().removed,life.removed,info],
      ['companies',labels().companies,h.totalCompanies,'Admin'],
      ['users',t('Marketing team','मार्केटिंग टीम'),h.totalMteam,count(h.activeMteam)+' '+t('active','सक्रिय')],
      ['panel',t('Admins','एडमिन'),h.totalAdmins,'Admin'],
      ['payment',t('Subscriptions','सब्सक्रिप्शन'),h.totalSubs,count(h.uniqueSubUsers)+' '+labels().users],
      ['check',t('Active subscriptions','सक्रिय सब्सक्रिप्शन'),h.activeSubs,count(h.expiredSubs)+' '+t('expired','एक्सपायर')]];
    tableRows=[['Metric','Value','Source / share'],...list.map(x=>x.slice(1))];
    return grid(list.map(([icon,k,v,d],i)=>[icon,k,count(v),d,'detail/'+i]))+
      box(t('Data coverage','डेटा की जानकारी'),pair('Admin · Home',stamp(h.stamp))+pair('Admin · Leads',stamp(u.stamp))+pair('Cloudflare · '+info,stamp(data.info.start?.stamp))+
        note(t('A dash means no source yet. Home and Leads totals update on normal Admin use. Install data comes from the store report.','डैश का मतलब डेटा अभी उपलब्ध नहीं है। Home और Leads खुलने पर सारांश अपडेट होते हैं। इंस्टॉल डेटा स्टोर रिपोर्ट से आता है।')),
        go('platform',labels().platform+' →'));
  }
  function trend(){
    const labels=titles(),choices=['visitors','signups','active','people','downloads','created','missing','issues'];
    const series=data.daily,peak=Math.max(1,...series.map(r=>r[topic]));
    const list=series.map((r,i)=>{
      const x=series.length===1?287:42+504*i/(series.length-1),y=162-135*r[topic]/peak;
      return {x,y,value:r[topic],date:r.day};
    });
    const points=list.map(v=>v.x+','+v.y).join(' ');
    const plot=list.length?`<svg class="plotChart" viewBox="0 0 586 205" role="img" aria-label="${labels[topic]}">
      <path d="M42 27H546 M42 95H546 M42 162H546" stroke="#e2e8f5"/><text x="3" y="30">${count(peak)}</text><text x="6" y="165">0</text>
      <polygon fill="#3660da12" points="42,162 ${points} 546,162"/><polyline fill="none" stroke="#345dda" stroke-width="3" points="${points}"/>
      ${list.map((r,i)=>`<circle cx="${r.x}" cy="${r.y}" r="4" fill="#365cdd"><title>${escapeText(r.date)} · ${count(r.value)}</title></circle>${i%Math.ceil(list.length/6)===0?`<text text-anchor="middle" x="${r.x}" y="190">${escapeText(r.date.slice(5))}</text>`:''}`).join('')}</svg>`:empty();
    return box(t('Daily trend','दिन के हिसाब से'),plot+note(t('Dates with recorded activity · IST','दर्ज गतिविधि वाले दिन · IST')),`<select aria-label="Chart" id="topic">${opts(choices.map(k=>[k,labels[k]]),topic)}</select>`);
  }
  function liveRing(){
    const total=data.live.reduce((s,r)=>s+r.n,0);
    let start=0;
    const stops=data.live.map((r,i)=>{const a=start;start+=100*r.n/total;return colors[i%colors.length]+' '+a+'% '+start+'%';});
    const ring=total?`<div class="mring" style="background:conic-gradient(${stops.join(',')})"><b>${count(total)}</b></div>`:'';
    return box(labels().live,ring+data.live.map((r,i)=>pair(`<i class="mdot" style="background:${colors[i%colors.length]}"></i>`+escapeText(r.category),count(r.n))).join('')+
      note(t('Last recorded action per account in 5 minutes. Batched updates may lag.','5 मिनट में हर अकाउंट का आखिरी दर्ज काम। बैच में अपडेट आने से थोड़ी देरी हो सकती है।')),go('live',t('View users','यूज़र देखें')));
  }
  function journey(){
    const l=labels(),r=data.totals;
    const rows=[['started',l.started,r.started],['created',l.made,r.made],['download',l.people,r.people],
      ['unmade',t('Started, no load','शुरू किया, लोड नहीं हुआ'),r.started==null?null:r.started-r.made],
      ['unfinished',t('Loaded, no export','लोड हुआ, डाउनलोड नहीं हुआ'),r.made==null?null:r.made-r.people]];
    tableRows=[[t('Stage','चरण'),l.users,'Share'],...rows.map(([,s,n])=>[s,n,pct(n,r.started)])];
    return box(l.funnel,rows.map(([k,s,n])=>pair(go('users/'+k,s),count(n)+' · '+pct(n,r.started))).join('')+
      note(t('Unique accounts within the selected dates. A loaded editor background indicates a design preview.','चुनी तारीख में अलग-अलग अकाउंट। डिज़ाइन लोड का मतलब एडिटर में बैकग्राउंड दिखना है।')));
  }
  function daily(){
    const l=labels(),r=data.totals;
    const tops=top.map(p=>pair(go('design/'+p.design,escapeText(p.title||p.category)+' · '+escapeText(p.design.slice(-6))),count(p.downloads))).join('');
    const people=recent.map(p=>pair(go('actor/'+p.actor,escapeText(keyLabel(p))),escapeText(p.kind)+' · '+count(p.downloads))).join('');
    const log=box(t('Needs attention','ध्यान दें'),pair(go('payments/pending_group',l.pending),count(r.pending))+pair(go('payments/failed_group',l.failed),count(r.failed))+
      pair(go('search',l.missing),count(r.missing))+pair(go('issues',l.issues),count(r.issues))+pair(go('removed',l.removed),count(r.removed))+salesInfo());
    tableRows=[['Metric','Value'],...Object.keys(r).map(k=>[titles()[k]||k,k==='revenue'?money(r[k]):r[k]])];
    return totals()+posterTotals()+cols(trend(),liveRing())+
      cols(box(l.posters,tops||empty(),go('posters',t('View all','सभी देखें'))),log)+
      cols(box(t('Recent users','हाल के यूज़र'),people||empty(),go('users',l.users)),box(t('Store data','स्टोर रिपोर्ट'),pair(l.install,count(r.install))+pair(l.uninstall,count(r.uninstall))+note(count(r.platformDays)+' '+t('days supplied','दिन का डेटा मिला')),go('platform',l.platform)))+sales();
  }
  function table(head,rows,actions=[]){
    tableRows=[head,...rows];
    if(!rows.length)return empty();
    return `<div class="scroller"><table><thead><tr>${head.map(k=>'<th>'+escapeText(k)+'</th>').join('')}${actions.length?'<th></th>':''}</tr></thead><tbody>${rows.map((row,i)=>'<tr>'+row.map(x=>'<td>'+escapeText(x)+'</td>').join('')+(actions.length?'<td>'+actions[i]+'</td>':'')+'</tr>').join('')}</tbody></table></div>`;
  }
  function compare(){
    const l=titles(),r=data.totals,old=previous.totals;
    const topics={users:['visitors','signups','active','removed'],posters:['started','made','created','people','downloads','missing'],payments:['paid','pending','failed','revenue'],issues:['issues','install','uninstall']};
    const keys=group==='all'?Object.values(topics).flat():topics[group];
    const controls=`<select id="group" aria-label="Compare">${opts([['all',t('All metrics','सभी आँकड़े')],...Object.keys(topics).map(k=>[k,l[k]])],group)}</select>`;
    const warn=previous.partial||previous.capped||data.capped||data.partial;
    return box(l.compare,(warn?note(t('Coverage is incomplete. Percentage changes are hidden.','डेटा अधूरा है इसलिए प्रतिशत बदलाव नहीं दिखाए गए हैं।')):'')+
      table([t('Metric','माप'),band(period),band(prevPeriod),t('Change','बदलाव')],keys.map(k=>{
        const fmt=k==='revenue'?money:count;
        return [l[k],fmt(r[k]),fmt(old[k]),warn?'—':diff(r[k],old[k])];
      }))+salesInfo(),controls);
  }
  function detail(){
    const rows=records.rows,l=labels(),user=t('User','यूज़र'),co=t('Company','कंपनी'),time=t('Time','समय'),exported=titles().downloads;
    const logs=rows.map(r=>go('actor/'+r.actor,exported+' →'));
    let prefix='',controls='',html='';
    const query=`<form id="qform" class="mfilters"><input id="query" maxlength="40" value="${escapeText(q)}" placeholder="${t('Last 4 digits or ID','अंतिम 4 अंक या ID')}"><button class="mbtn">${svg('search')}${t('Search','खोजें')}</button></form>`;
    if(view==='live'||view==='users'){
      prefix=view==='live'?liveRing():totals();
      const stages=[['',t('All','सभी')],['active',l.active],['signup',l.signups],['started',l.started],['created',l.made],['download',l.people],['never',t('No export in period','इस अवधि में डाउनलोड नहीं')],['unmade',t('Started only','सिर्फ शुरू किया')],['unfinished',t('Loaded only','सिर्फ लोड हुआ')]];
      controls=query+`<select id="stage" aria-label="Filter">${opts(stages,stage)}</select>`;
      if(stage==='unfinished'||stage==='unmade')controls+=button('draft',t('Preview reminder','रिमाइंडर देखें'));
      html=table([user,co,t('Last action','आखिरी काम'),time,exported],rows.map(r=>[keyLabel(r),r.company||'—',r.kind+' · '+r.category,stamp(r.at),r.downloads]),logs);
    }else if(view==='downloads'){
      controls=query+(design?button('go/downloads',t('Clear design','डिज़ाइन हटाएँ')):'');
      html=table([user,t('Poster','पोस्टर'),t('Type','प्रकार'),'ID',co,time],rows.map(r=>[keyLabel(r),r.title,r.category,r.design?.slice(-8)||'—',r.company||'—',stamp(r.at)]));
    }else if(view==='posters'){
      prefix=posterTotals();
      html=table(['#',t('Poster','पोस्टर'),t('Type','प्रकार'),'ID',exported,l.people],rows.map((r,i)=>[page*20+i+1,r.title,r.category,r.design.slice(-8),r.downloads,r.people]),rows.map(r=>go('design/'+r.design,l.users+' →')));
    }else if(view==='companies'){
      html=table([co,l.visitors,l.signups,l.active,l.people,exported],rows.map(r=>[r.company||'—',r.visitors,r.signups,r.active,r.people,r.downloads]),rows.map((r,i)=>r.company?go('company/'+i,l.users+' →'):''));
    }else if(view==='removed'){
      prefix=note(t('Only successful primary self-deletions. No admin removals or app uninstalls. Identifiers hidden after 30 days.','खुद अकाउंट हटाने पर ही एंट्री आती है। एडमिन के हटाए अकाउंट और अनइंस्टॉल अलग हैं। 30 दिन बाद पहचान छिप जाती है।'));
      html=table([t('First name','पहला नाम'),t('Mobile','मोबाइल'),time,t('Cleanup','सफ़ाई')],rows.map(r=>[r.label||'—',r.suffix?'••••'+r.suffix:'—',stamp(r.at),r.cleanup?t('Complete','पूरी'):t('Review needed','जाँच करें')]));
    }else if(view==='search'){
      html=note(t('Searches in the loaded catalogue, grouped after a pause.','लोड किए गए कैटलॉग में सर्च रुकने के बाद गिनती।'))+table([t('Search term','सर्च शब्द'),t('Searches','कुल सर्च'),l.missing],rows.map(r=>[r.title,r.n,r.missing]));
    }else if(view==='issues'){
      html=table([t('Issue','समस्या'),user,co,time,t('Resolved','समाधान')],rows.map(r=>[r.category,keyLabel(r),r.company||'—',stamp(r.at),stamp(r.resolved)]),rows.map((r,i)=>r.resolved?'✓':button('resolve/'+i,t('Mark resolved','हल हुआ'),'mlink')));
    }else if(view==='plans'||view==='payments'){
      prefix=sales()+salesInfo();
      if(view==='plans')html=table([t('Plan','प्लान'),l.paid,l.revenue,l.pending,l.failed],rows.map(r=>[r.plan,r.paid,money(r.revenue),r.pending,r.failed]));
      else {
        controls=`<select id="stage" aria-label="Status">${opts([['',t('All statuses','सभी')],['pending_group',l.pending],['failed_group',l.failed],...['paid','created','creation_unknown','pending','failed','expired','refunded','partially_refunded','disputed'].map(k=>[k,k])],stage)}</select>`;
        html=table(['ID',t('Plan','प्लान'),co,t('Order amount','ऑर्डर राशि'),t('Status','स्थिति'),time],rows.map(r=>[r.ref.slice(-8),r.plan,r.company||'—',money(r.paise),r.status,stamp(r.at)]),rows.map((r,i)=>button('order/'+i,t('Details','विवरण'),'mlink')));
      }
    }
    const pager=`<div class="pager">${button('prev','←','mbtn',page?'':'disabled')}${page+1}${button('next','→','mbtn',records.next?'':'disabled')}<small>${t('CSV exports this page','CSV में यह पेज आएगा')}</small></div>`;
    return prefix+box(l[view],html+pager,'<div class="mfilters">'+controls+'</div>');
  }
  function content(){
    if(view==='lifetime')return lifetime();
    if(view==='daily')return daily();
    if(view==='funnel')return posterTotals()+journey();
    if(view==='compare')return compare();
    const l=titles();
    if(view==='charts')return cols(trend(),liveRing())+box(t('Daily counts','रोज़ की गिनती'),table(['IST',l.visitors,l.signups,l.active,l.people,l.downloads,l.issues],data.daily.map(r=>[r.day,r.visitors,r.signups,r.active,r.people,r.downloads,r.issues])));
    if(view==='platform'){
      const rows=Object.entries(data.info).filter(([k])=>k.startsWith('platform:')).sort(([a],[b])=>b.localeCompare(a)).map(([k,r])=>[k.slice(9),r.install,r.uninstall,stamp(r.stamp)]);
      return box(l.platform,note(t('Import store totals, one row per day. No personal data. Missing days are unknown.','स्टोर से हर दिन का सारांश डालें। निजी डेटा न डालें। छूटे दिन की जानकारी उपलब्ध नहीं है।'))+
        '<code>day,install,uninstall</code>'+table(['IST',l.install,l.uninstall,t('Imported','अपलोड')],rows),'<input id="importer" aria-label="CSV" type="file" accept=".csv">');
    }
    return detail();
  }
  function paint(){
    drawShell();filters();
    const cap=data.capped?`<div class="mwarn">${t('Daily event limit reached. Activity data is incomplete.','दैनिक सीमा पूरी हुई। गतिविधि का डेटा अधूरा है।')}</div>`:'';
    const partial=data.partial && !['lifetime','platform'].includes(view)?note(t('Partial period. Tracking started ','अधूरी अवधि। ट्रैकिंग शुरू ')+stamp(data.info.start?.stamp)+' · '+t('Up to 93 days of detail.','अधिकतम 93 दिन का विवरण।')):'';
    const autoBtn=['live','daily'].includes(view)&&isToday()?button('auto',auto?t('Pause updates','अपडेट रोकें'):t('Auto · 2 min','ऑटो · 2 मिनट')):'';
    const heading=`<div class="mhead"><small>${view==='lifetime'?'Cloudflare D1':band(period)} · ${t('As of','अपडेट')} ${stamp(data.now)}</small>${autoBtn}</div>`;
    doc.getElementById('content').innerHTML=heading+cap+partial+'<div id="mstatus" role="status">'+escapeText(notice)+'</div>'+content();
    arm();
  }
  function arm(){
    clearTimeout(timer);
    if(auto&&!ended&&['live','daily'].includes(view)&&isToday()&&!doc.hidden&&!document.hidden){
      timer=setTimeout(()=>{if(!document.hidden&&!doc.hidden)void load();},120000);
    }
  }
  function status(text){notice=text;const el=doc.getElementById('mstatus');if(el)el.textContent=text;}
  function reset(){page=0;stage='';design='';q='';notice='';}
  async function load(){
    const id=++seq;
    clearTimeout(timer);drawShell();
    try{
      const bounds=range(view==='lifetime'?'today':mode,Date.now(),custom.from,custom.to);
      period=dates(bounds);prevPeriod=dates(prior(bounds,mode));
      const base={...period,company:view==='lifetime'?'':company};
      const read=(key,extra={})=>api.read({...base,view:key,...extra});
      const list=['users','live','downloads','posters','search','companies','issues','plans','payments','removed'].includes(view);
      const [summary,detailData,topData,recentData,before]=await Promise.all([
        read('overview'),list?read(view,{page,stage,q,design}):null,
        view==='daily'?read('top'):null,view==='daily'?read('users',{page:0,stage:'',q:'',design:''}):null,
        view==='compare'?read('compare',prevPeriod):null
      ]);
      if(id!==seq||ended)return;
      data=summary;records=detailData;top=topData?.rows?.slice(0,5);recent=recentData?.rows?.slice(0,5);previous=before;
      paint();
    }catch(e){
      if(id!==seq||ended)return;
      auto=false;
      doc.getElementById('content').innerHTML=box(t('Report unavailable','रिपोर्ट नहीं मिली'),note(escapeText(e.message))+button('refresh',t('Retry','फिर कोशिश करें'))+button('reset',t('Today · all companies','आज · सभी कंपनियाँ')));
    }
  }
  function navigate(target,arg){
    if(target==='detail'){
      const row=tableRows[Number(arg)+1];
      const h=data.info.home,u=data.info.leads;
      status(row.join(' · ')+' · '+(arg==='5'||arg==='6'?stamp(data.info.start?.stamp):stamp(['1','2','3','4'].includes(arg)?u?.stamp||h?.stamp:h?.stamp)));
      return;
    }
    const selected=target==='company'?records.rows[Number(arg)].company:company;
    reset();auto=false;
    if(target==='actor'){view='downloads';q=arg;}
    else if(target==='design'){view='downloads';design=arg;}
    else if(target==='company'){view='users';company=selected;}
    else {view=target;stage=arg||'';}
    if(['removed','platform','lifetime'].includes(view))company='';
    if(view==='live'&&!isToday())mode='today';
    doc.body.classList.remove('navopen');
    win.scrollTo(0,0);void load();
  }
  async function click(e){
    const act=e.target.closest('[data-act]')?.dataset.act;
    if(!act)return;
    const [action,arg,sub]=act.split('/');
    try {
      if(action==='exit')return close();
      if(action==='menu'){doc.body.classList.toggle(win.innerWidth<=970?'navopen':'compact');return;}
      if(action==='lang'){hi=!hi;return void load();}
      if(action==='go')return navigate(arg,sub);
      if(action==='refresh'){api.clear();notice='';return void load();}
      if(action==='reset'){reset();mode='today';company='';return void load();}
      if(action==='auto'){auto=!auto;paint();return;}
      if(action==='apply'){
        const from=doc.getElementById('from').value,to=doc.getElementById('to').value;
        if(!from||!to||from>to||to>dateKey(Date.now())||start(to)-start(from)>92*day)return status(t('Select 1–93 days through today.','आज तक के 1–93 दिन चुनें।'));
        custom={from,to};reset();return void load();
      }
      if(action==='next'||action==='prev'){page+=action==='next'?1:-1;return void load();}
      if(action==='draft')return status(t('Preview only • Your poster is waiting. Open the editor to finish and download it.','केवल प्रीव्यू • आपका पोस्टर बाकी है। एडिटर खोलकर इसे पूरा करें और डाउनलोड करें।'));
      if(action==='order'){
        const r=records.rows[Number(arg)];
        return status([r.ref,r.status,r.plan,money(r.paise),stamp(r.at),t('Synced','अपडेट')+' '+stamp(r.refreshed)].join(' · '));
      }
      if(action==='resolve'){
        const {event,day}=records.rows[Number(arg)];
        await api.write('resolve',{event,day});return void load();
      }
      if(action==='copy'||action==='csv'){
        const info=[['MLMLIVE',labels()[view],view==='lifetime'?'Lifetime':band(period),company,stamp(data.now)],
          [data.capped?'Activity capped':'',data.partial?'Partial period':'','Order data from viewed pages only',stamp(data.info.orders?.stamp)]];
        const text=[...info,...tableRows].map(row=>row.map(csvCell).join(',')).join('\r\n');
        if(action==='copy'){await navigator.clipboard.writeText(text);return status(t('Copied','कॉपी हो गया'));}
        const href=URL.createObjectURL(new Blob(['\uFEFF'+text],{type:'text/csv;charset=utf-8;'}));
        const a=doc.createElement('a');a.href=href;a.download='MLMLIVE-'+view+'-'+period.from+'-'+(page+1)+'.csv';
        doc.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);
      }
    }catch(e){status(e.message);}
  }
  async function change(e){
    const el=e.target;
    if(el.id==='mode'){mode=el.value;reset();if(mode==='custom'){custom=period;auto=false;clearTimeout(timer);filters();return;}void load();}
    if(el.id==='company'){company=el.value;reset();void load();}
    if(el.id==='topic'){topic=el.value;paint();}
    if(el.id==='group'){group=el.value;paint();}
    if(el.id==='stage'){stage=el.value;page=0;void load();}
    if(el.id==='importer'&&el.files[0]){
      try{
        const file=el.files[0];if(file.size>10000)throw Error('Maximum 10 KB');
        const rows=platformRows(await file.text());
        if(!win.confirm(t('Replace store totals for these days? ','इन दिनों के स्टोर आँकड़े बदलें? ')+rows.length))return;
        await api.write('snapshot',{kind:'platform',rows});
        const dates=rows.map(r=>r.day).sort();
        if(start(dates.at(-1))-start(dates[0])<=92*day){mode='custom';custom={from:dates[0],to:dates.at(-1)};}
        notice=t('Store totals saved','स्टोर के आँकड़े सेव हुए');void load();
      }catch(e){status(e.message);}
    }
  }
  function submit(e){if(e.target.id==='qform'){e.preventDefault();q=doc.getElementById('query').value.trim();page=0;void load();}}
  const keydown=e=>{if(e.key==='Escape'){e.preventDefault();close();}};
  root.addEventListener('click',click);root.addEventListener('change',change);root.addEventListener('submit',submit);
  doc.addEventListener('keydown',keydown);document.addEventListener('visibilitychange',arm);void load();
  return ()=>{ended=true;seq++;clearTimeout(timer);root.removeEventListener('click',click);root.removeEventListener('change',change);root.removeEventListener('submit',submit);doc.removeEventListener('keydown',keydown);document.removeEventListener('visibilitychange',arm);};
}
