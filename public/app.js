const $ = s => document.querySelector(s);
const money = n => new Intl.NumberFormat("fr-FR",{maximumFractionDigits:0}).format(Math.round(Number(n)||0))+" GNF";
const wholeNumber = n => Math.round(Number(n)||0).toLocaleString("fr-FR");
let products = [];
let productLoadVersion = 0;
function invalidateProductLoads(){productLoadVersion++;}
function currentProductCompanyKey(){return String(currentUser?.companyId??currentUser?.company_id??"");}
function setProductsLoadStatus(message){const status=$("#productsLoadStatus");if(status)status.textContent=message||"";}
let selectedProductImages = [];
let existingProductImages = [];
let currentUser = null;
let companyRuntimeSettings = {};
let appearancePreferences = {theme:"light",fontScale:"1",accent:"blue",fontFamily:"system",density:"comfortable",sidebar:"normal"};
const appearanceColors={blue:"#2563eb",indigo:"#4f46e5",teal:"#0d9488",green:"#16a34a",violet:"#7c3aed",orange:"#ea580c"};
function applyAppearancePreferences(p=appearancePreferences){appearancePreferences={...appearancePreferences,...p};const appView=document.getElementById("appView");if(!appView)return;const systemDark=window.matchMedia?.("(prefers-color-scheme: dark)").matches;const dark=appearancePreferences.theme==="dark"||(appearancePreferences.theme==="system"&&systemDark);appView.classList.toggle("appearance-dark",!!dark);appView.classList.toggle("appearance-compact",appearancePreferences.density==="compact");appView.classList.toggle("appearance-sidebar-compact",appearancePreferences.sidebar==="compact");appView.style.setProperty("--blue",appearanceColors[appearancePreferences.accent]||appearanceColors.blue);appView.style.setProperty("--user-font-scale",String(Number(appearancePreferences.fontScale)||1));const fonts={system:"system-ui,-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif",arial:"Arial, sans-serif",georgia:"Georgia, serif",verdana:"Verdana, sans-serif"};appView.style.setProperty("--user-font-family",fonts[appearancePreferences.fontFamily]||fonts.system);}
async function loadAppearancePreferences(){try{const d=await api("/api/appearance");appearancePreferences={...appearancePreferences,...(d.preferences||{})};applyAppearancePreferences();const form=document.getElementById("appearanceForm");if(form)for(const [k,v] of Object.entries(appearancePreferences))if(form.elements[k])form.elements[k].value=String(v);}catch(e){console.warn("Préférences d’apparence indisponibles :",e.message)}}
let toastTimer;
function toast(message,error=false){const el=$("#toast");el.textContent=message;el.className="toast show"+(error?" error":"");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.className="toast",3200)}
async function api(url,options={}){const res=await fetch(url,{credentials:"same-origin",...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});const data=await res.json().catch(()=>({}));if(res.status===402&&data.subscriptionRequired&&currentUser){setTimeout(()=>navigate("subscription"),0)}if(!res.ok)throw new Error(data.error||"Une erreur est survenue.");return data}
function formData(form){return Object.fromEntries(new FormData(form).entries())}
function showAuth(tab="login",showForm=false){$("#publicHome")?.classList.remove("hidden");$("#authView")?.classList.toggle("hidden",!showForm);$("#appView")?.classList.add("hidden");document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));["loginForm","registerForm","forgotPasswordForm","resetPasswordForm"].forEach(id=>$("#"+id)?.classList.add("hidden"));if(showForm)$("#"+(tab==="register"?"registerForm":"loginForm"))?.classList.remove("hidden")}
function showAuthForm(id){$("#publicHome")?.classList.remove("hidden");$("#authView")?.classList.remove("hidden");$("#appView")?.classList.add("hidden");["loginForm","registerForm","verifyRegistrationForm","forgotPasswordForm","resetPasswordForm"].forEach(formId=>$("#"+formId)?.classList.toggle("hidden",formId!==id));document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.tab===(id==="registerForm"?"register":"login")))}
let pendingResetEmail="";
function viewStorageKey(){const identity=currentUser?.companyId||currentUser?.company_id||currentUser?.company?.id||currentUser?.id||currentUser?.email||"session";return "ismaglobal:last-view:"+String(identity)}
let currentVisiblePage="dashboard",viewRestoreInProgress=false,viewSaveQueued=false;
function collectScrollState(){const target=document.getElementById(currentVisiblePage+"Page");const containers={};if(target)target.querySelectorAll("[id]").forEach(el=>{if(el.scrollHeight>el.clientHeight+8&&el.clientHeight>0)containers[el.id]=el.scrollTop});return {page:currentVisiblePage||"dashboard",windowY:Math.max(0,window.scrollY||0),containers,savedAt:Date.now()}}
function saveCurrentView(){if(!currentUser||viewRestoreInProgress)return;try{const key=viewStorageKey(),all=JSON.parse(localStorage.getItem(key)||"{}");all.pages=all.pages||{};all.page=currentVisiblePage||"dashboard";all.pages[all.page]=collectScrollState();all.savedAt=Date.now();localStorage.setItem(key,JSON.stringify(all))}catch(e){}}
function queueViewSave(){if(!currentUser||viewRestoreInProgress||viewSaveQueued)return;viewSaveQueued=true;requestAnimationFrame(()=>{viewSaveQueued=false;saveCurrentView()})}
window.addEventListener("scroll",queueViewSave,{passive:true});
document.addEventListener("scroll",queueViewSave,{passive:true,capture:true});
function restoreLastView(){let saved=null;try{saved=JSON.parse(localStorage.getItem(viewStorageKey())||"null")}catch(e){}const requestedPage=saved?.page; if(requestedPage&&moduleMarkup[requestedPage]&&!document.getElementById(requestedPage+"Page"))ensureModulePage(requestedPage);const page=requestedPage&&(document.getElementById(requestedPage+"Page")||moduleMarkup[requestedPage])?requestedPage:"dashboard";const state=saved?.pages?.[page]||saved||{};viewRestoreInProgress=true;const restore=()=>{window.scrollTo(0,Math.max(0,Number(state.windowY??state.scrollY)||0));Object.entries(state.containers||{}).forEach(([id,y])=>{const el=document.getElementById(id);if(el&&document.getElementById(page+"Page")?.contains(el))el.scrollTop=Math.max(0,Number(y)||0)})};Promise.resolve(navigate(page)).then(()=>{requestAnimationFrame(()=>{restore();setTimeout(restore,250);setTimeout(restore,700);setTimeout(()=>{restore();viewRestoreInProgress=false;saveCurrentView()},1200)})}).catch(()=>{viewRestoreInProgress=false;navigate("dashboard")})}
function showApp(){if(currentUser?.isPlatformAdmin){location.replace("/admin");return;} $("#settingsNav")?.classList.toggle("hidden",!(["Administrateur","Gérant"].includes(currentUser.role)));$("#settingsMenuBtn")?.classList.remove("hidden");$("#marketWorkspaceLink")?.classList.toggle("hidden",!["Administrateur","Gérant"].includes(currentUser.role));$("#appearanceSettingsEntry")?.classList.toggle("hidden",["Administrateur","Gérant"].includes(currentUser.role)); $("#publicHome")?.classList.add("hidden");$("#authView")?.classList.add("hidden");$("#appView")?.classList.remove("hidden");$("#platformNav")?.classList.toggle("hidden",!currentUser.isPlatformAdmin);$("#userName").textContent=currentUser.name;$("#welcomeName").textContent=currentUser.name.split(" ")[0];renderUserAvatar("",currentUser.name);api("/api/profile").then(p=>renderUserAvatar(p.avatar_url,p.full_name)).catch(()=>{});$("#userRole").textContent=currentUser.role;$("#companyLabel").textContent=currentUser.companyName||"Mon entreprise";$("#today").textContent=new Intl.DateTimeFormat("fr-FR",{dateStyle:"full"}).format(new Date());$("#year").textContent=new Date().getFullYear();refreshWorkspaceList();restoreLastView();applyProductFeaturePreferences(companyRuntimeSettings.feature_preferences||{});api("/api/settings").then(d=>{companyRuntimeSettings=d||{};applyInterfaceLanguage(d.language||"fr");applyProductFeaturePreferences(d.feature_preferences||{});}).catch(()=>{});loadAppearancePreferences();}
let workspaceListLoadVersion=0;
async function refreshWorkspaceList(){
 const host=$("#workspaceList");if(!host||!currentUser||currentUser.isPlatformAdmin)return;
 const loadVersion=++workspaceListLoadVersion;
 host.replaceChildren();
 try{
  const response=await api("/api/account/workspaces");
  if(loadVersion!==workspaceListLoadVersion||!host.isConnected)return;
  const spaces=Array.isArray(response)?response:[];
  const uniqueSpaces=[...new Map(spaces.filter(space=>space&&space.id!=null).map(space=>[String(space.id),space])).values()];
  if(!uniqueSpaces.length){const p=document.createElement("p");p.className="muted";p.textContent="Aucun espace n’est encore associé à ce compte.";host.append(p);return;}
  uniqueSpaces.forEach(space=>{
   const card=document.createElement("article");card.className="workspace-choice"+(space.current?" current":"");
   const info=document.createElement("div");
   const name=document.createElement("strong");name.textContent=space.name;
   const meta=document.createElement("p");meta.textContent=(space.businessType||"general").replaceAll("_"," ")+" · "+space.role+" · "+(space.status==="active"?"Actif":space.status);
   info.append(name,meta);card.append(info);
   const action=document.createElement("button");action.type="button";action.className=space.current?"secondary small":"primary small";
   action.textContent=space.current?"Continuer":"Ouvrir";
   action.disabled=false;action.dataset.current=space.current?"true":"false";action.dataset.workspaceId=String(space.id);
   card.append(action);host.append(card);
  });
 }catch(error){if(loadVersion!==workspaceListLoadVersion)return;const p=document.createElement("p");p.className="muted";p.textContent=error.message||"Impossible de charger les espaces.";host.append(p);}
}
function openWorkspaceModal(required=false){const modal=$("#workspaceModal");if(!modal)return;modal.classList.toggle("workspace-landing",!!required);modal.dataset.required=required?"true":"false";$("#workspaceModalClose")?.classList.toggle("hidden",!!required);modal.classList.remove("hidden");modal.setAttribute("aria-hidden","false");refreshWorkspaceList();if(!required)$("#workspaceCreateForm [name=company]")?.focus();}
function closeWorkspaceModal(){const modal=$("#workspaceModal");if(modal?.dataset.required==="true")return;modal?.classList.remove("workspace-landing");modal?.classList.add("hidden");modal?.setAttribute("aria-hidden","true");}
function navigate(page,options={}){if(page==="platform"&&!currentUser?.isPlatformAdmin)return Promise.resolve();if(!document.getElementById(page+"Page")&&moduleMarkup[page])ensureModulePage(page);const target=document.getElementById(page+"Page");if(!target)return Promise.resolve();if(currentUser&&currentVisiblePage!==page&&!viewRestoreInProgress)saveCurrentView();currentVisiblePage=page;window.scrollTo(0,0);document.querySelectorAll(".page").forEach(p=>p.classList.add("hidden"));target.classList.remove("hidden");document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.page===page));$("#pageTitle").textContent=({dashboard:"Tableau de bord",products:"Produits",stock:"Gestion du stock",invoices:"Facturier",sales:"Ventes rapides",platform:"Administration centrale",subscription:"Mon abonnement",profile:"Mon profil",trash:"Corbeille"})[page]||moduleTitles?.[page]||page;$("#sidebar")?.classList.remove("open");applyInterfaceLanguage(activeInterfaceLanguage);let pageLoad=Promise.resolve();if(page==="dashboard")pageLoad=loadDashboard();if(page==="products")pageLoad=loadProducts();if(page==="stock")pageLoad=loadProducts().then(loadStockLots);if(page==="invoices")pageLoad=loadProducts().then(loadInvoices);if(page==="sales")pageLoad=loadProducts().then(loadQuickSales);if(page==="platform")pageLoad=loadPlatform();if(page==="subscription")pageLoad=loadSubscription();if(moduleMarkup[page])pageLoad=loadModule(page);if(!viewRestoreInProgress)saveCurrentView();return pageLoad;}

document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>showAuth(b.dataset.tab,true)));
document.querySelectorAll("[data-auth]").forEach(b=>b.addEventListener("click",()=>{showAuth(b.dataset.auth,true);document.getElementById("authView").scrollIntoView({behavior:"smooth"})}));
document.querySelectorAll(".nav-item").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.page)));
document.querySelectorAll("[data-goto]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.goto)));
document.addEventListener("click",e=>{
 const target=e.target instanceof Element?e.target:null;
 const guideTop=target?.closest("[data-guide-top]");
 if(!guideTop)return;
 e.preventDefault();
 const behavior=window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth";
 const scrollRoots=[
  document.querySelector("#appView .content"),
  document.querySelector("#appView .workspace"),
  document.querySelector("#appView"),
  document.scrollingElement,
  document.documentElement,
  document.body
 ].filter(Boolean);
 scrollRoots.forEach(root=>{
  try{root.scrollTo({top:0,left:0,behavior});}catch(_){root.scrollTop=0;}
  if(root!==document.body&&root!==document.documentElement)root.scrollTop=0;
 });
 window.scrollTo({top:0,left:0,behavior});
 const topbar=document.querySelector("#appView .topbar");
 if(topbar)topbar.scrollIntoView({behavior,block:"start"});
});
$("#menuBtn").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
document.addEventListener("click",e=>{const sidebar=$("#sidebar"),menuButton=$("#menuBtn");if(window.matchMedia("(max-width: 700px)").matches&&sidebar?.classList.contains("open")&&!sidebar.contains(e.target)&&!menuButton.contains(e.target)){sidebar.classList.remove("open");}});
 // Gestes tactiles du menu principal : seuls les balayages horizontaux nets sont interprétés.
 (function bindSidebarSwipe(){
  if(window.matchMedia("(max-width: 700px)").matches===false)return;
  const sidebar=$("#sidebar");if(!sidebar||sidebar.dataset.swipeBound==="1")return;sidebar.dataset.swipeBound="1";
  let start=null;
  const ignored=el=>!!el?.closest('input,textarea,select,button,a,[contenteditable="true"],.table-wrap,.invoice-table-wrap');
  document.addEventListener("touchstart",e=>{
   if(e.touches.length!==1||ignored(e.target)) {start=null;return;}
   const t=e.touches[0],open=sidebar.classList.contains("open");
   if((open&&t.clientX<=280)||(!open&&t.clientX<=26))start={x:t.clientX,y:t.clientY,open};
   else start=null;
  },{passive:true});
  document.addEventListener("touchend",e=>{
   if(!start||e.changedTouches.length!==1){start=null;return;}
   const t=e.changedTouches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;
   if(Math.abs(dx)>=68&&Math.abs(dx)>Math.abs(dy)*1.35){
    if(start.open&&dx<0)sidebar.classList.remove("open");
    else if(!start.open&&dx>0)sidebar.classList.add("open");
   }
   start=null;
  },{passive:true});
  document.addEventListener("touchcancel",()=>{start=null;},{passive:true});
 })();
$("#settingsMenuBtn").addEventListener("click",()=>{const panel=$("#settingsSidebar");panel?.classList.add("open");$("#settingsBackdrop")?.classList.add("open");});
$("#settingsCloseBtn").addEventListener("click",closeSettingsSidebar);
$("#settingsBackdrop").addEventListener("click",closeSettingsSidebar);
function closeSettingsSidebar(){$("#settingsSidebar")?.classList.remove("open");$("#settingsBackdrop")?.classList.remove("open");}
document.querySelectorAll(".settings-entry[data-page]").forEach(b=>b.addEventListener("click",()=>{closeSettingsSidebar();navigate(b.dataset.page)}));
$("#workspaceSwitcherBtn")?.addEventListener("click",openWorkspaceModal);
$("#workspaceModalClose")?.addEventListener("click",closeWorkspaceModal);
$("#workspaceModal")?.addEventListener("click",e=>{if(e.target===$("#workspaceModal"))closeWorkspaceModal()});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeWorkspaceModal()});
$("#workspaceList")?.addEventListener("click",async e=>{
 const button=e.target.closest("[data-workspace-id]");if(!button||button.disabled)return;
 if(button.dataset.current==="true"){const modal=$("#workspaceModal");modal.dataset.required="false";closeWorkspaceModal();return;}
 button.disabled=true;button.textContent="Ouverture…";
 try{const d=await api("/api/account/workspaces/switch",{method:"POST",body:JSON.stringify({companyId:Number(button.dataset.workspaceId),fromCompanyId:currentUser?.companyId})});currentUser=d.user;invalidateProductLoads();salePackagingRequestCache.clear();products=[];renderProducts();setProductsLoadStatus("Chargement du catalogue du nouvel espace…");const modal=$("#workspaceModal");if(modal)modal.dataset.required="false";closeWorkspaceModal();showApp();toast(d.message||"Espace changé.")}catch(error){toast(error.message,true);button.disabled=false;button.textContent="Ouvrir";}
});
$("#workspaceCreateForm")?.addEventListener("submit",async e=>{
 e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]');if(button?.disabled)return;
 button.disabled=true;button.textContent="Création…";
 try{const payload=formData(form);payload.businessActivities=Array.from(form.querySelector('[name="businessActivities"]')?.selectedOptions||[]).map(option=>option.value);const d=await api("/api/account/workspaces",{method:"POST",body:JSON.stringify(payload)});if(d.user){currentUser=d.user;invalidateProductLoads();salePackagingRequestCache.clear();products=[];renderProducts();setProductsLoadStatus("Chargement du catalogue du nouvel espace…");form.reset();const modal=$("#workspaceModal");if(modal)modal.dataset.required="false";closeWorkspaceModal();showApp();toast(d.message||"Nouvel espace créé.")}else{toast(d.message||"Espace créé. Reconnectez-vous.");}}
 catch(error){toast(error.message,true)}finally{button.disabled=false;button.textContent="＋ Créer cet espace";}
});
$("#loginForm").addEventListener("submit",async e=>{e.preventDefault();try{const d=await api("/api/login",{method:"POST",body:JSON.stringify(formData(e.target))});currentUser=d.user;if(currentUser?.accountType==="customer"){location.replace("/market?account=1#customerAccountSection");return;}showApp();if(!currentUser?.isPlatformAdmin)openWorkspaceModal(true)}catch(err){toast(err.message,true)}});
$("#registerForm").addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]');if(button?.disabled)return;const data=formData(form);data.businessActivities=Array.from(form.querySelector('[name="businessActivities"]')?.selectedOptions||[]).map(option=>option.value);if(button){button.disabled=true;button.dataset.originalHtml=button.innerHTML;button.textContent="Création du compte…"}try{const d=await api("/api/register",{method:"POST",body:JSON.stringify(data)});currentUser=d.user;showApp();toast(d.message||"Votre espace a été créé.")}catch(err){toast(err.message,true)}finally{if(button){button.disabled=false;button.innerHTML=button.dataset.originalHtml||"Créer mon compte";delete button.dataset.originalHtml}}});
$("#showForgotPassword").addEventListener("click",()=>showAuthForm("forgotPasswordForm"));
$("#forgotPasswordForm").addEventListener("submit",async e=>{e.preventDefault();const data=formData(e.target);try{const d=await api("/api/password/forgot",{method:"POST",body:JSON.stringify(data)});pendingResetEmail=data.email.trim().toLowerCase();$("#resetPasswordForm [name=email]").value=pendingResetEmail;showAuthForm("resetPasswordForm");toast(d.message)}catch(err){toast(err.message,true)}});
$("#resetPasswordForm").addEventListener("submit",async e=>{e.preventDefault();try{const d=await api("/api/password/reset",{method:"POST",body:JSON.stringify(formData(e.target))});const email=pendingResetEmail||$("#resetPasswordForm [name=email]").value;$("#loginForm [name=email]").value=email;$("#loginForm [name=password]").value="";pendingResetEmail="";showAuthForm("loginForm");toast(d.message||"Mot de passe modifié.")}catch(err){toast(err.message,true)}});
$("#resendResetCode").addEventListener("click",async()=>{const email=pendingResetEmail||$("#resetPasswordForm [name=email]").value;try{const d=await api("/api/password/forgot",{method:"POST",body:JSON.stringify({email})});toast(d.message)}catch(err){toast(err.message,true)}});
document.querySelectorAll("[data-auth-back]").forEach(b=>b.addEventListener("click",()=>showAuthForm("loginForm")));
document.addEventListener("click",async e=>{const button=e.target instanceof Element?e.target.closest("#logoutBtn,#topbarLogoutBtn"):null;if(!button||button.dataset.loggingOut==="true")return;e.preventDefault();button.dataset.loggingOut="true";button.disabled=true;button.setAttribute("aria-busy","true");try{await api("/api/logout",{method:"POST"});currentUser=null;closeSettingsSidebar();closeWorkspaceModal();showAuth();toast("Vous êtes déconnecté.");}catch(err){toast(err.message||"La déconnexion a échoué. Vérifiez votre connexion puis réessayez.",true);button.disabled=false;button.dataset.loggingOut="false";button.removeAttribute("aria-busy");}});
async function loadSubscription(){try{const [s,payments]=await Promise.all([api('/api/subscription'),api('/api/subscription/payments')]);$('#subPlan').textContent=(s.plan||'Essai').toUpperCase();$('#subCycle').textContent=({monthly:'1 mois',semiannual:'6 mois',yearly:'12 mois'}[s.billing_cycle]||'—');$('#subStatus').textContent=s.subscription_status==='trialing'?'Essai gratuit':s.subscription_status==='active'?'Actif':s.subscription_status==='suspended'?'Suspendu':s.subscription_status;$('#subEnd').textContent=s.subscription_status==='trialing'?(s.trial_ends_at?'Fin de l’essai : '+new Date(s.trial_ends_at).toLocaleDateString('fr-FR'):'—'):(s.current_period_end?'Échéance : '+new Date(s.current_period_end).toLocaleDateString('fr-FR'):'—');$('#subDays').textContent=s.trial_days_remaining;$('#subPrice').textContent=money(s.subscription_price_gnf||0);$('#orangeMoneyNumber').textContent=s.orange_money_number||'610497763';$('#myPaymentsBody').innerHTML=payments.map(p=>`<tr><td>${new Date(p.created_at).toLocaleDateString('fr-FR')}</td><td>${esc(p.plan_code.toUpperCase()+' · '+({monthly:'1 mois',semiannual:'6 mois',yearly:'12 mois'}[p.billing_cycle]||p.billing_cycle))}</td><td>${money(p.amount_gnf)}</td><td>${esc(p.payment_method)}</td><td>${esc(p.provider_reference||'—')}</td><td>${p.status==='pending'?'En vérification':p.status==='paid'?'Paiement validé':p.status==='failed'?'Refusé':esc(p.status)}${p.rejection_reason?'<small>'+esc(p.rejection_reason)+'</small>':''}</td></tr>`).join('')||'<tr><td colspan="6">Aucun paiement enregistré.</td></tr>'}catch(e){toast(e.message,true)}}

async function loadDashboard(){try{const d=await api("/api/dashboard");$("#salesToday").textContent=money(d.sales.revenue);$("#productCount").textContent=d.products.count;$("#stockUnits").textContent=d.products.units;$("#lowStock").textContent=d.lowStock}catch(e){toast(e.message,true)}}
async function loadProducts(){
 if(!window.ISMAGLOBALProductsCatalog)throw new Error("Le catalogue produits n’est pas initialisé. Rechargez la page.");
 return window.ISMAGLOBALProductsCatalog.reload();
}
function renderProducts(){
 if(!window.ISMAGLOBALProductsCatalog)return;
 return window.ISMAGLOBALProductsCatalog.render();
}

async function loadStockLots(){
 try{
  const [lots,movements,serials]=await Promise.all([api('/api/stock/lots'),api('/api/stock/movements'),api('/api/stock/serials')]);
  const q=(document.getElementById('stockLotSearch')?.value||'').trim().toLowerCase();
  const stockProducts=products.filter(p=>(p.name||'').toLowerCase().includes(q)||(p.product_code||'').toLowerCase().includes(q)||(p.sku||'').toLowerCase().includes(q));
  document.getElementById('generalStockBody').innerHTML=stockProducts.map(p=>'<tr><td>'+esc(p.product_code||'—')+' · '+esc(p.name)+'</td><td><strong>'+wholeNumber(p.stock)+'</strong></td></tr>').join('');
  document.getElementById('emptyGeneralStock').classList.toggle('hidden',stockProducts.length>0);
  const lotBody=document.getElementById('stockLotsBody');
  if(lotBody)lotBody.innerHTML=lots.map(l=>{const expired=l.expires_at&&new Date(l.expires_at+'T23:59:59')<new Date();const soon=l.expires_at&&!expired&&(new Date(l.expires_at+'T23:59:59')-Date.now())<30*86400000;const baseLabel=products.find(p=>Number(p.id)===Number(l.product_id))?.attributes?.unitConfig?.baseUnit?.label||'unité';const entered=Number(l.entered_quantity??l.quantity_received),enteredUnit=l.unit_code||baseLabel,factor=Number(l.unit_factor||1);return '<tr><td>'+esc(l.product_name)+'</td><td>'+esc(l.batch_number||'—')+'</td><td><strong>'+wholeNumber(l.quantity_remaining)+' / '+wholeNumber(l.quantity_received)+' '+esc(baseLabel)+'</strong><small class="muted product-subline">Réception : '+wholeNumber(entered)+' '+esc(enteredUnit)+(factor>1?' × '+wholeNumber(factor):'')+'</small></td><td>'+esc(l.manufactured_at?new Date(l.manufactured_at).toLocaleDateString('fr-FR'):'—')+'</td><td>'+esc(l.expires_at?new Date(l.expires_at).toLocaleDateString('fr-FR'):'—')+'</td><td><span class="stock-expiry '+(expired?'expired':soon?'soon':'')+'">'+(expired?'Expiré':soon?'Expire bientôt':'Valide')+'</span></td></tr>'}).join('');
  const serialBody=document.getElementById('stockSerialsBody');if(serialBody)serialBody.innerHTML=serials.map(x=>'<tr><td>'+esc(x.product_name)+'</td><td>'+esc(x.variant_label||'Stock général')+'</td><td><strong>'+esc(x.serial_number)+'</strong></td><td><span class="stock-expiry '+(x.status==='available'?'':'soon')+'">'+(x.status==='available'?'Disponible':x.status==='sold'?'Vendu':'Retiré')+'</span></td><td>'+esc(x.received_at?new Date(x.received_at).toLocaleDateString('fr-FR'):'—')+'</td><td>'+esc(x.sold_at?new Date(x.sold_at).toLocaleDateString('fr-FR'):'—')+'</td></tr>').join('')||'<tr><td colspan="6">Aucun appareil identifié.</td></tr>';
  const labels={receipt:'Entrée',sale:'Sortie par vente',adjustment:'Ajustement'};
  const history=[...movements];
  for(const lot of lots){
   const alreadyRecorded=history.some(m=>m.movement_type==='receipt'&&String(m.product_id)===String(lot.product_id)&&Number(m.quantity)===Number(lot.quantity_received));
   if(!alreadyRecorded)history.push({product_id:lot.product_id,product_name:lot.product_name,movement_type:'receipt',quantity:lot.quantity_received,note:'Réception enregistrée (historique reconstitué)',created_at:lot.received_at});
  }
  const filtered=history.filter(m=>(m.product_name||'').toLowerCase().includes(q)||(m.product_code||'').toLowerCase().includes(q));
  document.getElementById('stockMovementsBody').innerHTML=filtered.map(m=>'<tr><td>'+new Date(m.created_at).toLocaleString('fr-FR')+'</td><td>'+esc(m.product_name)+'</td><td>'+esc(labels[m.movement_type]||m.movement_type)+'</td><td>'+((m.movement_type==='sale'?'−':'+')+wholeNumber(Math.abs(Number(m.quantity))))+'</td><td>'+esc(m.note||'—')+'</td></tr>').join('');
  document.getElementById('emptyStockMovements').classList.toggle('hidden',filtered.length>0);
 }catch(e){toast(e.message,true)}
}

async function compressImageFile(file,maxDimension=1024,maxBytes=900*1024){
 if(!file)throw new Error("Choisissez une image.");
 if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw new Error("Format accepté : PNG, JPG ou WebP.");
 if(file.size>8*1024*1024)throw new Error("L’image originale ne doit pas dépasser 8 Mo.");
 const objectUrl=URL.createObjectURL(file);
 try{
  const img=await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error("Impossible de lire cette image."));image.src=objectUrl;});
  const scale=Math.min(1,maxDimension/Math.max(img.naturalWidth,img.naturalHeight));
  const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Préparation de l’image impossible.");
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  let quality=.88,data=canvas.toDataURL("image/webp",quality);
  while(data.length>maxBytes*1.4&&quality>.56){quality-=.08;data=canvas.toDataURL("image/webp",quality);}
  if(data.length>maxBytes*1.4)throw new Error("Cette image reste trop volumineuse après optimisation.");
  return data;
 }finally{URL.revokeObjectURL(objectUrl);}
}
function setImagePreview(image,placeholder,value){
 if(image){if(value){image.src=value;image.classList.remove("hidden");}else{image.removeAttribute("src");image.classList.add("hidden");}}
 if(placeholder)placeholder.classList.toggle("hidden",!!value);
}
function bindImagePicker(input,hidden,image,placeholder,maxDimension,maxBytes){
 if(!input||input.dataset.imagePickerBound)return;
 input.dataset.imagePickerBound="1";
 input.addEventListener("change",async()=>{
  const file=input.files?.[0];if(!file)return;
  try{const data=await compressImageFile(file,maxDimension,maxBytes);hidden.value=data;setImagePreview(image,placeholder,data);}
  catch(err){input.value="";toast(err.message,true);}
 });
}
function bindImageClear(button,input,hidden,image,placeholder){
 if(!button||button.dataset.imageClearBound)return;
 button.dataset.imageClearBound="1";
 button.addEventListener("click",()=>{if(input)input.value="";if(hidden)hidden.value="";setImagePreview(image,placeholder,"");});
}

function renderProductImagePreviews(){
 const root=$("#productImagePreviews");if(!root)return;root.innerHTML="";
 const addCard=(src,label,actions=[])=>{const card=document.createElement("div");card.className="product-image-card";const img=document.createElement("img");img.src=src;img.alt=label;img.loading="lazy";const caption=document.createElement("small");caption.textContent=label;card.append(img,caption);const tools=document.createElement("div");tools.className="product-image-actions";actions.forEach(({label,onClick,primary})=>{const b=document.createElement("button");b.type="button";b.className=primary?"secondary small":"danger small";b.textContent=label;b.addEventListener("click",onClick);tools.append(b)});if(actions.length)card.append(tools);root.append(card);};
 existingProductImages.forEach(photo=>addCard(photo.url,photo.is_primary?"Photo principale":"Photo enregistrée",[
  ...(!photo.is_primary?[{label:"Définir principale",primary:true,onClick:async()=>{try{await api(`/api/products/${$("#productForm").elements.id.value}/images/${photo.id}/primary`,{method:"PUT"});await loadProductImages($("#productForm").elements.id.value)}catch(e){toast(e.message,true)}}}]:[]),
  {label:"Supprimer",onClick:async()=>{if(!confirm("Supprimer cette photo du produit ?"))return;try{await api(`/api/products/${$("#productForm").elements.id.value}/images/${photo.id}`,{method:"DELETE"});await loadProductImages($("#productForm").elements.id.value);await loadProducts()}catch(e){toast(e.message,true)}}}
 ]));
 selectedProductImages.forEach((src,index)=>addCard(src,"Nouvelle photo · non enregistrée",[{label:"Retirer",onClick:()=>{selectedProductImages.splice(index,1);renderProductImagePreviews()}}]));
 const counter=$("#productImageCount");if(counter)counter.textContent=(existingProductImages.length+selectedProductImages.length)+" / 5 photos";
}
async function loadProductImages(productId){
 existingProductImages=productId?await api(`/api/products/${productId}/images`):[];
 renderProductImagePreviews();
}
$("#productImageFiles")?.addEventListener("change",async event=>{
 const input=event.currentTarget,files=[...(input.files||[])],remaining=5-existingProductImages.length-selectedProductImages.length;input.value="";
 if(files.length>remaining){toast("Un produit peut contenir au maximum 5 photos.",true);return;}
 try{for(const file of files){const data=await compressImageFile(file,1200,450*1024);selectedProductImages.push(data);}renderProductImagePreviews();}
 catch(error){toast(error.message,true);}
});

function renderUserAvatar(src,name){
 const avatar=$("#avatar");if(!avatar)return;
 if(src){const img=document.createElement("img");img.src=src;img.alt="";avatar.replaceChildren(img);}
 else avatar.textContent=String(name||currentUser?.name||"U").trim().charAt(0).toUpperCase()||"U";
}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
// La recherche du catalogue est pilotée par products-catalog.js.
function variantEditorRow(variant={}) {
 const row=document.createElement("div"); row.className="variant-editor-row form-grid"; row.dataset.variantId=variant.id||""; row.dataset.photoData="";
 row.dataset.purchasePrice=String(Number(variant.purchase_price||0));row.dataset.salePrice=String(Number(variant.sale_price||0));
 row.innerHTML='<label>Nom / déclinaison<input class="variant-label" required maxlength="120" placeholder="Ex. Taille M · Noir" value="'+esc(variant.label||"")+'"></label><label>Référence SKU<input class="variant-sku" required maxlength="80" placeholder="Ex. TSH-M-NOIR" value="'+esc(variant.sku||"")+'"></label><label>Taille / capacité<input class="variant-size" maxlength="60" placeholder="Ex. M, 128 Go" value="'+esc(variant.option_values?.size||variant.option_values?.capacity||"")+'"></label><label>Couleur / finition<input class="variant-color" maxlength="60" placeholder="Ex. Noir, argent" value="'+esc(variant.option_values?.color||variant.option_values?.finish||"")+'"></label><label>Seuil minimum<input class="variant-min" type="number" min="0" step="1" value="'+Number(variant.min_stock||0)+'"></label><label>Stock actuel<input class="variant-stock" type="number" value="'+Number(variant.stock||0)+'" readonly disabled></label><label class="variant-photo-picker">Photo principale de cette variante<input class="variant-photo-file" type="file" accept="image/jpeg,image/png,image/webp"><small class="variant-photo-status">Aucune photo sélectionnée</small><img class="variant-photo-preview hidden" alt="Photo de la variante" style="max-width:88px;max-height:88px;object-fit:cover;border-radius:8px"></label><button type="button" class="danger small remove-product-variant">Retirer</button>';
 row.querySelector(".remove-product-variant").onclick=()=>row.remove();
 const photoInput=row.querySelector(".variant-photo-file"),photoPreview=row.querySelector(".variant-photo-preview"),photoStatus=row.querySelector(".variant-photo-status");
 if(variant.image_id){photoPreview.src="/api/products/"+(document.querySelector('#productForm [name=id]')?.value||"")+"/variants/"+variant.id+"/image";photoPreview.classList.remove("hidden");photoStatus.textContent="Photo enregistrée";}
 photoInput.addEventListener("change",async()=>{const file=photoInput.files?.[0];if(!file)return;try{row.dataset.photoData=await compressImageFile(file,1200,450*1024);photoPreview.src=row.dataset.photoData;photoPreview.classList.remove("hidden");photoStatus.textContent="Nouvelle photo prête à enregistrer";}catch(e){photoInput.value="";toast(e.message,true);}});
 return row;
}
function collectProductVariants(){return [...document.querySelectorAll("#productVariantsEditor .variant-editor-row")].map(row=>({id:row.dataset.variantId||null,label:row.querySelector(".variant-label").value.trim(),sku:row.querySelector(".variant-sku").value.trim(),optionValues:{size:row.querySelector(".variant-size").value.trim(),color:row.querySelector(".variant-color").value.trim()},minStock:row.querySelector(".variant-min").value,stock:Number(row.querySelector(".variant-stock").value||0)}));}
function renderProductVariants(variants=[]){const root=$("#productVariantsEditor");if(!root)return;root.innerHTML="";variants.forEach(v=>root.append(variantEditorRow(v)));}
$("#addProductVariant")?.addEventListener("click",()=>$("#productVariantsEditor").append(variantEditorRow()));

$("#showProductForm").onclick=(event)=>{event.preventDefault();const form=$("#productForm");if(!form)return;form.reset();selectedProductImages=[];existingProductImages=[];renderProductImagePreviews();renderProductVariants([]);const productSector=currentUser?.businessType||"general";const defaultAttributes=window.defaultProductSectorAttributes?.(productSector)||{};window.renderProductAttributes?.($("#productAttributesFields"),productSector,defaultAttributes,currentUser?.businessConfig?.activities||[]);renderProductUnitConfig(form,null);if(form.elements.minStock)form.elements.minStock.value=companyRuntimeSettings.default_min_stock??5;if(form.elements.id)form.elements.id.value="";if(form.elements.stock){form.elements.stock.value="0";form.elements.stock.readOnly=true;}$("#productFormTitle").textContent="Ajouter un produit";form.classList.remove("hidden");form.scrollIntoView({behavior:"smooth",block:"start"});};
$("#cancelProduct").addEventListener("click",()=>{$("#productForm").classList.add("hidden");selectedProductImages=[];existingProductImages=[];renderProductImagePreviews()});
$("#productForm").addEventListener("submit",async e=>{
 e.preventDefault();
 const form=e.currentTarget,d=formData(form),id=d.id;
 const submitButton=form.querySelector('button[type="submit"]');
 if(submitButton?.disabled)return;
 if(submitButton){submitButton.disabled=true;submitButton.dataset.previousText=submitButton.textContent;submitButton.textContent="Enregistrement…";}
 const attributes=window.collectProductAttributes?.($("#productAttributesFields"))||{};
 try{
  attributes.unitConfig=readProductUnitConfig(form);
  attributes.productInfo={brand:d.brand||"",manufacturer:d.manufacturer||"",description:d.description||"",warranty:d.warranty||""};
  const payload={id:id||undefined,name:d.name,productCode:d.productCode,sku:d.sku,category:d.category,barcode:d.barcode,minStock:d.minStock===''?(companyRuntimeSettings.default_min_stock??5):d.minStock,purchasePrice:d.purchasePrice===''?0:d.purchasePrice,suggestedPrice:d.suggestedPrice,attributes,variants:collectProductVariants()};
  const saved=await api("/api/products/save",{method:"POST",body:JSON.stringify(payload)});
  form.elements.id.value=saved.id;
  $("#productFormTitle").textContent="Terminer l’enregistrement de "+d.name;
  const savedVariants=await api("/api/products/"+saved.id+"/variants");
  for(const row of document.querySelectorAll("#productVariantsEditor .variant-editor-row")){
   const sku=row.querySelector(".variant-sku").value.trim();
   const variant=savedVariants.find(v=>v.sku===sku);
   if(variant)row.dataset.variantId=variant.id;
   const data=row.dataset.photoData;
   if(data&&variant){
    await api("/api/products/"+saved.id+"/variants/"+variant.id+"/image",{method:"PUT",body:JSON.stringify({image:data})});
    row.dataset.photoData="";
    row.querySelector(".variant-photo-file").value="";
    row.querySelector(".variant-photo-status").textContent="Photo enregistrée";
   }
  }
  if(selectedProductImages.length){
   await api("/api/products/"+saved.id+"/images",{method:"POST",body:JSON.stringify({images:selectedProductImages})});
   selectedProductImages=[];
  }
  existingProductImages=await api("/api/products/"+saved.id+"/images");
  renderProductImagePreviews();
  const productSearch=$("#productSearch");if(productSearch)productSearch.value="";
  await loadProducts();
  if(!products.some(product=>Number(product.id)===Number(saved.id)))throw new Error("Le produit est enregistré, mais le catalogue n’a pas confirmé son affichage. Le formulaire reste ouvert : réessayez.");
  form.classList.add("hidden");
  loadDashboard();
  toast("Produit, variantes et photos enregistrés. Aperçus actualisés.");
 }catch(err){
  toast(err.message||"Enregistrement incomplet. Vos photos restent dans le formulaire pour réessayer.",true);
 }finally{
  if(submitButton){submitButton.disabled=false;submitButton.textContent=submitButton.dataset.previousText||"Enregistrer";delete submitButton.dataset.previousText;}
 }
});
function renderReceiptPackaging(form,product){
 const host=$("#stockReceiptPackaging");if(!host)return;
 const config=product?.attributes?.unitConfig||{},base=config.baseUnit||{code:"unit",label:"Unité",factor:1};
 const units=[base,...(config.additionalUnits||[])];
 host.innerHTML='<div class="unit-config-card receipt-unit-config"><h4>Conditionnement de cette réception</h4><p class="muted">Vérifiez le contenu réel livré par ce fournisseur. Cette conversion sera enregistrée avec cette réception, sans modifier les anciennes livraisons ni la fiche produit.</p><div class="packaging-catalog-values">'+units.map(unit=>'<span><b>'+esc(unitCountLabel(unit.label))+'</b> : 1 '+esc(unit.label)+' = '+wholeNumber(unit.factor||1)+' '+esc(base.label)+'</span>').join('')+'</div><label class="receipt-factor-field">Contenu de 1 conditionnement reçu (en '+esc(base.label)+')<input name="unitFactor" type="number" min="1" max="100000000" step="1" value="'+Number(base.factor||1)+'" required><small>Vous pouvez modifier cette valeur pour cette livraison uniquement.</small></label></div>';
 const receiptUnit=$("#stockReceiptUnit");
 if(receiptUnit)fillProductUnitSelect(receiptUnit,product,config.purchaseUnit?.code||base.code||"unit");
 const factorInput=form.elements.unitFactor;if(factorInput){const selected=productUnitOptions(product).find(u=>u.code===receiptUnit?.value);factorInput.value=String(selected?.factor||1);}
}
function refreshReceiptUnitOptions(form,product){
 const select=$("#stockReceiptUnit");if(!select)return;
 try{
  const unitConfig=product?.attributes?.unitConfig||{baseUnit:{code:"unit",label:"Unité",factor:1},additionalUnits:[]};
  const previous=select.value,preferred=!form.dataset.receiptUnitTouched?(unitConfig.purchaseUnit?.code||unitConfig.baseUnit?.code||"unit"):previous;
  fillProductUnitSelect(select,product,preferred);
  if([...select.options].some(o=>o.value===preferred))select.value=preferred;
  updateStockReceiptPreview(form);syncStockReceiptLabels(form);
 }catch(error){toast(error.message,true);}
}
function updateStockReceiptPreview(form){
 const preview=$("#stockReceiptPreview");if(!preview)return;
 const productId=Number(form.elements.productId?.value),product=products.find(p=>Number(p.id)===productId);
 if(!product){preview.classList.add("hidden");preview.innerHTML="";return;}
 try{
  const config=product?.attributes?.unitConfig||{baseUnit:{code:"unit",label:"Unité",factor:1},additionalUnits:[]};
  const unit=productUnitOptions(product).find(u=>u.code===form.elements.unitCode?.value)||productUnitOptions(product)[0];
  const factor=Number(form.elements.unitFactor?.value||unit?.factor||1),quantity=Number(form.elements.quantity?.value),unitCost=Number(form.elements.unitCost?.value);
  if(!Number.isSafeInteger(factor)||factor<1)throw new Error("Unité de réception invalide.");
  const variantId=Number(form.elements.variantId?.value),variant=(product.variants||[]).find(v=>Number(v.id)===variantId);
  const currentSelected=Number(variant?.stock??product.stock??0),currentProduct=Number(product.stock||0);
  const validQuantity=Number.isSafeInteger(quantity)&&quantity>0,validCost=Number.isSafeInteger(unitCost)&&unitCost>=0;
  const baseLabel=config.baseUnit.label,stockAdded=validQuantity?quantity*factor:null;
  if(stockAdded!==null&&(!Number.isSafeInteger(stockAdded)||stockAdded>2147483647))throw new Error("La quantité convertie dépasse la limite autorisée.");
  const summary=[
   '<div class="receipt-preview-metric"><small>Stock actuel'+(variant?' · '+esc(variant.label):'')+'</small><strong>'+wholeNumber(currentSelected)+' '+esc(baseLabel)+'</strong></div>',
   '<div class="receipt-preview-metric"><small>Quantité ajoutée</small><strong>'+(validQuantity?wholeNumber(stockAdded)+' '+esc(baseLabel):'Saisir la quantité')+'</strong></div>',
   '<div class="receipt-preview-metric"><small>Stock après réception'+(variant?' · '+esc(variant.label):'')+'</small><strong>'+(validQuantity?wholeNumber(currentSelected+stockAdded)+' '+esc(baseLabel):'—')+'</strong></div>'
  ];
  if(variant)summary.push('<div class="receipt-preview-metric"><small>Stock global après réception</small><strong>'+(validQuantity?wholeNumber(currentProduct+stockAdded)+' '+esc(baseLabel):wholeNumber(currentProduct)+' '+esc(baseLabel))+'</strong></div>');
  if(validQuantity){const breakdown=packagingQuantityBreakdown(product,unit,quantity);if(breakdown.length)summary.push('<div class="receipt-preview-metric receipt-preview-packaging"><small>Répartition du conditionnement</small><strong>'+breakdown.map(item=>'Nombre '+unitCountAbbreviation(item.label)+' : '+wholeNumber(item.count)+' '+esc(unitCountLabel(item.label))).join(' · ')+'</strong></div>');}
  summary.push('<div class="receipt-preview-metric"><small>Coût d’achat total</small><strong>'+(validQuantity&&validCost?money(quantity*unitCost):'À compléter')+'</strong></div>');
  summary.push('<div class="receipt-preview-metric"><small>Coût estimé par '+esc(baseLabel)+'</small><strong>'+(validCost?money(Math.round(unitCost/factor)):'À compléter')+'</strong></div>');
  preview.innerHTML='<h4>Vérification avant enregistrement</h4><p class="muted">Conversion : 1 '+esc(unit.label)+' = '+wholeNumber(factor)+' '+esc(baseLabel)+'.</p><div class="receipt-preview-grid">'+summary.join("")+'</div>';
  preview.classList.remove("hidden");
 }catch(error){
  preview.innerHTML='<h4>Vérification de la réception</h4><p class="receipt-preview-error">'+esc(error.message)+'</p>';
  preview.classList.remove("hidden");
 }
}
function syncStockReceiptLabels(form){
 if(!form)return;
 const unit=selectedUnit(form.elements.unitCode,products.find(p=>Number(p.id)===Number(form.elements.productId?.value)));
 const label=unitCountLabel(unit?.label||'unité');
 const unitLabel=form.elements.unitCode?.closest('label'),qtyLabel=form.elements.quantity?.closest('label');
 if(unitLabel)unitLabel.childNodes[0].textContent='Conditionnement de réception ';
 if(qtyLabel)qtyLabel.childNodes[0].textContent=label+' à réceptionner ';
 const summary=$("#receiptPackagingSummary");
 if(summary&&unit)summary.dataset.selectedUnit=unit.label;
}
function syncStockReceiptFields(product){const attrs=product?.attributes||{};const batch=!!attrs.batch_tracking,expiry=!!attrs.expiry_tracking,serial=!!attrs.track_serials;$("#stockBatchField")?.classList.toggle("hidden",!batch);$("#stockManufactureField")?.classList.toggle("hidden",!expiry);$("#stockExpiryField")?.classList.toggle("hidden",!expiry);$("#stockSerialField")?.classList.toggle("hidden",!serial);const hint=$("#stockTrackingHint");if(hint)hint.textContent=[batch?"Numéro de lot obligatoire pour ce produit.": "Suivi par lot non activé : chaque réception restera tout de même historisée.",expiry?"Dates de fabrication et d’expiration requises.":"",serial?"Un numéro de série/IMEI sera demandé pour chaque appareil.":""].filter(Boolean).join(" ");}
$("#showStockLotForm").onclick=async(event)=>{event.preventDefault();const form=$("#stockLotForm");if(!form)return;await loadProducts();const select=form.elements.productId;if(select)select.innerHTML='<option value="">Choisir un produit</option>'+products.map(p=>'<option value="'+p.id+'">'+esc(p.product_code||'')+' · '+esc(p.name)+' (stock '+wholeNumber(p.stock)+')</option>').join('');const variantSelect=form.elements.variantId;if(variantSelect)variantSelect.innerHTML='<option value="">Stock général du produit</option>';fillProductUnitSelect(form.elements.unitCode,null);syncStockReceiptFields(null);form.classList.remove("hidden");form.scrollIntoView({behavior:"smooth",block:"start"});if(select)select.focus();};
$("#stockLotForm").elements.productId.addEventListener("change",e=>{const form=$("#stockLotForm");delete form.dataset.receiptUnitTouched;const product=products.find(x=>Number(x.id)===Number(e.target.value)),v=$("#stockVariant");if(v)v.innerHTML='<option value="">Stock général du produit</option>'+(product?.variants||[]).map(x=>'<option value="'+x.id+'">'+esc(x.label)+' · '+esc(x.sku)+' (stock '+wholeNumber(x.stock)+')</option>').join('');renderReceiptPackaging($("#stockLotForm"),product);syncStockReceiptFields(product);syncStockReceiptLabels($("#stockLotForm"));updateStockReceiptPreview($("#stockLotForm"));});$("#stockLotForm").addEventListener("input",e=>{if(["quantity","unitCost"].includes(e.target.name))updateStockReceiptPreview(e.currentTarget);});$("#stockLotForm").elements.unitCode.addEventListener("change",()=>{const form=$("#stockLotForm");form.dataset.receiptUnitTouched="1";const unit=selectedUnit(form.elements.unitCode,products.find(p=>Number(p.id)===Number(form.elements.productId.value)));if(form.elements.unitFactor)form.elements.unitFactor.value=String(unit?.factor||1);syncStockReceiptLabels(form);updateStockReceiptPreview(form);});$("#stockLotForm").addEventListener("input",e=>{if(e.target.name==="unitFactor")updateStockReceiptPreview(e.currentTarget);});$("#stockLotForm").elements.variantId.addEventListener("change",()=>updateStockReceiptPreview($("#stockLotForm")));$("#cancelStockLot").addEventListener("click",()=>$("#stockLotForm").classList.add("hidden"));$("#stockLotSearch").addEventListener("input",loadStockLots);let stockLotRequestKey=null;$("#stockLotForm").addEventListener("submit",async e=>{e.preventDefault();const d=formData(e.target);delete d.unitConfig;stockLotRequestKey=stockLotRequestKey||crypto.randomUUID();d.requestKey=stockLotRequestKey;try{await api("/api/stock/lots",{method:"POST",body:JSON.stringify(d)});stockLotRequestKey=null;salePackagingRequestCache.clear();e.target.reset();e.target.classList.add("hidden");await loadStockLots();await loadProducts();loadDashboard();toast("Réception enregistrée.");}catch(err){toast(err.message,true)}});
$("#productsBody").addEventListener("click",async e=>{const action=e.target.closest("[data-edit], [data-delete]");if(!action)return;const edit=action.dataset.edit,del=action.dataset.delete;if(edit){const p=products.find(x=>String(x.id)===String(edit)),f=$("#productForm");if(!p||!f){toast("Impossible d’ouvrir cette fiche produit.",true);return;}f.elements.id.value=p.id;f.elements.name.value=p.name;f.elements.productCode.value=p.product_code||"";f.elements.sku.value=p.sku||"";f.elements.category.value=p.category||"";f.elements.barcode.value=p.barcode||"";f.elements.minStock.value=p.min_stock??5;f.elements.purchasePrice.value=p.purchase_price??0;f.elements.suggestedPrice.value=p.suggested_price??0;const productInfo=p.attributes?.productInfo||{};f.elements.brand.value=productInfo.brand||"";f.elements.manufacturer.value=productInfo.manufacturer||"";f.elements.description.value=productInfo.description||"";f.elements.warranty.value=productInfo.warranty||"";window.renderProductAttributes?.($("#productAttributesFields"),currentUser?.businessType||"general",p.attributes||{},currentUser?.businessConfig?.activities||[]);renderProductUnitConfig(f,p.attributes?.unitConfig);renderProductVariants(p.variants||[]);$("#productFormTitle").textContent="Modifier le produit";selectedProductImages=[];f.classList.remove("hidden");await loadProductImages(p.id);window.scrollTo({top:0,behavior:"smooth"})}if(del&&confirm("Placer ce produit dans la corbeille ?")){try{await api("/api/products/"+del,{method:"DELETE"});await loadProducts();loadDashboard();toast("Produit placé dans la corbeille.")}catch(err){toast(err.message,true)}}});
$("#showInvoiceForm").addEventListener("click",async()=>{await loadProducts();if(!products.length){toast("Ajoutez d'abord des produits dans votre catalogue.",true);return}$("#invoiceForm").classList.remove("hidden");$("#invoiceForm").elements.paymentMethod.value=companyRuntimeSettings.default_invoice_payment_method||"Espèces";$("#invoiceLines").innerHTML="";addInvoiceLine();calcInvoice();window.scrollTo({top:0,behavior:"smooth"})});
$("#cancelInvoice").addEventListener("click",()=>$("#invoiceForm").classList.add("hidden"));
$("#addInvoiceLine").addEventListener("click",addInvoiceLine);
function addInvoiceLine(){const row=document.createElement("tr");row.className="invoice-line";row.innerHTML=`<td><select class="line-product">${products.map(p=>`<option value="${p.id}">${esc(p.name)} · stock ${wholeNumber(p.stock)}</option>`).join("")}</select></td><td><input class="line-price" type="number" min="0" step="1" value="${products[0]?.suggested_price||0}" aria-label="Prix de vente"></td><td><input class="line-qty" type="number" min="1" step="1" value="1" aria-label="Quantité"></td><td><output class="line-total">0 GNF</output></td><td class="line-actions"><button type="button" class="secondary small validate-invoice-line">Valider</button><button type="button" class="danger small remove-line" title="Supprimer cette ligne" aria-label="Supprimer">Supprimer</button></td>`;$("#invoiceLines").append(row);
const variantCell=document.createElement("td"),variantSelect=document.createElement("select");variantSelect.className="line-variant";variantCell.append(variantSelect);row.insertBefore(variantCell,row.children[1]);const unitCell=document.createElement("td"),unitSelect=document.createElement("select");unitSelect.className="line-unit";unitCell.append(unitSelect);row.insertBefore(unitCell,row.children[2]);const factorCell=document.createElement("td"),factorInput=document.createElement("select");factorInput.className="line-unit-factor";factorInput.setAttribute("aria-label","Composition du conditionnement vendu");factorCell.append(factorInput);row.insertBefore(factorCell,row.children[3]);const serialCell=document.createElement("td"),serialInput=document.createElement("textarea");serialInput.className="line-serials";serialInput.rows=2;serialInput.placeholder="Un IMEI par ligne";serialCell.append(serialInput);row.insertBefore(serialCell,row.children[2]);
const fillVariantChoices=()=>{const p=products.find(x=>Number(x.id)===Number(row.querySelector(".line-product").value)),vs=p?.variants||[];const generalStock=productGeneralStock(p);variantSelect.innerHTML='<option value="">'+(vs.length?'Choisir une variante':'Produit standard')+'</option>'+(generalStock>0?'<option value="0">Stock général · '+wholeNumber(generalStock)+'</option>':'')+vs.map(v=>'<option value="'+v.id+'" '+(Number(v.stock)<=0?'disabled':'')+'>'+esc(v.label)+' · '+esc(v.sku)+' · stock '+wholeNumber(v.stock)+'</option>').join('');variantSelect.disabled=!vs.length;if(generalStock>0){variantSelect.value='0';row.querySelector(".line-price").value=p?.suggested_price||0;}else if(vs.length===1&&Number(vs[0].stock)>0){variantSelect.value=String(vs[0].id);row.querySelector(".line-price").value=vs[0].sale_price;}};
fillVariantChoices();const fillLineUnit=async()=>{const p=products.find(x=>Number(x.id)===Number(row.querySelector(".line-product").value));fillProductUnitSelect(unitSelect,p,p?.attributes?.unitConfig?.saleUnit?.code);const u=selectedUnit(unitSelect,p),v=p?.variants?.find(x=>Number(x.id)===Number(variantSelect.value));const factor=await fillSalePackagingChoices(factorInput,p,v?.id,u,Number(factorInput.value||u.factor||1));row.querySelector(".line-price").value=String((v?Number(v.sale_price)*factor:(u.salePrice==null?Number(p?.suggested_price||0)*factor:Number(u.salePrice))));calcInvoice();};fillLineUnit();row.querySelector(".line-product").addEventListener("change",()=>{fillVariantChoices();fillLineUnit()});variantSelect.addEventListener("change",()=>fillLineUnit());unitSelect.addEventListener("change",()=>fillLineUnit());factorInput.addEventListener("change",()=>{const p=products.find(x=>Number(x.id)===Number(row.querySelector(".line-product").value)),v=p?.variants?.find(x=>Number(x.id)===Number(variantSelect.value)),u=selectedUnit(unitSelect,p),factor=Number(factorInput.value);if(Number.isSafeInteger(factor)&&factor>0)row.querySelector(".line-price").value=String(v?Number(v.sale_price)*factor:(u.salePrice==null?Number(p?.suggested_price||0)*factor:Number(u.salePrice)));resetValidation();calcInvoice()});
const resetValidation=()=>{row.classList.remove("line-validated");const b=row.querySelector(".validate-invoice-line");b.textContent="Valider";b.classList.remove("success")};row.querySelector(".line-product").addEventListener("change",()=>{fillLineUnit();resetValidation();calcInvoice()});row.querySelectorAll("input").forEach(i=>i.addEventListener("input",()=>{resetValidation();calcInvoice()}));row.querySelector(".validate-invoice-line").addEventListener("click",()=>{row.classList.add("line-validated");const b=row.querySelector(".validate-invoice-line");b.textContent="✓ Validée";b.classList.add("success")});row.querySelector(".remove-line").addEventListener("click",()=>{row.remove();calcInvoice()});calcInvoice()}
function calcInvoice(){let sum=0;$("#invoiceForm").querySelectorAll(".invoice-line").forEach(r=>{const t=(Number(r.querySelector(".line-qty").value)||0)*(Number(r.querySelector(".line-price").value)||0);r.querySelector(".line-total").textContent=money(t);sum+=t});const discount=Math.min(sum,Number($("#invoiceForm").elements.discount.value)||0);const net=Math.max(0,sum-discount);const paid=Math.min(net,Math.max(0,Number($("#invoiceForm").elements.paid.value)||0));$("#invoiceSubtotal").textContent=money(sum);$("#invoiceTotal").textContent=money(net);$("#invoicePaidPreview").textContent=money(paid);$("#invoiceDuePreview").textContent=money(net-paid)}
$("#invoiceForm").elements.discount.addEventListener("input",calcInvoice);$("#invoiceForm").elements.paid.addEventListener("input",calcInvoice);
let invoiceSubmitting=false;let invoiceRequestKey=null;
$("#invoiceCustomerSelect")?.addEventListener("change",e=>{const selected=e.target.selectedOptions[0];if(e.target.value&&selected)$("#invoiceForm").elements.customerName.value=selected.textContent;});
$("#invoiceForm").elements.customerName.addEventListener("input",()=>{const select=$("#invoiceCustomerSelect");if(select&&select.selectedOptions[0]?.textContent!==$("#invoiceForm").elements.customerName.value)select.value="";});
$("#invoiceForm").addEventListener("submit",async e=>{e.preventDefault();if(invoiceSubmitting)return;const f=e.target,submit=f.querySelector('[type="submit"]'),items=[...f.querySelectorAll(".invoice-line")].map(r=>({productId:r.querySelector(".line-product").value,variantId:Number(r.querySelector(".line-variant")?.value)||null,serialNumbers:String(r.querySelector(".line-serials")?.value||'').split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean),quantity:r.querySelector(".line-qty").value,unitPrice:r.querySelector(".line-price").value,unitCode:r.querySelector(".line-unit")?.value||undefined,unitFactor:Number(r.querySelector(".line-unit-factor")?.value||1)}));if(!items.length){toast("Ajoutez au moins un article.",true);return}if([...f.querySelectorAll(".invoice-line")].some(r=>!r.classList.contains("line-validated"))){toast("Validez chaque ligne avant de valider la facture.",true);return}invoiceSubmitting=true;submit.disabled=true;submit.textContent="Enregistrement en cours…";invoiceRequestKey=invoiceRequestKey||crypto.randomUUID();try{const d=await api("/api/invoices",{method:"POST",body:JSON.stringify({requestKey:invoiceRequestKey,customerName:f.elements.customerName.value,customerId:f.elements.customerId?.value||null,dueDate:f.elements.dueDate?.value||null,discount:f.elements.discount.value,paid:f.elements.paid.value,paymentMethod:f.elements.paymentMethod.value,items})});invoiceRequestKey=null;salePackagingRequestCache.clear();f.reset();$("#invoiceForm").classList.add("hidden");await loadInvoices();await loadProducts();loadDashboard();toast(`Facture ${d.invoiceNo} créée. Reste à payer : ${money(d.remaining)}`)}catch(err){toast(err.message,true)}finally{invoiceSubmitting=false;submit.disabled=false;submit.textContent="Valider la facture"}});
async function cancelSale(type,id){
 const reason=prompt('Motif obligatoire de l’annulation :');if(reason===null||!reason.trim())return;
 const endpoint='/api/sales/'+encodeURIComponent(type)+'/'+encodeURIComponent(id)+'/cancel';
 const send=refundConfirmed=>api(endpoint,{method:'POST',body:JSON.stringify({reason:reason.trim(),refundConfirmed})});
 try{try{await send(false)}catch(err){if(!String(err.message||'').toLowerCase().includes('remboursement du paiement électronique'))throw err;if(!confirm('Cette vente comporte un paiement électronique. Confirmez-vous avoir réellement remboursé le client via le même moyen de paiement ?'))return;await send(true)}
 toast('Vente annulée. Le stock a été restauré.');salePackagingRequestCache.clear();await loadProducts();await Promise.all([loadInvoices(),loadQuickSales(),loadStockLots()]);loadDashboard();
 }catch(err){toast(err.message,true)}
}
async function loadInvoices(){try{const list=await api("/api/invoices");let customers=[];try{customers=await api("/api/customers")}catch(_){}const customerSelect=$("#invoiceCustomerSelect");if(customerSelect){const selected=customerSelect.value;customerSelect.innerHTML='<option value="">Client non répertorié / comptoir</option>'+customers.map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join("");customerSelect.value=selected;}$("#invoicesBody").innerHTML=list.map(i=>'<tr><td>'+esc(i.invoice_no)+'</td><td>'+esc(i.customer_name||"Client")+'</td><td>'+new Date(i.created_at).toLocaleString("fr-FR")+'</td><td>'+money(i.total)+'</td><td>'+money(i.paid)+'</td><td>'+money(i.total-i.paid)+'</td><td><button class="secondary small" data-invoice="'+i.id+'">Imprimer</button> '+(i.cancelled_at?'<span class="muted">Annulée</span> <button class="secondary small" data-trash-invoice="'+i.id+'">Corbeille</button>':'<button class="danger small" data-cancel-sale="invoice" data-sale-id="'+i.id+'">Annuler la vente</button> '+(Number(i.total)>Number(i.paid)?'<button class="secondary small" data-invoice="'+i.id+'" data-action="pay">Paiement</button>':''))+'</td></tr>').join("");$("#emptyInvoices").classList.toggle("hidden",list.length>0)}catch(e){toast(e.message,true)}}
$("#refreshInvoices").addEventListener("click",loadInvoices);
(async()=>{try{const d=await api("/api/me");if(d.user?.accountType==="customer"){location.replace("/market?account=1#customerAccountSection");return;}if(d.user){currentUser=d.user;showApp();if(!currentUser?.isPlatformAdmin)openWorkspaceModal(true)}else showAuth()}catch{showAuth()}if("serviceWorker"in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{})})();

async function loadPlatform(){try{const [s,companies,payments]=await Promise.all([api('/api/platform/summary'),api('/api/platform/companies'),api('/api/platform/payments')]);$('#companyTotal').textContent=s.total;$('#companyActive').textContent=s.active;$('#companySuspended').textContent=s.suspended;$('#companyDisabled').textContent=s.disabled;$('#companyTrials').textContent=s.trials||0;$('#companySubscribers').textContent=s.subscribers||0;$('#companyCollected').textContent=money(s.collected_month||0);$('#companiesBody').innerHTML=companies.map(c=>`<tr><td>${esc(c.name)}</td><td>${esc(c.owner_name)}</td><td>${esc(c.plan||'pro')}</td><td>${esc(c.subscription_status||'trialing')}</td><td>${c.trial_ends_at?new Date(c.trial_ends_at).toLocaleDateString('fr-FR'):'—'}</td><td>${c.users_count}</td><td><button class="secondary small" data-sub-company="${c.id}">Gérer</button></td></tr>`).join('');$('#emptyCompanies').classList.toggle('hidden',companies.length>0);$('#platformPaymentsBody').innerHTML=payments.map(p=>`<tr><td>${new Date(p.created_at).toLocaleDateString('fr-FR')}</td><td>${esc(p.company_name)}<small class="table-subline">${esc(p.owner_name||'')} · ${esc(p.sender_phone||'')}</small></td><td>${esc(p.plan_code.toUpperCase()+' · '+({monthly:'1 mois',semiannual:'6 mois',yearly:'12 mois'}[p.billing_cycle]||p.billing_cycle))}</td><td>${money(p.amount_gnf)}</td><td>${esc(p.payment_method)}<small class="table-subline">${esc(p.provider_reference||'Sans référence')} · ${esc(p.payment_note||'')}</small></td><td>${p.status==='pending'?'En attente':p.status==='paid'?'Payé':p.status==='failed'?'Refusé':esc(p.status)}</td><td>${p.status==='pending'?`<button class="primary small" data-approve-payment="${p.id}">Valider</button> <button class="secondary small" data-reject-payment="${p.id}">Refuser</button>`:'—'}</td></tr>`).join('')||'<tr><td colspan="7">Aucun paiement enregistré.</td></tr>';$('#platformPaymentsBody').onclick=async e=>{const approve=e.target.closest('[data-approve-payment]'),reject=e.target.closest('[data-reject-payment]');try{if(approve){if(!confirm('Confirmez-vous avoir vérifié la réception réelle du dépôt Orange Money ?'))return;const result=await api(`/api/platform/payments/${approve.dataset.approvePayment}/approve`,{method:'POST'});alert(`PAIEMENT VALIDÉ\nEntreprise : ${result.company_name}\nFormule : ${result.plan_code.toUpperCase()} · ${({monthly:'1 mois',semiannual:'6 mois',yearly:'12 mois'}[result.billing_cycle]||result.billing_cycle)}\nMontant : ${money(result.amount_gnf)}\n\n${result.message}`);await loadPlatform()}else if(reject){if(!confirm('Refuser cette demande de paiement ?'))return;await api(`/api/platform/payments/${reject.dataset.rejectPayment}/reject`,{method:'POST'});toast('Demande refusée.');await loadPlatform()}}catch(err){toast(err.message,true)}};$('#companiesBody').onclick=async e=>{const b=e.target.closest('[data-sub-company]');if(!b)return;const c=companies.find(x=>String(x.id)===b.dataset.subCompany);const status=prompt('Statut : trialing, active, suspended ou cancelled','suspended');if(!status)return;try{await api('/api/platform/companies/'+b.dataset.subCompany+'/subscription',{method:'PATCH',body:JSON.stringify({plan:'pro',status:status.toLowerCase()})});toast('Abonnement mis à jour.');await loadPlatform()}catch(err){toast(err.message,true)}}}catch(e){toast(e.message,true)}}
$('#companiesBody').addEventListener('change',async e=>{const id=e.target.dataset.companyStatus;if(!id)return;try{await api(`/api/platform/companies/${id}/status`,{method:'PATCH',body:JSON.stringify({status:e.target.value})});toast('Statut de l’entreprise mis à jour.');await loadPlatform()}catch(err){toast(err.message,true)}});

// Navigation et écrans des modules opérationnels complémentaires.
const moduleTitles={businessProfile:'Secteur d’activité',profile:'Mon profil',trash:'Corbeille',customers:'Clients',suppliers:'Fournisseurs',purchases:'Achats & livraisons',expenses:'Dépenses',cash:'Gestion de caisse',team:'Équipe & accès',reports:'Rapports de gestion',settings:'Paramètres de l’entreprise',guide:'Guide d’utilisation'};
const moduleMarkup={
 businessProfile:`<div class="section-heading"><div><p class="eyebrow blue">CONFIGURATION MÉTIER</p><h1>Secteur d’activité</h1><p class="muted">Définissez le métier principal de votre entreprise. ISMAGLOBAL conserve vos données et ajuste son profil fonctionnel à votre activité.</p></div></div><form class="form-card" id="businessProfileForm"><h3>Activité de l’entreprise</h3><div class="form-grid"><label>Secteur principal<select name="businessType" required>
<option value="general">Commerce général</option><option value="food_retail">Alimentation</option><option value="fashion">Mode et habillement</option><option value="electronics">Électronique et informatique</option><option value="cosmetics">Beauté et cosmétiques</option><option value="automotive">Automobile et pièces détachées</option><option value="construction">Construction et matériaux</option><option value="furniture">Maison et équipement</option>
</select></label><label>Précision de l’activité<input name="businessSubtype" maxlength="120" placeholder="Ex. Vente de pièces pour motos"></label><label>Activités exercées <span class="optional">(plusieurs choix possibles)</span><select name="businessActivities" multiple size="6" aria-label="Activités exercées"><option value="retail">Vente au détail</option><option value="wholesale">Vente en gros et demi-gros</option><option value="online_sales">Vente en ligne</option><option value="distribution">Distribution et approvisionnement</option><option value="delivery">Livraison aux clients</option><option value="services">Prestations et services</option><option value="repair">Réparation et maintenance</option><option value="equipment_rental">Location d’équipements</option><option value="materials_trade">Vente de matériaux</option><option value="construction_projects">Gestion de chantiers</option><option value="materials_delivery">Livraison de matériaux</option><option value="labor_services">Main-d’œuvre et travaux</option></select><small class="muted">Choisissez toutes les activités réellement exercées dans cet espace : détail, gros, vente en ligne, livraison, réparation, location ou autres services. Vous pourrez en combiner plusieurs.</small></label></div><p class="muted" id="businessProfileHint">Les capacités proposées seront adaptées au secteur choisi.</p><div class="form-actions"><button class="primary" type="submit">Enregistrer mon secteur</button></div></form><div class="table-card"><div class="table-toolbar"><h3>Capacités prévues pour votre activité</h3></div><div id="businessFeatureList" class="business-feature-list"></div><p class="muted">Les fonctions spécialisées sont activées progressivement. Cette configuration ne supprime ni ne transforme vos anciennes opérations.</p></div>`,
 profile:`<div class="section-heading"><div><p class="eyebrow blue">COMPTE UTILISATEUR</p><h1>Mon profil</h1><p class="muted">Gérez vos informations personnelles, votre photo et votre compte ISMAGLOBAL.</p></div></div><form class="form-card" id="profileModuleForm"><h3>Informations personnelles</h3><div class="profile-photo-row"><div class="profile-photo-preview"><img id="profileModulePhotoPreview" class="hidden" alt="Photo de profil"><span id="profileModulePhotoEmpty">Photo</span></div><div class="profile-photo-controls"><label>Photo de profil<input id="profileModulePhotoFile" type="file" accept="image/png,image/jpeg,image/webp"></label><button type="button" class="secondary small" id="clearProfileModulePhoto">Retirer la photo</button><small>PNG, JPG ou WebP. L’image est optimisée avant l’enregistrement.</small></div><input type="hidden" name="avatarUrl"></div><div class="form-grid"><label>Nom complet<input name="fullName" required minlength="2" maxlength="120"></label><label>Adresse e-mail<input name="email" type="email" required></label><label>Téléphone personnel<input name="phone" maxlength="40"></label></div><div class="form-actions"><button class="primary">Enregistrer mon profil</button></div></form><div class="form-card"><h3>Suppression de mon compte personnel</h3><p class="muted">Supprime uniquement votre utilisateur, sans supprimer l’entreprise. Le mot de passe et l’adresse e-mail seront exigés. Le dernier administrateur ne peut pas supprimer son compte.</p><form id="deleteProfileModuleForm"><div class="form-grid"><label>Mot de passe actuel<input name="currentPassword" type="password" required></label><label>Confirmez votre e-mail<input name="confirmEmail" type="email" required></label></div><div class="form-actions"><button class="danger">Supprimer mon compte</button></div></form></div>`,
 trash:`<div class="section-heading"><div><p class="eyebrow blue">GESTION DES DONNÉES</p><h1>Corbeille et suppressions définitives</h1><p class="muted">Restaurez un élément ou supprimez-le définitivement. Les documents comptables liés restent protégés.</p></div><div class="form-actions"><button class="secondary" id="refreshTrash">Actualiser</button><button class="danger" id="emptyTrashBtn">Vider la corbeille</button></div></div><div class="table-card"><div class="table-wrap"><table><thead><tr><th>Rubrique</th><th>Élément</th><th>Supprimé le</th><th>Par</th><th>Actions</th></tr></thead><tbody id="trashRows"></tbody></table></div><div id="emptyTrash" class="empty-state">La corbeille est vide.</div></div>`,
 customers:`<div class="section-heading"><div><p class="eyebrow blue">RELATION CLIENT</p><h1>Gestion des clients</h1><p class="muted">Suivez les ventes, les encaissements reçus et les sommes que vos clients vous doivent.</p></div></div>
<div class="customer-workspace-layout"><aside class="customer-workspace-nav" aria-label="Navigation Clients"><p class="customer-nav-caption">ESPACE CLIENTS</p>
<button type="button" class="primary" data-customer-view="home"><span class="customer-nav-icon">⌂</span><span>Accueil</span></button>
<button type="button" class="secondary" data-customer-view="directory"><span class="customer-nav-icon">♙</span><span>Fiches clients</span></button>
<button type="button" class="secondary" data-customer-view="payments"><span class="customer-nav-icon">↙</span><span>Historique des paiements</span></button>
<button type="button" class="secondary" data-customer-view="debts"><span class="customer-nav-icon">◷</span><span>Gestion des créances</span></button>
<button type="button" class="secondary" data-customer-view="documents"><span class="customer-nav-icon">▤</span><span>Documents et contrôles</span></button></aside><div class="customer-workspace-content">
<section data-customer-panel="home"><div class="table-toolbar"><label>Période des indicateurs<select id="customerRange"><option value="day">Aujourd’hui</option><option value="month" selected>Ce mois</option><option value="year">Cette année</option><option value="all">Depuis le début</option><option value="custom">Période personnalisée</option></select></label><label id="customerFromWrap" class="hidden">Du<input type="date" id="customerFrom"></label><label id="customerToWrap" class="hidden">Au<input type="date" id="customerTo"></label><button type="button" class="secondary" id="customerRefresh">Actualiser</button></div>
<div class="customer-shortcuts" aria-label="Raccourcis Clients">
<button type="button" class="customer-shortcut-card" data-customer-view="directory"><span class="customer-shortcut-icon">♙</span><span><strong>Fiches clients</strong><small>Consulter et créer les clients</small></span><span class="customer-shortcut-arrow">›</span></button>
<button type="button" class="customer-shortcut-card" data-customer-view="payments"><span class="customer-shortcut-icon">↙</span><span><strong>Encaissements</strong><small>Voir les paiements reçus</small></span><span class="customer-shortcut-arrow">›</span></button>
<button type="button" class="customer-shortcut-card" data-customer-view="debts"><span class="customer-shortcut-icon">◷</span><span><strong>Créances à recevoir</strong><small>Suivre les sommes dues</small></span><span class="customer-shortcut-arrow">›</span></button>
<button type="button" class="customer-shortcut-card" data-customer-view="documents"><span class="customer-shortcut-icon">▤</span><span><strong>Documents et contrôles</strong><small>Relevés et vérifications</small></span><span class="customer-shortcut-arrow">›</span></button></div><div class="stats-grid"><article class="stat-card"><span>Clients enregistrés</span><strong id="customerStatCount">0</strong></article><article class="stat-card"><span>Ventes facturées</span><strong id="customerStatSales">0 GNF</strong><small id="customerStatInvoices">0 facture</small></article><article class="stat-card"><span>Encaissements reçus</span><strong id="customerStatPaid">0 GNF</strong></article><article class="stat-card"><span>Créances restantes</span><strong id="customerStatDebt">0 GNF</strong></article></div>
<div class="table-card"><div class="table-toolbar"><h3>Clients avec un solde à recevoir</h3></div><div class="table-wrap"><table><thead><tr><th>Client</th><th>Dernière facture</th><th>Ventes cumulées</th><th>Déjà encaissé</th><th>Reste à recevoir</th><th>Action</th></tr></thead><tbody id="customerHomeRows"></tbody></table></div></div></section>
<section data-customer-panel="directory" class="hidden"><form class="form-card module-form" id="customerForm"><h3>Ajouter un client</h3><div class="form-grid"><label>Nom du client<input name="name" required maxlength="160"></label><label>Téléphone<input name="phone" maxlength="40"></label><label>E-mail<input name="email" type="email" maxlength="254"></label><label>Adresse<input name="address" maxlength="240"></label></div><div class="form-actions"><button class="primary">Ajouter le client</button></div></form>
<div class="table-card"><div class="table-toolbar"><h3>Répertoire et fiches clients</h3><input id="customerDirectorySearch" placeholder="Rechercher un client…"></div><div class="table-wrap"><table><thead><tr><th>Client</th><th>Téléphone</th><th>E-mail</th><th>Créé le</th><th>Ventes</th><th>Encaissé</th><th>Reste dû</th><th>Actions</th></tr></thead><tbody id="customerDirectoryRows"></tbody></table></div></div>
<div id="customerDetailPanel" class="table-card hidden"><div class="section-heading"><div><h2 id="customerDetailName">Fiche client</h2><p class="muted" id="customerDetailContact"></p></div><button type="button" class="secondary small" data-customer-close-detail>Fermer</button></div><div class="stats-grid"><article class="stat-card"><span>Total facturé</span><strong id="customerDetailSales">0 GNF</strong></article><article class="stat-card"><span>Total encaissé</span><strong id="customerDetailPaid">0 GNF</strong></article><article class="stat-card"><span>Solde à recevoir</span><strong id="customerDetailBalance">0 GNF</strong></article></div><div class="table-toolbar"><h3>Factures du client</h3><label>Du<input type="date" id="customerDetailFrom"></label><label>Au<input type="date" id="customerDetailTo"></label></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Facture</th><th>Total</th><th>Encaissé</th><th>Reste dû</th><th>Échéance</th><th>Ancienneté</th><th>Action</th></tr></thead><tbody id="customerDetailInvoices"></tbody></table></div></div></section>
<section data-customer-panel="payments" class="hidden"><div class="table-toolbar"><h2>Historique des encaissements</h2><label>Du<input type="date" id="customerPaymentsFrom"></label><label>Au<input type="date" id="customerPaymentsTo"></label><input id="customerPaymentsSearch" placeholder="Rechercher client, facture, mode…"><button type="button" class="secondary" id="customerPaymentsRefresh">Actualiser</button></div><div class="table-card"><div class="table-wrap"><table><thead><tr><th>Date et heure</th><th>Client</th><th>Facture</th><th>Montant reçu</th><th>Mode</th><th>Note</th></tr></thead><tbody id="customerPaymentsRows"></tbody></table></div><p id="customerPaymentsEmpty" class="empty-state hidden">Aucun encaissement sur cette période.</p></div></section>
<section data-customer-panel="debts" class="hidden"><div class="stats-grid"><article class="stat-card"><span>Total des créances</span><strong id="customerDebtTotal">0 GNF</strong></article><article class="stat-card"><span>Clients débiteurs</span><strong id="customerDebtorCount">0</strong></article></div><div class="table-card"><div class="table-toolbar"><h3>Factures non soldées</h3><input id="customerDebtSearch" placeholder="Rechercher client ou facture…"></div><div class="table-wrap"><table><thead><tr><th>Client</th><th>Facture</th><th>Date facture</th><th>Montant</th><th>Reçu</th><th>Reste à recevoir</th><th>Échéance</th><th>Retard</th><th>Action</th></tr></thead><tbody id="customerDebtRows"></tbody></table></div></div><p class="muted">Les anciennes factures peuvent ne pas avoir d’échéance. Pour les nouvelles, renseignez la date d’échéance directement dans le facturier.</p></section>
<section data-customer-panel="documents" class="hidden"><div class="form-card"><h3>Relevé de compte client</h3><div class="form-grid"><label>Client<select id="customerStatementSelect"></select></label><label>Date de début<input type="date" id="customerStatementFrom"></label><label>Date de fin<input type="date" id="customerStatementTo"></label></div><div class="form-actions"><button type="button" class="primary" id="customerPrintStatement">Imprimer le relevé</button><button type="button" class="secondary" id="customerExportPayments">Exporter les encaissements CSV</button></div></div><div class="table-card"><h3>Contrôles de cohérence</h3><div id="customerControlSummary" class="form-card"><p class="muted">Chargement des contrôles…</p></div></div></section></div></div>
<div class="hidden"><table><tbody id="moduleRows"></tbody></table></div>`,
 suppliers:`<div class="section-heading"><div><p class="eyebrow blue">APPROVISIONNEMENT</p><h1>Fournisseurs</h1><p class="muted">Coordonnées, achats cumulés et dettes.</p></div></div><form class="form-card module-form" id="supplierForm"><div class="form-grid"><label>Nom du fournisseur<input name="name" required></label><label>Téléphone<input name="phone"></label><label>E-mail<input name="email" type="email"></label><label>Adresse<input name="address"></label></div><div class="form-actions"><button class="primary">Ajouter le fournisseur</button></div></form><form class="form-card module-form" id="supplierPaymentForm"><h3>Enregistrer une avance ou un paiement</h3><p class="muted">Un paiement en espèces est automatiquement déduit de la caisse ouverte.</p><div class="form-grid"><label>Fournisseur<select name="supplierId" id="supplierSelect" required></select></label><label>Montant (GNF)<input name="amount" type="number" min="1" step="1" required></label><label>Mode de paiement<select name="paymentMethod"><option>Espèces</option><option>Orange Money</option><option>MTN Mobile Money</option><option>Visa</option><option>Mastercard</option><option>Virement</option><option>Autre</option></select></label><label>Note<input name="note"></label></div><div class="form-actions"><button class="primary">Enregistrer le paiement</button></div></form><div class="table-card"><div class="table-toolbar"><h3>Soldes fournisseurs</h3></div><div class="table-wrap"><table><thead><tr><th>Fournisseur</th><th>Achats</th><th>Payé</th><th>Dette / avance</th><th>Téléphone</th><th>Actions</th></tr></thead><tbody id="moduleRows"></tbody></table></div></div>`,
 purchases:`<div class="section-heading"><div><p class="eyebrow blue">ENTRÉES DE STOCK</p><h1>Achats & livraisons</h1><p class="muted">Enregistrez les factures d’achat, les paiements et les dettes fournisseurs. Les quantités réellement livrées sont réceptionnées séparément dans Gestion du stock. Un paiement en espèces est automatiquement déduit de la caisse ouverte.</p></div></div><form class="form-card module-form" id="purchaseForm"><div class="form-grid"><label>Fournisseur<select name="supplierId" id="purchaseSupplier"></select></label><label>Référence / bon d’achat<input name="reference"></label><label>Montant payé sur l’achat (GNF)<input name="paid" type="number" min="0" step="1" value="0"></label><label>Mode de paiement<select name="paymentMethod"><option>Espèces</option><option>Orange Money</option><option>MTN Mobile Money</option><option>Visa</option><option>Mastercard</option><option>Virement</option><option>Autre</option></select></label><label>Note<input name="note"></label></div><div class="line-head"><h4>Articles achetés</h4><button type="button" class="secondary small" id="addPurchaseLine">＋ Ajouter un article</button></div><div id="purchaseLines"></div><div class="form-actions"><button class="primary">Enregistrer l’achat</button></div></form><form class="form-card hidden" id="purchaseReceiptForm"><div class="section-heading"><div><h3>Réceptionner les articles de cet achat</h3><p class="muted" id="purchaseReceiptSummary">Les quantités réceptionnées seront ajoutées au stock et enregistrées par lot.</p></div></div><input type="hidden" name="purchaseId" id="purchaseReceiptPurchaseId"><label>Référence de livraison<input name="reference" id="purchaseReceiptReference" maxlength="160" placeholder="Bon de livraison, numéro de colis…"></label><div id="purchaseReceiptLines"></div><div class="form-actions"><button type="submit" class="primary" id="submitPurchaseReceipt">Valider la réception</button><button type="button" class="secondary" id="cancelPurchaseReceipt">Annuler</button></div></form><div class="table-card"><div class="table-toolbar"><h3>Historique des achats</h3></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Référence</th><th>Fournisseur</th><th>Total</th><th>Payé</th><th>Dette</th><th>Actions</th></tr></thead><tbody id="moduleRows"></tbody></table></div></div>`,
 expenses:`<div class="section-heading"><div><p class="eyebrow blue">SORTIES D’ARGENT</p><h1>Dépenses & charges</h1><p class="muted">Suivez les charges quotidiennes de l’entreprise. Les dépenses réglées en espèces sont automatiquement enregistrées comme sorties de caisse.</p></div></div><form class="form-card module-form" id="expenseForm"><div class="form-grid"><label>Libellé<input name="label" required></label><label>Montant (GNF)<input name="amount" type="number" min="1" required></label><label>Catégorie<select name="category"><option>Transport</option><option>Loyer</option><option>Électricité</option><option>Salaire</option><option>Fournitures</option><option>Autre</option></select></label><label>Mode de paiement<select name="paymentMethod"><option>Espèces</option><option>Orange Money</option><option>MTN Mobile Money</option><option>Visa</option><option>Mastercard</option><option>Virement</option><option>Autre</option></select></label><label>Note<input name="note"></label></div><div class="form-actions"><button class="primary">Enregistrer la dépense</button></div></form><div class="table-card"><div class="table-toolbar"><h3>Historique des dépenses</h3></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Libellé</th><th>Catégorie</th><th>Montant</th><th>Mode de paiement</th><th>Note</th><th>Actions</th></tr></thead><tbody id="moduleRows"></tbody></table></div></div>`,
 cash:`<div class="section-heading"><div><p class="eyebrow blue">TRÉSORERIE</p><h1>Gestion de caisse</h1><p class="muted">Ouverture, mouvements et clôture journalière.</p></div></div><div class="stats-grid"><article class="stat-card"><span>État de la caisse</span><strong id="cashStatus">—</strong><small id="cashSince">Aucune session</small></article><article class="stat-card"><span>Solde théorique</span><strong id="cashExpected">0 GNF</strong><small>Calculé à partir des mouvements</small></article></div><form class="form-card module-form" id="cashOpenForm"><h3>Ouvrir la caisse</h3><label>Fonds de caisse initial (GNF)<input name="openingAmount" type="number" min="0" value="0"></label><div class="form-actions"><button class="primary">Ouvrir la caisse</button></div></form><form class="form-card module-form" id="cashMovementForm"><h3>Ajouter un mouvement</h3><div class="form-grid"><label>Type<select name="type"><option value="in">Entrée</option><option value="out">Sortie</option></select></label><label>Libellé<input name="label" required></label><label>Montant (GNF)<input name="amount" type="number" min="1" required></label></div><div class="form-actions"><button class="primary">Enregistrer</button></div></form><form class="form-card module-form" id="cashCloseForm"><h3>Clôturer la caisse</h3><div class="form-grid"><label>Montant réellement compté (GNF)<input name="closingAmount" type="number" min="0" required></label><label>Note<input name="note"></label></div><div class="form-actions"><button class="primary">Clôturer la journée</button></div></form><div class="table-card"><div class="table-toolbar"><h3>Historique des caisses</h3></div><div class="table-wrap"><table><thead><tr><th>Ouverture</th><th>Fonds initial</th><th>Solde attendu</th><th>Montant compté</th><th>État</th></tr></thead><tbody id="moduleRows"></tbody></table></div></div>`,
 team:`<div class="section-heading"><div><p class="eyebrow blue">UTILISATEURS</p><h1>Équipe & accès</h1><p class="muted">Créez les comptes et attribuez les rôles de travail.</p></div></div><form class="form-card module-form" id="teamForm"><div class="form-grid"><label>Nom complet<input name="name" required></label><label>E-mail<input name="email" type="email" required></label><label>Mot de passe initial<input name="password" type="password" minlength="8" required></label><label>Établissement<select name="locationId" id="teamLocation"><option value="">Aucun établissement affecté</option></select></label><label>Rôle<select name="role"><option>Gérant</option><option>Caissier</option><option>Vendeur</option><option>Magasinier</option><option>Comptable</option><option>Administrateur</option></select></label></div><div class="form-actions"><button class="primary">Créer le compte</button></div></form><div class="table-card"><div class="table-toolbar"><h3>Comptes de l’entreprise</h3></div><div class="table-wrap"><table><thead><tr><th>Nom</th><th>E-mail</th><th>Rôle</th><th>Établissement</th><th>État</th><th>Action</th></tr></thead><tbody id="moduleRows"></tbody></table></div></div><div class="form-card" id="rolePermissionEditor"><h3>Permissions personnalisées par rôle</h3><p class="muted">Les rôles Administrateur et Gérant conservent tous les droits. Pour les autres rôles, cochez les accès à autoriser.</p><label>Rôle à configurer<select id="permissionRole"><option>Caissier</option><option>Vendeur</option><option>Magasinier</option><option>Comptable</option></select></label><div id="permissionChecks" class="form-grid"></div><div class="form-actions"><button class="primary" type="button" id="savePermissions">Enregistrer les permissions</button></div></div>`,
 reports:`<div class="section-heading"><div><p class="eyebrow blue">ANALYSE</p><h1>Rapports de gestion</h1><p class="muted">Indicateurs de vente, charges, achats, créances et stock.</p></div></div><div class="table-toolbar"><label>Période<select id="reportRange"><option value="day">Aujourd’hui</option><option value="month">Ce mois</option><option value="year">Cette année</option></select></label><button class="secondary" id="refreshReport">Actualiser</button></div><div class="stats-grid report-grid"><article class="stat-card"><span>Chiffre d’affaires</span><strong id="rRevenue">0 GNF</strong><small id="rCount">0 facture</small></article><article class="stat-card"><span>Montants encaissés</span><strong id="rCollected">0 GNF</strong></article><article class="stat-card"><span>Dépenses</span><strong id="rExpenses">0 GNF</strong></article><article class="stat-card"><span>Achats</span><strong id="rPurchases">0 GNF</strong></article><article class="stat-card"><span>Créances clients</span><strong id="rReceivables">0 GNF</strong></article><article class="stat-card"><span>Valeur du stock au coût d’achat</span><strong id="rStock">0 GNF</strong><small id="rStockCount"></small></article><article class="stat-card"><span>Marge brute estimée</span><strong id="rMargin">0 GNF</strong><small>Ventes moins coût d’achat des articles vendus</small></article></div>`,
 settings:`<button type="button" class="secondary small settings-home-back" data-settings-home-back>← Retour à l’accueil</button><div class="settings-screen-head"><div class="settings-screen-title"><div><p class="eyebrow blue">ESPACE DE CONFIGURATION</p><h1>Paramètres</h1><p class="muted">Tous les réglages de votre compte et de votre entreprise, au même endroit.</p></div></div></div>
 <button type="button" class="secondary small settings-mobile-back" data-settings-mobile-back>← Toutes les rubriques</button><div class="settings-layout"><aside class="settings-menu" aria-label="Menu des paramètres"><div class="settings-menu-title">RUBRIQUES DES PARAMÈTRES</div><button type="button" class="settings-link active" data-settings-tab="profile"><i>♙</i><span><b>Mon profil</b><small>Informations personnelles et compte</small></span></button><button type="button" class="settings-link" data-settings-tab="company"><i>▣</i><span><b>Entreprise et documents</b><small>Identité, coordonnées, logo</small></span></button><button type="button" class="settings-link" data-settings-tab="appearance"><i>◐</i><span><b>Apparence et personnalisation</b><small>Thème, écriture et affichage</small></span></button><button type="button" class="settings-link" data-settings-tab="locale"><i>文</i><span><b>Langue et région</b><small>Langue d’affichage et fuseau</small></span></button><button type="button" class="settings-link" data-settings-tab="users"><i>♙</i><span><b>Utilisateurs et permissions</b><small>Rôles et droits d’accès</small></span></button><button type="button" class="settings-link" data-settings-tab="locations"><i>⌂</i><span><b>Magasin et établissement</b><small>Boutiques, agences, dépôts</small></span></button><button type="button" class="settings-link" data-settings-tab="operations"><i>⚙</i><span><b>Fonctionnement des modules</b><small>Facturation, achats et seuils de stock</small></span></button><button type="button" class="settings-link" data-settings-tab="payments"><i>▤</i><span><b>Paiement</b><small>Moyens et instructions</small></span></button><button type="button" class="settings-link" data-settings-tab="notifications"><i>♢</i><span><b>Notification</b><small>Alertes et destinataires</small></span></button><button type="button" class="settings-link" data-settings-tab="security"><i>◈</i><span><b>Sécurité et confidentialité</b><small>Mot de passe, sessions, activité</small></span></button><button type="button" class="settings-link" data-settings-tab="data"><i>▧</i><span><b>Sauvegarde et données</b><small>Export, restauration, historique</small></span></button><button type="button" class="settings-link" data-settings-tab="danger"><i>⚠</i><span><b>Suppression définitive</b><small>Compte personnel ou entreprise</small></span></button><button type="button" class="settings-link" data-settings-tab="subscription"><i>◇</i><span><b>Abonnement et facture</b><small>Formule et échéances</small></span></button><div class="settings-menu-divider" aria-hidden="true"></div><button type="button" id="logoutBtn" class="settings-link settings-logout-link"><i aria-hidden="true">↪</i><span><b>Déconnexion</b><small>Fermer votre session ISMAGLOBAL</small></span></button></aside><div class="settings-panels"><section class="settings-panel hidden" data-settings-panel="company"><form class="form-card" id="settingsForm"><h3>Identité et documents</h3><div class="form-grid"><label>Nom légal / commercial<input name="legalName" required></label><label>Téléphone<input name="phone"></label><label>E-mail<input name="email" type="email"></label><label>Adresse<input name="address"></label><label>Devise<input name="currency" value="GNF" maxlength="8"></label><label>Préfixe des factures<input name="invoicePrefix" value="GES" maxlength="10"></label><div class="company-logo-editor"><div class="company-logo-preview"><img id="companyLogoPreview" class="hidden" alt="Logo de l’entreprise"><span id="companyLogoEmpty">Aucun logo ajouté</span></div><div class="company-logo-controls"><label>Logo de l’entreprise<input id="companyLogoFile" type="file" accept="image/png,image/jpeg,image/webp"></label><button type="button" class="secondary small" id="clearCompanyLogo">Retirer le logo</button><small>Logo utilisé dans les documents et les références.</small></div><input type="hidden" name="logoUrl"></div><div class="company-logo-editor"><div class="company-logo-preview"><img id="companyPhotoPreview" class="hidden" alt="Photo de l’établissement"><span id="companyPhotoEmpty">Aucune photo ajoutée</span></div><div class="company-logo-controls"><label>Photo de l’établissement<input id="companyPhotoFile" type="file" accept="image/png,image/jpeg,image/webp"></label><button type="button" class="secondary small" id="clearCompanyPhoto">Retirer la photo</button><small>Photo de la boutique, du magasin, de la pharmacie ou de l’établissement.</small></div><input type="hidden" name="companyPhotoUrl"></div><label>Pied de page des documents<input name="documentFooter"></label><label class="check-label"><input name="showPlatformBranding" type="checkbox" checked> Afficher « Propulsé par ISMAGLOBAL »</label></div><div class="form-actions"><button class="primary">Enregistrer les paramètres</button></div></form></section>
 <section class="settings-panel" data-settings-panel="profile"><form class="form-card" id="profileForm"><h3>Informations personnelles</h3><p class="muted">Ces informations concernent uniquement votre compte utilisateur, pas les coordonnées de l’entreprise.</p><div class="profile-photo-row"><div class="profile-photo-preview"><img id="profilePhotoPreview" class="hidden" alt="Photo de profil"><span id="profilePhotoEmpty">Photo</span></div><div class="profile-photo-controls"><label>Photo de profil<input id="profilePhotoFile" type="file" accept="image/png,image/jpeg,image/webp"></label><button type="button" class="secondary small" id="clearProfilePhoto">Retirer la photo</button><small>PNG, JPG ou WebP. L’image est optimisée avant enregistrement.</small></div><input type="hidden" name="avatarUrl"></div><div class="form-grid"><label>Nom complet<input name="fullName" required minlength="2" maxlength="120"></label><label>Adresse e-mail<input name="email" type="email" required></label><label>Téléphone personnel<input name="phone" maxlength="40"></label></div><div class="form-actions"><button class="primary">Enregistrer mon profil</button></div></form><div class="note-card"><div><b>Votre compte est indépendant de votre entreprise</b><p>La suppression de votre profil ne supprime pas automatiquement l’espace de l’entreprise. Si vous êtes son dernier administrateur, le système bloque l’opération.</p></div></div></section>
 <section class="settings-panel hidden" data-settings-panel="appearance"><form class="form-card" id="appearanceForm"><h3>Apparence et personnalisation</h3><p class="muted">Personnalisez l’affichage de votre espace ISMAGLOBAL. Ces préférences sont propres à votre compte utilisateur et ne modifient pas l’affichage des autres membres de l’entreprise.</p><div class="appearance-choice-section"><span class="appearance-choice-title">Thème de l’interface</span><input type="hidden" name="theme" value="light"><div class="appearance-theme-choices"><button type="button" class="appearance-theme-choice" data-appearance-choice="theme" data-value="light" aria-pressed="true"><span class="appearance-theme-symbol light-symbol">☀</span><b>Clair</b><small>Fond lumineux</small></button><button type="button" class="appearance-theme-choice" data-appearance-choice="theme" data-value="dark" aria-pressed="false"><span class="appearance-theme-symbol dark-symbol">☾</span><b>Sombre</b><small>Reposant le soir</small></button><button type="button" class="appearance-theme-choice" data-appearance-choice="theme" data-value="system" aria-pressed="false"><span class="appearance-theme-symbol system-symbol">◐</span><b>Automatique</b><small>Selon votre appareil</small></button></div></div><div class="appearance-choice-section"><span class="appearance-choice-title">Couleur principale</span><input type="hidden" name="accent" value="blue"><div class="appearance-color-choices"><button type="button" class="appearance-color-choice" data-appearance-choice="accent" data-value="blue" aria-label="Bleu classique" title="Bleu classique"><span style="--swatch:#2563eb"></span><small>Bleu</small></button><button type="button" class="appearance-color-choice" data-appearance-choice="accent" data-value="indigo" aria-label="Indigo" title="Indigo"><span style="--swatch:#4f46e5"></span><small>Indigo</small></button><button type="button" class="appearance-color-choice" data-appearance-choice="accent" data-value="teal" aria-label="Turquoise" title="Turquoise"><span style="--swatch:#0d9488"></span><small>Turquoise</small></button><button type="button" class="appearance-color-choice" data-appearance-choice="accent" data-value="green" aria-label="Vert" title="Vert"><span style="--swatch:#16a34a"></span><small>Vert</small></button><button type="button" class="appearance-color-choice" data-appearance-choice="accent" data-value="violet" aria-label="Violet" title="Violet"><span style="--swatch:#7c3aed"></span><small>Violet</small></button><button type="button" class="appearance-color-choice" data-appearance-choice="accent" data-value="orange" aria-label="Orange" title="Orange"><span style="--swatch:#ea580c"></span><small>Orange</small></button></div></div><div class="form-grid"><label>Taille des écritures<select name="fontScale"><option value="0.9">Très petite</option><option value="0.95">Petite</option><option value="1">Normale</option><option value="1.1">Grande</option><option value="1.2">Très grande</option></select></label><label>Police d’écriture<select name="fontFamily"><option value="system">Police du système</option><option value="arial">Arial</option><option value="georgia">Georgia</option><option value="verdana">Verdana</option></select></label><label>Densité de l’affichage<select name="density"><option value="comfortable">Confortable</option><option value="compact">Compacte</option></select></label><label>Menu latéral<select name="sidebar"><option value="normal">Normal</option><option value="compact">Compact</option></select></label></div><div class="appearance-preview" id="appearancePreview"><span class="appearance-preview-label">APERÇU EN DIRECT</span><div class="appearance-preview-card"><b>Mon espace ISMAGLOBAL</b><p>Voici un aperçu de la taille du texte et de la couleur sélectionnées.</p><button type="button" class="primary small">Bouton de démonstration</button></div></div><div class="form-actions"><button type="button" class="secondary" id="resetAppearance">Réinitialiser</button><button class="primary">Enregistrer mes préférences</button></div></form></section><section class="settings-panel hidden" data-settings-panel="locale"><form class="form-card" id="localeForm"><h3>Langue et paramètres régionaux</h3><p class="muted">La langue est enregistrée dans les paramètres de votre entreprise et s’applique à la navigation principale d’ISMAGLOBAL.</p><div class="form-grid"><label>Langue de l’interface<select name="language"><option value="fr">Français</option><option value="en">English</option><option value="es">Español</option><option value="pt">Português</option><option value="ar">العربية</option></select></label><label>Fuseau horaire<select name="timezone"><option value="Africa/Conakry">Africa/Conakry — Guinée (GMT)</option><option value="Africa/Dakar">Africa/Dakar — Sénégal</option><option value="Africa/Abidjan">Africa/Abidjan — Côte d’Ivoire</option><option value="Africa/Lagos">Africa/Lagos — Nigeria</option><option value="Europe/Paris">Europe/Paris</option><option value="Europe/London">Europe/London</option><option value="America/New_York">America/New_York</option></select></label></div><p class="settings-hint">Les libellés principaux du menu, des rubriques de paramètres et des titres de pages sont traduits. Certains formulaires et contenus métier restent actuellement en français.</p><div class="form-actions"><button class="primary">Enregistrer la langue et la région</button></div></form></section>
 <section class="settings-panel hidden" data-settings-panel="users"><div class="note-card"><div><b>Gestion des comptes et des droits</b><p>Créez les comptes, attribuez les rôles et personnalisez les autorisations dans le module Équipe & accès.</p></div></div><button class="primary" type="button" data-open-team>Ouvrir Utilisateurs & permissions</button></section>
 <section class="settings-panel hidden" data-settings-panel="locations"><form class="form-card" id="locationForm"><h3>Ajouter un établissement</h3><div class="form-grid"><label>Nom<input name="name" required></label><label>Type<select name="type"><option>Boutique</option><option>Agence</option><option>Entrepôt</option><option>Succursale</option></select></label><label>Adresse<input name="address"></label><label>Téléphone<input name="phone"></label></div><div class="form-actions"><button class="primary">Ajouter</button></div></form><div class="table-card"><h3>Établissements enregistrés</h3><div class="table-wrap"><table><thead><tr><th>Nom</th><th>Type</th><th>Adresse</th><th>Téléphone</th><th>État</th><th>Action</th></tr></thead><tbody id="locationsRows"></tbody></table></div></div></section>
 <section class="settings-panel hidden" data-settings-panel="operations"><form class="form-card" id="moduleOperationsForm"><h3>Règles de fonctionnement</h3><p class="muted">Ces réglages sont enregistrés par entreprise et contrôlés aussi côté serveur.</p><div class="feature-preferences-card"><div><h4>Fonctionnalités de la fiche produit</h4><p class="muted">Gardez uniquement les champs utiles. Désactiver une option la masque sans effacer les informations déjà enregistrées.</p></div><div id="featurePreferencesForm"><div class="settings-checks feature-preferences-grid">
<label><input type="checkbox" name="productCode"> Code produit</label><label><input type="checkbox" name="sku"> Référence interne</label><label><input type="checkbox" name="category"> Catégorie</label><label><input type="checkbox" name="barcode"> Code-barres</label><label><input type="checkbox" name="brand"> Marque</label><label><input type="checkbox" name="manufacturer"> Fabricant</label><label><input type="checkbox" name="warranty"> Garantie</label><label><input type="checkbox" name="description"> Description détaillée</label><label><input type="checkbox" name="minStock"> Stock minimum personnalisé</label><label><input type="checkbox" name="purchasePrice"> Prix d’achat de référence</label><label><input type="checkbox" name="units"> Unités et conditionnements</label><label><input type="checkbox" name="sectorAttributes"> Caractéristiques du secteur</label><label><input type="checkbox" name="variants"> Variantes et déclinaisons</label><label><input type="checkbox" name="photos" checked> Photos du produit</label>
</div><div class="form-actions"><button type="button" class="primary" id="saveFeaturePreferences">Enregistrer les fonctionnalités</button></div></div></div><div class="settings-checks"><label><input type="checkbox" name="requireCustomerOnInvoice"> Exiger le nom du client pour chaque facture</label><label><input type="checkbox" name="requireSupplierOnPurchase"> Exiger un fournisseur pour chaque achat / livraison</label></div><div class="form-grid"><label>Moyen de paiement proposé par défaut<select name="defaultInvoicePaymentMethod"><option>Espèces</option><option>Orange Money</option><option>MTN Mobile Money</option><option>Visa</option><option>Mastercard</option><option>Virement</option><option>Autre</option></select></label><label>Seuil de stock faible par défaut<input name="defaultMinStock" type="number" min="0" max="1000000" step="1" value="5"></label></div><div class="form-actions"><button class="primary">Enregistrer les règles des modules</button></div></form></section><section class="settings-panel hidden" data-settings-panel="payments"><form class="form-card" id="paymentMethodsForm"><h3>Moyens de paiement acceptés</h3><p class="muted">Activez les moyens réellement acceptés par votre établissement. Cette configuration ne connecte pas automatiquement un prestataire Mobile Money ou bancaire.</p><div id="paymentMethodRows" class="settings-checks"></div><div class="form-actions"><button class="primary">Enregistrer les moyens de paiement</button></div></form></section>
 <section class="settings-panel hidden" data-settings-panel="notifications"><form class="form-card" id="notificationForm"><h3>Préférences d’alertes</h3><div class="settings-checks"><label><input type="checkbox" name="low_stock"> Alertes de stock faible et rupture</label><label><input type="checkbox" name="sales"> Notifications de ventes</label><label><input type="checkbox" name="payments"> Notifications de paiements et impayés</label><label><input type="checkbox" name="security"> Alertes de sécurité et connexions</label></div><label>Adresses e-mail destinataires (séparées par des virgules)<input name="recipients" type="text" placeholder="compta@entreprise.com"></label><div class="form-actions"><button class="primary">Enregistrer les préférences</button></div></form><div class="table-card"><h3>Centre de notifications</h3><div id="notificationRows" class="notification-list"></div></div></section>
 <section class="settings-panel hidden" data-settings-panel="security"><form class="form-card" id="passwordForm"><h3>Changer mon mot de passe</h3><div class="form-grid"><label>Mot de passe actuel<input name="currentPassword" type="password" required></label><label>Nouveau mot de passe (10 caractères minimum)<input name="newPassword" type="password" minlength="10" required></label></div><div class="form-actions"><button class="primary">Modifier le mot de passe</button></div></form><div class="table-card"><h3>Sessions actives</h3><p class="muted">Révoquez une session inconnue. La session actuelle ne peut pas être supprimée ici.</p><div class="table-wrap"><table><thead><tr><th>Session</th><th>Expiration</th><th>État</th><th>Action</th></tr></thead><tbody id="sessionsRows"></tbody></table></div></div><div class="table-card"><h3>Historique des activités</h3><div class="table-wrap"><table><thead><tr><th>Date</th><th>Action</th><th>Détails</th></tr></thead><tbody id="securityActivityRows"></tbody></table></div></div></section>
 <section class="settings-panel hidden" data-settings-panel="data"><div class="form-card"><h3>Exportation des données</h3><p class="muted">Téléchargez une sauvegarde JSON des données de votre entreprise pour conservation et archivage.</p><button class="primary" type="button" id="exportDataBtn">Télécharger une sauvegarde JSON</button><label class="restore-upload">Importer une archive JSON pour restauration fusionnée<input type="file" id="restoreDataFile" accept="application/json,.json"></label></div><div class="table-card"><h3>Historique des sauvegardes</h3><div class="table-wrap"><table><thead><tr><th>Date</th><th>Fichier</th><th>Enregistrements</th><th>Type</th></tr></thead><tbody id="backupsRows"></tbody></table></div></div><div class="note-card"><div><b>Restauration PostgreSQL</b><p>La restauration complète doit être effectuée à partir d’une sauvegarde validée et contrôlée côté serveur. Aucun bouton ne remplacera vos données par un fichier non vérifié. L’export JSON constitue ici une archive téléchargeable, pas une sauvegarde pg_dump directement restaurable.</p></div></div></section>
 <section class="settings-panel hidden" data-settings-panel="subscription"><div class="stats-grid"><article class="stat-card"><span>Formule</span><strong id="settingsPlan">—</strong></article><article class="stat-card"><span>Statut</span><strong id="settingsSubStatus">—</strong></article><article class="stat-card"><span>Échéance</span><strong id="settingsSubEnd">—</strong></article><article class="stat-card"><span>Tarif</span><strong id="settingsSubPrice">—</strong></article></div><div class="note-card"><div><b>Gestion de la facturation</b><p>Consultez l’historique et les offres dans Mon abonnement. Les paiements en ligne restent soumis à l’activation réelle des prestataires et des comptes marchands.</p></div></div><button class="primary" type="button" data-open-subscription>Ouvrir mon abonnement et mes factures</button></section><section class="settings-panel hidden" data-settings-panel="danger"><div class="form-card"><h3>Supprimer définitivement mon compte personnel</h3><p class="muted">Cette opération supprime uniquement votre utilisateur et révoque ses sessions. Elle ne supprime pas l’entreprise ni les autres comptes. Si vous êtes le dernier administrateur actif, le système bloque l’opération.</p><form id="deleteProfileForm"><div class="form-grid"><label>Mot de passe actuel<input name="currentPassword" type="password" required autocomplete="current-password"></label><label>Confirmez votre adresse e-mail<input name="confirmEmail" type="email" required></label></div><div class="form-actions"><button class="danger" type="submit">Supprimer mon compte</button></div></form></div><div class="form-card" id="companyDataResetCard"><h3>Réinitialiser toutes les données de mon entreprise</h3><p class="muted"><b>Cette action vide les données commerciales, mais ne supprime pas votre entreprise.</b> Supprime en une seule opération les ventes et factures, produits, stocks et mouvements, achats, paiements fournisseurs, dépenses, clients, fournisseurs, caisses et notifications opérationnelles. Votre entreprise, vos comptes utilisateurs, vos paramètres, vos établissements, vos abonnements et vos sauvegardes restent conservés. Cette action est irréversible.</p><form id="resetCompanyDataForm"><div class="form-grid"><label>Nom exact de l’entreprise<input name="confirmCompanyName" required autocomplete="off"></label><label>Mot de passe actuel du propriétaire<input name="currentPassword" type="password" required autocomplete="current-password"></label><label>Tapez REINITIALISER pour confirmer<input name="confirmation" required pattern="REINITIALISER" autocomplete="off"></label></div><p class="muted">Seul le propriétaire de cette entreprise peut effectuer cette opération. Les autres entreprises ne seront jamais concernées.</p><div class="form-actions"><button class="danger" type="submit">Réinitialiser toutes mes données</button></div></form></div><div class="form-card"><h3>Supprimer définitivement l’entreprise et toutes ses données</h3><p class="muted"><b>Attention : ne choisissez pas cette option pour simplement vider vos données commerciales.</b> Elle supprime l’espace entreprise lui-même. Opération distincte de la suppression du profil. Elle supprime l’espace de cette entreprise et ses données associées. Seul le rôle Administrateur peut l’exécuter. Exportez et conservez une sauvegarde avant de continuer.</p><form id="deleteCompanyForm"><div class="form-grid"><label>Nom exact de l’entreprise<input name="confirmCompanyName" required></label><label>Mot de passe actuel<input name="currentPassword" type="password" required autocomplete="current-password"></label></div><label class="check-label"><input type="checkbox" name="exportConfirmed" required> J’ai exporté et conservé une copie de mes données.</label><div class="form-actions"><button class="danger" type="submit">Supprimer définitivement l’entreprise</button></div></form></div></section></div></div>`,
};
function ensureModulePage(page){let el=document.getElementById(page+'Page');if(!el){el=document.createElement('section');el.id=page+'Page';el.className='page hidden';document.querySelector('.content').append(el);el.innerHTML=moduleMarkup[page]||'';wireModule(page)}return el}
function wireModule(page){const el=document.getElementById(page+'Page');if(page==='businessProfile'){const f=el.querySelector('#businessProfileForm');f.onsubmit=async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(f).entries());data.businessActivities=Array.from(f.querySelector('[name="businessActivities"]')?.selectedOptions||[]).map(option=>option.value);try{const saved=await api('/api/business-profile',{method:'PATCH',body:JSON.stringify(data)});currentUser.businessType=saved.businessType;currentUser.businessSubtype=saved.businessSubtype;currentUser.businessConfig=saved.businessConfig;toast('Secteur d’activité enregistré. Vos données existantes sont conservées.');await loadModule('businessProfile')}catch(err){toast(err.message,true)}};}if(page==='profile'){const pf=el.querySelector('#profileModuleForm');bindImagePicker(pf.querySelector('#profileModulePhotoFile'),pf.elements.avatarUrl,pf.querySelector('#profileModulePhotoPreview'),pf.querySelector('#profileModulePhotoEmpty'),512,350*1024);bindImageClear(el.querySelector('#clearProfileModulePhoto'),pf.querySelector('#profileModulePhotoFile'),pf.elements.avatarUrl,pf.querySelector('#profileModulePhotoPreview'),pf.querySelector('#profileModulePhotoEmpty'));pf.onsubmit=async e=>{e.preventDefault();try{const updated=await api('/api/profile',{method:'PATCH',body:JSON.stringify(Object.fromEntries(new FormData(e.target).entries()))});currentUser.name=updated.full_name;currentUser.email=updated.email;$('#userName').textContent=updated.full_name;$('#welcomeName').textContent=updated.full_name.split(' ')[0];renderUserAvatar(updated.avatar_url,updated.full_name);setImagePreview(pf.querySelector('#profileModulePhotoPreview'),pf.querySelector('#profileModulePhotoEmpty'),updated.avatar_url||'');toast('Profil mis à jour.')}catch(err){toast(err.message,true)}};el.querySelector('#deleteProfileModuleForm').onsubmit=async e=>{e.preventDefault();if(!confirm('Supprimer définitivement uniquement votre compte personnel ?'))return;try{await api('/api/profile',{method:'DELETE',body:JSON.stringify(Object.fromEntries(new FormData(e.target).entries()))});currentUser=null;showAuth();toast('Compte personnel supprimé.')}catch(err){toast(err.message,true)}};}const form=(id,fn,idempotent=false,prepare=null)=>{const f=el.querySelector('#'+id);if(f)f.addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(f).entries());if(prepare)prepare(data);if(idempotent){const fingerprint=JSON.stringify(data);if(f.dataset.requestFingerprint!==fingerprint){f.dataset.requestFingerprint=fingerprint;f.dataset.requestKey=window.crypto?.randomUUID?.()||('fin-'+Date.now()+'-'+Math.random().toString(36).slice(2));}data.requestKey=f.dataset.requestKey;}try{await fn(data);f.reset();delete f.dataset.requestFingerprint;delete f.dataset.requestKey;toast('Enregistrement effectué.');await loadModule(page)}catch(err){toast(err.message,true)}})};
 if(page==='stock'&&!el.dataset.stockWired){el.dataset.stockWired='1';el.querySelector('#showStockLotForm').onclick=()=>el.querySelector('#stockLotForm').classList.toggle('hidden');el.querySelector('#cancelStockLot').onclick=()=>el.querySelector('#stockLotForm').classList.add('hidden');el.querySelector('#stockLotSearch').oninput=()=>loadStockLots();let stockLotRequestKey=null;form('stockLotForm',async d=>{stockLotRequestKey=stockLotRequestKey||crypto.randomUUID();d.requestKey=stockLotRequestKey;await api('/api/stock/lots',{method:'POST',body:JSON.stringify(d)});stockLotRequestKey=null;salePackagingRequestCache.clear();el.querySelector('#stockLotForm').reset();el.querySelector('#stockLotForm').classList.add('hidden');await loadStockLots();await loadProducts();toast('Réception enregistrée.')});}
 if(page==='customers')form('customerForm',d=>api('/api/customers',{method:'POST',body:JSON.stringify(d)}));
 if(page==='suppliers'){form('supplierForm',d=>api('/api/suppliers',{method:'POST',body:JSON.stringify(d)}));form('supplierPaymentForm',d=>api('/api/supplier-payments',{method:'POST',body:JSON.stringify(d)}),true);}
 if(page==='purchases'&&!el.dataset.purchaseWired){el.dataset.purchaseWired='1';el.querySelector('#addPurchaseLine').onclick=()=>addPurchaseLine();form('purchaseForm',async d=>{const result=await api('/api/purchases',{method:'POST',body:JSON.stringify(d)});el.querySelector('#purchaseLines').innerHTML='';return result},true,d=>{d.items=[...el.querySelectorAll('.purchase-line')].map(r=>({productId:r.querySelector('.purchase-product').value,variantId:r.querySelector('.purchase-variant').value||null,quantity:r.querySelector('.purchase-qty').value,unitCost:r.querySelector('.purchase-cost').value,unitCode:r.querySelector('.purchase-unit').value}));});const receiptForm=el.querySelector('#purchaseReceiptForm');receiptForm.addEventListener('submit',async e=>{e.preventDefault();const button=el.querySelector('#submitPurchaseReceipt');if(button.disabled)return;const lines=[...el.querySelectorAll('#purchaseReceiptLines .purchase-receipt-line')];const items=lines.map(row=>({purchaseItemId:row.dataset.purchaseItemId,quantity:row.querySelector('.receipt-quantity').value,expiryDate:row.querySelector('.receipt-expiry').value||null})).filter(x=>Number(x.quantity)>0);if(!items.length){toast('Saisissez au moins une quantité à réceptionner.',true);return;}if(items.some(x=>!Number.isInteger(Number(x.quantity))||Number(x.quantity)<0)){toast('Les quantités doivent être des nombres entiers.',true);return;}button.disabled=true;button.textContent='Réception en cours…';purchaseReceiptRequestKey=purchaseReceiptRequestKey||crypto.randomUUID();try{const id=receiptForm.elements.purchaseId.value;const result=await api('/api/purchases/'+id+'/receipts',{method:'POST',body:JSON.stringify({requestKey:purchaseReceiptRequestKey,reference:receiptForm.elements.reference.value,items})});purchaseReceiptRequestKey=null;salePackagingRequestCache.clear();receiptForm.reset();receiptForm.classList.add('hidden');toast(result.message||'Réception enregistrée.');await loadModule('purchases');await loadProducts();await loadStockLots();await loadDashboard();}catch(err){toast(err.message,true)}finally{button.disabled=false;button.textContent='Valider la réception';}});el.querySelector('#cancelPurchaseReceipt').onclick=()=>{receiptForm.classList.add('hidden');purchaseReceiptRequestKey=null;};}
 if(page==='expenses')form('expenseForm',d=>api('/api/expenses',{method:'POST',body:JSON.stringify(d)}),true);
 if(page==='team')form('teamForm',d=>api('/api/team',{method:'POST',body:JSON.stringify(d)}));
 if(page==='cash'){form('cashOpenForm',d=>api('/api/cash/open',{method:'POST',body:JSON.stringify(d)}));form('cashMovementForm',d=>api('/api/cash/movements',{method:'POST',body:JSON.stringify(d)}),true);form('cashCloseForm',d=>api('/api/cash/close',{method:'POST',body:JSON.stringify(d)}));}
 if(page==='settings'&&!el.dataset.settingsWired){el.dataset.settingsWired='1';el.querySelector('[data-settings-home-back]').onclick=e=>{e.preventDefault();e.stopPropagation();navigate('dashboard');};const settingsLayout=el.querySelector('.settings-layout');const activateSettings=(key)=>{const enteringMobileDetail=window.matchMedia('(max-width:700px)').matches&&!settingsLayout?.classList.contains('mobile-detail');if(enteringMobileDetail)window.ismagPushSubstate?.('settings-detail');el.querySelectorAll('[data-settings-tab]').forEach(x=>x.classList.toggle('active',x.dataset.settingsTab===key));el.querySelectorAll('[data-settings-panel]').forEach(x=>x.classList.toggle('hidden',x.dataset.settingsPanel!==key));if(window.matchMedia('(max-width:700px)').matches){settingsLayout?.classList.add('mobile-detail');el.querySelector('[data-settings-mobile-back]')?.classList.add('visible');}};const closeSettingsPanel=()=>{el.querySelectorAll('[data-settings-tab]').forEach(x=>x.classList.remove('active'));el.querySelectorAll('[data-settings-panel]').forEach(x=>x.classList.add('hidden'));};el.querySelectorAll('[data-settings-tab]').forEach(b=>b.onclick=()=>activateSettings(b.dataset.settingsTab));const closeMobileSettingsDetail=()=>{settingsLayout?.classList.remove('mobile-detail');el.querySelector('[data-settings-mobile-back]')?.classList.remove('visible');};el.querySelector('[data-settings-mobile-back]').onclick=e=>{e.preventDefault();e.stopPropagation();closeMobileSettingsDetail();const state=history.state;if(state?.ismagSettingsDetail||state?.ismagSubstate==='settings-detail')history.replaceState({...state,ismagSettingsDetail:false,ismagSubstate:null,ismagPage:'settings'},'');};window.ismagCloseSettingsDetail=closeMobileSettingsDetail;el.querySelector('[data-open-team]').onclick=()=>navigate('team');el.querySelector('[data-open-subscription]').onclick=()=>navigate('subscription');
 const featureForm=el.querySelector('#featurePreferencesForm');
 const featureField=key=>featureForm.querySelector('[name="'+key+'"]');
 const currentFeatures={...PRODUCT_FEATURE_DEFAULTS,...(companyRuntimeSettings.feature_preferences||{})};
 for(const [key,value] of Object.entries(currentFeatures))if(featureField(key))featureField(key).checked=!!value;
 featureForm.querySelector('#saveFeaturePreferences').onclick=async()=>{const featurePreferences=Object.fromEntries(Object.keys(PRODUCT_FEATURE_DEFAULTS).map(key=>[key,featureField(key).checked]));try{const saved=await api('/api/settings/features',{method:'PUT',body:JSON.stringify({featurePreferences})});companyRuntimeSettings.feature_preferences=saved.featurePreferences;applyProductFeaturePreferences(saved.featurePreferences);toast('Fonctionnalités de la fiche produit enregistrées.');closeSettingsPanel();}catch(err){toast(err.message,true)}};
 const appearanceForm=el.querySelector('#appearanceForm');const fillAppearanceForm=()=>{for(const [k,v] of Object.entries(appearancePreferences))if(appearanceForm.elements[k])appearanceForm.elements[k].value=String(v);syncAppearanceChoices();};const syncAppearanceChoices=()=>{appearanceForm.querySelectorAll('[data-appearance-choice]').forEach(b=>{const selected=appearanceForm.elements[b.dataset.appearanceChoice]?.value===b.dataset.value;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));});};fillAppearanceForm();appearanceForm.querySelectorAll('[data-appearance-choice]').forEach(b=>b.addEventListener('click',()=>{const field=appearanceForm.elements[b.dataset.appearanceChoice];if(!field)return;field.value=b.dataset.value;field.dispatchEvent(new Event('change',{bubbles:true}));}));const previewAppearance=()=>{const values=Object.fromEntries(new FormData(appearanceForm).entries());applyAppearancePreferences(values);syncAppearanceChoices();};appearanceForm.addEventListener('change',previewAppearance);appearanceForm.onsubmit=async e=>{e.preventDefault();const values=Object.fromEntries(new FormData(appearanceForm).entries());try{const saved=await api('/api/appearance',{method:'PUT',body:JSON.stringify(values)});appearancePreferences={...appearancePreferences,...saved.preferences};applyAppearancePreferences();toast('Vos préférences d’apparence ont été enregistrées.');closeSettingsPanel()}catch(err){toast(err.message,true)}};el.querySelector('#resetAppearance').onclick=()=>{appearancePreferences={theme:'light',fontScale:'1',accent:'blue',fontFamily:'system',density:'comfortable',sidebar:'normal'};fillAppearanceForm();applyAppearancePreferences();};const f=el.querySelector('#settingsForm');bindImagePicker(f.querySelector('#companyLogoFile'),f.elements.logoUrl,f.querySelector('#companyLogoPreview'),f.querySelector('#companyLogoEmpty'),1200,900*1024);bindImageClear(el.querySelector('#clearCompanyLogo'),f.querySelector('#companyLogoFile'),f.elements.logoUrl,f.querySelector('#companyLogoPreview'),f.querySelector('#companyLogoEmpty'));bindImagePicker(f.querySelector('#companyPhotoFile'),f.elements.companyPhotoUrl,f.querySelector('#companyPhotoPreview'),f.querySelector('#companyPhotoEmpty'),1600,1200*1024);bindImageClear(el.querySelector('#clearCompanyPhoto'),f.querySelector('#companyPhotoFile'),f.elements.companyPhotoUrl,f.querySelector('#companyPhotoPreview'),f.querySelector('#companyPhotoEmpty'));const profileSettingsForm=el.querySelector('#profileForm');bindImagePicker(profileSettingsForm.querySelector('#profilePhotoFile'),profileSettingsForm.elements.avatarUrl,profileSettingsForm.querySelector('#profilePhotoPreview'),profileSettingsForm.querySelector('#profilePhotoEmpty'),512,350*1024);bindImageClear(el.querySelector('#clearProfilePhoto'),profileSettingsForm.querySelector('#profilePhotoFile'),profileSettingsForm.elements.avatarUrl,profileSettingsForm.querySelector('#profilePhotoPreview'),profileSettingsForm.querySelector('#profilePhotoEmpty'));f.onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(f).entries());const locale=Object.fromEntries(new FormData(el.querySelector('#localeForm')).entries());Object.assign(d,locale,Object.fromEntries(new FormData(el.querySelector('#moduleOperationsForm')).entries()));d.requireCustomerOnInvoice=el.querySelector('#moduleOperationsForm [name=requireCustomerOnInvoice]').checked;d.requireSupplierOnPurchase=el.querySelector('#moduleOperationsForm [name=requireSupplierOnPurchase]').checked;d.defaultMinStock=Number(d.defaultMinStock||5);d.showPlatformBranding=f.elements.showPlatformBranding.checked;try{await api('/api/settings',{method:'PUT',body:JSON.stringify(d)});toast('Paramètres de l’entreprise enregistrés.');closeSettingsPanel()}catch(err){toast(err.message,true)}};
 const localeForm=el.querySelector('#localeForm');localeForm.onsubmit=async e=>{e.preventDefault();const base=Object.fromEntries(new FormData(f).entries());base.showPlatformBranding=f.elements.showPlatformBranding.checked;const locale=Object.fromEntries(new FormData(localeForm).entries());const op=Object.fromEntries(new FormData(el.querySelector('#moduleOperationsForm')).entries());op.requireCustomerOnInvoice=el.querySelector('#moduleOperationsForm [name=requireCustomerOnInvoice]').checked;op.requireSupplierOnPurchase=el.querySelector('#moduleOperationsForm [name=requireSupplierOnPurchase]').checked;op.defaultMinStock=Number(op.defaultMinStock||5);try{await api('/api/settings',{method:'PUT',body:JSON.stringify({...base,...locale,...op})});applyInterfaceLanguage(locale.language);toast('Langue et région enregistrées.');closeSettingsPanel();}catch(err){toast(err.message,true)}};
 el.querySelector('#locationForm').onsubmit=async e=>{e.preventDefault();try{await api('/api/settings/locations',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(e.target).entries()))});e.target.reset();await loadModule('settings');closeSettingsPanel();toast('Établissement ajouté.')}catch(err){toast(err.message,true)}};
 el.querySelector('#moduleOperationsForm').onsubmit=async e=>{e.preventDefault();try{const base=Object.fromEntries(new FormData(f).entries());const locale=Object.fromEntries(new FormData(el.querySelector('#localeForm')).entries());const op=Object.fromEntries(new FormData(e.target).entries());op.requireCustomerOnInvoice=e.target.elements.requireCustomerOnInvoice.checked;op.requireSupplierOnPurchase=e.target.elements.requireSupplierOnPurchase.checked;op.defaultMinStock=Number(op.defaultMinStock);base.showPlatformBranding=f.elements.showPlatformBranding.checked;const saved=await api('/api/settings',{method:'PUT',body:JSON.stringify({...base,...locale,...op})});companyRuntimeSettings=saved;toast('Règles des modules enregistrées.');closeSettingsPanel()}catch(err){toast(err.message,true)}};
  el.querySelector('#paymentMethodsForm').onsubmit=async e=>{e.preventDefault();const methods=[...el.querySelectorAll('[data-method-code]')].map(x=>({code:x.dataset.methodCode,label:x.querySelector('[data-method-label]').value,enabled:x.querySelector('[data-method-enabled]').checked,instructions:x.querySelector('[data-method-instructions]').value}));try{await api('/api/settings/payment-methods',{method:'PUT',body:JSON.stringify({methods})});toast('Moyens de paiement enregistrés.');closeSettingsPanel()}catch(err){toast(err.message,true)}};
 el.querySelector('#notificationForm').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target).entries());for(const k of ['low_stock','sales','payments','security'])d[k]=e.target.elements[k].checked;try{await api('/api/settings/notifications',{method:'PUT',body:JSON.stringify(d)});toast('Préférences de notifications enregistrées.');closeSettingsPanel()}catch(err){toast(err.message,true)}};
 el.querySelector('#passwordForm').onsubmit=async e=>{e.preventDefault();try{const d=Object.fromEntries(new FormData(e.target).entries());await api('/api/security/password',{method:'POST',body:JSON.stringify(d)});e.target.reset();toast('Mot de passe modifié.');closeSettingsPanel()}catch(err){toast(err.message,true)}};
  el.querySelector('#profileForm').onsubmit=async e=>{e.preventDefault();try{const d=Object.fromEntries(new FormData(e.target).entries());const updated=await api('/api/profile',{method:'PATCH',body:JSON.stringify(d)});currentUser.name=updated.full_name;currentUser.email=updated.email;$('#userName').textContent=updated.full_name;$('#welcomeName').textContent=updated.full_name.split(' ')[0];renderUserAvatar(updated.avatar_url,updated.full_name);setImagePreview(profileSettingsForm.querySelector('#profilePhotoPreview'),profileSettingsForm.querySelector('#profilePhotoEmpty'),updated.avatar_url||'');toast('Profil personnel mis à jour.');closeSettingsPanel()}catch(err){toast(err.message,true)}};
  el.querySelector('#deleteProfileForm').onsubmit=async e=>{e.preventDefault();if(!confirm('Confirmez-vous la suppression définitive de votre compte personnel ? L’entreprise ne sera pas supprimée.'))return;try{await api('/api/profile',{method:'DELETE',body:JSON.stringify(Object.fromEntries(new FormData(e.target).entries()))});currentUser=null;showAuth();toast('Compte personnel supprimé.')}catch(err){toast(err.message,true)}};
  el.querySelector('#deleteCompanyForm').onsubmit=async e=>{e.preventDefault();if(!confirm('ATTENTION : cette opération supprimera définitivement l’espace entreprise et ses données. Continuer ?'))return;try{const d=Object.fromEntries(new FormData(e.target).entries());d.exportConfirmed=e.target.elements.exportConfirmed.checked;await api('/api/company',{method:'DELETE',body:JSON.stringify(d)});currentUser=null;showAuth();toast('Entreprise supprimée définitivement.')}catch(err){toast(err.message,true)}};
  const resetDataForm=el.querySelector('#resetCompanyDataForm');
  const resetDataCard=el.querySelector('#companyDataResetCard');
  if(resetDataCard&&!currentUser?.isCompanyOwner)resetDataCard.classList.add('hidden');
  if(resetDataForm)resetDataForm.onsubmit=async e=>{
    e.preventDefault();
    const d=Object.fromEntries(new FormData(e.target).entries());
    if(d.confirmation!=='REINITIALISER'){toast('Saisissez exactement REINITIALISER.',true);return;}
    if(!confirm("DERNIÈRE CONFIRMATION : toutes les données opérationnelles de votre entreprise seront supprimées. Les autres entreprises ne seront pas touchées. Continuer ?"))return;
    const button=resetDataForm.querySelector('button[type="submit"]');
    if(button){button.disabled=true;button.dataset.originalText=button.textContent;button.textContent='Réinitialisation en cours…'}
    try{
      const result=await api('/api/company/data',{method:'DELETE',body:JSON.stringify(d)});
      resetDataForm.reset();
      toast(result.message||'Données de votre entreprise réinitialisées.');
      await Promise.all([loadDashboard(),loadProducts()]);
    }catch(err){toast(err.message,true)}
    finally{if(button){button.disabled=false;button.textContent=button.dataset.originalText||'Réinitialiser toutes mes données';delete button.dataset.originalText}}
  };
 el.querySelector('#restoreDataFile').onchange=async e=>{const file=e.target.files?.[0];if(!file)return;if(!confirm('Importer cette archive en fusionnant les enregistrements manquants ? Les données existantes ne seront pas supprimées.')){e.target.value='';return}try{const data=JSON.parse(await file.text());const result=await api('/api/data/restore',{method:'POST',body:JSON.stringify(data)});toast(result.message||'Restauration terminée.');await loadModule('settings')}catch(err){toast(err.message,true)}finally{e.target.value=''}};el.querySelector('#exportDataBtn').onclick=async()=>{try{const r=await fetch('/api/data/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({})});if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.error||'Exportation impossible.')}const blob=await r.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='ismaglobal-sauvegarde.json';a.click();URL.revokeObjectURL(url);toast('Archive JSON téléchargée.');await loadModule('settings')}catch(err){toast(err.message,true)}};
 el.querySelector('#locationsRows').onclick=async e=>{const b=e.target.closest('[data-location-toggle]');if(!b)return;try{await api('/api/settings/locations/'+b.dataset.locationToggle,{method:'PATCH',body:JSON.stringify({active:b.dataset.active!=='true'})});await loadModule('settings')}catch(err){toast(err.message,true)}};
 el.querySelector('#sessionsRows').onclick=async e=>{const b=e.target.closest('[data-session-revoke]');if(!b)return;if(!confirm('Révoquer cette session ?'))return;try{await api('/api/security/sessions/'+encodeURIComponent(b.dataset.sessionRevoke),{method:'DELETE'});await loadModule('settings');toast('Session révoquée.')}catch(err){toast(err.message,true)}};
 el.querySelector('#notificationRows').onclick=async e=>{const b=e.target.closest('[data-notification-read]');if(!b)return;try{await api('/api/settings/notifications/'+b.dataset.notificationRead+'/read',{method:'POST'});await loadModule('settings')}catch(err){toast(err.message,true)}};
 }
 if(page==='reports'){el.querySelector('#refreshReport').onclick=()=>loadModule('reports');el.querySelector('#reportRange').onchange=()=>loadModule('reports');}
}
  async function addPurchaseLine(){const el=document.getElementById('purchasesPage');const list=await api('/api/products');if(!list.length){toast('Ajoutez d’abord des produits au catalogue.',true);return}const row=document.createElement('div');row.className='invoice-line purchase-line';row.innerHTML=`<label>Produit<select class="purchase-product">${list.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><label>Variante<select class="purchase-variant"><option value="">Produit standard</option></select></label><label>Unité d’achat<select class="purchase-unit"></select></label><label>Nombre à acheter<input class="purchase-qty" type="number" min="1" step="1" value="1"></label><label>Prix d’achat par unité (GNF)<input class="purchase-cost" type="number" min="0" step="1" value="0"></label><div class="purchase-packaging-catalog full-width"></div><div class="purchase-quantity-breakdown full-width"></div><button type="button" class="remove-line">×</button>`;const productSelect=row.querySelector('.purchase-product'),variantSelect=row.querySelector('.purchase-variant'),unitSelect=row.querySelector('.purchase-unit'),costInput=row.querySelector('.purchase-cost');let variants=[];const sync=async()=>{const p=list.find(x=>Number(x.id)===Number(productSelect.value)),purchaseUnits=productUnitOptions(p),defaultPurchaseUnit=p?.attributes?.unitConfig?.purchaseUnit?.code&&p.attributes.unitConfig.purchaseUnit.code!==(p.attributes.unitConfig.baseUnit?.code)?p.attributes.unitConfig.purchaseUnit.code:purchaseUnits.slice().sort((a,b)=>b.factor-a.factor)[0]?.code;fillProductUnitSelect(unitSelect,p,defaultPurchaseUnit);variants=[];variantSelect.innerHTML='<option value="">Produit standard</option>';variantSelect.disabled=true;try{variants=await api('/api/products/'+p.id+'/variants');variantSelect.innerHTML='<option value="">Produit standard</option>'+variants.map(v=>'<option value="'+v.id+'">'+esc(v.label)+' ('+esc(v.sku)+')</option>').join('');variantSelect.disabled=!variants.length;}catch(err){toast('Impossible de charger les variantes : '+err.message,true)}const unit=selectedUnit(unitSelect,p);costInput.value=String(Number(p?.purchase_price||0)*Number(unit.factor||1));syncPurchaseQuantityLabels(row,p);};const updateCost=()=>{const p=list.find(x=>Number(x.id)===Number(productSelect.value)),v=variants.find(x=>Number(x.id)===Number(variantSelect.value)),unit=selectedUnit(unitSelect,p);costInput.value=String(Number(v?.purchase_price??p?.purchase_price??0)*Number(unit.factor||1));syncPurchaseQuantityLabels(row,p);};productSelect.addEventListener('change',sync);unitSelect.addEventListener('change',updateCost);variantSelect.addEventListener('change',updateCost);row.querySelector('.purchase-qty').addEventListener('input',()=>syncPurchaseQuantityLabels(row,list.find(x=>Number(x.id)===Number(productSelect.value))));row.querySelector('.remove-line').onclick=()=>row.remove();el.querySelector('#purchaseLines').append(row);await sync()}
let purchaseReceiptRequestKey=null;
async function loadModule(page){const el=document.getElementById(page+'Page');if(!el)return;try{let rows=[];if(page==='businessProfile'){const profile=await api('/api/business-profile');const f=el.querySelector('#businessProfileForm');f.elements.businessType.value=profile.businessType||'general';const activeSectors=["general","food_retail","fashion","electronics","cosmetics","automotive","construction","furniture"];const legacySectorMap={pharmacy:"cosmetics",agriculture:"food_retail",wholesale:"general",supermarket:"food_retail",ecommerce:"general",services:"general"};const storedSector=profile.businessType||"general";f.elements.businessType.value=activeSectors.includes(storedSector)?storedSector:(legacySectorMap[storedSector]||"general");const sectorHint=el.querySelector("#businessProfileHint");if(sectorHint&&!activeSectors.includes(storedSector))sectorHint.textContent="Cet espace utilisait un ancien profil (« "+storedSector.replaceAll("_"," ")+" »). Un secteur commercial actuel est proposé ci-dessus. Le changement ne sera enregistré que si vous validez le formulaire ; vos opérations historiques restent conservées.";f.elements.businessSubtype.value=profile.businessSubtype||'';if(f.elements.businessActivities){const chosen=profile.businessConfig?.activities||[];Array.from(f.elements.businessActivities.options).forEach(option=>option.selected=chosen.includes(option.value));}const labels={products:'Catalogue produits',stock:'Gestion des stocks',sales:'Ventes rapides',invoices:'Facturation',customers:'Clients',suppliers:'Fournisseurs',purchases:'Achats et approvisionnements',expenses:'Dépenses',cash:'Caisse et trésorerie',reports:'Rapports',lots:'Gestion des lots',expiry_dates:'Dates de péremption',units:'Unités de mesure',sizes:'Tailles',colors:'Couleurs',variants:'Variantes',serial_numbers:'Numéros de série',warranties:'Garanties',repairs:'Réparations et entretien',traceability:'Traçabilité',vehicles:'Gestion des véhicules',bulk_pricing:'Tarifs de gros et par quantité',deliveries:'Livraisons',orders:'Commandes',harvests:'Récoltes',multiple_units:'Unités multiples',equipment_rental:'Location d’équipements',construction_projects:'Gestion de chantiers',barcode:'Codes-barres',pos:'Caisse de point de vente',online_payments:'Paiements en ligne',service_catalog:'Catalogue de prestations',appointments:'Rendez-vous',interventions:'Interventions'};el.querySelector('#businessFeatureList').innerHTML=(profile.businessConfig?.modules||[]).map(key=>'<span class="business-feature-chip">'+esc(labels[key]||key)+'</span>').join('')||'<p class="muted">Les fonctions générales de gestion sont disponibles.</p>';const sector=profile.sectors.find(x=>x.value===f.elements.businessType.value);if(activeSectors.includes(storedSector))el.querySelector("#businessProfileHint").textContent=sector?"Profil sélectionné : "+sector.label+". Les données de votre entreprise ne sont pas supprimées lors d’un changement.":"Les capacités proposées seront adaptées au secteur choisi.";return;}if(page==='profile'){const p=await api('/api/profile');el.querySelector('#profileModuleForm [name=fullName]').value=p.full_name||'';el.querySelector('#profileModuleForm [name=email]').value=p.email||'';el.querySelector('#profileModuleForm [name=phone]').value=p.phone||'';el.querySelector('#profileModuleForm [name=avatarUrl]').value=p.avatar_url||'';setImagePreview(el.querySelector('#profileModulePhotoPreview'),el.querySelector('#profileModulePhotoEmpty'),p.avatar_url||'');renderUserAvatar(p.avatar_url,p.full_name);return;}if(page==='trash'){const items=await api('/api/trash');el.querySelector('#trashRows').innerHTML=items.map(x=>`<tr><td>${esc(x.type)}</td><td>${esc(x.label)}</td><td>${new Date(x.deleted_at).toLocaleString('fr-FR')}</td><td>${esc(x.deleted_by_name||'—')}</td><td><button class="secondary small" data-trash-restore="${esc(x.type)}" data-trash-id="${esc(x.record_id)}">Restaurer</button> ${currentUser?.role==="Administrateur"?`<button class="danger small" data-trash-delete="${esc(x.type)}" data-trash-id="${esc(x.record_id)}">Suppression définitive</button>`:""}</td></tr>`).join('');el.querySelector('#emptyTrash').classList.toggle('hidden',items.length>0);el.querySelector('#refreshTrash').onclick=()=>loadModule('trash');const emptyBtn=el.querySelector('#emptyTrashBtn');if(emptyBtn){emptyBtn.hidden=currentUser?.role!=="Administrateur";emptyBtn.onclick=async()=>{if(!items.length){toast('La corbeille est déjà vide.');return}if(!confirm('Attention : cette action supprimera définitivement tous les éléments supprimables de cette corbeille. Les factures, achats et éléments liés à un historique seront conservés. Continuer ?'))return;const password=prompt('Saisissez votre mot de passe pour confirmer le vidage de la corbeille :');if(password===null)return;emptyBtn.disabled=true;try{const result=await api('/api/trash',{method:'DELETE',body:JSON.stringify({currentPassword:password})});toast(result.message||'Corbeille vidée.');await loadModule('trash')}catch(err){toast(err.message,true);emptyBtn.disabled=false}}};el.querySelector('#trashRows').onclick=async e=>{const b=e.target.closest('[data-trash-restore],[data-trash-delete]');if(!b)return;try{if(b.dataset.trashRestore){if(!confirm('Restaurer cet élément ?'))return;await api(`/api/trash/${encodeURIComponent(b.dataset.trashRestore)}/${encodeURIComponent(b.dataset.trashId)}/restore`,{method:'POST'});toast('Élément restauré.')}else{if(!confirm('Cette suppression est définitive et irréversible. Continuer ?'))return;const password=prompt('Saisissez votre mot de passe pour confirmer la suppression définitive :');if(password===null)return;await api(`/api/trash/${encodeURIComponent(b.dataset.trashDelete)}/${encodeURIComponent(b.dataset.trashId)}`,{method:'DELETE',body:JSON.stringify({currentPassword:password})});toast('Élément supprimé définitivement.')}await loadModule('trash')}catch(err){toast(err.message,true)}};return;}if(page==='customers'){rows=await api('/api/customers');el.querySelector('#moduleRows').innerHTML=rows.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.phone||'—')}</td><td>${esc(x.email||'—')}</td><td>${esc(x.address||'—')}</td><td><button class="secondary small" data-archive-type="Client" data-archive-id="${x.id}">Corbeille</button></td></tr>`).join('')}
 if(page==='suppliers'){rows=await api('/api/suppliers/balances');el.querySelector('#moduleRows').innerHTML=rows.map(x=>`<tr><td>${esc(x.name)}</td><td>${money(x.purchases_total)}</td><td>${money(x.payments_total)}</td><td>${Number(x.balance)>0?money(x.balance):Number(x.advance)>0?'Avance : '+money(x.advance):'Soldé'}</td><td>${esc(x.phone||'—')}</td><td><button class="secondary small" data-archive-type="Fournisseur" data-archive-id="${x.id}">Corbeille</button></td></tr>`).join('');el.querySelector('#supplierSelect').innerHTML=rows.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')||'<option value="">Aucun fournisseur</option>'}
 if(page==='purchases'){const [ps,ss]=await Promise.all([api('/api/purchases'),api('/api/suppliers')]);el.querySelector('#purchaseSupplier').innerHTML='<option value="">Non renseigné</option>'+ss.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');el.querySelector('#moduleRows').innerHTML=ps.map(x=>`<tr><td>${new Date(x.created_at).toLocaleDateString('fr-FR')}</td><td>${esc(x.reference||'—')}</td><td>${esc(x.supplier_name||'—')}</td><td>${money(x.total)}</td><td>${money(x.paid)}</td><td>${money(Number(x.total)-Number(x.paid))}</td><td>${Number(x.pending_quantity)>0?`<button class="primary small" data-receive-purchase="${x.id}">Réceptionner (${wholeNumber(x.pending_quantity)})</button>`:'<span class="muted">Tout reçu</span>'} <button class="secondary small" data-print-purchase="${x.id}">Imprimer le bon</button> <button class="secondary small" data-archive-type="Achat" data-archive-id="${x.id}">Corbeille</button></td></tr>`).join('');el.querySelector('#moduleRows').onclick=async e=>{const receive=e.target.closest('[data-receive-purchase]');if(receive){try{const purchase=await api('/api/purchases/'+receive.dataset.receivePurchase);const pending=purchase.items.filter(x=>Number(x.remaining_quantity)>0);if(!pending.length){toast('Cet achat est déjà entièrement réceptionné.');await loadModule('purchases');return;}const panel=el.querySelector('#purchaseReceiptForm');panel.elements.purchaseId.value=purchase.id;panel.elements.reference.value=purchase.reference||'';el.querySelector('#purchaseReceiptSummary').textContent='Achat '+(purchase.reference||('#'+purchase.id))+' · '+pending.reduce((n,x)=>n+Number(x.remaining_quantity),0)+' unité(s) restant à recevoir. Chaque ligne crée un lot distinct.';el.querySelector('#purchaseReceiptLines').innerHTML=pending.map(x=>`<div class="invoice-line purchase-receipt-line" data-purchase-item-id="${x.id}"><div><b>${esc(x.product_name)}</b><small>${x.variant_label?'Variante : '+esc(x.variant_label)+' · ':''}${unitCountLabel(x.unit_code||'unité')} commandé : ${wholeNumber(x.quantity)} ${esc(x.unit_code||'unité')} · Déjà reçu : ${wholeNumber(x.quantity_received)} · Reste : ${wholeNumber(x.remaining_quantity)} (×${wholeNumber(x.unit_factor||1)} unité(s) de référence)</small></div><label>${unitCountLabel(x.unit_code||'unité')} à réceptionner<input class="receipt-quantity" type="number" min="0" max="${x.remaining_quantity}" step="1" value="${x.remaining_quantity}" required></label><label>Date d’expiration (facultative)<input class="receipt-expiry" type="date"></label></div>`).join('');purchaseReceiptRequestKey=null;panel.classList.remove('hidden');panel.scrollIntoView({behavior:'smooth',block:'start'});}catch(err){toast(err.message,true)}return;}const b=e.target.closest('[data-print-purchase]');if(!b)return;const w=window.open('','_blank');if(!w){toast('Autorisez les fenêtres contextuelles pour imprimer.',true);return}w.document.write('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Préparation du bon</title><body style="font:14px Arial;padding:24px">Préparation du bon…</body></html>');try{const [p,settings]=await Promise.all([api('/api/purchases/'+b.dataset.printPurchase),api('/api/settings')]);const rows=p.items.map(x=>`<tr><td>${esc(x.product_name)}</td><td>${wholeNumber(x.quantity)} ${esc(x.unit_code||'unité')}</td><td>${money(x.unit_cost)}</td><td>${money(x.line_total)}</td></tr>`).join('');w.document.open();w.document.write(`<!doctype html><html lang="fr"><meta charset="utf-8"><title>Bon de réception ${esc(p.reference||p.id)}</title><style>@page{size:A4 portrait;margin:14mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#17283c;line-height:1.5;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}header{border-bottom:2px solid #173b66;padding-bottom:16px}header img{max-width:140px;max-height:65px;object-fit:contain}h1{color:#173b66}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{padding:10px;border-bottom:1px solid #dce3eb;text-align:left}.total{text-align:right;margin-top:24px;font-size:16px}.muted{color:#64748b}footer{text-align:center;margin-top:42px;color:#64748b;font-size:11px}</style><header>${settings.logo_url?`<img src="${esc(settings.logo_url)}" alt="Logo">`:''}<h1>${esc(settings.legal_name||settings.name||'Mon entreprise')}</h1><p>${esc(settings.address||'')} · ${esc(settings.phone||'')} · ${esc(settings.email||'')}</p></header><h2>Bon de réception / achat</h2><p>Référence : ${esc(p.reference||'Achat #'+p.id)}<br>Date : ${new Date(p.created_at).toLocaleString('fr-FR')}<br>Fournisseur : ${esc(p.supplier_name||'Non renseigné')}</p><table><thead><tr><th>Article</th><th>Quantité</th><th>Coût unitaire</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table><div class="total"><p>Total : <b>${money(p.total)}</b></p><p>Payé : ${money(p.paid)} · Reste : ${money(Number(p.total)-Number(p.paid))}</p></div><footer>${esc(settings.document_footer||'Merci pour votre confiance.')}${settings.show_platform_branding!==false?'<p>Propulsé par ISMAGLOBAL</p>':''}</footer><script>window.onload=()=>window.print()<\/script></html>`);w.document.close()}catch(err){toast(err.message,true)}}}
 if(page==='expenses'){rows=await api('/api/expenses');el.querySelector('#moduleRows').innerHTML=rows.map(x=>`<tr><td>${new Date(x.created_at).toLocaleString('fr-FR')}</td><td>${esc(x.label)}</td><td>${esc(x.category||'—')}</td><td>${money(x.amount)}</td><td>${esc(x.payment_method||'—')}</td><td>${esc(x.note||'—')}</td><td><button class="secondary small" data-archive-type="Dépense" data-archive-id="${x.id}">Corbeille</button></td></tr>`).join('')}
 if(page==='team'){const roleSelect=el.querySelector('#teamForm [name=role]');roleSelect?.querySelectorAll('option').forEach(option=>{if(['Administrateur','Gérant'].includes(option.value))option.hidden=!currentUser?.isCompanyOwner;});rows=await api('/api/team');try{const locs=await api('/api/settings/locations');el.querySelector('#teamLocation').innerHTML='<option value="">Aucun établissement affecté</option>'+locs.filter(x=>x.active).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}catch(_){}el.querySelector('#moduleRows').innerHTML=rows.map(x=>`<tr><td>${esc(x.full_name)}</td><td>${esc(x.email)}</td><td>${esc(x.role)}</td><td>${esc(x.location_name||'Non affecté')}</td><td>${x.active?'Actif':'Suspendu'}</td><td><button class="secondary small" data-toggle-user="${x.id}" data-active="${x.active}">${x.active?'Suspendre':'Réactiver'}</button></td></tr>`).join('');el.querySelector('#moduleRows').onclick=async e=>{const b=e.target.closest('[data-toggle-user]');if(!b)return;await api('/api/team/'+b.dataset.toggleUser,{method:'PATCH',body:JSON.stringify({active:b.dataset.active!=='true'})});await loadModule('team')}}
 if(page==='team'){const data=await api('/api/team/permissions');const role=el.querySelector('#permissionRole');const checks=el.querySelector('#permissionChecks');const permissionLabels={'dashboard.view':'Voir le tableau de bord','products.view':'Voir les produits','products.manage':'Gérer les produits','stock.view':'Voir les mouvements de stock','stock.manage':'Ajuster le stock','customers.view':'Voir les clients','customers.manage':'Gérer les clients','invoices.view':'Voir les factures','invoices.create':'Créer des factures','invoices.pay':'Enregistrer les paiements','invoices.price_override':'Modifier les prix de vente sur facture','suppliers.view':'Voir les fournisseurs','purchases.view':'Voir les achats','purchases.manage':'Gérer les achats et paiements fournisseurs','expenses.view':'Voir les dépenses','expenses.manage':'Enregistrer les dépenses','cash.view':'Voir la caisse','cash.manage':'Gérer la caisse','reports.view':'Consulter les rapports','audit.view':'Consulter le journal d’activité'};const draw=()=>{const r=role.value;const defaults=data.defaults[r]||[];const override=data.overrides.find(x=>x.role===r)?.permissions||{};checks.innerHTML=Object.entries(permissionLabels).map(([key,label])=>`<label class="check-label"><input type="checkbox" data-permission="${key}" ${Object.prototype.hasOwnProperty.call(override,key)?(override[key]?'checked':''):(defaults.includes('*')||defaults.includes(key)?'checked':'')}> ${label}</label>`).join('')};role.onchange=draw;draw();el.querySelector('#savePermissions').onclick=async()=>{const permissions={};checks.querySelectorAll('[data-permission]').forEach(c=>permissions[c.dataset.permission]=c.checked);try{await api('/api/team/permissions/'+encodeURIComponent(role.value),{method:'PUT',body:JSON.stringify({permissions})});toast('Permissions mises à jour.')}catch(e){toast(e.message,true)}}}
 if(page==='cash'){const [c,h]=await Promise.all([api('/api/cash/summary'),api('/api/cash/history')]);el.querySelector('#cashStatus').textContent=c&&!c.closed_at?'OUVERTE':'FERMÉE';el.querySelector('#cashSince').textContent=c?new Date(c.opened_at).toLocaleString('fr-FR'):'Aucune session';el.querySelector('#cashExpected').textContent=money(c?.expected_amount||0);el.querySelector('#cashOpenForm').classList.toggle('hidden',!!(c&&!c.closed_at));el.querySelector('#cashMovementForm').classList.toggle('hidden',!(c&&!c.closed_at));el.querySelector('#cashCloseForm').classList.toggle('hidden',!(c&&!c.closed_at));el.querySelector('#moduleRows').innerHTML=h.map(x=>`<tr><td>${new Date(x.opened_at).toLocaleString('fr-FR')}</td><td>${money(x.opening_amount)}</td><td>${money(x.expected_amount||0)}</td><td>${x.closing_amount==null?'—':money(x.closing_amount)}</td><td>${x.closed_at?'Clôturée':'Ouverte'}</td></tr>`).join('')}
 if(page==='reports'){const d=await api('/api/reports?range='+el.querySelector('#reportRange').value);el.querySelector('#rRevenue').textContent=money(d.sales.revenue);el.querySelector('#rCount').textContent=d.sales.count+' facture(s)';el.querySelector('#rCollected').textContent=money(d.sales.collected);el.querySelector('#rExpenses').textContent=money(d.expenses);el.querySelector('#rPurchases').textContent=money(d.purchases);el.querySelector('#rReceivables').textContent=money(d.allReceivables);el.querySelector('#rStock').textContent=money(d.stock.valuation);el.querySelector('#rStockCount').textContent=d.stock.count+' références';el.querySelector('#rMargin').textContent=money(d.grossMargin||0)}
 if(page==='settings'&&!['Administrateur','Gérant'].includes(currentUser?.role)){const pref=await api('/api/appearance');appearancePreferences={...appearancePreferences,...(pref.preferences||{})};applyAppearancePreferences();const form=el.querySelector('#appearanceForm');for(const [k,v] of Object.entries(appearancePreferences))if(form.elements[k])form.elements[k].value=String(v);el.querySelectorAll('[data-settings-tab]').forEach(b=>{b.hidden=!['appearance','profile'].includes(b.dataset.settingsTab)});el.querySelectorAll('[data-settings-panel]').forEach(p=>p.classList.toggle('hidden',!['appearance','profile'].includes(p.dataset.settingsPanel)));el.querySelector('[data-settings-tab="appearance"]')?.click();return;}if(page==='settings'){const d=await api('/api/settings/full');const profile=await api('/api/profile');const pf=el.querySelector('#profileForm');pf.elements.fullName.value=profile.full_name||'';pf.elements.email.value=profile.email||'';pf.elements.phone.value=profile.phone||'';pf.elements.avatarUrl.value=profile.avatar_url||'';setImagePreview(el.querySelector('#profilePhotoPreview'),el.querySelector('#profilePhotoEmpty'),profile.avatar_url||'');renderUserAvatar(profile.avatar_url,profile.full_name);const c=d.company||{};for(const [k,v] of Object.entries({legalName:c.legal_name,phone:c.phone,email:c.email,address:c.address,currency:c.currency,invoicePrefix:c.invoice_prefix,logoUrl:c.logo_url,companyPhotoUrl:c.company_photo_url,documentFooter:c.document_footer})){if(el.querySelector(`[name="${k}"]`))el.querySelector(`[name="${k}"]`).value=v??''}setImagePreview(el.querySelector('#companyLogoPreview'),el.querySelector('#companyLogoEmpty'),c.logo_url||'');setImagePreview(el.querySelector('#companyPhotoPreview'),el.querySelector('#companyPhotoEmpty'),c.company_photo_url||'');el.querySelector('[name="showPlatformBranding"]').checked=!!c.show_platform_branding;el.querySelector('#localeForm [name=language]').value=c.language||'fr';el.querySelector('#localeForm [name=timezone]').value=c.timezone||'Africa/Conakry';applyInterfaceLanguage(c.language||'fr');
 const locs=await api('/api/settings/locations');el.querySelector('#locationsRows').innerHTML=locs.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.location_type)}</td><td>${esc(x.address||'—')}</td><td>${esc(x.phone||'—')}</td><td>${x.active?'Actif':'Inactif'}</td><td><button class="secondary small" data-location-toggle="${x.id}" data-active="${x.active}">${x.active?'Désactiver':'Activer'}</button></td></tr>`).join('')||'<tr><td colspan="6">Aucun établissement enregistré.</td></tr>';
 const defaults=[['cash','Espèces'],['bank','Banque / Virement'],['orange_money','Orange Money'],['mtn_money','MTN Mobile Money'],['card','Carte bancaire'],['other','Autre']];el.querySelector('#paymentMethodRows').innerHTML=defaults.map(([code,label])=>{const x=d.methods.find(m=>m.method_code===code);return `<div class="payment-method-row" data-method-code="${code}"><label><input type="checkbox" data-method-enabled ${x?(x.enabled?'checked':''):(code==='cash'?'checked':'')}> ${label}</label><input data-method-label value="${esc(x?.label||label)}" aria-label="Libellé"><input data-method-instructions value="${esc(x?.instructions||'')}" placeholder="Instructions ou référence facultative"></div>`}).join('');
 el.querySelector('#moduleOperationsForm [name=requireCustomerOnInvoice]').checked=!!c.require_customer_on_invoice;el.querySelector('#moduleOperationsForm [name=requireSupplierOnPurchase]').checked=!!c.require_supplier_on_purchase;el.querySelector('#moduleOperationsForm [name=defaultInvoicePaymentMethod]').value=c.default_invoice_payment_method||'Espèces';el.querySelector('#moduleOperationsForm [name=defaultMinStock]').value=Number(c.default_min_stock??5);const prefs=d.notifications||{low_stock:true,sales:true,payments:true,security:true,recipients:''};for(const k of ['low_stock','sales','payments','security'])el.querySelector(`[name="${k}"]`).checked=!!prefs[k];el.querySelector('[name="recipients"]').value=prefs.recipients||'';
 await api('/api/settings/notifications/refresh',{method:'POST',body:JSON.stringify({})});const ns=await api('/api/settings/notifications');el.querySelector('#notificationRows').innerHTML=ns.notifications.map(n=>`<article class="notification-item"><div><b>${esc(n.title)}</b><p>${esc(n.message)}</p><small>${new Date(n.created_at).toLocaleString('fr-FR')}</small></div>${n.read_at?'':'<button class="secondary small" data-notification-read="'+n.id+'">Marquer comme lue</button>'}</article>`).join('')||'<p class="muted">Aucune notification enregistrée.</p>';
 const sessions=await api('/api/security/sessions');el.querySelector('#sessionsRows').innerHTML=sessions.map(x=>`<tr><td>${x.current?'Session actuelle':esc(x.id.slice(0,12)+'…')}</td><td>${new Date(x.expires_at).toLocaleString('fr-FR')}</td><td>${x.current?'Actuelle':'Autre appareil'}</td><td>${x.current?'—':`<button class="secondary small" data-session-revoke="${esc(x.id)}">Révoquer</button>`}</td></tr>`).join('')||'<tr><td colspan="4">Aucune session active.</td></tr>';
 const activity=await api('/api/security/activity');el.querySelector('#securityActivityRows').innerHTML=activity.map(x=>`<tr><td>${new Date(x.created_at).toLocaleString('fr-FR')}</td><td>${esc(x.action)}</td><td>${esc(JSON.stringify(x.details||{}))}</td></tr>`).join('')||'<tr><td colspan="3">Aucune activité.</td></tr>';const backups=await api('/api/data/backups');el.querySelector('#backupsRows').innerHTML=backups.map(x=>`<tr><td>${new Date(x.created_at).toLocaleString('fr-FR')}</td><td>${esc(x.file_name)}</td><td>${x.record_count}</td><td>${esc(x.backup_type)}</td></tr>`).join('')||'<tr><td colspan="4">Aucune sauvegarde exportée.</td></tr>';
 el.querySelector('#settingsPlan').textContent=(d.subscription.plan||'—').toUpperCase();el.querySelector('#settingsSubStatus').textContent=d.subscription.subscription_status;el.querySelector('#settingsSubEnd').textContent=d.subscription.current_period_end?new Date(d.subscription.current_period_end).toLocaleDateString('fr-FR'):(d.subscription.trial_ends_at?new Date(d.subscription.trial_ends_at).toLocaleDateString('fr-FR'):'—');el.querySelector('#settingsSubPrice').textContent=money(d.subscription.subscription_price_gnf||0);
 }
 }catch(e){toast(e.message,true)}}
// Traduction de l’interface principale selon la langue enregistrée pour l’entreprise.
const UI_TRANSLATIONS={
 en:{'Tableau de bord':'Dashboard','Produits & stocks':'Products & stock','Inventaire & mouvements':'Inventory & movements','Facturation':'Invoicing','Ventes rapides':'Quick sales','Facturier':'Invoicing','Corbeille':'Recycle bin','Clients':'Customers','Fournisseurs':'Suppliers','Achats & livraisons':'Purchases & deliveries','Dépenses':'Expenses','Gestion de caisse':'Cash management','Équipe & accès':'Team & access','Rapports':'Reports','Paramètres':'Settings','Mon abonnement':'My subscription','Administration centrale':'Central administration','Déconnexion':'Log out','Entreprise et documents':'Company & documents','Langue et région':'Language & region','Utilisateurs et permissions':'Users & permissions','Magasins et établissements':'Stores & locations','Paiements':'Payments','Notifications':'Notifications','Sécurité et confidentialité':'Security & privacy','Sauvegardes et données':'Backups & data','Abonnement et facturation':'Subscription & billing','RUBRIQUES DES PARAMÈTRES':'SETTINGS SECTIONS','Identité et documents':'Identity & documents','Langue et paramètres régionaux':'Language & regional settings','Gestion des comptes et des droits':'Account and access management','Ajouter un établissement':'Add a location','Moyens de paiement acceptés':'Accepted payment methods','Préférences d’alertes':'Alert preferences','Changer mon mot de passe':'Change my password','Sessions actives':'Active sessions','Historique des activités':'Activity history','Exportation des données':'Data export','Historique des sauvegardes':'Backup history','Entreprise et documents':'Company & documents','Langue d’affichage et fuseau':'Display language & time zone','Identité, coordonnées, logo':'Identity, contact details, logo','Rôles et droits d’accès':'Roles and access rights','Boutiques, agences, dépôts':'Stores, agencies, warehouses','Moyens et instructions':'Methods and instructions','Alertes et destinataires':'Alerts and recipients','Mot de passe, sessions, activité':'Password, sessions, activity','Export, restauration, historique':'Export, restore, history','Formule et échéances':'Plan and renewal dates','Paramètres':'Settings'},
 es:{'Tableau de bord':'Panel','Produits & stocks':'Productos e inventario','Inventaire & mouvements':'Inventario y movimientos','Facturation':'Facturación','Corbeille':'Papelera','Clients':'Clientes','Fournisseurs':'Proveedores','Achats & livraisons':'Compras y entregas','Dépenses':'Gastos','Gestion de caisse':'Caja','Équipe & accès':'Equipo y accesos','Rapports':'Informes','Paramètres':'Configuración','Mon abonnement':'Mi suscripción','Administration centrale':'Administración central','Déconnexion':'Cerrar sesión','Entreprise et documents':'Empresa y documentos','Langue et région':'Idioma y región','Utilisateurs et permissions':'Usuarios y permisos','Magasins et établissements':'Tiendas y establecimientos','Paiements':'Pagos','Notifications':'Notificaciones','Sécurité et confidentialité':'Seguridad y privacidad','Sauvegardes et données':'Copias de seguridad y datos','Abonnement et facturation':'Suscripción y facturación','RUBRIQUES DES PARAMÈTRES':'SECCIONES DE CONFIGURACIÓN','Identité et documents':'Identidad y documentos','Langue et paramètres régionaux':'Idioma y configuración regional','Gestion des comptes et des droits':'Gestión de cuentas y permisos','Ajouter un établissement':'Añadir establecimiento','Moyens de paiement acceptés':'Métodos de pago aceptados','Préférences d’alertes':'Preferencias de alertas','Changer mon mot de passe':'Cambiar mi contraseña','Sessions actives':'Sesiones activas','Historique des activités':'Historial de actividad','Exportation des données':'Exportación de datos','Historique des sauvegardes':'Historial de copias de seguridad'},
 pt:{'Tableau de bord':'Painel','Produits & stocks':'Produtos e estoque','Inventaire & mouvements':'Inventário e movimentos','Facturation':'Faturamento','Corbeille':'Lixeira','Clients':'Clientes','Fournisseurs':'Fornecedores','Achats & livraisons':'Compras e entregas','Dépenses':'Despesas','Gestion de caisse':'Caixa','Équipe & accès':'Equipe e acessos','Rapports':'Relatórios','Paramètres':'Configurações','Mon abonnement':'Minha assinatura','Administration centrale':'Administração central','Déconnexion':'Sair','Entreprise et documents':'Empresa e documentos','Langue et région':'Idioma e região','Utilisateurs et permissions':'Usuários e permissões','Magasins et établissements':'Lojas e unidades','Paiements':'Pagamentos','Notifications':'Notificações','Sécurité et confidentialité':'Segurança e privacidade','Sauvegardes et données':'Backups e dados','Abonnement et facturation':'Assinatura e cobrança','RUBRIQUES DES PARAMÈTRES':'SEÇÕES DE CONFIGURAÇÃO','Identité et documents':'Identidade e documentos','Langue et paramètres régionaux':'Idioma e configurações regionais','Gestion des comptes et des droits':'Gestão de contas e permissões','Ajouter un établissement':'Adicionar unidade','Moyens de paiement acceptés':'Meios de pagamento aceitos','Préférences d’alertes':'Preferências de alertas','Changer mon mot de passe':'Alterar minha senha','Sessions actives':'Sessões ativas','Historique des activités':'Histórico de atividades','Exportation des données':'Exportação de dados','Historique des sauvegardes':'Histórico de backups'},
 ar:{'Tableau de bord':'لوحة التحكم','Produits & stocks':'المنتجات والمخزون','Inventaire & mouvements':'الجرد والحركات','Facturation':'الفواتير','Corbeille':'سلة المحذوفات','Clients':'العملاء','Fournisseurs':'الموردون','Achats & livraisons':'المشتريات والتسليمات','Dépenses':'المصروفات','Gestion de caisse':'إدارة الصندوق','Équipe & accès':'الفريق والصلاحيات','Rapports':'التقارير','Paramètres':'الإعدادات','Mon abonnement':'اشتراكي','Administration centrale':'الإدارة المركزية','Déconnexion':'تسجيل الخروج','Entreprise et documents':'الشركة والمستندات','Langue et région':'اللغة والمنطقة','Utilisateurs et permissions':'المستخدمون والصلاحيات','Magasins et établissements':'المتاجر والفروع','Paiements':'المدفوعات','Notifications':'الإشعارات','Sécurité et confidentialité':'الأمان والخصوصية','Sauvegardes et données':'النسخ الاحتياطي والبيانات','Abonnement et facturation':'الاشتراك والفوترة','RUBRIQUES DES PARAMÈTRES':'أقسام الإعدادات','Identité et documents':'الهوية والمستندات','Langue et paramètres régionaux':'اللغة والإعدادات الإقليمية','Gestion des comptes et des droits':'إدارة الحسابات والصلاحيات','Ajouter un établissement':'إضافة فرع','Moyens de paiement acceptés':'وسائل الدفع المقبولة','Préférences d’alertes':'تفضيلات التنبيهات','Changer mon mot de passe':'تغيير كلمة المرور','Sessions actives':'الجلسات النشطة','Historique des activités':'سجل النشاط','Exportation des données':'تصدير البيانات','Historique des sauvegardes':'سجل النسخ الاحتياطية'}
};
let activeInterfaceLanguage='fr';
function applyInterfaceLanguage(language='fr'){
 const lang=['fr','en','es','pt','ar'].includes(language)?language:'fr';activeInterfaceLanguage=lang;const dict=UI_TRANSLATIONS[lang]||{};document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';
 document.querySelectorAll('.nav-item').forEach(b=>{if(!b.dataset.labelFr){const t=[...b.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim());if(t)b.dataset.labelFr=t.textContent.trim()}const t=[...b.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim());if(t)t.textContent=' '+(dict[b.dataset.labelFr]||b.dataset.labelFr||t.textContent.trim())});
 document.querySelectorAll('[data-settings-tab] b,[data-settings-tab] small').forEach(b=>{if(!b.dataset.labelFr)b.dataset.labelFr=b.textContent.trim();b.textContent=dict[b.dataset.labelFr]||b.dataset.labelFr});document.querySelectorAll('.settings-panel h3').forEach(b=>{if(!b.dataset.labelFr)b.dataset.labelFr=b.textContent.trim();b.textContent=dict[b.dataset.labelFr]||b.dataset.labelFr});
 const menuTitle=document.querySelector('.settings-menu-title');if(menuTitle){if(!menuTitle.dataset.labelFr)menuTitle.dataset.labelFr=menuTitle.textContent;menuTitle.textContent=dict[menuTitle.dataset.labelFr]||menuTitle.dataset.labelFr}
 const logout=$('#logoutBtn');if(logout){const label=logout.querySelector('b');if(label)label.textContent=dict['Déconnexion']||'Déconnexion';}
 const page=$('.page:not(.hidden)');if(page){const map={dashboard:'Tableau de bord',products:'Produits & stocks',inventory:'Inventaire & mouvements',invoices:'Facturation',trash:'Corbeille',customers:'Clients',suppliers:'Fournisseurs',purchases:'Achats & livraisons',expenses:'Dépenses',cash:'Gestion de caisse',team:'Équipe & accès',reports:'Rapports',settings:'Paramètres',subscription:'Mon abonnement',platform:'Administration centrale'};const key=page.id.replace(/Page$/,'');const title=map[key];if(title)$('#pageTitle').textContent=dict[title]||title;}
}
const oldNavigate=navigate;
navigate=function(page){document.getElementById('appView')?.classList.toggle('settings-mode',page==='settings');if(moduleMarkup[page]){ensureModulePage(page);document.querySelectorAll('.page').forEach(p=>p.classList.add('hidden'));document.getElementById(page+'Page')?.classList.remove('hidden');document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===page));document.getElementById('pageTitle').textContent=moduleTitles[page];document.getElementById('sidebar')?.classList.remove('open');closeSettingsSidebar();applyInterfaceLanguage(activeInterfaceLanguage);return loadModule(page)}return oldNavigate(page)};

// Inventaire : ajustements traçables et historique des mouvements.
moduleTitles.inventory='Inventaire & mouvements';
moduleMarkup.inventory=`<div class="section-heading"><div><p class="eyebrow blue">CONTRÔLE DU STOCK</p><h1>Inventaire & mouvements</h1><p class="muted">Corrigez les écarts d’inventaire avec un motif et consultez l’historique.</p></div></div><form class="form-card" id="adjustmentForm"><div class="form-grid"><label>Produit<select name="productId" id="adjustProduct" required></select></label><label>Variante (facultatif)<select name="variantId" id="adjustVariant"><option value="">Stock général du produit</option></select></label><label>Écart de quantité<input name="quantity" type="number" step="1" required placeholder="Ex. 5 ou -2"></label><label>Motif<input name="reason" required placeholder="Inventaire physique, casse…"></label><label>Date d’expiration (si applicable)<input name="expiryDate" type="date"></label></div><div class="form-actions"><button class="primary">Valider l’ajustement</button></div></form><div class="table-card"><div class="table-toolbar"><h3>Historique des mouvements</h3></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Produit</th><th>Type</th><th>Quantité</th><th>Motif</th></tr></thead><tbody id="moduleRows"></tbody></table></div></div>`;
const oldEnsureModulePage=ensureModulePage;
ensureModulePage=function(page){const r=oldEnsureModulePage(page);if(page==='inventory'&&!r.dataset.wired){r.dataset.wired='1';let stockAdjustmentRequestKey=null;r.querySelector('#adjustProduct').addEventListener('change',e=>{const p=products.find(x=>Number(x.id)===Number(e.target.value)),v=r.querySelector('#adjustVariant');if(v)v.innerHTML='<option value="">Stock général du produit</option>'+(p?.variants||[]).map(x=>'<option value="'+x.id+'">'+esc(x.label)+' · '+esc(x.sku)+' (stock '+wholeNumber(x.stock)+')</option>').join('');});r.querySelector('#adjustmentForm').addEventListener('submit',async e=>{e.preventDefault();const payload=Object.fromEntries(new FormData(e.target).entries());stockAdjustmentRequestKey=stockAdjustmentRequestKey||crypto.randomUUID();payload.requestKey=stockAdjustmentRequestKey;try{await api('/api/stock/adjustments',{method:'POST',body:JSON.stringify(payload)});stockAdjustmentRequestKey=null;e.target.reset();toast('Inventaire ajusté.');await loadModule('inventory');await loadProducts();loadDashboard()}catch(err){toast(err.message,true)}})}return r};
const oldLoadModule=loadModule;
loadModule=async function(page){if(page==='inventory'){const el=document.getElementById('inventoryPage');try{const [productRows,movements]=await Promise.all([api('/api/products'),api('/api/stock/movements')]);products=productRows;el.querySelector('#adjustProduct').innerHTML=productRows.map(p=>`<option value="${p.id}">${esc(p.name)} — stock actuel : ${wholeNumber(p.stock)}</option>`).join('');const firstProduct=productRows[0];el.querySelector('#adjustVariant').innerHTML='<option value="">Stock général du produit</option>'+(firstProduct?.variants||[]).map(v=>'<option value="'+v.id+'">'+esc(v.label)+' · '+esc(v.sku)+' (stock '+wholeNumber(v.stock)+')</option>').join('');const movementLabels={receipt:'Réception',sale:'Vente',adjustment:'Ajustement',initial_stock:'Stock initial',opening_balance:'Stock initial',return:'Retour / annulation',loss:'Perte'};el.querySelector('#moduleRows').innerHTML=movements.map(m=>`<tr><td>${new Date(m.created_at).toLocaleString('fr-FR')}</td><td>${esc(m.product_name)}</td><td>${esc(movementLabels[m.movement_type]||m.movement_type)}</td><td>${wholeNumber(m.quantity)}</td><td>${esc(m.note||'—')}</td></tr>`).join('')}catch(e){toast(e.message,true)}return}return oldLoadModule(page)};

// Création d’entreprise depuis le compte administrateur central.
const subscriptionOptions={pro:{monthly:50000,semiannual:280000,yearly:500000}};
const cycleLabels={monthly:'1 mois',semiannual:'6 mois',yearly:'12 mois'};
function updateBillingCycleOptions(){
 const plan='pro';
 const cycle=document.getElementById('billingCycleChoice');
 if(!cycle)return;
 const available=subscriptionOptions[plan]||{};
 const previous=cycle.value;
 cycle.innerHTML=Object.entries(available).map(([code,price])=>`<option value="${code}">${cycleLabels[code]} — ${money(price)}</option>`).join('');
 cycle.value=Object.prototype.hasOwnProperty.call(available,previous)?previous:(Object.keys(available)[0]||'monthly');
 const price=available[cycle.value];
 const preview=document.getElementById('selectedPlanPrice');
 if(preview)preview.textContent=price?money(price)+' pour '+cycleLabels[cycle.value]:'Durée indisponible';
}
document.getElementById('paymentPlanChoice')?.addEventListener('change',updateBillingCycleOptions);
document.getElementById('billingCycleChoice')?.addEventListener('change',updateBillingCycleOptions);
updateBillingCycleOptions();
document.querySelectorAll('[data-select-plan]').forEach(button=>button.addEventListener('click',()=>{
 const choice=document.getElementById('paymentPlanChoice');
 choice.value=button.dataset.selectPlan;
 updateBillingCycleOptions();
 const cycle=document.getElementById('billingCycleChoice');
 if(button.dataset.selectCycle)cycle.value=button.dataset.selectCycle;
 updateBillingCycleOptions();
 document.getElementById('subscriptionPaymentForm').scrollIntoView({behavior:'smooth',block:'center'});
}));
let detectedPaymentReference='';
const proofInput=document.getElementById('paymentProof');
proofInput?.addEventListener('change',async()=>{
 const file=proofInput.files?.[0],box=document.getElementById('proofPreviewBox'),preview=document.getElementById('proofPreview'),status=document.getElementById('proofOcrStatus');
 detectedPaymentReference='';
 if(!file){box?.classList.add('hidden');return;}
 if(file.size>6*1024*1024){toast('Le fichier ne doit pas dépasser 6 Mo.',true);proofInput.value='';box?.classList.add('hidden');return;}
 box?.classList.remove('hidden');
 if(file.type.startsWith('image/')){if(preview){preview.src=URL.createObjectURL(file);preview.classList.remove('hidden');}}
 else if(file.type==='application/pdf'){preview?.classList.add('hidden');}
 else{toast('Format non pris en charge. Utilisez une image ou un PDF.',true);proofInput.value='';box?.classList.add('hidden');return;}
 if(!window.Tesseract){status.textContent='Lecture automatique indisponible. Saisissez la référence manuellement.';return;}
 status.textContent=file.type==='application/pdf'?'Préparation du PDF pour la lecture automatique…':'Lecture automatique du reçu en cours…';
 try{
  let raw='';
  if(file.type==='application/pdf'){
   if(!window.pdfjsLib)throw new Error('Le lecteur PDF est indisponible.');
   window.pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
   const pdf=await window.pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise;
   const pages=Math.min(pdf.numPages,3);
   for(let pageNo=1;pageNo<=pages;pageNo++){
    status.textContent='Lecture du PDF : page '+pageNo+' sur '+pages+'…';
    const page=await pdf.getPage(pageNo),viewport=page.getViewport({scale:2});
    const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    const result=await window.Tesseract.recognize(canvas,'eng');
    raw+=' '+String(result.data?.text||'');
    canvas.width=0;canvas.height=0;
   }
  }else{
   const result=await window.Tesseract.recognize(file,'eng');
   raw=String(result.data?.text||'');
  }
  raw=raw.normalize('NFKC').replace(/\s+/g,' ').trim();
  const labelled=raw.match(/(?:transaction\s*(?:id|no|number|ref(?:erence)?)|reference|référence|réf\\.?|id\s*transaction|transaction)\s*[:#=-]?\s*([A-Z0-9][A-Z0-9-]{5,39})/i);
  const candidates=raw.match(/\\b[A-Z0-9][A-Z0-9-]{7,29}\\b/gi)||[];
  detectedPaymentReference=(labelled?.[1]||candidates.find(x=>/\d/.test(x)&&/[A-Z]/i.test(x))||'').replace(/[^A-Z0-9-]/gi,'').trim();
  if(detectedPaymentReference){const field=document.querySelector('[name="transactionReference"]');if(field&&!field.value)field.value=detectedPaymentReference;status.textContent='Référence détectée : '+detectedPaymentReference+'. Vérifiez-la avec le justificatif avant l’envoi.';}
  else status.textContent='Aucune référence reconnue. Vérifiez le reçu et saisissez-la manuellement si nécessaire.';
 }catch(err){console.warn('OCR justificatif :',err);status.textContent='Lecture automatique impossible. Vous pouvez saisir la référence manuellement.';}
});
document.getElementById('subscriptionPaymentForm')?.addEventListener('submit',async e=>{e.preventDefault();const data=formData(e.target),file=proofInput?.files?.[0];if(!file){toast('Joignez la preuve du dépôt.',true);return;}if(file.size>6*1024*1024){toast('Le fichier ne doit pas dépasser 6 Mo.',true);return;}try{data.proofData=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Lecture du fichier impossible.'));reader.readAsDataURL(file)});data.detectedReference=detectedPaymentReference;const result=await api('/api/subscription/payment-requests',{method:'POST',body:JSON.stringify(data)});toast(result.message||'Demande envoyée.');e.target.reset();detectedPaymentReference='';document.getElementById('proofPreviewBox')?.classList.add('hidden');await loadSubscription()}catch(err){toast(err.message,true)}});

const platformCreate=document.getElementById('platformCreateForm');
if(platformCreate)platformCreate.addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/platform/companies',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(platformCreate).entries()))});platformCreate.reset();toast('Espace entreprise créé.');await loadPlatform()}catch(err){toast(err.message,true)}});

// Vente rapide sans facture A4 : saisie simple d'un seul produit par vente.
let quickSaleRequestKey=null;
let quickSaleRequestFingerprint=null;
function selectedQuickProduct(){return products.find(p=>Number(p.id)===Number($('#quickProduct')?.value))}
function selectedQuickVariant(){const p=selectedQuickProduct();return p?.variants?.find(v=>Number(v.id)===Number($('#quickVariant')?.value))||null;}
function productUnitOptions(p){
 const c=p?.attributes?.unitConfig;
 if(!c)return [{code:'unit',label:'Unité',factor:1}];
 const list=[c.baseUnit,c.purchaseUnit,c.saleUnit,...(c.additionalUnits||[])].filter(Boolean);
 return list.filter((u,i)=>list.findIndex(x=>x.code===u.code)===i).map(u=>({code:String(u.code),label:String(u.label||u.code),factor:Number(u.factor)||1,salePrice:u.salePrice==null?null:Number(u.salePrice)}));
}
function unitCountAbbreviation(label){const value=String(label||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');const known={carton:'C',casier:'Cas',sachet:'Sts',piece:'Pce',pieces:'Pce',pce:'Pce',unité:'Pce',unite:'Pce',boîte:'Bte',boite:'Bte',paquet:'Pqt',bouteille:'Btl',bidon:'Bid',sac:'Sac',pack:'Pack',palette:'Pal',lot:'Lot'};return known[value]||String(label||'Unité').trim().slice(0,8);}
function unitCountLabel(label){return 'Nombre '+unitCountAbbreviation(label);}
function refreshPackagingCountLabels(form){
 if(!form)return;
 for(const check of form.querySelectorAll('input[name="packagingEnabled"]')){
  const row=check.closest('.packaging-choice'),wrap=row?.querySelector('.packaging-quantity'),parent=wrap?.querySelector('.packaging-parent'),qty=wrap?.querySelector('input[type="number"]');
  if(!parent||!qty)continue;
  const unitLabel=check.value==='custom'?String(form.elements.packagingCustomLabel?.value||'Autre emballage').trim():(row.querySelector('.packaging-check span')?.textContent||check.value);
  const parentLabel=parent.selectedOptions?.[0]?.textContent||String(form.elements.baseUnitLabel?.value||'Unité');
  const labels=wrap.querySelectorAll('label');
  if(labels[0])labels[0].childNodes[0].textContent='Dans 1 '+unitLabel+', combien de '+parentLabel+' ? ';
  if(labels[1])labels[1].childNodes[0].textContent=unitCountLabel(parentLabel)+' par 1 '+unitCountAbbreviation(unitLabel)+' ';
  qty.setAttribute('aria-label',unitCountLabel(parentLabel)+' par 1 '+unitCountAbbreviation(unitLabel));
 }
 renderPackagingCatalogPreview(form);
}
function renderPackagingCatalogPreview(form,target){
 const host=target||form?.querySelector('#productPackagingCatalogPreview');if(!host||!form)return;
 try{
  const config=readProductUnitConfig(form),base=config.baseUnit.label;
  const units=config.additionalUnits||[];
  if(!units.length){host.innerHTML='<p class="muted">Aucun emballage supplémentaire configuré. Le stock sera suivi en '+esc(base)+'.</p>';return;}
  const lines=units.map(u=>{const parent=u.parentLabel||base,quantity=u.quantityInParent||u.factor;return '<div class="packaging-catalog-row"><b>'+unitCountLabel(parent)+' par 1 '+unitCountAbbreviation(u.label)+'</b><span>'+wholeNumber(quantity)+' '+esc(parent)+'</span><small>1 '+esc(u.label)+' = '+wholeNumber(u.factor)+' '+esc(base)+'</small></div>';});
  host.innerHTML='<h4>Catalogue de conditionnement enregistré</h4><div class="packaging-catalog-list">'+lines.join('')+'</div><p class="packaging-catalog-example">Les mêmes conversions seront reprises automatiquement dans les achats, les réceptions et les ventes.</p>';
 }catch(error){host.innerHTML='<p class="receipt-preview-error">'+esc(error.message)+'</p>';}
}
function packagingQuantityBreakdown(product,unit,quantity){
 const amount=Number(quantity),units=productUnitOptions(product),base=product?.attributes?.unitConfig?.baseUnit?.label||"unité";
 if(!Number.isSafeInteger(amount)||amount<1||!unit)return [];
 const result=[{label:unit.label||base,count:amount}],seen=new Set([String(unit.label||"").toLowerCase()]);
 let current=unit;
 while(current&&current.parentLabel&&String(current.parentLabel).toLowerCase()!==String(base).toLowerCase()){
  const parent=units.find(item=>String(item.label||"").toLowerCase()===String(current.parentLabel).toLowerCase());
  const factor=Number(current.quantityInParent||current.factor);
  if(!parent||!Number.isSafeInteger(factor)||factor<1||seen.has(String(parent.label).toLowerCase()))break;
  const count=result[result.length-1].count*factor;
  if(!Number.isSafeInteger(count)||count>2147483647)throw new Error("La quantité calculée dépasse la limite autorisée.");
  result.push({label:parent.label,count});seen.add(String(parent.label).toLowerCase());current=parent;
 }
 if(current&&String(current.parentLabel||"").toLowerCase()===String(base).toLowerCase()){
  const factor=Number(current.quantityInParent||current.factor),count=result[result.length-1].count*factor;
  if(Number.isSafeInteger(factor)&&factor>0&&Number.isSafeInteger(count)&&count<=2147483647)result.push({label:base,count});
  else if(Number.isSafeInteger(factor)&&factor>0)throw new Error("La quantité calculée dépasse la limite autorisée.");
 }
 return result;
}
function renderPackagingQuantityBreakdown(host,product,unit,quantity){
 if(!host)return;
 try{const rows=packagingQuantityBreakdown(product,unit,quantity);host.innerHTML=rows.length?'<div class="purchase-catalog-title">Quantités calculées automatiquement</div><div class="purchase-catalog-values">'+rows.map(item=>'<span><b>Nombre '+unitCountAbbreviation(item.label)+'</b> : '+wholeNumber(item.count)+' '+esc(unitCountLabel(item.label))+'</span>').join('')+'</div>':'<small class="muted">Saisissez une quantité entière pour afficher les totaux par conditionnement.</small>';}catch(error){host.innerHTML='<p class="receipt-preview-error">'+esc(error.message)+'</p>';}
}
function purchasePackagingCatalog(row,product){
 const host=row?.querySelector('.purchase-packaging-catalog');if(!host)return;
 const units=product?.attributes?.unitConfig?.additionalUnits||[];
 const base=product?.attributes?.unitConfig?.baseUnit?.label||'unité';
 if(!units.length){host.innerHTML='<small class="muted">Catalogue : unité de base « '+esc(base)+' » uniquement.</small>';return;}
 const lines=units.map(u=>{const parent=u.parentLabel||base,quantity=u.quantityInParent||u.factor;return '<span><b>'+unitCountLabel(parent)+' / 1 '+unitCountAbbreviation(u.label)+'</b> : '+wholeNumber(quantity)+'</span>';});
 host.innerHTML='<div class="purchase-catalog-title">Conditionnement du produit</div><div class="purchase-catalog-values">'+lines.join('')+'</div>';
}
function syncPurchaseQuantityLabels(row,product){
 const unit=selectedUnit(row.querySelector('.purchase-unit'),product),abbr=unitCountAbbreviation(unit?.label||'unité');
 const qty=row.querySelector('.purchase-qty'),cost=row.querySelector('.purchase-cost');
 if(qty){const label=qty.closest('label');if(label)label.childNodes[0].textContent=unitCountLabel(unit?.label||'unité')+' à acheter ';}
 if(cost){const label=cost.closest('label');if(label)label.childNodes[0].textContent='Prix d’achat pour 1 '+abbr+' (GNF) ';}
 purchasePackagingCatalog(row,product);
 renderPackagingQuantityBreakdown(row.querySelector('.purchase-quantity-breakdown'),product,unit,Number(qty?.value));
}
function fillProductUnitSelect(select,p,preferred){
 if(!select)return;
 const units=productUnitOptions(p);
 select.innerHTML=units.map(u=>'<option value="'+esc(u.code)+'" data-factor="'+u.factor+'">'+unitCountLabel(u.label)+' · '+esc(u.label)+' ('+u.factor+' '+esc(p?.attributes?.unitConfig?.baseUnit?.label||'unité')+')</option>').join('');
 const wanted=preferred||p?.attributes?.unitConfig?.saleUnit?.code||units[0]?.code;
 if(units.some(u=>u.code===wanted))select.value=wanted;
}
function selectedUnit(select,p){
 const code=select?.value,unit=productUnitOptions(p).find(u=>u.code===code);
 return unit||productUnitOptions(p)[0];
}
let salePackagingRequestCache=new Map();
async function fillSalePackagingChoices(select,p,variantId,unit,preferredFactor){
 if(!select||!p||!unit)return Number(preferredFactor||unit?.factor||1);
 const key=[p.id,variantId||0,unit.label].join(':');
 let rows=salePackagingRequestCache.get(key);
 if(!rows){const params=new URLSearchParams({productId:String(p.id),variantId:String(variantId||0),unitCode:String(unit.label)});rows=await api('/api/sales/packaging-options?'+params.toString());salePackagingRequestCache.set(key,rows);}
 const choices=rows.filter(x=>Number(x.unit_factor)>0&&Number(x.quantity_remaining)>0);
 const options=choices.length?choices:[{unit_factor:Number(unit.factor||1),quantity_remaining:0}];
 const wanted=Number(preferredFactor||unit.factor||1);
 select.innerHTML=options.map(x=>{const factor=Number(x.unit_factor),quantity=Number(x.quantity_remaining||0),baseLabel=p?.attributes?.unitConfig?.baseUnit?.label||'unité',full=Math.floor(quantity/factor),remainder=quantity%factor;const stockText=quantity>0?(full>0?wholeNumber(full)+' '+unit.label+(full>1?'s':'')+' disponible'+(full>1?'s':'')+(remainder?' + '+wholeNumber(remainder)+' '+baseLabel:''):'stock partiel : '+wholeNumber(quantity)+' '+baseLabel):'contenu configuré';return '<option value="'+factor+'">'+esc(unit.label)+' — contenu '+wholeNumber(factor)+' '+esc(baseLabel)+' · '+esc(stockText)+'</option>';}).join('');
 select.value=String(options.some(x=>Number(x.unit_factor)===wanted)?wanted:Number(options[0].unit_factor));
 select.disabled=options.length<=1;
 return Number(select.value||1);
}
function packagingUnitLabels(form){
 const labels={carton:'Carton',casier:'Casier',sachet:'Sachet',paquet:'Paquet',boite:'Boîte',sac:'Sac',bouteille:'Bouteille',bidon:'Bidon',pack:'Pack',lot:'Lot',palette:'Palette'};
 const result={};
 for(const check of form.querySelectorAll('input[name="packagingEnabled"]:checked')){
  result[check.value]=check.value==='custom'?String(form.elements.packagingCustomLabel?.value||'').trim():labels[check.value]||check.value;
 }
 return result;
}
function refreshPackagingParents(form){
 const base=String(form.elements.baseUnitLabel?.value||'Unité').trim()||'Unité',labels=packagingUnitLabels(form);
 for(const check of form.querySelectorAll('input[name="packagingEnabled"]:checked')){
  const code=check.value,select=form.elements['packagingParent-'+code];if(!select)continue;
  const previous=select.value;
  const options=[{value:'__base__',label:base},...Object.entries(labels).filter(([key])=>key!==code).map(([key,label])=>({value:key,label}))];
  const optionNodes=options.map(o=>{const option=document.createElement('option');option.value=o.value;option.textContent=o.label;return option;});
  select.replaceChildren(...optionNodes);
  select.value=options.some(o=>o.value===previous)?previous:'__base__';
 }
 refreshPackagingCountLabels(form);
}
function readProductUnitConfig(form){
 const value=name=>String(form.elements[name]?.value||'').trim();
 const slug=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,24)||'unite';
 const baseLabel=value('baseUnitLabel')||'Unité',baseCode='base-'+slug(baseLabel),labels=packagingUnitLabels(form),nodes={},baseSalePriceRaw=value('suggestedPrice'),baseSalePrice=baseSalePriceRaw===''?null:Number(baseSalePriceRaw);if(baseSalePrice!==null&&(!Number.isSafeInteger(baseSalePrice)||baseSalePrice<0))throw new Error('Le prix de vente de l’unité de base doit être un montant entier en GNF.');
 for(const [code,label] of Object.entries(labels)){
  if(!label)throw new Error('Donne un nom à ton autre emballage.');
  if(label.toLowerCase()===baseLabel.toLowerCase())throw new Error('Le nom d’un emballage doit être différent de l’unité de base.');
  const quantity=Number(form.elements['packagingFactor-'+code]?.value),parent=form.elements['packagingParent-'+code]?.value||'__base__';
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000000)throw new Error('Indique une quantité entière supérieure à zéro pour « '+label+' ».');
  const salePriceRaw=form.elements['packagingSalePrice-'+code]?.value??'',salePrice=salePriceRaw===''?null:Number(salePriceRaw);if(salePrice!==null&&(!Number.isSafeInteger(salePrice)||salePrice<0))throw new Error('Le prix de vente de « '+label+' » doit être un montant entier en GNF.');nodes[code]={code,label,quantity,parent,salePrice};
 }
 const factors={},visiting=new Set();
 function factorFor(code){
  if(factors[code])return factors[code];
  if(visiting.has(code))throw new Error('Les emballages se renvoient les uns aux autres. Vérifie le contenu de chaque emballage.');
  const node=nodes[code];if(!node)throw new Error('Choisis un emballage inférieur qui est bien activé.');
  visiting.add(code);
  let parentFactor=1,parentLabel=baseLabel;
  if(node.parent!=='__base__'){
   if(!nodes[node.parent])throw new Error('Coche d’abord l’emballage inférieur choisi.');
   parentFactor=factorFor(node.parent);parentLabel=nodes[node.parent].label;
  }
  const total=node.quantity*parentFactor;
  if(!Number.isSafeInteger(total)||total>100000000)throw new Error('La quantité totale de cet emballage est trop grande.');
  visiting.delete(code);factors[code]=total;node.parentLabel=parentLabel;node.factor=total;return total;
 }
 const additionalUnits=Object.keys(nodes).map(code=>{factorFor(code);const n=nodes[code];return {code:'pack-'+slug(n.label),label:n.label,factor:n.factor,parentLabel:n.parentLabel,quantityInParent:n.quantity,salePrice:n.salePrice};});
 return {baseUnit:{code:baseCode,label:baseLabel,factor:1,salePrice:baseSalePrice},purchaseUnit:{code:baseCode,label:baseLabel,factor:1,salePrice:baseSalePrice},saleUnit:{code:baseCode,label:baseLabel,factor:1,salePrice:baseSalePrice},additionalUnits};
}
function renderProductUnitConfig(form,config){
 const c=config||{},base=c.baseUnit||{label:'Unité'};form.elements.baseUnitLabel.value=base.label||'Unité';
 const known={carton:'Carton',casier:'Casier',sachet:'Sachet',paquet:'Paquet',boite:'Boîte',sac:'Sac',bouteille:'Bouteille',bidon:'Bidon',pack:'Pack',lot:'Lot',palette:'Palette'};
 const units=[...(c.additionalUnits||[]),c.purchaseUnit,c.saleUnit].filter(Boolean),byLabel=new Map();
 for(const unit of units){if(unit.label&&Number(unit.factor)>1)byLabel.set(String(unit.label).toLowerCase(),unit);}
 for(const check of form.querySelectorAll('input[name="packagingEnabled"]')){
  const label=known[check.value],match=label?byLabel.get(label.toLowerCase()):null;
  const custom=check.value==='custom'?[...byLabel.values()].find(u=>!Object.values(known).some(x=>x.toLowerCase()===String(u.label).toLowerCase())):null;
  const unit=match||custom,row=check.closest('.packaging-choice'),wrap=row?.querySelector('.packaging-quantity');if(wrap&&!wrap.querySelector('.packaging-sale-price')){const priceLabel=document.createElement('label');priceLabel.className='packaging-sale-price';priceLabel.textContent='Prix de vente pour 1 '+(label||'emballage')+' (GNF)';const priceInput=document.createElement('input');priceInput.type='number';priceInput.min='0';priceInput.step='1';priceInput.inputMode='numeric';priceInput.name='packagingSalePrice-'+check.value;priceInput.placeholder='Saisir le prix';priceInput.disabled=true;priceLabel.append(priceInput);wrap.append(priceLabel);}
  check.checked=!!unit;if(wrap)wrap.classList.toggle('hidden',!unit);
  const factor=form.elements['packagingFactor-'+check.value],parent=form.elements['packagingParent-'+check.value],price=form.elements['packagingSalePrice-'+check.value];
  if(factor){factor.disabled=!unit;factor.value=unit?(unit.quantityInParent||unit.factor):'';}
  if(parent){parent.disabled=!unit;}if(price){price.disabled=!unit;price.value=unit&&unit.salePrice!=null?String(unit.salePrice):'';}
  if(check.value==='custom'&&form.elements.packagingCustomLabel){form.elements.packagingCustomLabel.disabled=!unit;form.elements.packagingCustomLabel.value=custom?.label||'';}
 }
 refreshPackagingParents(form);
 for(const check of form.querySelectorAll('input[name="packagingEnabled"]:checked')){
  const unit=byLabel.get((known[check.value]||form.elements.packagingCustomLabel?.value||'').toLowerCase());
  const parent=form.elements['packagingParent-'+check.value];
  if(parent&&unit?.parentLabel){
   const parentCode=Object.entries(known).find(([,label])=>label.toLowerCase()===unit.parentLabel.toLowerCase())?.[0]||(String(form.elements.packagingCustomLabel?.value||'').toLowerCase()===unit.parentLabel.toLowerCase()?'custom':null);
   parent.value=parentCode||'__base__';
  }
 }
 refreshPackagingCountLabels(form);
}
document.addEventListener('change',event=>{
 const form=event.target.closest('#productForm');if(!form)return;
 if(event.target.matches('input[name="packagingEnabled"]')){
  const check=event.target,row=check.closest('.packaging-choice'),wrap=row?.querySelector('.packaging-quantity');
  if(wrap)wrap.classList.toggle('hidden',!check.checked);
  row?.querySelectorAll('input,select').forEach(input=>{input.disabled=!check.checked;if(!check.checked&&input!==check)input.value='';});
  refreshPackagingParents(form);
 }
 if(event.target.matches('input[name="baseUnitLabel"]')||event.target.matches('input[name="packagingCustomLabel"]'))refreshPackagingParents(form);
 if(event.target.matches('.packaging-parent'))refreshPackagingCountLabels(form);
});
document.addEventListener('input',event=>{const form=event.target.closest('#productForm');if(!form)return;if(event.target.matches('input[name^="packagingFactor-"],input[name="baseUnitLabel"],input[name="packagingCustomLabel"]'))refreshPackagingCountLabels(form);});
const PRODUCT_FEATURE_DEFAULTS={productCode:true,sku:true,category:true,barcode:true,brand:true,manufacturer:true,warranty:true,description:true,minStock:true,purchasePrice:false,units:true,sectorAttributes:true,variants:true,photos:true};
function applyProductFeaturePreferences(preferences=companyRuntimeSettings.feature_preferences||companyRuntimeSettings.featurePreferences||{}){
 // La fiche produit conserve visibles toutes ses rubriques métier : les anciennes préférences
 // d’affichage ne doivent plus masquer les champs du catalogue.
 const prefs={...PRODUCT_FEATURE_DEFAULTS,...(preferences||{}),productCode:true,sku:true,category:true,barcode:true,brand:true,manufacturer:true,warranty:true,description:true,minStock:true,units:true,sectorAttributes:true,variants:true,photos:true,purchasePrice:false};
 const form=document.getElementById('productForm');if(!form)return;
 form.querySelectorAll('[data-feature]').forEach(node=>{node.hidden=prefs[node.dataset.feature]!==true;});
 form.querySelectorAll('[data-feature-group]').forEach(group=>{const visible=[...group.querySelectorAll('[data-feature]')].some(node=>prefs[node.dataset.feature]===true);group.hidden=!visible;});
}
function productGeneralStock(p){return Math.max(0,Number(p?.stock||0)-(p?.variants||[]).reduce((sum,v)=>sum+Number(v.stock||0),0));}
function refreshQuickVariant(){const p=selectedQuickProduct(),select=$('#quickVariant');if(!select)return;const vs=p?.variants||[];const generalStock=productGeneralStock(p);select.innerHTML='<option value="">'+(vs.length?'Choisir une variante':'Produit standard')+'</option>'+(generalStock>0?'<option value="0">Stock général · '+wholeNumber(generalStock)+'</option>':'')+vs.map(v=>'<option value="'+v.id+'" '+(Number(v.stock)<=0?'disabled':'')+'>'+esc(v.label)+' · '+esc(v.sku)+' · stock '+wholeNumber(v.stock)+'</option>').join('');select.disabled=!vs.length;if(generalStock>0)select.value='0';else if(vs.length===1&&Number(vs[0].stock)>0)select.value=String(vs[0].id);fillProductUnitSelect($('#quickUnit'),p,p?.attributes?.unitConfig?.saleUnit?.code);refreshQuickPackagingChoices();}
async function refreshQuickPackagingChoices(){const p=selectedQuickProduct(),unit=selectedUnit($('#quickUnit'),p),variant=selectedQuickVariant(),factor=$('#quickUnitFactor');if(!p||!unit||!factor)return;try{const actual=await fillSalePackagingChoices(factor,p,variant?.id,unit,Number(factor.value||unit.factor||1));const price=variant?Number(variant.sale_price)*actual:(unit.salePrice==null?Number(p.suggested_price||0)*actual:Number(unit.salePrice));$('#quickPrice').value=String(price);updateQuickTotal();}catch(error){toast(error.message,true)}}
function updateQuickTotal(){
 const price=Number($('#quickPrice')?.value||0),quantity=Number($('#quickQuantity')?.value||0);
 const total=Number.isInteger(price)&&Number.isInteger(quantity)&&price>=0&&quantity>0?price*quantity:0;
 const out=$('#quickTotal');if(out)out.textContent=money(total);
}
function renderQuickProducts(){
 const select=$('#quickProduct');if(!select)return;
 const previous=select.value;
 const available=products.filter(p=>!p.deleted_at);
 select.innerHTML='<option value="">Choisir un produit</option>'+available.map(p=>{
  const stock=Number(p.stock)||0,disabled=stock<=0?' disabled':'';
  return '<option value="'+p.id+'"'+disabled+'>'+esc(p.name)+' · '+(stock>0?'stock '+wholeNumber(stock):'rupture de stock')+'</option>';
 }).join('');
 if(available.some(p=>String(p.id)===previous&&Number(p.stock)>0))select.value=previous;
 const p=selectedQuickProduct(),price=$('#quickPrice');if(p)refreshQuickVariant();
 if(p&&price&&!price.value)price.value=String(Math.round(Number(p.suggested_price||0)));
 if(!available.length)select.options[0].textContent='Aucun produit dans le catalogue';
 updateQuickTotal();
}
async function loadQuickSales(){
 try{
  if(!products.length)await loadProducts();
  renderQuickProducts();
  const rows=await api('/api/sales-history');
  $('#quickSalesBody').innerHTML=rows.map(x=>'<tr><td>'+esc(x.sale_type)+' · '+esc(x.reference)+'</td><td>'+new Date(x.created_at).toLocaleString('fr-FR')+'</td><td>'+esc(x.items||'—')+'</td><td>'+money(x.total)+'</td><td>'+esc(x.payment_method)+'</td><td>'+(x.cancelled_at?'<span class="muted">Annulée</span>':'<button class="danger small" data-cancel-sale="'+(x.sale_type==='Vente rapide'?'quick-sale':'invoice')+'" data-sale-id="'+x.id+'">Annuler</button>')+'</td></tr>').join('')||'<tr><td colspan="6">Aucune vente enregistrée.</td></tr>';
 }catch(e){toast(e.message,true)}
}
$('#quickProduct')?.addEventListener('change',()=>{const p=selectedQuickProduct();if(!p)return;$('#quickQuantity').value='1';refreshQuickVariant();updateQuickTotal();});
$('#quickVariant')?.addEventListener('change',refreshQuickPackagingChoices);
$('#quickUnit')?.addEventListener('change',refreshQuickPackagingChoices);
$('#quickUnitFactor')?.addEventListener('change',()=>{const p=selectedQuickProduct(),v=selectedQuickVariant(),unit=selectedUnit($('#quickUnit'),p),factor=Number($('#quickUnitFactor').value);if(p&&Number.isSafeInteger(factor)&&factor>0)$('#quickPrice').value=String(v?Number(v.sale_price)*factor:(unit.salePrice==null?Number(p.suggested_price||0)*factor:Number(unit.salePrice)));updateQuickTotal();});
$('#quickPrice')?.addEventListener('input',updateQuickTotal);
$('#quickQuantity')?.addEventListener('input',updateQuickTotal);
$('#quickSaleForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const p=selectedQuickProduct(),price=Number($('#quickPrice').value),quantity=Number($('#quickQuantity').value);
 if(!p)return toast('Choisissez un produit disponible en stock.',true);
 if(!Number.isInteger(price)||price<=0)return toast('Le prix doit être un montant entier positif en GNF.',true);
 if(!Number.isInteger(quantity)||quantity<=0)return toast('La quantité doit être un nombre entier supérieur à zéro.',true);
 const variant=selectedQuickVariant(),unit=selectedUnit($('#quickUnit'),p),unitFactor=Number($('#quickUnitFactor')?.value||unit.factor||1),stockQuantity=quantity*unitFactor;if(!Number.isSafeInteger(stockQuantity)||stockQuantity<=0)return toast('Quantité convertie invalide.',true);if(stockQuantity>Number(p.stock))return toast('Stock insuffisant pour '+p.name+'.',true);if((p.variants||[]).length&&!variant&&stockQuantity>productGeneralStock(p))return toast('Stock général insuffisant pour '+p.name+'.',true);if(variant&&stockQuantity>Number(variant.stock))return toast('Stock insuffisant pour cette variante.',true);const serialNumbers=String($('#quickSerialNumbers')?.value||'').split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean);if(!Number.isSafeInteger(unitFactor)||unitFactor<1||unitFactor>100000000)return toast('Contenu du conditionnement invalide.',true);const items=[{productId:p.id,variantId:variant?.id||null,quantity,unitPrice:price,unitCode:unit.code,unitFactor,serialNumbers}],paymentMethod=$('#quickMethod').value;
 const fingerprint=JSON.stringify({items,paymentMethod});
 if(!quickSaleRequestKey||quickSaleRequestFingerprint!==fingerprint){quickSaleRequestFingerprint=fingerprint;quickSaleRequestKey=window.crypto?.randomUUID?.()||('qs-'+Date.now()+'-'+Math.random().toString(36).slice(2))}
 const form=e.currentTarget,submit=form.querySelector('button[type="submit"]');
 if(submit){submit.disabled=true;submit.dataset.originalText=submit.textContent;submit.textContent='Enregistrement…'}
 try{
  const result=await api('/api/quick-sales',{method:'POST',body:JSON.stringify({requestKey:quickSaleRequestKey,items,paymentMethod})});
  toast((result.duplicate?'Vente déjà enregistrée : ':'Vente enregistrée : ')+money(result.sale.total));
  // Recharger les compositions après toute variation du stock vendu.
  salePackagingRequestCache.clear();
  quickSaleRequestKey=null;quickSaleRequestFingerprint=null;
  $('#quickQuantity').value='1';if($('#quickSerialNumbers'))$('#quickSerialNumbers').value='';await loadProducts();renderQuickProducts();await loadQuickSales();loadDashboard();
 }catch(err){toast(err.message,true)}
 finally{if(submit){submit.disabled=false;submit.textContent=submit.dataset.originalText||'Valider la vente';delete submit.dataset.originalText}}
});
$('#refreshQuickSales')?.addEventListener('click',loadQuickSales);

// Consultation et impression des factures, ainsi que les paiements complémentaires.
const quickSalesRows=document.getElementById('quickSalesBody');
if(quickSalesRows)quickSalesRows.addEventListener('click',async e=>{const cancel=e.target.closest('[data-cancel-sale]');if(!cancel)return;await cancelSale(cancel.dataset.cancelSale,cancel.dataset.saleId)});
const invoiceRows=document.getElementById('invoicesBody');
if(invoiceRows)invoiceRows.addEventListener('click',async e=>{const cancel=e.target.closest('[data-cancel-sale]');if(cancel){await cancelSale(cancel.dataset.cancelSale,cancel.dataset.saleId);return}const trashId=e.target.dataset.trashInvoice;if(trashId){if(!confirm('Placer cette facture dans la corbeille ? Elle restera conservée pour la traçabilité comptable.'))return;try{await api('/api/trash/Facture/'+trashId+'/archive',{method:'POST'});toast('Facture placée dans la corbeille.');await loadInvoices()}catch(err){toast(err.message,true)}return}const id=e.target.dataset.invoice;if(!id)return;const printWindow=e.target.dataset.action==='pay'?null:window.open('','_blank');if(e.target.dataset.action!=='pay'&&!printWindow){toast('Autorisez les fenêtres contextuelles pour imprimer la facture.',true);return}if(printWindow)printWindow.document.write('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Préparation de la facture</title><body style="font:14px Arial;padding:24px">Préparation de la facture…</body></html>');try{const inv=await api('/api/invoices/'+id);if(e.target.dataset.action==='pay'){const remaining=Number(inv.total)-Number(inv.paid);const amount=prompt('Montant du règlement (reste : '+money(remaining)+')');if(amount===null)return;const method=prompt('Mode de paiement (Espèces, Orange Money, MTN Mobile Money, Visa, Mastercard, Virement, Autre)', 'Espèces')||'Espèces';const paymentPayload={amount:Number(amount),method,note:''};const paymentFingerprint=JSON.stringify({invoiceId:Number(id),...paymentPayload});if(e.target.dataset.paymentFingerprint!==paymentFingerprint){e.target.dataset.paymentFingerprint=paymentFingerprint;e.target.dataset.paymentRequestKey=window.crypto?.randomUUID?.()||('pay-'+Date.now()+'-'+Math.random().toString(36).slice(2));}paymentPayload.requestKey=e.target.dataset.paymentRequestKey;await api(`/api/invoices/${id}/payments`,{method:'POST',body:JSON.stringify(paymentPayload)});delete e.target.dataset.paymentFingerprint;delete e.target.dataset.paymentRequestKey;toast('Paiement enregistré.');await loadInvoices();return}const settings=await api('/api/settings');const lines=inv.items.map(x=>`<tr><td>${esc(x.product_name)}</td><td>${x.quantity} ${esc(x.unit_code||'unité')}</td><td>${money(x.unit_price)}</td><td>${money(x.line_total)}</td></tr>`).join('');const w=printWindow;w.document.open();w.document.write(`<!doctype html><html lang="fr"><meta charset="utf-8"><title>Facture ${esc(inv.invoice_no)}</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{color-scheme:light}*{box-sizing:border-box}@page{size:A4 portrait;margin:14mm}html,body{width:100%;min-height:100%;margin:0;background:#fff;color:#17283c;font-family:Arial,Helvetica,sans-serif}body{font-size:12px;line-height:1.5;padding:0;overflow-wrap:anywhere}header{display:block;padding-bottom:14px;border-bottom:2px solid #dbe5ef}header img{display:block;max-width:150px;max-height:70px;object-fit:contain;margin-bottom:10px}h1{color:#12365b;font-size:22px;line-height:1.2;margin:8px 0}h2{font-size:18px;color:#12365b;margin:22px 0 12px}p{margin:5px 0}table{width:100%;border-collapse:collapse;margin-top:20px;table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}th{background:#edf3f8;color:#173653;font-weight:700}td,th{padding:9px 7px;border:1px solid #d9e1e8;text-align:left;vertical-align:top;overflow-wrap:anywhere}th:nth-child(2),td:nth-child(2){width:11%;text-align:center}th:nth-child(3),td:nth-child(3),th:nth-child(4),td:nth-child(4){width:23%;text-align:right}.total{width:100%;max-width:340px;margin:22px 0 0 auto;text-align:right;font-size:13px}.total p{margin:7px 0}.total b{display:block;padding-top:9px;border-top:2px solid #173653;color:#12365b;font-size:17px}.document-footer{margin-top:34px;text-align:center;white-space:pre-wrap}.branding{margin-top:20px;text-align:center;color:#888;font-size:10px}@media screen{body{max-width:210mm;min-height:297mm;margin:16px auto;padding:14mm;box-shadow:0 2px 18px #0002}}@media(max-width:600px){body{font-size:11px;padding:12px}h1{font-size:19px}h2{font-size:16px}td,th{padding:7px 4px;font-size:10px}.total{max-width:100%;font-size:12px}}@media print{body{padding:0!important;box-shadow:none!important}header,.total,.document-footer{break-inside:avoid}a{color:inherit;text-decoration:none}}</style><header>${settings.logo_url?`<img src="${esc(settings.logo_url)}" style="max-width:150px;max-height:70px;object-fit:contain">`:''}<h1>${esc(settings.legal_name||settings.name||'Mon entreprise')}</h1><p>${esc(settings.address||'')}<br>${esc(settings.phone||'')} · ${esc(settings.email||'')}</p></header><h2>Facture ${esc(inv.invoice_no)}</h2><p>Client : ${esc(inv.customer_name||'Client comptoir')}<br>Date : ${new Date(inv.created_at).toLocaleString('fr-FR')}<br>Échéance : ${inv.due_date ? new Date(String(inv.due_date).slice(0,10)+'T00:00:00').toLocaleDateString('fr-FR') : 'Non définie'}</p><table><thead><tr><th>Article</th><th>Qté</th><th>Prix unitaire</th><th>Total</th></tr></thead><tbody>${lines}</tbody></table><div class="total"><p>Sous-total : ${money(inv.subtotal)}</p><p>Remise : ${money(inv.discount)}</p><b>Total : ${money(inv.total)}</b><p>Payé : ${money(inv.paid)} | Reste : ${money(Number(inv.total)-Number(inv.paid))}</p></div><p style="margin-top:40px;text-align:center">${esc(settings.document_footer||'Merci pour votre confiance.')}</p>${settings.show_platform_branding!==false?'<p style="text-align:center;color:#888;font-size:10px;margin-top:24px">Propulsé par ISMAGLOBAL</p>':''}<script>window.onload=()=>window.print()<\/script></html>`);w.document.close()}catch(err){toast(err.message,true)}});


// Corbeille centralisée avec restauration et suppression définitive protégée.
moduleTitles.trash='Corbeille';
moduleMarkup.trash=`<div class="section-heading"><div><p class="eyebrow blue">ARCHIVES</p><h1>Corbeille</h1><p class="muted">Recherchez, filtrez, restaurez ou supprimez définitivement les éléments autorisés. Les opérations financières restent protégées.</p></div><div class="form-actions"><button class="secondary" id="refreshTrash">Actualiser</button><button class="danger" id="emptyTrashBtn">Vider la corbeille</button></div></div><div class="trash-tools"><input id="trashSearch" type="search" placeholder="Rechercher par nom, référence ou personne…" aria-label="Rechercher dans la corbeille"><select id="trashTypeFilter" aria-label="Filtrer par rubrique"><option value="">Toutes les rubriques</option><option>Facture</option><option>Produit</option><option>Client</option><option>Fournisseur</option><option>Achat</option><option>Dépense</option></select></div><div class="table-card"><div class="table-toolbar"><h3>Éléments supprimés</h3><span id="trashCount" class="muted"></span></div><div class="table-wrap"><table><thead><tr><th>Type</th><th>Élément</th><th>Date d’archivage</th><th>Supprimé par</th><th>Actions</th></tr></thead><tbody id="trashRows"></tbody></table></div><div id="trashEmpty" class="empty-state">La corbeille est vide.</div></div>`;
const previousEnsure=ensureModulePage;ensureModulePage=function(page){const el=previousEnsure(page);if(['customers','suppliers','purchases','expenses'].includes(page)&&!el.dataset.trashWired){el.dataset.trashWired='1';el.addEventListener('click',async e=>{const b=e.target.closest('[data-archive-id]');if(!b)return;if(!confirm('Placer cet élément dans la corbeille ?'))return;try{await api(`/api/trash/${encodeURIComponent(b.dataset.archiveType)}/${b.dataset.archiveId}/archive`,{method:'POST'});toast('Élément placé dans la corbeille.');await loadModule(page)}catch(err){toast(err.message,true)}})}if(page==='trash'&&!el.dataset.wired){el.dataset.wired='1';el.querySelector('#refreshTrash').addEventListener('click',()=>loadModule('trash'));el.addEventListener('click',async e=>{const restore=e.target.closest('[data-restore]');const purge=e.target.closest('[data-purge]');const empty=e.target.closest('#emptyTrashBtn');try{if(empty){if(!confirm('Vider la corbeille ? Les factures et achats resteront protégés.'))return;const password=prompt('Mot de passe actuel de l’administrateur :');if(!password)return;const result=await api('/api/trash',{method:'DELETE',body:JSON.stringify({currentPassword:password})});toast(result.message||'Corbeille traitée.')}else if(restore){await api(`/api/trash/${encodeURIComponent(restore.dataset.type)}/${restore.dataset.restore}/restore`,{method:'POST'});toast('Élément restauré.')}else if(purge){if(!confirm('Confirmer la suppression définitive ? Cette action est irréversible.'))return;const password=prompt('Mot de passe actuel de l’administrateur :');if(!password)return;await api(`/api/trash/${encodeURIComponent(purge.dataset.type)}/${purge.dataset.purge}`,{method:'DELETE',body:JSON.stringify({currentPassword:password})});toast('Suppression définitive effectuée.')}else return;await loadModule('trash')}catch(err){toast(err.message,true)}})}return el};
const previousLoadModule=loadModule;loadModule=async function(page){if(page==='trash'){const el=document.getElementById('trashPage');try{const rows=await api('/api/trash');el.querySelector('#trashRows').innerHTML=rows.map(r=>`<tr data-trash-type="${esc(r.type)}"><td>${esc(r.type)}</td><td>${esc(r.label||'—')}</td><td>${new Date(r.deleted_at).toLocaleString('fr-FR')}</td><td>${esc(r.deleted_by_name||'—')}</td><td><button class="secondary small" data-type="${esc(r.type)}" data-restore="${r.record_id}">Restaurer</button> ${['Facture','Achat','Dépense'].includes(r.type)?'<span class="muted">Conservation obligatoire</span>':`<button class="danger small" data-type="${esc(r.type)}" data-purge="${r.record_id}">Supprimer définitivement</button>`}</td></tr>`).join('');el.querySelector('#trashEmpty').classList.toggle('hidden',rows.length>0);const filterTrash=()=>{const q=(el.querySelector('#trashSearch')?.value||'').toLocaleLowerCase('fr');const type=el.querySelector('#trashTypeFilter')?.value||'';let visible=0;el.querySelectorAll('#trashRows tr').forEach(tr=>{const show=(!type||tr.dataset.trashType===type)&&tr.textContent.toLocaleLowerCase('fr').includes(q);tr.hidden=!show;if(show)visible++});el.querySelector('#trashCount').textContent=visible+' élément(s) affiché(s)';el.querySelector('#trashEmpty').classList.toggle('hidden',visible>0)};el.querySelector('#trashSearch').oninput=filterTrash;el.querySelector('#trashTypeFilter').onchange=filterTrash;filterTrash()}catch(e){toast(e.message,true)}return}return previousLoadModule(page)};


// Recherche disponible dans chaque rubrique de l'espace professionnel.
(function installUniversalSearch(){
  const excluded = new Set(['login','register']);
  function addSearch(page){
    const el=document.getElementById(page+'Page');
    if(!el || excluded.has(page) || el.querySelector('[data-page-search]')) return;
    const wrap=document.createElement('div'); wrap.className='page-search-wrap';
    const input=document.createElement('input'); input.type='search'; input.className='page-search'; input.placeholder='Rechercher dans '+(moduleTitles[page]||({dashboard:'le tableau de bord',products:'les produits',invoices:'les factures',sales:'les ventes rapides',platform:'les entreprises',subscription:'votre abonnement'}[page]||'cette rubrique'))+'…'; input.setAttribute('aria-label','Rechercher dans cette rubrique'); input.dataset.pageSearch=page;
    wrap.append(input);
    const heading=el.querySelector('.section-heading');
    if(heading) heading.insertAdjacentElement('afterend',wrap); else el.insertAdjacentElement('afterbegin',wrap);
  }
  function filterPage(input){
    const page=input.dataset.pageSearch, el=document.getElementById(page+'Page'); if(!el)return;
    const q=input.value.trim().toLocaleLowerCase('fr');
    el.querySelectorAll('.table-wrap tbody tr, table tbody tr, .searchable-card').forEach(row=>{
      if(row.closest('#trashRows')) return;
      row.hidden=!!q&&!row.textContent.toLocaleLowerCase('fr').includes(q);
    });
    // Les cartes et listes sans tableau sont également filtrées par leur texte visible.
    el.querySelectorAll('[data-searchable]').forEach(item=>item.hidden=!!q&&!item.textContent.toLocaleLowerCase('fr').includes(q));
  }
  document.addEventListener('input',e=>{if(e.target.matches('[data-page-search]'))filterPage(e.target)});
  const originalNavigateForSearch=navigate;
  navigate=function(page){const result=originalNavigateForSearch(page);setTimeout(()=>addSearch(page),0);return result};
  const originalEnsureForSearch=ensureModulePage;
  ensureModulePage=function(page){const el=originalEnsureForSearch(page);setTimeout(()=>addSearch(page),0);return el};
  document.querySelectorAll('.page').forEach(el=>addSearch(el.id.replace(/Page$/,'')));
})();

// Menu hamburger du site public : panneau latéral sur ordinateur et téléphone.
(function publicMenu(){
  const panel=document.getElementById('publicSide'), backdrop=document.getElementById('publicMenuBackdrop');
  const open=document.getElementById('publicMenuBtn'), close=document.getElementById('publicMenuClose');
  if(!panel||!open||!backdrop)return;
  const set=(value)=>{panel.classList.toggle('is-open',value);backdrop.classList.toggle('is-visible',value);open.setAttribute('aria-expanded',String(value));document.body.classList.toggle('public-menu-open',value)};
  open.addEventListener('click',()=>set(!panel.classList.contains('is-open')));
  close?.addEventListener('click',()=>set(false));backdrop.addEventListener('click',()=>set(false));
  panel.querySelectorAll('a,button').forEach(node=>node.addEventListener('click',()=>set(false)));
  document.addEventListener('keydown',e=>{if(e.key==='Escape')set(false)});
})();


// Navigation globale : le bouton/ geste Retour du navigateur mobile dépile d'abord
// les sous-écrans, puis les pages internes, sans enfermer l'utilisateur dans l'application.
(function installAppBackNavigation(){
  if(window.__ismagBackNavigationInstalled)return;
  window.__ismagBackNavigationInstalled=true;
  let initialized=false,restoring=false;
  const mobile=()=>window.matchMedia('(max-width:700px)').matches;
  const appVisible=()=>!!currentUser&&!document.getElementById('appView')?.classList.contains('hidden');
  const baseState=page=>({...(history.state||{}),ismagApp:true,ismagPage:page,ismagSettingsDetail:false,ismagSubstate:null});
  window.ismagPushSubstate=function(kind){
    if(!appVisible()||!mobile())return;
    history.pushState({...baseState(currentVisiblePage),ismagSubstate:kind,ismagSettingsDetail:kind==='settings-detail'},'');
  };
  const closeOverlay=()=>{
    const sidebar=document.getElementById('sidebar');
    if(sidebar?.classList.contains('open')){sidebar.classList.remove('open');return true;}
    const settings=document.getElementById('settingsSidebar');
    if(settings?.classList.contains('open')){closeSettingsSidebar();return true;}
    return false;
  };
  const originalNavigate=navigate;
  navigate=function(page,options={}){
    if(!page)return originalNavigate(page,options);
    if(appVisible()&&!restoring){
      if(!initialized){history.replaceState(baseState(page),'');initialized=true;}
      else if(!viewRestoreInProgress&&page!==currentVisiblePage){
        history.pushState(baseState(page),'');
      }
    }
    return originalNavigate(page,options);
  };
  window.addEventListener('popstate',event=>{
    if(!appVisible())return;
    const state=event.state||{};
    const settingsLayout=document.querySelector('#settingsPage .settings-layout');
    const settingsDetailOpen=currentVisiblePage==='settings'&&mobile()&&settingsLayout?.classList.contains('mobile-detail');
    if(state.ismagSubstate==='settings-detail'||state.ismagSettingsDetail){
      window.ismagCloseSettingsDetail?.();
      return;
    }
    if(settingsDetailOpen){
      window.ismagCloseSettingsDetail?.();
      if(state.ismagPage==='settings')return;
    }
    if(state.ismagSubstate&&state.ismagSubstate!=='settings-detail'){
      if(closeOverlay())return;
      if(state.ismagPage&&state.ismagPage!==currentVisiblePage){
        restoring=true;
        Promise.resolve(originalNavigate(state.ismagPage)).finally(()=>{restoring=false;});
      }
      return;
    }
    if(closeOverlay())return;
    const destination=state.ismagPage;
    if(state.ismagApp&&destination&&destination!==currentVisiblePage){
      restoring=true;
      Promise.resolve(originalNavigate(destination)).finally(()=>{restoring=false;});
    }
  });
  // Initialisation de l'entrée de base après restauration de la session.
  const originalShowApp=showApp;
  showApp=function(){
    initialized=false;
    originalShowApp();
    const setBase=()=>{if(appVisible()&&!initialized){history.replaceState(baseState(currentVisiblePage),'');initialized=true;}};
    setBase();
    requestAnimationFrame(setBase);
  };
  // Les panneaux latéraux sont aussi des sous-écrans : Retour les ferme avant de changer de page.
  document.getElementById('menuBtn')?.addEventListener('click',()=>{
    if(mobile()&&document.getElementById('sidebar')?.classList.contains('open'))window.ismagPushSubstate('main-sidebar');
  });
  document.getElementById('settingsMenuBtn')?.addEventListener('click',()=>{
    if(mobile()&&document.getElementById('settingsSidebar')?.classList.contains('open'))window.ismagPushSubstate('settings-sidebar');
  });
})();


// Espace fournisseurs : accueil et quatre sous-rubriques indépendantes.
moduleMarkup.suppliers = `
<div class="section-heading"><div><p class="eyebrow blue">APPROVISIONNEMENT</p><h1>Gestion des fournisseurs</h1><p class="muted">Un espace centralisé pour les fiches, règlements, dettes et documents fournisseurs.</p></div></div>
<div class="customer-workspace-layout supplier-workspace-layout"><aside class="customer-workspace-nav" aria-label="Navigation Fournisseurs"><p class="customer-nav-caption">ESPACE FOURNISSEURS</p>
<button type="button" class="primary" data-supplier-view="home"><span class="customer-nav-icon">⌂</span><span>Accueil</span></button>
<button type="button" class="secondary" data-supplier-view="directory"><span class="customer-nav-icon">♙</span><span>Fiches fournisseurs</span></button>
<button type="button" class="secondary" data-supplier-view="payments"><span class="customer-nav-icon">↗</span><span>Historique des règlements</span></button>
<button type="button" class="secondary" data-supplier-view="debts"><span class="customer-nav-icon">◷</span><span>Gestion des dettes</span></button>
<button type="button" class="secondary" data-supplier-view="documents"><span class="customer-nav-icon">▤</span><span>Documents et contrôles</span></button></aside><div class="customer-workspace-content">
<section data-supplier-panel="home">
<div class="customer-shortcuts" aria-label="Raccourcis Fournisseurs">
<button type="button" class="customer-shortcut-card" data-supplier-view="directory"><span class="customer-shortcut-icon">♙</span><span><strong>Fiches fournisseurs</strong><small>Consulter et créer les fournisseurs</small></span><span class="customer-shortcut-arrow">›</span></button>
<button type="button" class="customer-shortcut-card" data-supplier-view="payments"><span class="customer-shortcut-icon">↗</span><span><strong>Règlements</strong><small>Voir les paiements et avances</small></span><span class="customer-shortcut-arrow">›</span></button>
<button type="button" class="customer-shortcut-card" data-supplier-view="debts"><span class="customer-shortcut-icon">◷</span><span><strong>Dettes fournisseurs</strong><small>Suivre les montants à régler</small></span><span class="customer-shortcut-arrow">›</span></button>
<button type="button" class="customer-shortcut-card" data-supplier-view="documents"><span class="customer-shortcut-icon">▤</span><span><strong>Documents et contrôles</strong><small>Relevés et vérifications</small></span><span class="customer-shortcut-arrow">›</span></button></div>
<div class="stats-grid">
<article class="stat-card"><span>Fournisseurs actifs</span><strong id="supplierStatCount">0</strong></article>
<article class="stat-card"><span>Total des achats</span><strong id="supplierStatPurchases">0 GNF</strong></article>
<article class="stat-card"><span>Total réglé</span><strong id="supplierStatPaid">0 GNF</strong></article>
<article class="stat-card"><span>Dettes restantes</span><strong id="supplierStatDebt">0 GNF</strong></article>
</div>
<div class="grid-cards">
<button type="button" class="form-card" data-supplier-view="directory"><h3>Fiche détaillée de chaque fournisseur</h3><p class="muted">Créer, consulter et mettre à jour les coordonnées et les opérations de chaque fournisseur.</p></button>
<button type="button" class="form-card" data-supplier-view="payments"><h3>Historique des règlements</h3><p class="muted">Consulter et enregistrer les paiements, avances et versements.</p></button>
<button type="button" class="form-card" data-supplier-view="debts"><h3>Gestion des dettes</h3><p class="muted">Suivre les soldes dus, les avances et les achats non réglés.</p></button>
<button type="button" class="form-card" data-supplier-view="documents"><h3>Documents et contrôles</h3><p class="muted">Imprimer les relevés et contrôler les opérations financières.</p></button>
</div>
<div class="table-card"><div class="table-toolbar"><h3>Situation récente des fournisseurs</h3></div><div class="table-wrap"><table><thead><tr><th>Fournisseur</th><th>Achats</th><th>Réglé</th><th>Solde</th><th>Action</th></tr></thead><tbody id="supplierHomeRows"></tbody></table></div></div>
</section>
<section data-supplier-panel="directory" class="hidden">
<div class="section-heading"><div><h2>Fiches fournisseurs</h2><p class="muted">Répertoire et informations détaillées.</p></div></div>
<form class="form-card module-form" id="supplierForm"><h3>Ajouter un fournisseur</h3><div class="form-grid"><label>Nom du fournisseur<input name="name" required></label><label>Téléphone<input name="phone"></label><label>E-mail<input name="email" type="email"></label><label>Adresse<input name="address"></label></div><div class="form-actions"><button class="primary">Enregistrer le fournisseur</button></div></form>
<div class="table-card"><div class="table-toolbar"><h3>Répertoire des fournisseurs</h3></div><div class="table-wrap"><table><thead><tr><th>Nom</th><th>Téléphone</th><th>E-mail</th><th>Achats</th><th>Réglé</th><th>Solde</th><th>Actions</th></tr></thead><tbody id="supplierDirectoryRows"></tbody></table></div></div>
<div id="supplierDetailPanel" class="form-card hidden"><div class="section-heading"><div><h3 id="supplierDetailName">Fiche fournisseur</h3><p class="muted" id="supplierDetailContact"></p></div><button type="button" class="secondary small" data-supplier-close-detail>Fermer</button></div><div class="stats-grid"><article class="stat-card"><span>Achats</span><strong id="supplierDetailPurchases">0 GNF</strong></article><article class="stat-card"><span>Règlements</span><strong id="supplierDetailPaid">0 GNF</strong></article><article class="stat-card"><span>Dette</span><strong id="supplierDetailBalance">0 GNF</strong></article></div><h4>Achats associés</h4><div class="table-wrap"><table><thead><tr><th>Date</th><th>Référence</th><th>Total</th><th>Payé à l'achat</th><th>Reste</th></tr></thead><tbody id="supplierDetailPurchasesRows"></tbody></table></div><h4>Règlements associés</h4><div class="table-wrap"><table><thead><tr><th>Date</th><th>Montant</th><th>Mode</th><th>Note</th></tr></thead><tbody id="supplierDetailPaymentsRows"></tbody></table></div></div>
</section>
<section data-supplier-panel="payments" class="hidden">
<div class="section-heading"><div><h2>Historique des règlements</h2><p class="muted">Enregistrez une avance ou un paiement et consultez toutes les opérations déjà réalisées.</p></div></div>
<form class="form-card module-form" id="supplierPaymentForm"><h3>Enregistrer un règlement</h3><p class="muted">Un paiement en espèces est automatiquement déduit de la caisse ouverte. Les paiements saisis lors d'un achat figurent également dans cet historique.</p><div class="form-grid"><label>Fournisseur<select name="supplierId" id="supplierSelect" required></select></label><label>Montant (GNF)<input name="amount" type="number" min="1" step="1" required></label><label>Mode de paiement<select name="paymentMethod"><option>Espèces</option><option>Orange Money</option><option>MTN Mobile Money</option><option>Visa</option><option>Mastercard</option><option>Virement</option><option>Autre</option></select></label><label>Note / référence<input name="note" maxlength="500"></label></div><div class="form-actions"><button class="primary">Enregistrer le règlement</button></div></form>
<div class="table-card"><div class="table-toolbar"><h3>Tous les règlements</h3><input type="search" id="supplierPaymentsSearch" placeholder="Rechercher un fournisseur ou une référence"></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Fournisseur</th><th>Montant</th><th>Mode</th><th>Note</th><th>Origine</th></tr></thead><tbody id="supplierPaymentsRows"></tbody></table></div><div id="supplierPaymentsEmpty" class="empty-state hidden">Aucun règlement enregistré.</div></div>
</section>
<section data-supplier-panel="debts" class="hidden">
<div class="section-heading"><div><h2>Gestion des dettes</h2><p class="muted">Visualisez les montants dus et les avances disponibles par fournisseur.</p></div></div>
<div class="stats-grid"><article class="stat-card"><span>Dettes totales</span><strong id="supplierDebtTotal">0 GNF</strong></article><article class="stat-card"><span>Avances disponibles</span><strong id="supplierAdvanceTotal">0 GNF</strong></article></div>
<div class="table-card"><div class="table-toolbar"><h3>État des comptes fournisseurs</h3></div><div class="table-wrap"><table><thead><tr><th>Fournisseur</th><th>Total achats</th><th>Total réglé</th><th>Dette restante</th><th>Avance</th><th>État</th><th>Action</th></tr></thead><tbody id="supplierDebtsRows"></tbody></table></div></div>
<p class="muted">Les soldes sont calculés à partir des achats et des règlements enregistrés. Les avances ne sont pas automatiquement affectées à un achat : elles restent visibles comme crédit fournisseur.</p>
</section>
<section data-supplier-panel="documents" class="hidden">
<div class="section-heading"><div><h2>Documents et contrôles</h2><p class="muted">Préparez des relevés fournisseurs et contrôlez les totaux enregistrés.</p></div></div>
<div class="form-card"><h3>Relevé fournisseur</h3><div class="form-grid"><label>Fournisseur<select id="supplierStatementSelect"></select></label><label>Date de début<input type="date" id="supplierStatementFrom"></label><label>Date de fin<input type="date" id="supplierStatementTo"></label></div><div class="form-actions"><button type="button" class="primary" id="supplierPrintStatement">Imprimer le relevé</button><button type="button" class="secondary" id="supplierExportPayments">Exporter les règlements CSV</button></div></div>
<div class="table-card"><div class="table-toolbar"><h3>Contrôles de cohérence</h3></div><div id="supplierControlSummary" class="form-card"><p class="muted">Chargement des contrôles…</p></div></div>
</section></div></div>`;
// Compatibilité avec le chargeur historique du module fournisseurs.
moduleMarkup.suppliers += '<div class="hidden"><table><tbody id="moduleRows"></tbody></table></div>';
const supplierBaseEnsure=ensureModulePage;
ensureModulePage=function(page){
 const el=supplierBaseEnsure(page);
 if(page==='suppliers'&&!el.dataset.supplierWorkspaceWired){
  el.dataset.supplierWorkspaceWired='1';
  const show=view=>{
   el.querySelectorAll('[data-supplier-panel]').forEach(p=>p.classList.toggle('hidden',p.dataset.supplierPanel!==view));
   el.querySelectorAll('[data-supplier-view]').forEach(b=>{const active=b.dataset.supplierView===view;b.classList.toggle('primary',active);b.classList.toggle('secondary',!active)});
   el.dataset.supplierView=view;
  };
  el.addEventListener('click',async e=>{
   const nav=e.target.closest('[data-supplier-view]');
   if(nav){show(nav.dataset.supplierView);return}
   if(e.target.closest('[data-supplier-close-detail]')){el.querySelector('#supplierDetailPanel').classList.add('hidden');return}
   const detail=e.target.closest('[data-supplier-detail]');
   if(detail){try{
    show('directory');
    const id=Number(detail.dataset.supplierDetail);
    const [balances,purchases,payments]=await Promise.all([api('/api/suppliers/balances'),api('/api/purchases'),api('/api/supplier-payments')]);
    const supplier=balances.find(x=>Number(x.id)===id);if(!supplier)throw new Error('Fournisseur introuvable.');
    const ownPurchases=purchases.filter(x=>Number(x.supplier_id)===id),ownPayments=payments.filter(x=>Number(x.supplier_id)===id);
    el.querySelector('#supplierDetailName').textContent=supplier.name;
    el.querySelector('#supplierDetailContact').textContent=[supplier.phone,supplier.email,supplier.address].filter(Boolean).join(' · ')||'Aucune coordonnée renseignée';
    el.querySelector('#supplierDetailPurchases').textContent=money(supplier.purchases_total);
    el.querySelector('#supplierDetailPaid').textContent=money(supplier.payments_total);
    el.querySelector('#supplierDetailBalance').textContent=Number(supplier.balance)>0?money(supplier.balance):Number(supplier.advance)>0?'Avance : '+money(supplier.advance):'Soldé';
    el.querySelector('#supplierDetailPurchasesRows').innerHTML=ownPurchases.map(x=>'<tr><td>'+new Date(x.created_at).toLocaleDateString('fr-FR')+'</td><td>'+esc(x.reference||'—')+'</td><td>'+money(x.total)+'</td><td>'+money(x.paid)+'</td><td>'+money(Math.max(0,Number(x.total)-Number(x.paid)))+'</td></tr>').join('')||'<tr><td colspan="5">Aucun achat associé.</td></tr>';
    el.querySelector('#supplierDetailPaymentsRows').innerHTML=ownPayments.map(x=>'<tr><td>'+new Date(x.created_at).toLocaleString('fr-FR')+'</td><td>'+money(x.amount)+'</td><td>'+esc(x.payment_method||'—')+'</td><td>'+esc(x.note||'—')+'</td></tr>').join('')||'<tr><td colspan="4">Aucun règlement associé.</td></tr>';
    el.querySelector('#supplierDetailPanel').classList.remove('hidden');el.querySelector('#supplierDetailPanel').scrollIntoView({behavior:'smooth',block:'start'});
   }catch(err){toast(err.message,true)}return}
  });
  el.querySelector('#supplierPaymentsSearch')?.addEventListener('input',e=>{const q=e.target.value.toLocaleLowerCase('fr');el.querySelectorAll('#supplierPaymentsRows tr').forEach(tr=>tr.hidden=!tr.textContent.toLocaleLowerCase('fr').includes(q))});
  el.querySelector('#supplierPrintStatement')?.addEventListener('click',()=>printSupplierStatement(el));
  el.querySelector('#supplierExportPayments')?.addEventListener('click',()=>exportSupplierPayments(el));
 }
 return el;
};
function printSupplierStatement(el){
 const id=Number(el.querySelector('#supplierStatementSelect').value),from=el.querySelector('#supplierStatementFrom').value,to=el.querySelector('#supplierStatementTo').value;
 if(!id){toast('Sélectionnez un fournisseur.',true);return}
 // Ouvrir la fenêtre directement dans le clic utilisateur : les navigateurs mobiles bloquent
 // généralement window.open lorsqu'il est appelé après une requête asynchrone.
 const w=window.open('','_blank');
 if(!w){toast('Autorisez les fenêtres contextuelles pour imprimer le relevé.',true);return}
 w.document.write('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Préparation du relevé fournisseur</title><body style="font:14px Arial;padding:24px">Préparation du relevé…</body></html>');
 Promise.all([api('/api/suppliers/balances'),api('/api/purchases'),api('/api/supplier-payments'),api('/api/settings')]).then(([ss,pp,pa,settings])=>{
  const supplier=ss.find(x=>Number(x.id)===id);if(!supplier)throw new Error('Fournisseur introuvable.');
  if(from&&to&&from>to)throw new Error('La date de début doit précéder la date de fin.');
  const inRange=d=>(!from||String(d).slice(0,10)>=from)&&(!to||String(d).slice(0,10)<=to);
  const purchases=pp.filter(x=>Number(x.supplier_id)===id&&inRange(x.created_at));
  const payments=pa.filter(x=>Number(x.supplier_id)===id&&inRange(x.created_at));
  const purchaseRows=purchases.map(x=>'<tr><td>'+new Date(x.created_at).toLocaleDateString('fr-FR')+'</td><td>'+esc(x.reference||'—')+'</td><td>'+money(x.total)+'</td><td>'+money(x.paid)+'</td><td>'+money(Math.max(0,Number(x.total)-Number(x.paid)))+'</td></tr>').join('')||'<tr><td colspan="5">Aucun achat sur cette période.</td></tr>';
  const paymentRows=payments.map(x=>'<tr><td>'+new Date(x.created_at).toLocaleDateString('fr-FR')+'</td><td>'+money(x.amount)+'</td><td>'+esc(x.payment_method||'—')+'</td><td>'+esc(x.note||'—')+'</td></tr>').join('')||'<tr><td colspan="4">Aucun règlement sur cette période.</td></tr>';
  const totalPurchases=purchases.reduce((n,x)=>n+Number(x.total||0),0),totalPaid=purchases.reduce((n,x)=>n+Number(x.paid||0),0),totalPayments=payments.reduce((n,x)=>n+Number(x.amount||0),0);
  w.document.open();
  w.document.write('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Relevé fournisseur</title><style>@page{size:A4 portrait;margin:14mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;padding:0;color:#17283c;line-height:1.5;overflow-wrap:anywhere}h1{color:#173b66}table{width:100%;border-collapse:collapse;margin:16px 0 24px}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}td,th{padding:8px;border:1px solid #dce3eb;text-align:left}th{background:#f1f5f9}.summary{display:flex;gap:24px;flex-wrap:wrap;padding:12px;background:#f5f8fc}</style></head><body><h1>'+esc(settings.legal_name||settings.name||'Entreprise')+'</h1><h2>Relevé fournisseur : '+esc(supplier.name)+'</h2><p>Édité le : '+new Date().toLocaleString('fr-FR')+'<br>Période : '+esc(from||'Début')+' au '+esc(to||'Aujourd’hui')+'</p><div class="summary"><span>Total des achats : <b>'+money(totalPurchases)+'</b></span><span>Payé à l’achat : <b>'+money(totalPaid)+'</b></span><span>Règlements séparés : <b>'+money(totalPayments)+'</b></span><span>Solde actuel : <b>'+money(supplier.balance)+'</b></span></div><h3>Achats</h3><table><tr><th>Date</th><th>Référence</th><th>Total</th><th>Payé à l’achat</th><th>Reste</th></tr>'+purchaseRows+'</table><h3>Règlements et avances</h3><table><tr><th>Date</th><th>Montant</th><th>Mode</th><th>Note / référence</th></tr>'+paymentRows+'</table><script>window.onload=()=>window.print()<\/script></body></html>');
  w.document.close();
 }).catch(err=>{try{w.close()}catch(_){}toast(err.message,true)});
}
async function exportSupplierPayments(el){
 try{const [payments,from,to]=await Promise.all([api('/api/supplier-payments'),Promise.resolve(el.querySelector('#supplierStatementFrom').value),Promise.resolve(el.querySelector('#supplierStatementTo').value)]);const inRange=d=>(!from||d>=from)&&(!to||d<=to);const rows=[['Date','Fournisseur','Montant GNF','Mode','Note'],...payments.filter(x=>inRange(String(x.created_at).slice(0,10))).map(x=>[new Date(x.created_at).toLocaleString('fr-FR'),x.supplier_name,x.amount,x.payment_method||'',x.note||''])];const csv=rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\\r\n');const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='reglements-fournisseurs.csv';a.click();URL.revokeObjectURL(url);toast('Export des règlements prêt.')}catch(e){toast(e.message,true)}
}
const supplierPreviousLoad=loadModule;
loadModule=async function(page){
 const result=await supplierPreviousLoad(page);
 if(page!=='suppliers')return result;
 const el=document.getElementById('suppliersPage');
 try{
  const [ss,pp,pa]=await Promise.all([api('/api/suppliers/balances'),api('/api/purchases'),api('/api/supplier-payments')]);
  const sum=(key)=>ss.reduce((n,x)=>n+Number(x[key]||0),0);
  el.querySelector('#supplierStatCount').textContent=ss.length;
  el.querySelector('#supplierStatPurchases').textContent=money(sum('purchases_total'));
  el.querySelector('#supplierStatPaid').textContent=money(sum('payments_total'));
  el.querySelector('#supplierStatDebt').textContent=money(sum('balance'));
  const row=x=>'<tr><td>'+esc(x.name)+'</td><td>'+money(x.purchases_total)+'</td><td>'+money(x.payments_total)+'</td><td>'+(Number(x.balance)>0?money(x.balance):Number(x.advance)>0?'Avance : '+money(x.advance):'Soldé')+'</td><td><button type="button" class="secondary small" data-supplier-detail="'+x.id+'">Ouvrir la fiche</button></td></tr>';
  el.querySelector('#supplierHomeRows').innerHTML=ss.slice(0,8).map(row).join('')||'<tr><td colspan="5">Aucun fournisseur enregistré.</td></tr>';
  el.querySelector('#supplierDirectoryRows').innerHTML=ss.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+esc(x.phone||'—')+'</td><td>'+esc(x.email||'—')+'</td><td>'+money(x.purchases_total)+'</td><td>'+money(x.payments_total)+'</td><td>'+(Number(x.balance)>0?money(x.balance):Number(x.advance)>0?'Avance : '+money(x.advance):'Soldé')+'</td><td><button type="button" class="secondary small" data-supplier-detail="'+x.id+'">Détails</button> <button type="button" class="secondary small" data-archive-type="Fournisseur" data-archive-id="'+x.id+'">Corbeille</button></td></tr>').join('')||'<tr><td colspan="7">Aucun fournisseur enregistré.</td></tr>';
  const options=ss.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('')||'<option value="">Aucun fournisseur</option>';
  el.querySelector('#supplierSelect').innerHTML=options;el.querySelector('#supplierStatementSelect').innerHTML=options;
  el.querySelector('#supplierPaymentsRows').innerHTML=pa.map(x=>'<tr><td>'+new Date(x.created_at).toLocaleString('fr-FR')+'</td><td>'+esc(x.supplier_name||'—')+'</td><td>'+money(x.amount)+'</td><td>'+esc(x.payment_method||'—')+'</td><td>'+esc(x.note||'—')+'</td><td>'+(x.purchase_id?'Achat':'Règlement direct')+'</td></tr>').join('');
  el.querySelector('#supplierPaymentsEmpty').classList.toggle('hidden',pa.length>0);
  el.querySelector('#supplierDebtTotal').textContent=money(sum('balance'));el.querySelector('#supplierAdvanceTotal').textContent=money(sum('advance'));
  el.querySelector('#supplierDebtsRows').innerHTML=ss.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+money(x.purchases_total)+'</td><td>'+money(x.payments_total)+'</td><td>'+money(x.balance)+'</td><td>'+money(x.advance)+'</td><td>'+(Number(x.balance)>0?'À régler':Number(x.advance)>0?'Créditeur':'Soldé')+'</td><td><button type="button" class="secondary small" data-supplier-detail="'+x.id+'">Consulter</button></td></tr>').join('')||'<tr><td colspan="7">Aucun compte fournisseur.</td></tr>';
  const purchaseTotal=pp.reduce((n,x)=>n+Number(x.total||0),0),paymentTotal=pa.reduce((n,x)=>n+Number(x.amount||0),0);
  el.querySelector('#supplierControlSummary').innerHTML='<p>Achats recensés : <b>'+money(purchaseTotal)+'</b></p><p>Règlements recensés : <b>'+money(paymentTotal)+'</b></p><p>Fournisseurs avec une dette : <b>'+ss.filter(x=>Number(x.balance)>0).length+'</b></p><p>Fournisseurs avec une avance : <b>'+ss.filter(x=>Number(x.advance)>0).length+'</b></p><p class="muted">Les totaux affichés sont calculés à partir des données enregistrées dans l’entreprise. Aucun paiement n’est créé par cet écran.</p>';
 }catch(e){toast('Impossible de charger le tableau de bord fournisseurs : '+e.message,true)}
 return result;
};


// Espace Clients : les sommes affichées sont des créances à recevoir, jamais des dettes fournisseurs.
const customerBaseEnsure=ensureModulePage;
ensureModulePage=function(page){
 const el=customerBaseEnsure(page);
 if(page==='customers'&&!el.dataset.customerWorkspaceWired){
  el.dataset.customerWorkspaceWired='1';
  const show=view=>{
   el.querySelectorAll('[data-customer-panel]').forEach(p=>p.classList.toggle('hidden',p.dataset.customerPanel!==view));
   el.querySelectorAll('[data-customer-view]').forEach(b=>{const active=b.dataset.customerView===view;b.classList.toggle('primary',active);b.classList.toggle('secondary',!active)});
   el.dataset.customerView=view;
  };
  el.addEventListener('click',async e=>{
   const nav=e.target.closest('[data-customer-view]');if(nav){show(nav.dataset.customerView);return}
   if(e.target.closest('[data-customer-close-detail]')){el.querySelector('#customerDetailPanel').classList.add('hidden');return}
   const detail=e.target.closest('[data-customer-detail]');if(detail){try{show('directory');await showCustomerDetail(el,Number(detail.dataset.customerDetail))}catch(err){toast(err.message,true)}return}
   const pay=e.target.closest('[data-customer-pay]');if(pay){openCustomerPaymentDialog(el,Number(pay.dataset.customerPay),Number(pay.dataset.remaining));return}
   if(e.target.closest('[data-customer-payment-close]')){closeCustomerPaymentDialog(el);return}
  });
  el.querySelector('#customerRefresh').onclick=()=>loadModule('customers');
  el.querySelector('#customerRange').onchange=()=>{const custom=el.querySelector('#customerRange').value==='custom';el.querySelector('#customerFromWrap').classList.toggle('hidden',!custom);el.querySelector('#customerToWrap').classList.toggle('hidden',!custom)};
  el.querySelector('#customerDirectorySearch').oninput=e=>filterCustomerRows(el,'#customerDirectoryRows',e.target.value);
  el.querySelector('#customerPaymentsSearch').oninput=e=>filterCustomerRows(el,'#customerPaymentsRows',e.target.value);
  el.querySelector('#customerDebtSearch').oninput=e=>filterCustomerRows(el,'#customerDebtRows',e.target.value);
  el.querySelector('#customerPaymentsRefresh').onclick=()=>loadCustomerPayments(el);
  el.querySelector('#customerPrintStatement').onclick=()=>printCustomerStatement(el);
  el.querySelector('#customerExportPayments').onclick=()=>exportCustomerPayments(el);
 }
 return el;
};
function ensureCustomerPaymentDialog(el){
 let dialog=el.querySelector('[data-customer-payment-dialog]');if(dialog)return dialog;
 dialog=document.createElement('div');dialog.className='customer-payment-backdrop hidden';dialog.dataset.customerPaymentDialog='';
 dialog.innerHTML='<form class="customer-payment-dialog" data-customer-payment-form><div class="section-heading"><div><p class="eyebrow blue">ENCAISSEMENT CLIENT</p><h2>Enregistrer un règlement</h2><p class="muted" data-customer-payment-balance></p></div><button type="button" class="secondary small" data-customer-payment-close aria-label="Fermer">Fermer</button></div><input type="hidden" name="invoiceId"><label>Montant reçu (GNF)<input name="amount" type="number" min="1" step="1" required inputmode="numeric"></label><label>Mode de paiement<select name="method" required><option>Espèces</option><option>Orange Money</option><option>MTN Mobile Money</option><option>Visa</option><option>Mastercard</option><option>Virement</option><option>Autre</option></select></label><label>Note / référence<input name="note" maxlength="500" value="Règlement reçu depuis la rubrique Clients"></label><div class="form-actions"><button type="button" class="secondary" data-customer-payment-close>Annuler</button><button type="submit" class="primary">Confirmer le règlement</button></div><p class="muted" data-customer-payment-feedback role="status"></p></form>';
 el.append(dialog);
 // Gestion prioritaire de la fermeture : capture avant les autres écouteurs,
 // y compris sur mobile. La fermeture retire le formulaire du DOM.
 dialog.addEventListener('click',e=>{
  const closeButton=e.target instanceof Element?e.target.closest('[data-customer-payment-close]'):null;
  if(closeButton||e.target===dialog){
   e.preventDefault();
   e.stopImmediatePropagation();
   closeCustomerPaymentDialog(el);
  }
 },true);
 dialog.addEventListener('pointerup',e=>{
  const closeButton=e.target instanceof Element?e.target.closest('[data-customer-payment-close]'):null;
  if(closeButton){
   e.preventDefault();
   e.stopImmediatePropagation();
   closeCustomerPaymentDialog(el);
  }
 },true);
 dialog.querySelectorAll('[data-customer-payment-close]').forEach(button=>{button.type='button'});
 if(!dialog.dataset.escapeBound){
  dialog.dataset.escapeBound='1';
  dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();closeCustomerPaymentDialog(el)}});
 }
 const form=dialog.querySelector('form');
 form.addEventListener('submit',async e=>{
  e.preventDefault();const submit=form.querySelector('[type="submit"]');if(submit.disabled)return;
  const invoiceId=Number(form.elements.invoiceId.value),amount=Number(form.elements.amount.value),remaining=Number(form.dataset.remaining);
  if(!Number.isInteger(amount)||amount<=0||amount>remaining){toast('Saisissez un montant entier positif ne dépassant pas le reste dû.',true);return}
  const payload={amount,method:form.elements.method.value,note:form.elements.note.value.trim()};
  const fingerprint=JSON.stringify({invoiceId,...payload});
  if(form.dataset.fingerprint!==fingerprint){form.dataset.fingerprint=fingerprint;form.dataset.requestKey=window.crypto?.randomUUID?.()||('cpay-'+Date.now()+'-'+Math.random().toString(36).slice(2));}
  payload.requestKey=form.dataset.requestKey;submit.disabled=true;submit.textContent='Enregistrement…';
  try{
   await api('/api/invoices/'+invoiceId+'/payments',{method:'POST',body:JSON.stringify(payload)});
   delete form.dataset.fingerprint;delete form.dataset.requestKey;closeCustomerPaymentDialog(el);
   toast('Encaissement client enregistré.');await loadModule('customers');
   if(el.dataset.customerView==='directory'&&el.dataset.customerSelected)await showCustomerDetail(el,Number(el.dataset.customerSelected));
  }catch(err){toast(err.message,true);form.querySelector('[data-customer-payment-feedback]').textContent=err.message}
  finally{submit.disabled=false;submit.textContent='Confirmer le règlement'}
 });
 return dialog;
}
function openCustomerPaymentDialog(el,invoiceId,remaining){
 if(!Number.isInteger(invoiceId)||invoiceId<=0||!Number.isFinite(remaining)||remaining<=0){toast('Facture ou solde à recevoir invalide.',true);return}
 const dialog=ensureCustomerPaymentDialog(el),form=dialog.querySelector('form');
 form.reset();form.elements.invoiceId.value=String(invoiceId);form.elements.amount.max=String(remaining);form.elements.amount.value=String(remaining);form.dataset.remaining=String(remaining);delete form.dataset.fingerprint;delete form.dataset.requestKey;
 dialog.querySelector('[data-customer-payment-balance]').textContent='Reste à recevoir : '+money(remaining);
 dialog.querySelector('[data-customer-payment-feedback]').textContent='';
 dialog.classList.remove('hidden');form.elements.amount.focus();
}
function closeCustomerPaymentDialog(el){const dialog=el.querySelector('[data-customer-payment-dialog]');if(dialog){dialog.classList.add('hidden');dialog.remove();}}
function filterCustomerRows(el,selector,q){const term=String(q||'').trim().toLocaleLowerCase('fr');el.querySelectorAll(selector+' tr').forEach(tr=>tr.hidden=!tr.textContent.toLocaleLowerCase('fr').includes(term))}
function customerDate(d){return d?new Date(d).toLocaleString('fr-FR'):'—'}
function customerAge(d){if(!d)return '—';const days=Math.max(0,Math.floor((Date.now()-new Date(d).getTime())/86400000));return days+' jour(s)'}
function customerDateOnly(d){return d?new Date(String(d).slice(0,10)+'T00:00:00').toLocaleDateString('fr-FR'):'Non définie'}
function customerLate(d){if(!d)return 'Non définie';const due=new Date(String(d).slice(0,10)+'T00:00:00');const days=Math.floor((new Date().setHours(0,0,0,0)-due.getTime())/86400000);return days>0?days+' jour(s) de retard':days===0?'Échéance aujourd’hui':'À venir'}
async function showCustomerDetail(el,id){
 const account=await api('/api/customers/'+id+'/account');el.dataset.customerSelected=String(id);
 el.querySelector('#customerDetailName').textContent=account.customer.name;
 el.querySelector('#customerDetailContact').textContent=[account.customer.phone,account.customer.email,account.customer.address].filter(Boolean).join(' · ')||'Aucune coordonnée renseignée';
 el.querySelector('#customerDetailSales').textContent=money(account.total);el.querySelector('#customerDetailPaid').textContent=money(account.paid);el.querySelector('#customerDetailBalance').textContent=money(account.balance);
 const from=el.querySelector('#customerDetailFrom').value,to=el.querySelector('#customerDetailTo').value;
 const invoices=account.invoices.filter(x=>(!from||String(x.created_at).slice(0,10)>=from)&&(!to||String(x.created_at).slice(0,10)<=to));
 el.querySelector('#customerDetailInvoices').innerHTML=invoices.map(x=>'<tr><td>'+customerDate(x.created_at)+'</td><td>'+esc(x.invoice_no)+'</td><td>'+money(x.total)+'</td><td>'+money(x.paid)+'</td><td>'+money(Math.max(0,Number(x.total)-Number(x.paid)))+'</td><td>'+customerDateOnly(x.due_date)+'</td><td>'+customerAge(x.created_at)+'</td><td>'+(Number(x.total)>Number(x.paid)?'<button type="button" class="primary small" data-customer-pay="'+x.id+'" data-remaining="'+(Number(x.total)-Number(x.paid))+'">Encaisser</button>':'<span class="muted">Soldée</span>')+'</td></tr>').join('')||'<tr><td colspan="8">Aucune facture sur cette période.</td></tr>';
 el.querySelector('#customerDetailPanel').classList.remove('hidden');el.querySelector('#customerDetailPanel').scrollIntoView({behavior:'smooth',block:'start'});
}
async function loadCustomerPayments(el){
 const params=new URLSearchParams();const from=el.querySelector('#customerPaymentsFrom').value,to=el.querySelector('#customerPaymentsTo').value;if(from)params.set('from',from);if(to)params.set('to',to);
 const rows=await api('/api/customer-payments'+(params.size?'?'+params.toString():''));
 el.querySelector('#customerPaymentsRows').innerHTML=rows.map(x=>'<tr><td>'+customerDate(x.created_at)+'</td><td>'+esc(x.customer_name||'—')+'</td><td>'+esc(x.invoice_no)+'</td><td>'+money(x.amount)+'</td><td>'+esc(x.method||'—')+'</td><td>'+esc(x.note||'—')+'</td></tr>').join('');
 el.querySelector('#customerPaymentsEmpty').classList.toggle('hidden',rows.length>0);return rows;
}
const customerPreviousLoad=loadModule;
loadModule=async function(page){
 const result=await customerPreviousLoad(page);if(page!=='customers')return result;
 const el=document.getElementById('customersPage');try{
  const [summary,invoices,payments]=await Promise.all([api('/api/customers/summary'),api('/api/customers/invoices'),api('/api/customer-payments')]);
  const range=el.querySelector('#customerRange').value,now=new Date(),start=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  if(range==='month')start.setDate(1);else if(range==='year'){start.setMonth(0,1)}else if(range==='all')start.setTime(0);
  const from=range==='custom'?el.querySelector('#customerFrom').value:(range==='all'?'':start.toISOString().slice(0,10));
  const to=range==='custom'?el.querySelector('#customerTo').value:now.toISOString().slice(0,10);
  const inRange=d=>(!from||String(d).slice(0,10)>=from)&&(!to||String(d).slice(0,10)<=to);
  const periodInvoices=invoices.filter(x=>!x.cancelled_at&&inRange(x.created_at));
  const periodPayments=payments.filter(x=>inRange(x.created_at));
  el.querySelector('#customerStatCount').textContent=summary.length;
  el.querySelector('#customerStatSales').textContent=money(periodInvoices.reduce((n,x)=>n+Number(x.total||0),0));
  el.querySelector('#customerStatInvoices').textContent=periodInvoices.length+' facture(s)';
  el.querySelector('#customerStatPaid').textContent=money(periodPayments.reduce((n,x)=>n+Number(x.amount||0),0));
  const debtRows=invoices.filter(x=>!x.cancelled_at&&Number(x.total)>Number(x.paid)).map(x=>({...x,customer_name:x.customer_name||'Client comptoir'}));
  el.querySelector('#customerStatDebt').textContent=money(debtRows.reduce((n,x)=>n+Number(x.total||0)-Number(x.paid||0),0));
  const byName=new Map(summary.map(x=>[String(x.name).trim().toLocaleLowerCase('fr'),x]));
  const renderCustomer=x=>'<tr><td>'+esc(x.name)+'</td><td>'+customerDate(x.last_invoice_at)+'</td><td>'+money(x.total)+'</td><td>'+money(x.paid)+'</td><td>'+money(x.balance)+'</td><td><button type="button" class="secondary small" data-customer-detail="'+x.id+'">Ouvrir la fiche</button></td></tr>';
  el.querySelector('#customerHomeRows').innerHTML=summary.filter(x=>Number(x.balance)>0).slice(0,12).map(renderCustomer).join('')||'<tr><td colspan="6">Aucune créance client en cours.</td></tr>';
  el.querySelector('#customerDirectoryRows').innerHTML=summary.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+esc(x.phone||'—')+'</td><td>'+esc(x.email||'—')+'</td><td>'+customerDate(x.created_at)+'</td><td>'+money(x.total)+'</td><td>'+money(x.paid)+'</td><td>'+money(x.balance)+'</td><td><button type="button" class="secondary small" data-customer-detail="'+x.id+'">Fiche</button> <button type="button" class="secondary small" data-archive-type="Client" data-archive-id="'+x.id+'">Corbeille</button></td></tr>').join('')||'<tr><td colspan="8">Aucun client enregistré.</td></tr>';
  const options=summary.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('')||'<option value="">Aucun client</option>';el.querySelector('#customerStatementSelect').innerHTML=options;
  el.querySelector('#customerDebtRows').innerHTML=debtRows.map(x=>{const c=byName.get(String(x.customer_name).trim().toLocaleLowerCase('fr'));return '<tr><td>'+esc(x.customer_name)+'</td><td>'+esc(x.invoice_no)+'</td><td>'+customerDate(x.created_at)+'</td><td>'+money(x.total)+'</td><td>'+money(x.paid)+'</td><td>'+money(Number(x.total)-Number(x.paid))+'</td><td>'+customerDateOnly(x.due_date)+'</td><td>'+customerLate(x.due_date)+'</td><td><button type="button" class="primary small" data-customer-pay="'+x.id+'" data-remaining="'+(Number(x.total)-Number(x.paid))+'">Enregistrer un règlement</button>'+(c?' <button type="button" class="secondary small" data-customer-detail="'+c.id+'">Fiche</button>':'')+'</td></tr>'}).join('')||'<tr><td colspan="9">Aucune facture impayée.</td></tr>';
  // Les actions des lignes sont liées directement après chaque rendu pour rester fiables
  // même lorsque les tableaux sont reconstruits dynamiquement sur mobile.
  el.querySelectorAll('[data-customer-pay]').forEach(button=>{
   button.onclick=e=>{e.preventDefault();e.stopPropagation();openCustomerPaymentDialog(el,Number(button.dataset.customerPay),Number(button.dataset.remaining));};
  });
  el.querySelectorAll('[data-customer-detail]').forEach(button=>{
   button.onclick=async e=>{e.preventDefault();e.stopPropagation();try{el.querySelector('[data-customer-view="directory"]')?.click();await showCustomerDetail(el,Number(button.dataset.customerDetail));}catch(err){toast(err.message,true);}};
  });
  el.querySelector('#customerDebtTotal').textContent=money(debtRows.reduce((n,x)=>n+Number(x.total)-Number(x.paid),0));
  el.querySelector('#customerDebtorCount').textContent=new Set(debtRows.map(x=>String(x.customer_name).toLocaleLowerCase('fr'))).size;
  el.querySelector('#customerPaymentsRows').innerHTML=payments.map(x=>'<tr><td>'+customerDate(x.created_at)+'</td><td>'+esc(x.customer_name||'—')+'</td><td>'+esc(x.invoice_no)+'</td><td>'+money(x.amount)+'</td><td>'+esc(x.method||'—')+'</td><td>'+esc(x.note||'—')+'</td></tr>').join('');
  el.querySelector('#customerPaymentsEmpty').classList.toggle('hidden',payments.length>0);
  const customerSales=summary.reduce((n,x)=>n+Number(x.total||0),0),customerPaid=summary.reduce((n,x)=>n+Number(x.paid||0),0),customerDebt=summary.reduce((n,x)=>n+Number(x.balance||0),0);
  el.querySelector('#customerControlSummary').innerHTML='<p>Ventes facturées aux clients répertoriés : <b>'+money(customerSales)+'</b></p><p>Encaissements comptabilisés : <b>'+money(customerPaid)+'</b></p><p>Créances calculées : <b>'+money(customerDebt)+'</b></p><p>Factures non soldées : <b>'+debtRows.length+'</b></p><p class="muted">Les encaissements proviennent du registre unique des paiements de factures. Les règlements initiaux et partiels ne sont pas recréés par cette rubrique.</p>';
  el.querySelector('#customerPaymentsFrom').onchange=()=>loadCustomerPayments(el).catch(e=>toast(e.message,true));el.querySelector('#customerPaymentsTo').onchange=()=>loadCustomerPayments(el).catch(e=>toast(e.message,true));
  el.querySelector('#customerDetailFrom').onchange=()=>{const id=Number(el.dataset.customerSelected);if(id)showCustomerDetail(el,id).catch(e=>toast(e.message,true))};el.querySelector('#customerDetailTo').onchange=()=>{const id=Number(el.dataset.customerSelected);if(id)showCustomerDetail(el,id).catch(e=>toast(e.message,true))};
  const closeCustomerDetail=el.querySelector('[data-customer-close-detail]');if(closeCustomerDetail)closeCustomerDetail.onclick=e=>{e.preventDefault();e.stopPropagation();el.querySelector('#customerDetailPanel')?.classList.add('hidden');};
  if(el.dataset.customerView)el.querySelector('[data-customer-view="'+el.dataset.customerView+'"]')?.click();
 }catch(e){toast('Impossible de charger la gestion des clients : '+e.message,true)}
 return result;
};
async function printCustomerStatement(el){
 let w=null;
 try{
  const id=Number(el.querySelector('#customerStatementSelect').value);if(!id)throw new Error('Sélectionnez un client.');
  const from=el.querySelector('#customerStatementFrom').value,to=el.querySelector('#customerStatementTo').value;
  if(from&&to&&from>to)throw new Error('La date de début doit précéder la date de fin.');
  w=window.open('','_blank');if(!w)throw new Error('Autorisez les fenêtres contextuelles pour imprimer le relevé.');
  w.document.write('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Préparation du relevé client</title><body style="font:14px Arial;padding:24px">Préparation du relevé…</body></html>');
  const [account,settings]=await Promise.all([api('/api/customers/'+id+'/account'),api('/api/settings')]);
  const inRange=d=>(!from||String(d).slice(0,10)>=from)&&(!to||String(d).slice(0,10)<=to);
  const inv=account.invoices.filter(x=>inRange(x.created_at)),pay=account.payments.filter(x=>inRange(x.created_at));
  const escRows=inv.map(x=>'<tr><td>'+customerDate(x.created_at)+'</td><td>Facture '+esc(x.invoice_no)+'<br><small>Échéance : '+customerDateOnly(x.due_date)+'</small></td><td>'+money(x.total)+'</td><td>—</td></tr>').concat(pay.map(x=>'<tr><td>'+customerDate(x.created_at)+'</td><td>Encaissement · '+esc(x.invoice_no)+'</td><td>—</td><td>'+money(x.amount)+'</td></tr>')).join('')||'<tr><td colspan="4">Aucune opération sur cette période.</td></tr>';
  w.document.open();
  w.document.write('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Relevé client</title><style>@page{size:A4 portrait;margin:14mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#17283c;padding:0;line-height:1.5;overflow-wrap:anywhere}h1{color:#174579}table{width:100%;border-collapse:collapse;margin-top:20px}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}td,th{padding:9px;border:1px solid #dce3eb;text-align:left;vertical-align:top}</style></head><body><h1>'+esc(settings.legal_name||settings.name||'Entreprise')+'</h1><h2>Relevé de compte : '+esc(account.customer.name)+'</h2><p>Édité le : '+new Date().toLocaleString('fr-FR')+'<br>Période : '+esc(from||'Début')+' au '+esc(to||'Aujourd’hui')+'</p><p>Total facturé : '+money(account.total)+' · Total encaissé : '+money(account.paid)+' · Solde dû : <b>'+money(account.balance)+'</b></p><table><thead><tr><th>Date</th><th>Opération</th><th>Facturation</th><th>Encaissement</th></tr></thead><tbody>'+escRows+'</tbody></table><script>window.onload=()=>window.print()<\\/script></body></html>');
  w.document.close();
 }catch(e){try{w?.close()}catch(_){}toast(e.message,true)}
}
async function exportCustomerPayments(el){
 try{const params=new URLSearchParams(),from=el.querySelector('#customerStatementFrom').value,to=el.querySelector('#customerStatementTo').value;if(from)params.set('from',from);if(to)params.set('to',to);const rows=await api('/api/customer-payments'+(params.size?'?'+params.toString():''));const csv=[['Date','Client','Facture','Montant reçu GNF','Mode','Note'],...rows.map(x=>[new Date(x.created_at).toLocaleString('fr-FR'),x.customer_name,x.invoice_no,x.amount,x.method||'',x.note||''])].map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='encaissements-clients.csv';a.click();URL.revokeObjectURL(url);toast('Export des encaissements prêt.')}catch(e){toast(e.message,true)}
}


function setupSectorPickers(){
 const forms=[document.getElementById("registerForm"),document.getElementById("workspaceCreateForm")].filter(Boolean);
 forms.forEach(form=>{
  const select=form.querySelector('select[name="businessType"]');
  if(!select)return;
  if(!Array.from(select.options).some(option=>option.value==="")){
   const placeholder=document.createElement("option");
   placeholder.value="";placeholder.textContent="Choisissez un secteur";placeholder.disabled=true;
   select.insertBefore(placeholder,select.firstChild);
  }
  if(!form.dataset.sectorPickerReady){
   select.value="";
   form.classList.add("sector-step");
   const intro=form.querySelector(".sector-picker-intro");
   if(intro){
    intro.textContent="Choisissez le domaine qui correspond le mieux à votre activité.";
    intro.setAttribute("aria-live","polite");
   }
   const progress=document.createElement("div");
   progress.className="sector-progress";
   progress.setAttribute("aria-label","Progression du formulaire");
   progress.innerHTML='<span class="sector-progress-step active"><b>1</b><span>Secteur</span></span><i></i><span class="sector-progress-step"><b>2</b><span>Entreprise</span></span>';
   const picker=form.querySelector(".sector-picker");
   if(picker)picker.before(progress);
   form.dataset.sectorPickerReady="true";
  }
 });
 document.addEventListener("click",event=>{
  const card=event.target.closest("[data-sector-choice]");
  if(!card)return;
  const form=card.closest("#registerForm,#workspaceCreateForm");
  if(!form)return;
  const select=form.querySelector('select[name="businessType"]');
  if(!select)return;
  select.value=card.dataset.sectorChoice;
  form.querySelectorAll("[data-sector-choice]").forEach(item=>{
   const selected=item===card;
   item.setAttribute("aria-pressed",selected?"true":"false");
   item.classList.toggle("selected",selected);
  });
  form.classList.remove("sector-step");
  const heading=form.querySelector(".sector-picker-intro");
  const sectorName=card.querySelector("strong")?.textContent?.trim()||"Secteur";
  if(heading)heading.textContent=sectorName+" sélectionné. Vous pouvez modifier ce choix ou renseigner les informations de votre commerce.";
  form.querySelectorAll(".sector-progress-step").forEach((step,index)=>{
   step.classList.toggle("active",index===1);
   step.classList.toggle("complete",index===0);
  });
 });
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",setupSectorPickers,{once:true});else setupSectorPickers();
