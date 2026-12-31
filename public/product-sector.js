(function(){
  const fields={
    food_retail:[["unit","Unité de vente","text"],["brand","Marque","text"],["expiry_tracking","Suivre la péremption","checkbox"],["batch_tracking","Suivre les lots","checkbox"],["weight","Poids / volume","text"]],
    fashion:[["brand","Marque","text"],["size","Taille","text"],["color","Couleur","text"],["material","Matière","text"],["season","Collection / saison","text"],["batch_tracking","Suivre les lots de réception (facultatif)","checkbox"]],
    electronics:[["brand","Marque","text"],["model","Modèle","text"],["serial_number","Référence / modèle de série","text"],["track_serials","Suivre chaque appareil par IMEI / numéro de série","checkbox"],["batch_tracking","Identifier les lots de livraison (facultatif)","checkbox"],["warranty_months","Garantie (mois)","number"],["condition","État","select:Neuf|Reconditionné|Occasion"]],
    cosmetics:[["brand","Marque","text"],["volume","Contenance","text"],["skin_type","Type de peau","text"],["batch_tracking","Suivre les lots","checkbox"],["expiry_tracking","Suivre la péremption","checkbox"]],
    pharmacy:[["active_ingredient","Principe actif","text"],["dosage","Dosage","text"],["form","Forme","text"],["batch_tracking","Suivre les lots","checkbox"],["expiry_tracking","Suivre la péremption","checkbox"],["prescription_required","Ordonnance obligatoire","checkbox"]],
    automotive:[["brand","Marque","text"],["vehicle_compatibility","Compatibilité véhicule","text"],["part_number","Référence constructeur","text"],["serial_number","Numéro de série","text"],["warranty_months","Garantie (mois)","number"],["batch_tracking","Suivre les lots de réception (facultatif)","checkbox"]],
    construction:[["unit","Unité (sac, m³, tonne…)","text"],["packaging","Conditionnement","text"],["weight","Poids / volume","text"],["bulk_price","Prix gros","number"],["delivery_required","Livraison nécessaire","checkbox"],["batch_tracking","Suivre les lots de livraison (facultatif)","checkbox"]],
    furniture:[["brand","Marque","text"],["material","Matière","text"],["color","Couleur","text"],["dimensions","Dimensions","text"],["assembly_required","Montage nécessaire","checkbox"],["batch_tracking","Suivre les lots de réception (facultatif)","checkbox"]],
    agriculture:[["unit","Unité (kg, litre, sac…)","text"],["crop_type","Culture concernée","text"],["batch_tracking","Suivre les lots","checkbox"],["expiry_tracking","Suivre la péremption","checkbox"],["active_substance","Substance active","text"]],
    wholesale:[["unit","Unité de base","text"],["wholesale_unit","Unité de gros","text"],["wholesale_quantity","Quantité par lot","number"],["wholesale_price","Prix de gros","number"],["minimum_order","Commande minimum","number"]],
    supermarket:[["barcode","Code-barres","text"],["unit","Unité de vente","text"],["brand","Marque","text"],["batch_tracking","Suivre les lots","checkbox"],["expiry_tracking","Suivre la péremption","checkbox"]],
    ecommerce:[["brand","Marque","text"],["weight","Poids d’expédition","text"],["dimensions","Dimensions colis","text"],["online_description","Description en ligne","text"],["shipping_required","Livraison nécessaire","checkbox"]],
    general:[["brand","Marque","text"],["unit","Unité de vente","text"],["description","Description","text"],["batch_tracking","Suivre les lots de réception (facultatif)","checkbox"]]
  };
  const activityFields={
    wholesale:[["wholesale_unit","Unité de gros","text"],["wholesale_quantity","Quantité par lot","number"],["wholesale_price","Prix de gros (GNF)","number"],["minimum_order","Commande minimum","number"]],
    online_sales:[["online_description","Description pour la vente en ligne","text"],["shipping_required","Livraison nécessaire","checkbox"],["weight","Poids d’expédition","text"],["dimensions","Dimensions du colis","text"]],
    distribution:[["supplier_reference","Référence fournisseur","text"],["minimum_order","Commande minimum","number"]],
    delivery:[["delivery_zone","Zone de livraison","text"],["delivery_fee","Frais de livraison (GNF)","number"],["shipping_required","Livraison nécessaire","checkbox"]],
    services:[["service_duration","Durée de prestation (minutes)","number"],["appointment_required","Rendez-vous obligatoire","checkbox"]],
    repair:[["warranty_months","Garantie (mois)","number"],["repairable","Réparable","checkbox"],["service_duration","Durée estimée (minutes)","number"]],
    equipment_rental:[["rental_period","Unité de location (jour/semaine/mois)","text"],["rental_price","Tarif de location (GNF)","number"],["refundable_deposit","Caution remboursable (GNF)","number"],["condition","État du matériel","select:Neuf|Bon état|Usagé"]],
    materials_trade:[["unit","Unité de vente (sac, kg, tonne…)","text"],["packaging","Conditionnement","text"],["bulk_price","Prix de gros (GNF)","number"]],
    construction_projects:[["project_use","Usage sur chantier","text"],["unit","Unité de mesure","text"]],
    materials_delivery:[["delivery_required","Livraison nécessaire","checkbox"],["weight","Poids / volume","text"]],
    labor_services:[["labor_type","Type de main-d’œuvre","text"],["service_duration","Durée estimée (heures)","number"]]
  };
  const universalUnitPresets=[
    {label:"Carton de 24 pièces",base:"Pièce",purchase:"Carton",purchaseFactor:24,sale:"Pièce",saleFactor:1,extra:"Demi-carton=12"},
    {label:"Sac de 50 kg",base:"kg",purchase:"Sac",purchaseFactor:50,sale:"kg",saleFactor:1,extra:"Tonne=1000"},
    {label:"Bidon de 20 litres",base:"Litre",purchase:"Bidon",purchaseFactor:20,sale:"Litre",saleFactor:1,extra:"Demi-bidon=10"},
    {label:"Rouleau de 100 mètres",base:"Mètre",purchase:"Rouleau",purchaseFactor:100,sale:"Mètre",saleFactor:1,extra:"Demi-rouleau=50"},
    {label:"Paquet de 10 m²",base:"m²",purchase:"Paquet",purchaseFactor:10,sale:"m²",saleFactor:1,extra:"Demi-paquet=5"},
    {label:"Palette de 40 sacs",base:"Sac",purchase:"Palette",purchaseFactor:40,sale:"Sac",saleFactor:1,extra:"Demi-palette=20"},
    {label:"Tonne de 1 000 kg",base:"kg",purchase:"Tonne",purchaseFactor:1000,sale:"kg",saleFactor:1,extra:"Quintal=100"}
  ];
  const unitPresets={
    food_retail:[
      {label:"Carton de 24 bouteilles",base:"Bouteille",purchase:"Carton",purchaseFactor:24,sale:"Bouteille",saleFactor:1,extra:"Pack=6"},
      {label:"Sac de 50 kg",base:"kg",purchase:"Sac",purchaseFactor:50,sale:"kg",saleFactor:1,extra:"Tonne=1000"},
      {label:"Pack de 6 bouteilles",base:"Bouteille",purchase:"Pack",purchaseFactor:6,sale:"Bouteille",saleFactor:1,extra:"Carton=24"}
    ],
    fashion:[{label:"Ballot de 50 pièces",base:"Pièce",purchase:"Ballot",purchaseFactor:50,sale:"Pièce",saleFactor:1,extra:"Douzaine=12"}],
    electronics:[{label:"Carton de 10 pièces",base:"Pièce",purchase:"Carton",purchaseFactor:10,sale:"Pièce",saleFactor:1,extra:"Lot=5"}],
    cosmetics:[
      {label:"Carton de 12 flacons",base:"Flacon",purchase:"Carton",purchaseFactor:12,sale:"Flacon",saleFactor:1,extra:"Pack=6"},
      {label:"Pack de 6 flacons",base:"Flacon",purchase:"Pack",purchaseFactor:6,sale:"Flacon",saleFactor:1,extra:"Carton=12"}
    ],
    construction:[
      {label:"Palette de 40 sacs",base:"Sac",purchase:"Palette",purchaseFactor:40,sale:"Sac",saleFactor:1,extra:"Demi-palette=20"},
      {label:"Tonne de 1 000 kg",base:"kg",purchase:"Tonne",purchaseFactor:1000,sale:"kg",saleFactor:1,extra:"Sac=50"}
    ],
    furniture:[{label:"Carton de 4 pièces",base:"Pièce",purchase:"Carton",purchaseFactor:4,sale:"Pièce",saleFactor:1,extra:"Lot=2"}],
    automotive:[
      {label:"Carton de 10 filtres",base:"Pièce",purchase:"Carton",purchaseFactor:10,sale:"Pièce",saleFactor:1,extra:"Boîte=5"},
      {label:"Boîte de 4 bougies",base:"Pièce",purchase:"Boîte",purchaseFactor:4,sale:"Pièce",saleFactor:1,extra:"Carton=20"}
    ],
    general:[
      {label:"Paquet de 10 pièces",base:"Pièce",purchase:"Paquet",purchaseFactor:10,sale:"Pièce",saleFactor:1,extra:"Carton=100"},
      {label:"Carton de 24 pièces",base:"Pièce",purchase:"Carton",purchaseFactor:24,sale:"Pièce",saleFactor:1,extra:"Paquet=6"}
    ]
  };
  window.defaultProductSectorAttributes=function(sector){
    return ["food_retail","cosmetics","supermarket"].includes(sector)?{batch_tracking:true,expiry_tracking:true}:{};
  };
  window.renderProductUnitSuggestions=function(root,sector,form){
    if(!root||!form)return;
    const presets=[...(unitPresets[sector]||unitPresets.general),...universalUnitPresets];
    root.innerHTML='<p class="muted">Exemples adaptés à votre secteur. Choisissez un modèle puis ajustez les quantités selon votre fournisseur.</p>'+presets.map((preset,index)=>'<button type="button" class="secondary small product-unit-preset" data-unit-preset="'+index+'">'+preset.label+'</button>').join(' ');
    root.querySelectorAll('[data-unit-preset]').forEach(button=>button.addEventListener('click',()=>{
      const preset=presets[Number(button.dataset.unitPreset)];if(!preset)return;
      form.elements.baseUnitLabel.value=preset.base;
      form.elements.purchaseUnitLabel.value=preset.base;
      form.elements.purchaseUnitFactor.value='1';
      form.elements.saleUnitLabel.value=preset.base;
      form.elements.saleUnitFactor.value='1';
      form.elements.additionalUnits.value='';
      const labels={Carton:'carton',Sachet:'sachet',Paquet:'paquet',Boîte:'boite',Sac:'sac',Bouteille:'bouteille',Bidon:'bidon',Pack:'pack',Lot:'lot',Palette:'palette'};
      const entries=[];
      if(Number(preset.purchaseFactor)>1)entries.push({label:preset.purchase,factor:Number(preset.purchaseFactor)});
      for(const part of String(preset.extra||'').split(/[;,]+/).map(x=>x.trim()).filter(Boolean)){
        const match=part.match(/^(.+?)\\s*=\\s*(\\d+)$/);if(match)entries.push({label:match[1].trim(),factor:Number(match[2])});
      }
      form.querySelectorAll('input[name="packagingEnabled"]').forEach(check=>{check.checked=false;check.dispatchEvent(new Event('change',{bubbles:true}));});
      let customUsed=false;
      for(const entry of entries){
        const code=labels[entry.label]||'custom';
        if(code==='custom'&&customUsed)continue;
        const check=form.querySelector('input[name="packagingEnabled"][value="'+code+'"]');
        if(!check)continue;
        if(code==='custom'){customUsed=true;form.elements.packagingCustomLabel.value=entry.label;}
        const factor=form.elements['packagingFactor-'+code];if(factor)factor.value=String(entry.factor);
        check.checked=true;check.dispatchEvent(new Event('change',{bubbles:true}));
      }
      root.querySelectorAll('[data-unit-preset]').forEach(item=>item.classList.toggle('primary',item===button));
    }));
  };
  window.ISMA_PRODUCT_FIELDS=fields;
  window.ISMA_ACTIVITY_PRODUCT_FIELDS=activityFields;
  window.renderProductAttributes=function(root,sector,values,activities=[]){
    if(!root)return;
    const combined=[...(fields[sector]||fields.general),...(Array.isArray(activities)?activities.flatMap(key=>activityFields[key]||[]):[])];
    const seen=new Set();
    const list=combined.filter(field=>{if(seen.has(field[0]))return false;seen.add(field[0]);return true;});
    root.innerHTML=list.map(([key,label,type])=>{
      const value=values?.[key];
      if(type==="checkbox")return '<label class="product-attribute-check"><input type="checkbox" data-product-attribute="'+key+'" '+(value?'checked':'')+'> '+label+'</label>';
      if(type.startsWith("select:"))return '<label>'+label+'<select data-product-attribute="'+key+'"><option value="">— Choisir —</option>'+type.slice(7).split("|").map(v=>'<option value="'+v+'" '+(value===v?'selected':'')+'>'+v+'</option>').join("")+'</select></label>';
      return '<label>'+label+'<input data-product-attribute="'+key+'" type="'+type+'" '+(type==="number"?'min="0" step="1"':'')+' value="'+String(value??"").replace(/&/g,"&amp;").replace(/"/g,"&quot;")+'"></label>';
    }).join("");
  };
  window.collectProductAttributes=function(root){
    const result={};root?.querySelectorAll("[data-product-attribute]").forEach(el=>{result[el.dataset.productAttribute]=el.type==="checkbox"?el.checked:el.value.trim();});
    return result;
  };
})();