(function(){
  const fields={
    food_retail:[["unit","Unité de vente","text"],["brand","Marque","text"],["expiry_tracking","Suivre la péremption","checkbox"],["batch_tracking","Suivre les lots","checkbox"],["weight","Poids / volume","text"]],
    fashion:[["brand","Marque","text"],["size","Taille","text"],["color","Couleur","text"],["material","Matière","text"],["season","Collection / saison","text"],["batch_tracking","Suivre les lots de réception (facultatif)","checkbox"]],
    electronics:[["brand","Marque","text"],["model","Modèle","text"],["serial_number","Référence / modèle de série","text"],["track_serials","Suivre chaque appareil par IMEI / numéro de série","checkbox"],["warranty_months","Garantie (mois)","number"],["condition","État","select:Neuf|Reconditionné|Occasion"]],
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