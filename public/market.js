const $=id=>document.getElementById(id);
const money=value=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:0}).format(Number(value)||0)+" GNF";
const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const sectorNames={food_retail:"Alimentation",fashion:"Mode et habillement",electronics:"Électronique",cosmetics:"Beauté et cosmétiques",construction:"Construction et matériaux",furniture:"Maison et équipement",automotive:"Automobile",general:"Commerce général"};
const statusNames={pending:"En attente de confirmation",accepted:"Demande acceptée par la boutique",contacted:"Boutique en contact avec vous",quoted:"Devis envoyé",declined:"Demande refusée",cancelled:"Annulée",completed:"Terminée"};
let cart=[];
let currentCustomerAccount=null;
let currentShopName="";
let productCache=new Map();
try{cart=JSON.parse(localStorage.getItem("ismaglobalMarketCart")||"[]");if(!Array.isArray(cart))cart=[];}catch(_){cart=[];}
function saveCart(){try{localStorage.setItem("ismaglobalMarketCart",JSON.stringify(cart));}catch(_){}}
async function getJson(url){const response=await fetch(url,{headers:{Accept:"application/json"},credentials:"omit"});if(!response.ok)throw new Error("Chargement impossible ("+response.status+")");return response.json();}
async function sendJson(url,body){const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},credentials:"omit",body:JSON.stringify(body)});let data={};try{data=await response.json();}catch(_){}if(!response.ok)throw new Error(data.error||"Envoi impossible ("+response.status+")");return data;}

async function shareMarket(){const slug=typeof currentShopSlug==="function"?currentShopSlug():"";const url=window.location.origin+(slug?shopUrl(slug):"/market");const title=slug?(currentShopName||"Boutique")+" — ISMAGLOBAL MARKET":"ISMAGLOBAL MARKET";const message=slug?"Découvrez la boutique "+(currentShopName||"")+" sur ISMAGLOBAL MARKET.":"Découvrez librement les boutiques, produits et services sur ISMAGLOBAL MARKET.";const shareData={title,text:message,url};try{if(navigator.share){await navigator.share(shareData);$("marketStatus").textContent=slug?"Merci d’avoir partagé cette boutique.":"Merci d’avoir partagé ISMAGLOBAL MARKET.";}else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);$("marketStatus").textContent=slug?"Lien de la boutique copié.":"Lien ISMAGLOBAL MARKET copié. Vous pouvez le partager.";}else{const field=document.createElement("textarea");field.value=url;field.setAttribute("readonly","");field.style.position="absolute";field.style.left="-9999px";document.body.appendChild(field);field.select();const copied=document.execCommand("copy");field.remove();$("marketStatus").textContent=copied?"Lien copié. Vous pouvez le partager.":"Copiez ce lien : "+url;}}catch(error){if(error.name!=="AbortError")$("marketStatus").textContent="Partage indisponible. Lien : "+url;}}
$("marketShareButton")?.addEventListener("click",shareMarket);

function customerStatus(message,isError=false){const el=$("customerAccountStatus");if(el){el.textContent=message||"";el.classList.toggle("error",Boolean(isError));}}
function renderCustomerProfile(customer){
  currentCustomerAccount=customer;
  document.querySelectorAll('a[href="/market/manage"]').forEach(link=>link.hidden=true);
  $("customerAuthPanel").hidden=true;$("customerProfilePanel").hidden=false;
  $("customerWelcome").textContent="Bonjour "+customer.name;$("customerEmail").textContent=customer.email;
  $("customerProfileName").value=customer.name||"";$("customerProfilePhone").value=customer.phone||"";
  if(customer.name){$("customerName").value=customer.name;$("serviceCustomerName").value=customer.name;}if(customer.phone){$("customerPhone").value=customer.phone;$("serviceCustomerPhone").value=customer.phone;}
}
function renderCustomerOrders(orders){
  $("customerOrders").innerHTML=orders.length?orders.map(o=>'<article class="customer-history-item"><b>'+escapeHtml(o.shop_name||"Boutique")+' · #'+o.id+'</b><span>'+escapeHtml(statusNames[o.status]||o.status)+'</span><small>'+new Date(o.created_at).toLocaleDateString("fr-FR")+' · '+money(o.subtotal_gnf)+'</small><ul>'+o.items.map(i=>'<li>'+escapeHtml(i.title)+' × '+i.quantity+'</li>').join("")+'</ul></article>').join(""):'<p class="muted">Aucune commande associée à ce compte pour le moment.</p>';
}
function renderCustomerRequests(requests){
  $("customerServiceRequests").innerHTML=requests.length?requests.map(r=>'<article class="customer-history-item"><b>'+escapeHtml(r.service_title)+' · '+escapeHtml(r.shop_name)+'</b><span>'+escapeHtml(statusNames[r.status]||r.status)+'</span><small>'+new Date(r.created_at).toLocaleDateString("fr-FR")+'</small><p>'+escapeHtml(r.customer_message||"")+'</p></article>').join(""):'<p class="muted">Aucune demande de service pour le moment.</p>';
}
async function loadCustomerPortal(){
  try{
    const profile=await getCustomerJson("/api/customer/me");renderCustomerProfile(profile.customer);document.querySelectorAll('a[href="/market/manage"]').forEach(link=>link.hidden=true);
    const [orders,requests]=await Promise.all([getCustomerJson("/api/customer/orders"),getCustomerJson("/api/customer/service-requests")]);
    renderCustomerOrders(orders.orders||[]);renderCustomerRequests(requests.requests||[]);
    return true;
  }catch(_){currentCustomerAccount=null;$("customerAuthPanel").hidden=false;$("customerProfilePanel").hidden=true;return false;}
}
$("customerLoginForm").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.submitter;button.disabled=true;
  try{const data=await sendCustomerJson("/api/login",Object.fromEntries(new FormData(event.currentTarget).entries()));
    if(data.user?.accountType!=="customer"){await fetch("/api/logout",{method:"POST",credentials:"include"});throw new Error("Cette adresse appartient à un compte entreprise. Utilisez l'espace de gestion ou créez un compte client avec une autre adresse e-mail.");}
    await loadCustomerPortal();customerStatus("Connexion à votre espace client réussie.");
  }catch(error){customerStatus(error.message,true);}finally{button.disabled=false;}
});
$("customerRegisterForm").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.submitter;button.disabled=true;
  try{const data=await sendCustomerJson("/api/customer/register",Object.fromEntries(new FormData(event.currentTarget).entries()));
    renderCustomerProfile(data.user);event.currentTarget.reset();renderCustomerOrders([]);renderCustomerRequests([]);
    customerStatus(data.message||"Compte client créé.");
  }catch(error){customerStatus(error.message,true);}finally{button.disabled=false;}
});
$("customerProfileForm").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.submitter;button.disabled=true;
  try{const result=await fetch("/api/customer/profile",{method:"PUT",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(event.currentTarget).entries()))});
    const data=await result.json();if(!result.ok)throw new Error(data.error||"Mise à jour impossible.");
    renderCustomerProfile(data.customer);customerStatus("Votre profil a été mis à jour.");
  }catch(error){customerStatus(error.message,true);}finally{button.disabled=false;}
});
$("customerLogout").addEventListener("click",async()=>{
  try{await fetch("/api/logout",{method:"POST",credentials:"include"});currentCustomerAccount=null;$("customerProfilePanel").hidden=true;$("customerAuthPanel").hidden=false;document.querySelectorAll('a[href="/market/manage"]').forEach(link=>link.hidden=false);customerStatus("Vous êtes déconnecté.");}
  catch(error){customerStatus("La déconnexion a échoué.",true);}
});


async function getCustomerJson(url){const response=await fetch(url,{headers:{Accept:"application/json"},credentials:"include"});let data={};try{data=await response.json();}catch(_){}if(!response.ok)throw new Error(data.error||"Chargement impossible ("+response.status+")");return data;}
async function sendCustomerJson(url,body){const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},credentials:"include",body:JSON.stringify(body)});let data={};try{data=await response.json();}catch(_){}if(!response.ok)throw new Error(data.error||"Envoi impossible ("+response.status+")");return data;}

function shopUrl(slug){return "/market/boutique/"+encodeURIComponent(String(slug||""));}
function shopCard(shop){return '<a class="shop-card" href="'+shopUrl(shop.slug)+'"><span class="shop-icon">'+(shop.logo_url?'<img loading="lazy" src="'+escapeHtml(shop.logo_url)+'" alt="" onerror="this.style.display=\'none\'">':"▦")+'</span><h3>'+escapeHtml(shop.name)+'</h3><p>'+escapeHtml(shop.description||sectorNames[shop.business_type]||"Commerce participant")+'</p><span class="shop-meta">'+escapeHtml(shop.city||"")+' · '+shop.published_products+' produit(s)</span></a>';}
function cartKey(listingId,variantId){return String(Number(listingId))+":"+String(Number(variantId)||0)}
function productCard(item){const listingId=Number(item.id??item.listing_id),variantId=Number(item.variant_id)||0,key=cartKey(listingId,variantId);productCache.set(key,item);const image='/api/market/listings/'+listingId+'/image'+(variantId?'?variantId='+variantId:'');const stock=variantId?item.variant_stock:item.stock,price=variantId?(item.variant_price_gnf??item.price_gnf):item.price_gnf;return '<article class="product-card '+(item.featured?'is-featured':'')+'"><div class="product-image"><img loading="lazy" src="'+image+'" alt="" onerror="this.style.display=\'none\';this.parentElement.textContent=\'▧\'"></div><div class="product-info"><h3>'+escapeHtml(item.title||"Produit")+'</h3>'+(variantId?'<p>Option : <b>'+escapeHtml(item.variant_label||item.variant_sku||"Variante")+'</b></p>':'')+(item.featured?'<span class="market-featured-label">À la une</span>':'')+'<p>'+escapeHtml(item.public_description||item.category||"Produit disponible")+' · '+escapeHtml(stock)+' disponible(s)</p><div class="price">'+money(price)+'</div><a class="product-shop" href="'+shopUrl(item.shop_slug||"")+'">'+escapeHtml(item.shop_name||"Voir la boutique")+' ↗</a><button class="add-cart" type="button" data-add-cart="'+key+'">Ajouter au panier</button></div></article>';}
function bindAddButtons(){document.querySelectorAll("[data-add-cart]").forEach(button=>button.onclick=()=>addToCart(button.dataset.addCart));}
function addToCart(key){const item=productCache.get(String(key));if(!item)return;const listingId=Number(item.id??item.listing_id),variantId=Number(item.variant_id)||0,current=cart.find(x=>cartKey(x.listingId,x.variantId)===cartKey(listingId,variantId));if(current)current.quantity=Math.min(100,current.quantity+1);else cart.push({listingId,variantId:variantId||null,quantity:1,title:item.title,variantLabel:item.variant_label||"",price:variantId?(item.variant_price_gnf??item.price_gnf):item.price_gnf,shopName:item.shop_name});saveCart();renderCart();$("marketStatus").textContent="Produit ajouté au panier.";}
function renderCart(){
 const count=cart.reduce((sum,item)=>sum+Number(item.quantity||0),0);
 $("cartCount").textContent=count;
 if($("headerCartCount"))$("headerCartCount").textContent=count;
 if($("sidebarCartCount"))$("sidebarCartCount").textContent=count;
 const button=$("checkoutButton");
 button.disabled=!cart.length;
 button.style.opacity=cart.length?"1":".55";
 const clear=$("clearCartButton");if(clear)clear.disabled=!cart.length;
 const root=$("cartItems");
 if(!cart.length){
  root.innerHTML='<div class="cart-empty"><span class="cart-empty-icon">🛒</span><h3>Votre panier est vide</h3><p>Parcourez le catalogue et ajoutez les produits qui vous intéressent.</p><button type="button" class="cart-browse" id="cartBrowseButton">Découvrir les produits</button></div>';
  const browse=$("cartBrowseButton");browse?.addEventListener("click",()=>window.marketShowView?.("productsSection"));
  $("cartSummary")?.remove();
  return;
 }
 const groups=new Map();
 cart.forEach(item=>{
  const key=cartKey(item.listingId,item.variantId),live=productCache.get(key);
  const title=live?.title||item.title||("Produit #"+item.listingId);
  const shop=live?.shop_name||item.shopName||"Boutique";
  const label=live?.variant_label||item.variantLabel||"";
  const price=Number((item.variantId?(live?.variant_price_gnf??live?.price_gnf):live?.price_gnf)??item.price??0);
  const stock=Number(item.variantId?live?.variant_stock:live?.stock);
  const entry={...item,key,title,shop,label,price,stock,hasStock:Number.isFinite(stock)&&live!=null};
  if(!groups.has(shop))groups.set(shop,[]);
  groups.get(shop).push(entry);
 });
 let total=0,units=0;
 root.innerHTML=Array.from(groups.entries()).map(([shop,items])=>{
  const subtotal=items.reduce((sum,item)=>sum+item.price*item.quantity,0);total+=subtotal;units+=items.reduce((sum,item)=>sum+item.quantity,0);
  return '<section class="cart-shop-group"><header class="cart-shop-head"><span class="cart-shop-icon">▣</span><div><small>BOUTIQUE</small><h3>'+escapeHtml(shop)+'</h3><p>'+items.length+' article(s)</p></div><strong>'+money(subtotal)+'</strong></header><div class="cart-shop-items">'+items.map(item=>{
   const stockNote=item.hasStock?'<small class="cart-stock">'+(item.stock>0?item.stock+' disponible(s)':'Stock indisponible')+'</small>':'';
   const maxed=item.hasStock&&item.quantity>=item.stock;
   return '<article class="cart-line"><img class="cart-item-image" loading="lazy" src="/api/market/listings/'+encodeURIComponent(item.listingId)+'/image'+(item.variantId?'?variantId='+encodeURIComponent(item.variantId):'')+'" alt="" onerror="this.style.display=\'none\'"><div class="cart-item-info"><h4>'+escapeHtml(item.title)+'</h4>'+(item.label?'<p class="cart-variant">Option : '+escapeHtml(item.label)+'</p>':'')+'<p class="cart-unit-price">'+money(item.price)+' / unité</p>'+stockNote+'</div><div class="cart-item-controls"><div class="cart-quantity"><button type="button" data-cart-minus="'+item.key+'" aria-label="Diminuer la quantité">−</button><b>'+item.quantity+'</b><button type="button" data-cart-plus="'+item.key+'" aria-label="Augmenter la quantité" '+(maxed?'disabled':'')+'>+</button></div><strong class="cart-item-total">'+money(item.price*item.quantity)+'</strong><button class="cart-remove" type="button" data-cart-remove="'+item.key+'">Retirer</button></div></article>';
  }).join("")+'</div></section>';
 }).join("");
 let summary=$("cartSummary");
 if(!summary){summary=document.createElement("div");summary.id="cartSummary";summary.className="cart-summary";$("checkoutForm").insertBefore(summary,$("checkoutForm").querySelector("h3"));}
 summary.innerHTML='<div class="cart-summary-title"><span>RÉCAPITULATIF</span><b>'+groups.size+' boutique(s)</b></div><div class="cart-summary-row"><span>Nombre d’articles</span><strong>'+units+'</strong></div><div class="cart-summary-row"><span>Produits</span><strong>'+money(total)+'</strong></div><div class="cart-summary-total"><span>Total estimatif</span><strong>'+money(total)+'</strong></div><p>Les frais de livraison éventuels seront confirmés par chaque boutique.</p>';
 root.querySelectorAll("[data-cart-minus]").forEach(b=>b.addEventListener("click",()=>changeQuantity(b.dataset.cartMinus,-1)));
 root.querySelectorAll("[data-cart-plus]").forEach(b=>b.addEventListener("click",()=>changeQuantity(b.dataset.cartPlus,1)));
 root.querySelectorAll("[data-cart-remove]").forEach(b=>b.addEventListener("click",()=>{cart=cart.filter(x=>cartKey(x.listingId,x.variantId)!==b.dataset.cartRemove);saveCart();renderCart();}));
}
function changeQuantity(key,delta){const item=cart.find(x=>cartKey(x.listingId,x.variantId)===key);if(!item)return;item.quantity+=delta;if(item.quantity<1)cart=cart.filter(x=>x!==item);if(item.quantity>100)item.quantity=100;saveCart();renderCart();}
async function loadShops(){const data=await getJson("/api/market/shops");$("shops").innerHTML=data.shops.length?data.shops.map(shopCard).join(""):'<p class="muted">Aucune boutique publique pour le moment.</p>';$("shopCount").textContent=data.shops.length+" boutique(s)";}
let listingParams={},listingOffset=0,listingRequest=0;
async function loadListings(params={},more=false){
 if(!more){listingParams=params;listingOffset=0;}
 const request=++listingRequest,query=new URLSearchParams({q:listingParams.q||"",sector:listingParams.sector||"",city:listingParams.city||"",limit:"60",offset:String(listingOffset)});
 const data=await getJson("/api/market/listings?"+query.toString());
 if(request!==listingRequest)return;
 const root=$("listings"),html=data.listings.map(productCard).join("");
 if(more)root.insertAdjacentHTML("beforeend",html);else root.innerHTML=html||'<p class="muted">Aucun produit publié ne correspond à cette recherche.</p>';
 listingOffset+=data.listings.length;
 let button=$("moreListings");
 if(!button){button=document.createElement("button");button.id="moreListings";button.type="button";button.className="add-cart";button.textContent="Voir plus de produits";root.after(button);button.addEventListener("click",async()=>{button.disabled=true;try{await loadListings({},true);}catch(error){$("marketStatus").textContent=error.message;}finally{button.disabled=false;}});}
 button.hidden=data.listings.length<60;
 $("listingCount").textContent=listingOffset+" résultat(s)"+(button.hidden?"":" affichés");
 bindAddButtons();renderCart();
}
function renderStorefrontHeader(shop){
  [document.querySelector(".hero"),document.querySelector(".market-benefits"),$("categories"),$("shopSection")].forEach(el=>{if(el)el.hidden=true;});
  let panel=$("publicStorefront");
  if(!panel){panel=document.createElement("section");panel.id="publicStorefront";panel.className="public-storefront";$("productsSection").before(panel);}
  const phone=String(shop.contact_phone||"").replace(/[^+0-9]/g,"");
  const wa=String(shop.contact_phone||"").replace(/\D/g,"");
  const cover=shop.cover_url?"background-image:linear-gradient(90deg,rgba(8,29,48,.84),rgba(8,29,48,.28)),url("+JSON.stringify(shop.cover_url)+");":"";
  const logo=shop.logo_url?'<img class="storefront-logo" src="'+escapeHtml(shop.logo_url)+'" alt="Logo de '+escapeHtml(shop.name)+'" onerror="this.style.display=\'none\'">':'<span class="storefront-logo storefront-logo-fallback">▦</span>';
  panel.innerHTML='<div class="storefront-cover" style="'+escapeHtml(cover)+'"><div class="storefront-identity">'+logo+'<div><p class="eyebrow">BOUTIQUE SUR ISMAGLOBAL MARKET</p><h1>'+escapeHtml(shop.name)+'</h1><p>'+escapeHtml(shop.city||"Guinée")+(shop.public_address?" · "+escapeHtml(shop.public_address):"")+'</p></div></div></div><div class="storefront-details"><div><p>'+escapeHtml(shop.description||"Bienvenue dans notre boutique. Découvrez nos produits disponibles.")+'</p><div class="storefront-tags">'+(shop.delivery_available?'<span>Livraison proposée</span>':"")+(shop.pickup_available?'<span>Retrait en boutique</span>':"")+(shop.business_type?'<span>'+escapeHtml(sectorNames[shop.business_type]||"Commerce")+'</span>':"")+'</div></div><div class="storefront-actions">'+(phone?'<a class="storefront-contact" href="tel:'+escapeHtml(phone)+'">Appeler la boutique</a>':"")+(wa?'<a class="storefront-whatsapp" href="https://wa.me/'+escapeHtml(wa)+'" target="_blank" rel="noopener">WhatsApp ↗</a>':"")+(shop.public_address?'<span class="storefront-address">⌖ '+escapeHtml(shop.public_address)+'</span>':"")+'</div></div><div class="storefront-toolbar"><span>Découvrez les produits de cette boutique</span><button type="button" id="storefrontProductsLink">Voir les produits ↓</button></div>';
  $("storefrontProductsLink").addEventListener("click",()=>$("productsSection").scrollIntoView({behavior:"smooth"}));
  document.body.classList.add("is-storefront");
}
async function loadShop(slug){const data=await getJson("/api/market/shops/"+encodeURIComponent(slug));$("shopSection").hidden=true;renderStorefrontHeader(data.shop);currentShopName=data.shop.name;$("marketShareButton").textContent="Partager cette boutique ↗";document.title=data.shop.name+" — ISMAGLOBAL MARKET";const canonical=document.querySelector('link[rel="canonical"]');if(canonical)canonical.href=window.location.origin+shopUrl(slug);$("heroTitle").textContent=data.shop.name;$("listingHeading").textContent="La boutique · "+data.shop.name;$("listings").innerHTML=data.products.length?data.products.map(productCard).join(""):'<p class="muted">Cette boutique n’a pas encore de produit disponible.</p>';$("listingCount").textContent=data.products.length+" produit(s)";$("marketStatus").textContent=[data.shop.city,data.shop.delivery_available?"Livraison proposée":"",data.shop.pickup_available?"Retrait possible":""].filter(Boolean).join(" · ");bindAddButtons();renderCart();}
let publicServices=[];
function currentShopSlug(){const pathMatch=location.pathname.match(/^\/market\/boutique\/([^/]+)\/?$/);return (pathMatch?decodeURIComponent(pathMatch[1]):new URLSearchParams(location.search).get("shop"))||"";}
async function loadServices(){const shop=currentShopSlug();const data=await getJson("/api/market/services?shop="+encodeURIComponent(shop));publicServices=data.services||[];$("serviceCount").textContent=publicServices.length+" prestation(s)";$("marketServices").innerHTML=publicServices.length?publicServices.map(s=>'<article class="service-card"><div class="service-symbol">✦</div><div class="service-content"><span class="service-category">'+escapeHtml(s.category||"Service")+'</span><h3>'+escapeHtml(s.title)+'</h3><p>'+escapeHtml(s.description||"Prestation proposée par "+s.shop_name)+'</p><b class="service-price">'+(s.pricing_mode==="quote"?"Sur devis":(s.pricing_mode==="from"?"À partir de ":"")+money(s.price_gnf))+'</b><small>'+escapeHtml(s.shop_name||"Prestataire")+(s.city?" · "+escapeHtml(s.city):"")+'</small><button type="button" data-request-service="'+s.id+'">Demander un devis / renseignement</button></div></article>').join(""):'<p class="muted">Aucun service publié pour le moment.</p>';$("marketServices").querySelectorAll("[data-request-service]").forEach(b=>b.addEventListener("click",()=>{const s=publicServices.find(x=>String(x.id)===b.dataset.requestService);if(!s)return;$("requestedServiceId").value=s.id;$("requestedServiceTitle").textContent=s.title+" — "+s.shop_name;$("serviceRequestForm").hidden=false;window.marketShowView?.("servicesSection");$("serviceRequestForm").scrollIntoView({behavior:"smooth",block:"center"});}));}
$("serviceRequestForm").addEventListener("submit",async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const servicePayload={serviceId:Number($("requestedServiceId").value),customerName:$("serviceCustomerName").value.trim(),customerPhone:$("serviceCustomerPhone").value.trim(),message:$("serviceCustomerMessage").value.trim()};const result=currentCustomerAccount?await sendCustomerJson("/api/customer/market/service-requests",servicePayload):await sendJson("/api/market/service-requests",servicePayload);$("marketStatus").textContent="Votre demande de prestation a été envoyée. Le prestataire vous contactera. Référence : #"+result.request.id;$("serviceRequestForm").reset();$("serviceRequestForm").hidden=true;await loadCustomerPortal();}catch(error){$("marketStatus").textContent=error.message;}finally{b.disabled=false;}});
function randomHex(bytes){const data=new Uint8Array(bytes);crypto.getRandomValues(data);return [...data].map(x=>x.toString(16).padStart(2,"0")).join("");}
$("deliveryMethod").addEventListener("change",()=>{$("deliveryAddressWrap").hidden=$("deliveryMethod").value!=="delivery";});
document.querySelectorAll("[data-sector-filter]").forEach(button=>button.addEventListener("click",async()=>{const sector=button.dataset.sectorFilter;$("sector").value=sector;document.querySelectorAll("[data-sector-filter]").forEach(item=>item.classList.toggle("active",item===button));try{await loadListings({sector});window.marketShowView?.("productsSection");}catch(error){$("marketStatus").textContent=error.message;}}));
$("searchForm").addEventListener("submit",async event=>{event.preventDefault();try{await loadListings({q:$("query").value,sector:$("sector").value,city:$("city").value});}catch(error){$("marketStatus").textContent=error.message;}});
$("checkoutForm").addEventListener("submit",async event=>{event.preventDefault();if(!cart.length)return;const customer={customerName:$("customerName").value.trim(),customerPhone:$("customerPhone").value.trim(),deliveryMethod:$("deliveryMethod").value,deliveryAddress:$("deliveryAddress").value.trim(),customerNote:$("customerNote").value.trim()};const items=cart.map(x=>({listingId:x.listingId,variantId:x.variantId||null,quantity:x.quantity}));const fingerprint=JSON.stringify({customer,items});let attempt=null;try{attempt=JSON.parse(localStorage.getItem("ismaglobalMarketCheckoutAttempt")||"null");}catch(_){}if(!attempt||attempt.fingerprint!==fingerprint){attempt={fingerprint,checkoutKey:randomHex(20),trackingToken:randomHex(32)};try{localStorage.setItem("ismaglobalMarketCheckoutAttempt",JSON.stringify(attempt));}catch(_){}}
const button=$("checkoutButton");button.disabled=true;button.textContent="Envoi en cours…";try{const orderPayload={...customer,items,checkoutKey:attempt.checkoutKey,trackingToken:attempt.trackingToken};const result=currentCustomerAccount?await sendCustomerJson("/api/customer/market/orders",orderPayload):await sendJson("/api/market/orders",orderPayload);cart=[];saveCart();await loadCustomerPortal();try{localStorage.removeItem("ismaglobalMarketCheckoutAttempt");localStorage.setItem("ismaglobalMarketLastTracking",result.trackingToken);}catch(_){}$("trackingToken").value=result.trackingToken;renderCart();$("marketStatus").innerHTML="Votre demande a été envoyée à "+result.orders.length+" boutique(s). Gardez votre code de suivi : <span class=\"tracking-code\">"+escapeHtml(result.trackingToken)+"</span>";$("trackingResults").innerHTML="";window.marketShowView?.("trackingSection");$("trackingForm").scrollIntoView({behavior:"smooth",block:"center"});}catch(error){$("marketStatus").textContent=error.message;}finally{button.disabled=!cart.length;button.textContent="Envoyer mes demandes de commande";}});

$("clearCartButton")?.addEventListener("click",()=>{if(!cart.length)return;cart=[];saveCart();try{localStorage.removeItem("ismaglobalMarketCheckoutAttempt");}catch(_){}renderCart();});
function formatTrackingDate(value){if(!value)return "";const date=new Date(value);if(Number.isNaN(date.getTime()))return "";return new Intl.DateTimeFormat("fr-FR",{dateStyle:"long",timeStyle:"short"}).format(date);}
function renderTracking(orders){
 const root=$("trackingResults");
 if(!Array.isArray(orders)||!orders.length){root.innerHTML='<p class="tracking-empty">Aucune commande trouvée pour ce code.</p>';return;}
 const steps=[["pending","Demande envoyée"],["accepted","Acceptée par la boutique"],["contacted","Prise de contact"],["quoted","Devis communiqué"],["completed","Terminée"]];
 root.innerHTML=orders.map(order=>{
  const status=String(order.status||"pending"),terminal=["declined","cancelled"].includes(status),current=steps.findIndex(step=>step[0]===status);
  const progress=terminal?0:Math.max(0,current);
  const timeline=terminal?'<div class="tracking-terminal '+(status==="declined"?"is-declined":"is-cancelled")+'"><strong>'+escapeHtml(statusNames[status]||status)+'</strong><p>'+(order.merchant_note?escapeHtml(order.merchant_note):"La boutique ne poursuit pas cette demande.")+'</p></div>':'<ol class="tracking-steps">'+steps.map((step,index)=>'<li class="'+(index<progress?"is-done":index===progress?"is-current":"")+'"><span class="tracking-step-dot"></span><span>'+step[1]+'</span></li>').join("")+'</ol>';
  const created=formatTrackingDate(order.created_at);
  return '<article class="tracking-result"><header class="tracking-result-head"><div><span class="tracking-shop-label">SUIVI PAR BOUTIQUE</span><h3>'+escapeHtml(order.shop_name||"Boutique")+'</h3><small>Demande #'+escapeHtml(order.id)+'</small></div><span class="order-state state-'+escapeHtml(status)+'">'+escapeHtml(statusNames[status]||status)+'</span></header>'+timeline+'<div class="tracking-summary"><div><small>Montant des produits</small><strong>'+money(order.subtotal_gnf)+'</strong></div><div><small>Réception souhaitée</small><strong>'+(order.delivery_method==="delivery"?"Livraison demandée":"Retrait en boutique")+'</strong></div>'+(order.city?'<div><small>Ville</small><strong>'+escapeHtml(order.city)+'</strong></div>':'')+'</div>'+(created?'<p class="tracking-created">Demande envoyée le '+escapeHtml(created)+'</p>':'')+(order.merchant_note&&!terminal?'<div class="tracking-message"><b>Message de la boutique</b><p>'+escapeHtml(order.merchant_note)+'</p></div>':'')+'<details class="tracking-items"><summary>Voir les produits ('+order.items.length+')</summary><ul>'+order.items.map(item=>'<li><span>'+escapeHtml(item.title)+' × '+escapeHtml(item.quantity)+'</span><b>'+money(item.lineTotal)+'</b></li>').join("")+'</ul></details></article>';
 }).join("");
}
$("trackingForm").addEventListener("submit",async event=>{
 event.preventDefault();const token=$("trackingToken").value.trim();const button=$("trackingSubmit");const root=$("trackingResults");
 if(!token)return;button.disabled=true;button.textContent="Recherche…";root.innerHTML='<p class="tracking-loading">Recherche de votre demande…</p>';
 try{const data=await getJson("/api/market/orders/track/"+encodeURIComponent(token));renderTracking(data.orders);}
 catch(error){root.innerHTML='<p class="tracking-error">'+escapeHtml(error.message||"Impossible de consulter ce suivi.")+'</p>';}
 finally{button.disabled=false;button.textContent="Voir le suivi";}
});
try{const last=localStorage.getItem("ismaglobalMarketLastTracking");if(last)$("trackingToken").value=last;}catch(_){}
(async()=>{renderCart();await loadCustomerPortal();try{const slug=currentShopSlug();if(slug){await loadShop(slug);await loadServices();return;}await Promise.all([loadShops(),loadListings(),loadServices()]);}catch(error){$("marketStatus").textContent=error.message;$("shops").innerHTML='<p class="muted">Le catalogue est momentanément indisponible.</p>';$("listings").innerHTML="";}})();

// Affiche le raccourci privé uniquement au membre autorisé de la boutique consultée.
(async()=>{try{const me=await fetch("/api/me",{credentials:"same-origin",headers:{Accept:"application/json"}});if(!me.ok)return;const session=await me.json();if(!session.user||!["Administrateur","Gérant"].includes(session.user.role))return;const access=await fetch("/api/market/manage",{credentials:"same-origin",headers:{Accept:"application/json"}});if(!access.ok)return;const data=await access.json();const currentSlug=currentShopSlug();if(currentSlug&&data.storefront?.slug!==currentSlug)return;const link=$("sellerManageLink");if(link){link.hidden=false;link.textContent="Gérer ma vitrine ↗";}}catch(_){}})();


// Navigation MARKET en espaces indépendants : chaque rubrique remplace la vue, sans défilement vertical entre rubriques.
(()=>{
  const toggle=document.getElementById("marketMenuToggle");
  const sidebar=document.getElementById("marketSidebar");
  const backdrop=document.getElementById("marketSidebarBackdrop");
  const main=document.getElementById("home");
  if(!toggle||!sidebar||!backdrop||!main)return;
  const close=()=>{document.body.classList.remove("market-menu-open");toggle.setAttribute("aria-expanded","false");backdrop.hidden=true;};
  const open=()=>{document.body.classList.add("market-menu-open");toggle.setAttribute("aria-expanded","true");backdrop.hidden=false;};
  const views=["categories","shopSection","productsSection","servicesSection","cartSection","trackingSection","customerAccountSection"];
  const showView=(id,updateUrl=true)=>{
    const home=id==="home"||!views.includes(id);
    [...main.children].forEach(el=>{
      const isHomePart=el.classList.contains("hero")||el.classList.contains("market-benefits")||el.classList.contains("seller-invitation");
      el.classList.toggle("market-view-hidden",home?!isHomePart:el.id!==id);
    });
    sidebar.querySelectorAll(".market-side-link").forEach(a=>a.classList.toggle("active",a.getAttribute("href")==="#"+id));
    if(updateUrl){const hash=home?"":("#"+id);history.replaceState(null,"",location.pathname+location.search+hash);}
    close();
    window.scrollTo({top:0,behavior:"instant"});
  };
  window.marketShowView=showView;
  toggle.addEventListener("click",()=>document.body.classList.contains("market-menu-open")?close():open());
  backdrop.addEventListener("click",close);
  document.querySelectorAll('a[href^="#"]').forEach(link=>link.addEventListener("click",event=>{
    const id=link.getAttribute("href").slice(1);
    if(views.includes(id)||id==="home"){event.preventDefault();showView(id);}
  }));
  document.addEventListener("keydown",event=>{if(event.key==="Escape")close();});
  const syncCount=()=>{const count=document.getElementById("cartCount")?.textContent||"0";const badge=document.getElementById("sidebarCartCount");if(badge)badge.textContent=count;};
  const target=document.getElementById("cartCount");
  if(target)new MutationObserver(syncCount).observe(target,{childList:true,characterData:true,subtree:true});
  syncCount();
  const initial=location.hash.slice(1);
  if(views.includes(initial))showView(initial,false);
  else if(document.body.classList.contains("is-storefront"))showView("productsSection",false);
  else showView("home",false);
})();
