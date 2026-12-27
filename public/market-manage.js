const byId=id=>document.getElementById(id);
const money=value=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:0}).format(Number(value)||0)+" GNF";
let products=[];
let storefront=null;
async function api(url,options={}){const response=await fetch(url,{...options,headers:{"Accept":"application/json","Content-Type":"application/json",...(options.headers||{})},credentials:"same-origin"});let data={};try{data=await response.json();}catch(_){}if(!response.ok)throw new Error(data.error||"Erreur "+response.status);return data;}
function status(message){byId("manageStatus").textContent=message;}
function safe(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function imagesOf(p){if(Array.isArray(p.images))return p.images;try{return JSON.parse(p.images||"[]");}catch(_){return [];}}
function isPublished(p){return !!(p.listing_enabled&&p.status==="published");}
function renderProducts(){
 const query=byId("productSearch").value.trim().toLocaleLowerCase("fr");
 const filter=byId("publicationFilter").value;
 const published=products.filter(isPublished).length;
 byId("productCount").textContent=products.length+" produit(s) · "+published+" publié(s)";
 const visible=products.filter(p=>(!query||(String(p.name||"")+" "+String(p.product_code||"")).toLocaleLowerCase("fr").includes(query))&&(filter==="all"||(filter==="published"?isPublished(p):!isPublished(p))));
 byId("manageProducts").innerHTML=visible.length?visible.map(p=>{
   const photos=imagesOf(p),primary=photos.find(x=>x.primary)||photos[0],price=p.public_price_gnf??p.suggested_price??"";
   const gallery=photos.map(photo=>'<div class="manage-photo '+(photo.primary?"is-primary":"")+'"><img loading="lazy" src="/api/products/'+p.id+'/images/'+photo.id+'" alt="Photo de '+safe(p.name)+'"><div><button type="button" data-primary-photo="'+p.id+'" data-image-id="'+photo.id+'" '+(photo.primary?'disabled':'')+' title="Définir comme photo principale">★</button><button type="button" data-delete-photo="'+p.id+'" data-image-id="'+photo.id+'" title="Supprimer cette photo">×</button></div></div>').join("");
   return '<article class="listing-card" data-product-card="'+p.id+'"><div class="listing-card-head"><div class="product-identity"><div class="listing-name">'+safe(p.name)+'</div><div class="listing-meta">Code '+safe(p.product_code||"—")+' · Stock actuel : '+Number(p.stock||0)+' · '+photos.length+'/5 photo(s)</div></div><span class="publication-state '+(isPublished(p)?"is-live":"is-draft")+'">'+(isPublished(p)?"Publié":"Brouillon")+'</span></div>'+
   '<form class="listing-edit" data-product="'+p.id+'"><div class="listing-fields">'+
   '<label>Titre visible<input name="title" maxlength="200" required value="'+safe(p.public_title||p.name)+'"></label>'+
   '<label>Description publique<textarea name="description" maxlength="1200" rows="3" placeholder="Décrivez cet article, ses caractéristiques et ses avantages…">'+safe(p.public_description||"")+'</textarea></label>'+
   '<div class="manage-grid"><label>Catégorie publique<input name="category" maxlength="100" list="marketCategories" value="'+safe(p.public_category||p.category||"")+'" placeholder="Ex. Chemises homme"></label><label>Prix public (GNF)<input name="price" type="number" min="0" step="1" value="'+safe(price)+'" placeholder="Prix de vente du catalogue"></label></div>'+
   '<div class="photo-manager"><div class="photo-manager-title"><b>Photos du produit</b><small>JPG, PNG ou WebP · 500 Ko maximum par photo · 5 photos au total</small></div><div class="photo-gallery">'+(gallery||'<span class="photo-empty">Aucune photo. Ajoutez-en pour présenter votre produit.</span>')+'</div><label class="upload-photo">＋ Ajouter des photos<input type="file" data-upload-photos="'+p.id+'" accept="image/jpeg,image/png,image/webp" multiple '+(photos.length>=5?"disabled":"")+'></label></div>'+
   '<div class="listing-actions"><label class="publish-toggle"><input name="publish" type="checkbox" '+(isPublished(p)?"checked":"")+' > Publier ce produit sur MARKET</label><button type="submit">Enregistrer la fiche publique</button></div></div></form></article>';
 }).join(""):'<p class="muted">Aucun produit ne correspond à cette recherche.</p>';
 byId("manageProducts").querySelectorAll(".listing-edit").forEach(form=>form.addEventListener("submit",saveListing));
 byId("manageProducts").querySelectorAll("[data-upload-photos]").forEach(input=>input.addEventListener("change",uploadPhotos));
 byId("manageProducts").querySelectorAll("[data-primary-photo]").forEach(button=>button.addEventListener("click",setPrimaryPhoto));
 byId("manageProducts").querySelectorAll("[data-delete-photo]").forEach(button=>button.addEventListener("click",deletePhoto));
}
async function saveListing(event){
 event.preventDefault();const form=event.currentTarget,id=form.dataset.product,fd=new FormData(form);
 const publish=fd.get("publish")==="on";
 if(publish&&!byId("publicEnabled").checked&&!(storefront&&storefront.public_enabled)){status("Activez et enregistrez d'abord votre vitrine pour publier des produits.");return;}
 const price=String(fd.get("price")||"").trim();
 if(price&&(!Number.isSafeInteger(Number(price))||Number(price)<0)){status("Le prix public doit être un montant entier en GNF.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="Enregistrement…";
 try{await api("/api/market/manage/listings/"+id,{method:"PUT",body:JSON.stringify({priceGnf:price||null,title:fd.get("title"),description:fd.get("description"),category:fd.get("category"),publish})});status(publish?"Produit publié sur ISMAGLOBAL MARKET.":"Fiche publique enregistrée.");await load();}
 catch(error){status(error.message);}finally{button.disabled=false;button.textContent="Enregistrer la fiche publique";}
}
function optimizeImage(file){
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error("Lecture de la photo impossible."));reader.onload=()=>{const image=new Image();image.onerror=()=>reject(new Error("Image non reconnue."));image.onload=()=>{const canvas=document.createElement("canvas");let scale=Math.min(1,1600/Math.max(image.width,image.height));canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));const ctx=canvas.getContext("2d");ctx.drawImage(image,0,0,canvas.width,canvas.height);let quality=.84,data=canvas.toDataURL("image/webp",quality);while(data.length>680000&&quality>.42){quality-=.08;data=canvas.toDataURL("image/webp",quality);}if(data.length>680000){scale*=.7;canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));ctx.drawImage(image,0,0,canvas.width,canvas.height);data=canvas.toDataURL("image/jpeg",.62);}if(data.length>680000)reject(new Error("Photo trop volumineuse après optimisation."));else resolve(data);};image.src=reader.result;};reader.readAsDataURL(file);});
}
async function uploadPhotos(event){
 const input=event.currentTarget,id=input.dataset.uploadPhotos,files=Array.from(input.files||[]);if(!files.length)return;
 const product=products.find(p=>String(p.id)===String(id));const count=product?imagesOf(product).length:0;
 if(count+files.length>5){status("Maximum 5 photos par produit. Vous pouvez en ajouter "+Math.max(0,5-count)+".");input.value="";return;}
 input.disabled=true;status("Optimisation et envoi des photos…");
 try{const images=[];for(const file of files)images.push(await optimizeImage(file));await api("/api/products/"+id+"/images",{method:"POST",body:JSON.stringify({images})});status("Photos ajoutées au produit.");await load();}
 catch(error){status(error.message);}finally{input.disabled=false;input.value="";}
}
async function setPrimaryPhoto(event){const b=event.currentTarget;try{await api("/api/products/"+b.dataset.primaryPhoto+"/images/"+b.dataset.imageId+"/primary",{method:"PUT",body:"{}"});status("Photo principale mise à jour.");await load();}catch(error){status(error.message);}}
async function deletePhoto(event){const b=event.currentTarget;if(!window.confirm("Supprimer cette photo du produit ?"))return;try{await api("/api/products/"+b.dataset.deletePhoto+"/images/"+b.dataset.imageId,{method:"DELETE"});status("Photo supprimée.");await load();}catch(error){status(error.message);}}
async function loadOrders(){
 const data=await api("/api/market/manage/orders"),orders=data.orders||[];
 byId("marketOrderCount").textContent=orders.length+" demande(s)";
 byId("marketOrders").innerHTML=orders.length?orders.map(o=>'<article class="market-order"><div class="market-order-head"><div><h3>Commande #'+o.id+' · '+safe(o.customer_name)+'</h3><p><a href="tel:'+encodeURIComponent(o.customer_phone)+'">'+safe(o.customer_phone)+'</a> · '+new Date(o.created_at).toLocaleString("fr-FR")+'</p></div><span class="order-state">'+safe(({pending:"En attente",contacted:"Client contacté",declined:"Refusée",cancelled:"Annulée",completed:"Terminée"})[o.status]||o.status)+'</span></div><p><b>Réception :</b> '+(o.delivery_method==="delivery"?"Livraison — "+safe(o.delivery_address):"Retrait en boutique")+'</p>'+(o.customer_note?'<p><b>Message :</b> '+safe(o.customer_note)+'</p>':"")+'<ul class="market-order-items">'+o.items.map(i=>'<li>'+safe(i.title)+' × '+i.quantity+' — '+money(i.lineTotal)+'</li>').join("")+'</ul><p><b>Total produits : '+money(o.subtotal_gnf)+'</b></p>'+(o.merchant_note?'<p>Votre note : '+safe(o.merchant_note)+'</p>':"")+(o.status==="pending"?'<div class="market-order-actions"><button class="order-contact" data-order-contact="'+o.id+'">Marquer client contacté</button><button class="order-decline" data-order-decline="'+o.id+'">Refuser la demande</button></div>':"")+'</article>').join(""):'<p class="muted">Aucune demande de commande pour le moment.</p>';
 byId("marketOrders").querySelectorAll("[data-order-contact]").forEach(b=>b.addEventListener("click",()=>updateOrder(b.dataset.orderContact,"contacted","")));
 byId("marketOrders").querySelectorAll("[data-order-decline]").forEach(b=>b.addEventListener("click",()=>{const note=window.prompt("Motif du refus à communiquer au client :");if(note&&note.trim())updateOrder(b.dataset.orderDecline,"declined",note.trim());}));
}
async function updateOrder(id,nextStatus,note){try{await api("/api/market/manage/orders/"+id,{method:"PUT",body:JSON.stringify({status:nextStatus,note})});status("Demande mise à jour.");await loadOrders();}catch(error){status(error.message);}}
function updateStoreLinks(){const slug=byId("slug").value.trim();const link=byId("storePreview");if(slug){link.href="/market?shop="+encodeURIComponent(slug);link.hidden=false;}else link.hidden=true;}
async function load(){
 const data=await api("/api/market/manage");storefront=data.storefront||null;const s=storefront||{};
 byId("slug").value=s.slug||"";byId("displayName").value=s.display_name||"";byId("description").value=s.description||"";byId("contactPhone").value=s.contact_phone||"";byId("city").value=s.city||"";byId("publicAddress").value=s.public_address||"";
 byId("publicEnabled").checked=!!s.public_enabled;byId("deliveryAvailable").checked=!!s.delivery_available;byId("pickupAvailable").checked=s.pickup_available!==false;
 byId("storeState").textContent=s.public_enabled?"Vitrine active":"Vitrine inactive";byId("storeState").classList.toggle("is-live",!!s.public_enabled);updateStoreLinks();
 products=data.products||[];renderProducts();status("Catalogue synchronisé. Aucune fiche n'est publiée automatiquement.");await loadOrders();
}
byId("productSearch").addEventListener("input",renderProducts);byId("publicationFilter").addEventListener("change",renderProducts);byId("slug").addEventListener("input",updateStoreLinks);
byId("storeForm").addEventListener("submit",async event=>{event.preventDefault();const button=byId("saveStoreBtn");button.disabled=true;try{const result=await api("/api/market/manage/storefront",{method:"PUT",body:JSON.stringify({slug:byId("slug").value,displayName:byId("displayName").value,description:byId("description").value,contactPhone:byId("contactPhone").value,city:byId("city").value,publicAddress:byId("publicAddress").value,publicEnabled:byId("publicEnabled").checked,deliveryAvailable:byId("deliveryAvailable").checked,pickupAvailable:byId("pickupAvailable").checked})});status("Vitrine enregistrée : "+result.storefront.slug);await load();}catch(error){status(error.message);}finally{button.disabled=false;}});
load().catch(error=>status(error.message+" — Connectez-vous avec le compte administrateur ou gérant de votre entreprise."));
