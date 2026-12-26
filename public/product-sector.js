(function(){
  const fields={
    food_retail:[["unit","Unité de vente","text"],["brand","Marque","text"],["expiry_tracking","Suivre la péremption","checkbox"],["batch_tracking","Suivre les lots","checkbox"],["weight","Poids / volume","text"]],
    fashion:[["brand","Marque","text"],["size","Taille","text"],["color","Couleur","text"],["material","Matière","text"],["season","Collection / saison","text"]],
    electronics:[["brand","Marque","text"],["model","Modèle","text"],["serial_number","Numéro de série / IMEI","text"],["warranty_months","Garantie (mois)","number"],["condition","État","select:Neuf|Reconditionné|Occasion"]],
    cosmetics:[["brand","Marque","text"],["volume","Contenance","text"],["skin_type","Type de peau","text"],["batch_tracking","Suivre les lots","checkbox"],["expiry_tracking","Suivre la péremption","checkbox"]],
    pharmacy:[["active_ingredient","Principe actif","text"],["dosage","Dosage","text"],["form","Forme","text"],["batch_tracking","Suivre les lots","checkbox"],["expiry_tracking","Suivre la péremption","checkbox"],["prescription_required","Ordonnance obligatoire","checkbox"]],
    automotive:[["brand","Marque","text"],["vehicle_compatibility","Compatibilité véhicule","text"],["part_number","Référence constructeur","text"],["serial_number","Numéro de série","text"],["warranty_months","Garantie (mois)","number"]],
    construction:[["unit","Unité (sac, m³, tonne…)","text"],["packaging","Conditionnement","text"],["weight","Poids / volume","text"],["bulk_price","Prix gros","number"],["delivery_required","Livraison nécessaire","checkbox"]],
    furniture:[["brand","Marque","text"],["material","Matière","text"],["color","Couleur","text"],["dimensions","Dimensions","text"],["assembly_required","Montage nécessaire","checkbox"]],
    agriculture:[["unit","Unité (kg, litre, sac…)","text"],["crop_type","Culture concernée","text"],["batch_tracking","Suivre les lots","checkbox"],["expiry_tracking","Suivre la péremption","checkbox"],["active_substance","Substance active","text"]],
    wholesale:[["unit","Unité de base","text"],["wholesale_unit","Unité de gros","text"],["wholesale_quantity","Quantité par lot","number"],["wholesale_price","Prix de gros","number"],["minimum_order","Commande minimum","number"]],
    supermarket:[["barcode","Code-barres","text"],["unit","Unité de vente","text"],["brand","Marque","text"],["batch_tracking","Suivre les lots","checkbox"],["expiry_tracking","Suivre la péremption","checkbox"]],
    ecommerce:[["brand","Marque","text"],["weight","Poids d’expédition","text"],["dimensions","Dimensions colis","text"],["online_description","Description en ligne","text"],["shipping_required","Livraison nécessaire","checkbox"]],
    general:[["brand","Marque","text"],["unit","Unité de vente","text"],["description","Description","text"]]
  };
  window.ISMA_PRODUCT_FIELDS=fields;
  window.renderProductAttributes=function(root,sector,values){
    if(!root)return;
    const list=fields[sector]||fields.general;
    root.innerHTML=list.map(([key,label,type])=>{
      const value=values?.[key];
      if(type==="checkbox")return '<label class="product-attribute-check"><input type="checkbox" data-product-attribute="'+key+'" '+(value?'checked':'')+'> '+label+'</label>';
      if(type.startsWith("select:"))return '<label>'+label+'<select data-product-attribute="'+key+'"><option value="">— Choisir —</option>'+type.slice(7).split("|").map(v=>'<option '+(value===v?'selected':'')+'>'+v+'</option>').join("")+'</select></label>';
      return '<label>'+label+'<input data-product-attribute="'+key+'" type="'+type+'" '+(type==="number"?'min="0" step="any"':'')+' value="'+String(value??"").replace(/&/g,"&amp;").replace(/"/g,"&quot;")+'"></label>';
    }).join("");
  };
  window.collectProductAttributes=function(root){
    const result={};root?.querySelectorAll("[data-product-attribute]").forEach(el=>{result[el.dataset.productAttribute]=el.type==="checkbox"?el.checked:el.value.trim();});
    return result;
  };
})();