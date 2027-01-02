"use strict";
const fs = require("node:fs");
const vm = require("node:vm");
const server = fs.readFileSync("server.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const fields = fs.readFileSync("public/product-sector.js", "utf8");
const html = fs.readFileSync("public/index.html", "utf8");
const logos = fs.readFileSync("public/images/sector-logos.svg", "utf8");
const migration = fs.readFileSync("migrations/1006_product_variants.sql", "utf8");
const variantStockMigration = fs.readFileSync("migrations/999_zzzzzzzzzzzz_product_variant_stock_lots.sql", "utf8");
const unitMigration = fs.readFileSync("migrations/999_zzzzzzzzzzzzzzzzzz_unit_conversions.sql", "utf8");
const unitFollowupMigration = fs.readFileSync("migrations/999_zzzzzzzzzzzzzzzzzzz_unit_conversion_followup.sql", "utf8");
const sectorLogos = { food_retail: "food", fashion: "fashion", electronics: "electronics", cosmetics: "beauty", construction: "construction", furniture: "home", automotive: "auto", general: "store" };
const sectorKeys = Object.keys(sectorLogos);
const active = ["general","food_retail","fashion","electronics","cosmetics","automotive","construction","furniture"];
const checks = [  ["le serveur conserve le lien entre emballages pour la modification d’un produit", server.includes("result.parentLabel=String(unit.parentLabel") && server.includes("result.quantityInParent=Number(unit.quantityInParent)")],

  ["fiche produit : conditionnements configurables manuellement sans facteur prérempli", html.includes('name="packagingEnabled" value="carton"') && html.includes('name="packagingEnabled" value="sachet"') && !html.includes('name="packagingFactor-carton" value="') && html.includes('name="baseUnitLabel" value="Unité"')],
  ["réception permet de remplacer le coefficient pour cette livraison uniquement", app.includes('name="unitFactor"') && app.includes("Cette conversion sera enregistrée avec cette réception") && server.includes("requestedFactor") && server.includes("unitFactor:req.body.unitFactor??null")],
  ["conversion hiérarchique calcule les pièces par carton", app.includes("function factorFor(code)") && app.includes("const total=node.quantity*parentFactor")],
  ["les cycles de conditionnement sont refusés", app.includes("visiting.has(code)") && app.includes("Les emballages se renvoient les uns aux autres")],
  ["les champs de quantité apparaissent au cochage", app.includes("input[name=\"packagingEnabled\"]") && app.includes("wrap.classList.toggle('hidden',!check.checked)")],

  ["enregistrement produit et variantes dans une transaction unique", server.includes('app.post("/api/products/save"') && server.includes("Impossible d’enregistrer le produit et ses variantes.")],
  ["prix et seuils validés en nombres entiers GNF", server.includes("Le seuil et les prix doivent être des nombres entiers positifs ou nuls (GNF sans décimales).")],
  ["retrait d’une variante avec stock empêché", server.includes("Impossible de retirer une variante qui possède encore du stock.")],
  ["contrôle des doublons de code-barres", server.includes("LOWER(BTRIM(COALESCE(barcode,'')))=LOWER($5)")],
  ["description, marque, fabricant et garantie persistés", server.includes("attributes.productInfo") && app.includes('attributes.productInfo={brand:d.brand||"",manufacturer:d.manufacturer||"",description:d.description||"",warranty:d.warranty||""}') && html.includes('name="description"') && html.includes('name="brand"')],
  ["les huit secteurs affichés sont exactement les profils prévus", [...html.matchAll(/data-sector-choice="([^"]+)"/g)].map(match => match[1]).join(",") === [...sectorKeys, ...sectorKeys].join(",")],
  ["les nouveaux espaces sont limités aux huit secteurs commerciaux", server.includes("const ACTIVE_BUSINESS_SECTOR_KEYS = "+JSON.stringify(active)) && (server.match(/!ACTIVE_BUSINESS_SECTOR_KEYS\.includes\(businessType\)/g)||[]).length===3],
  ["les listes de création ne proposent aucun ancien secteur", (html.match(/<select name="businessType" required>/g)||[]).length===2 && [...html.matchAll(/<select name="businessType" required>([\s\S]*?)<\/select>/g)].every(match => [...match[1].matchAll(/<option value="([^"]+)"/g)].map(item=>item[1]).join(",")==="general,food_retail,fashion,electronics,cosmetics,automotive,construction,furniture")],
  ["le profil métier propose uniquement les huit secteurs actuels", [...app.matchAll(/<select name="businessType" required>([\s\S]*?)<\/select>/g)].some(match => [...match[1].matchAll(/<option value="([^"]+)"/g)].map(item=>item[1]).join(",")==="general,food_retail,fashion,electronics,cosmetics,automotive,construction,furniture")],
  ["les anciens secteurs restent compatibles sans migration automatique", ["pharmacy","agriculture","wholesale","supermarket","ecommerce","services"].every(key=>server.includes(key+": { label:")&&fields.includes(key+":")) && app.includes("legacySectorMap")],
  ["le cache PWA est renouvelé pour les nouveaux choix de secteur", fs.readFileSync("public/sw.js","utf8").includes('const CACHE_PREFIX = "ismaglobal-shell-"') && /const CACHE_NAME = CACHE_PREFIX \+ "v\d+"/.test(fs.readFileSync("public/sw.js","utf8"))],
  ["chaque secteur possède un profil métier serveur", sectorKeys.every(key => server.includes("  " + key + ": { label:"))],
  ["chaque secteur possède ses champs produits spécialisés", sectorKeys.every(key => fields.includes("    " + key + ":["))],
  ["électronique combine le suivi individuel IMEI et l’identification facultative des lots de livraison", fields.includes('["track_serials","Suivre chaque appareil par IMEI / numéro de série","checkbox"]') && fields.includes('["batch_tracking","Identifier les lots de livraison (facultatif)","checkbox"]')],
  ["chaque secteur affiche son logo SVG correspondant", Object.entries(sectorLogos).every(([key, logo]) => html.includes('data-sector-choice="' + key + '"' ) && html.includes('/images/sector-logos.svg#' + logo) && logos.includes('id="' + logo + '"' ))],
  ["activités reconnues côté serveur", server.includes("const BUSINESS_ACTIVITIES = new Set(")],
  ["modules métier ajoutés selon les activités", server.includes("const ACTIVITY_MODULES = {") && server.includes("equipment_rental:") && server.includes("construction_projects:")],
  ["modules sectoriels et activités fusionnés sans doublons", server.includes("activities.flatMap(activity => ACTIVITY_MODULES[activity]")],
  ["champs produits spécialisés selon les activités", fields.includes("const activityFields={")],
  ["champs activité transmis à l’éditeur produit", app.includes("currentUser?.businessConfig?.activities||[]")],
  ["profil métier recharge les activités enregistrées", app.includes("profile.businessConfig?.activities")],
  ["sélecteur d’activités présent à l’inscription et dans Mes espaces", (html.match(/name="businessActivities"/g)||[]).length === 2],
  ["table des variantes", migration.includes("CREATE TABLE IF NOT EXISTS product_variants")],
  ["variantes liées aux factures et ventes rapides", migration.includes("invoice_items ADD COLUMN IF NOT EXISTS variant_id") && migration.includes("quick_sale_items ADD COLUMN IF NOT EXISTS variant_id")],
  ["migration complémentaire pour les lots de variantes", variantStockMigration.includes("stock_lots ADD COLUMN IF NOT EXISTS variant_id")],
  ["variantes chargées avec les produits", server.includes("AS variants")],
  ["API variantes limitée à l’entreprise et au produit", server.includes("WHERE id=$1 AND company_id=$2 AND product_id=$3")],
  ["réception utilise l’unité de référence enregistrée dans le catalogue",server.includes("function resolveProductUnit")&&!server.includes("getProductUnitConfig({...productAttributes,unitConfig:req.body.unitConfig})")],
  ["produits historiques sans configuration restent compatibles avec l’unité Unité",server.includes('unitConfig:{baseUnit:{code:"unit",label:"Unité",factor:1}')],
  ["réception présélectionne l’unité d’achat définie dans le catalogue",app.includes("unitConfig.purchaseUnit?.code||unitConfig.baseUnit?.code")],
  ["réception incrémente le stock de la variante", server.includes("UPDATE product_variants SET stock=stock+$1")],
  ["factures et ventes rapides utilisent les variantes et leurs quantités converties", server.includes("line.variant?.id||null") && server.includes("x.variant?.id||null") && server.includes("line.stockQty,line.variant.id") && server.includes("stockQty=qty*unit.factor")],
  ["annulation restaure le stock des variantes", server.includes("g.items.filter(x=>x.variant_id)")],
  ["catalogue gère les variantes", html.includes("productVariantsEditor") && app.includes("collectProductVariants")],
  ["facturation sélectionne les variantes", app.includes('variantSelect.className="line-variant"') && app.includes('variantId:Number(r.querySelector(".line-variant")')],
  ["vente rapide sélectionne les variantes", html.includes('id="quickVariant"') && app.includes("variantId:variant?.id")],
  ["réception de stock sélectionne les variantes", html.includes('name="variantId"') && app.includes("elements.variantId")],
  ["inventaire permet les ajustements par variante", app.includes("adjustVariant") && server.includes("variantStock:variant?")],
  ["stock général existant reste vendable à côté des variantes", server.includes("quantitiesByProductStandard") && app.includes("productGeneralStock(p)")],
  ["métadonnées de conversion ajoutées sans supprimer les quantités historiques", unitMigration.includes("ADD COLUMN IF NOT EXISTS stock_quantity") && unitMigration.includes("UPDATE invoice_items SET stock_quantity=quantity") && unitMigration.includes("ADD COLUMN IF NOT EXISTS unit_factor")],
  ["lots activables par secteur pour alimentation, mode, cosmétique, construction, maison, automobile et commerce général", ["food_retail","fashion","cosmetics","construction","furniture","automotive","general"].every(key => { const i=fields.indexOf(key + ":["); return i>=0 && fields.slice(i, fields.indexOf("\n",i)<0?fields.length:fields.indexOf("\n",i)).includes("batch_tracking"); })],
  ["réception affiche uniquement les champs de suivi utiles au produit", app.includes("function syncStockReceiptFields(product)") && app.includes("attrs.batch_tracking") && app.includes("attrs.expiry_tracking") && app.includes("attrs.track_serials") && html.includes('id="stockBatchField"') && html.includes('id="stockExpiryField"') && html.includes('id="stockSerialField"')],
  ["serveur exige le numéro de lot et la péremption lorsqu’ils sont activés", server.includes("if(productAttributes.batch_tracking&&!batchNumber)") && server.includes("if(productAttributes.expiry_tracking&&!expiry)")],
  ["unité de référence et conversions persistées côté serveur", server.includes("function resolveProductUnit") && server.includes("function getProductUnitConfig") && server.includes("additionalUnits") && app.includes("function readProductUnitConfig")],
  ["modèles de conditionnement adaptés aux huit secteurs", ["food_retail","fashion","electronics","cosmetics","construction","furniture","automotive","general"].every(key => fields.includes(key + ":[") && fields.includes('label:"')) && ["Carton de 24 bouteilles","Sac de 50 kg","Ballot de 50 pièces","Carton de 10 pièces","Palette de 40 sacs","Carton de 4 pièces","Boîte de 4 bougies","Paquet de 10 pièces"].every(label => fields.includes(label))],
  ["suivi des lots et de péremption activé par défaut pour alimentation, cosmétique et supermarché", fields.includes('["food_retail","cosmetics","supermarket"].includes(sector)?{batch_tracking:true,expiry_tracking:true}') && app.includes("defaultProductSectorAttributes")],
  ["fiche produit : pas de raccourcis de conditionnement préconfigurés", !html.includes('id="productUnitSuggestions"') && html.includes('id="productPackagingChoices"') && !app.includes('renderProductUnitSuggestions?.($("#productUnitSuggestions")')],
  ["cache PWA renouvelé pour les nouveaux modèles de conditionnement", fs.readFileSync("public/sw.js","utf8").includes('const CACHE_PREFIX = "ismaglobal-shell-"') && /const CACHE_NAME = CACHE_PREFIX \+ "v\d+"/.test(fs.readFileSync("public/sw.js","utf8"))],
  ["historique des lots affiche la quantité saisie et sa conversion en unité de référence", app.includes("Réception : '") && app.includes("l.entered_quantity??l.quantity_received") && html.includes("Disponible / reçu (unité de base)")],
  ["réceptions de stock converties en unité de référence", server.includes("const stockQuantity=quantity*unit.factor") && server.includes("entered_quantity,unit_code,unit_factor")],
  ["achats fournisseurs et réceptions convertis", server.includes("const unit=resolveProductUnit(product,it.unitCode)") && server.includes("quantity*factor") && app.includes("purchase-unit") && unitFollowupMigration.includes("purchase_items") && unitFollowupMigration.includes("unit_factor")],
  ["factures et ventes rapides débitent les quantités converties", server.includes("stockQty=qty*unit.factor") && server.includes("line.stockQty, line.unit.label, line.unit.factor") && app.includes('unitCode:r.querySelector(".line-unit")')],
  ["annulation restitue les quantités converties et les lots", server.includes("COALESCE(stock_quantity,quantity) AS stock_quantity") && server.includes("UPDATE stock_lots sl SET quantity_remaining=sl.quantity_remaining+slc.quantity")]
];
checks.push(
  ["aperçu de réception affiche la conversion, le stock avant/après et le coût",app.includes("function updateStockReceiptPreview(form)")&&app.includes("stockReceiptPreview")&&app.includes("Coût d’achat total")&&app.includes("Stock après réception")],
  ["aperçu de réception se recalcule lors des changements de quantité, prix, unité et variante",app.includes('["quantity","unitCost"].includes(e.target.name)')&&app.includes('elements.unitCode.addEventListener("change"')&&app.includes('elements.variantId.addEventListener("change"')],
  ["aperçu de réception reste informatif et ne modifie pas le stock avant validation",app.includes("function updateStockReceiptPreview(form)")&&!app.slice(app.indexOf("function updateStockReceiptPreview(form)"),app.indexOf("function syncStockReceiptFields(product)")).includes("api(")]
);
checks.push(
  ["catalogue produit affiche les correspondances Nombre C, Nombre Sts et Nombre Pce",app.includes("function unitCountAbbreviation")&&app.includes("carton:'C'")&&app.includes("sachet:'Sts'")&&app.includes("piece:'Pce'")],
  ["aperçu de conditionnement disponible pendant la réception",app.includes("function renderPackagingCatalogPreview")&&app.includes("quantityInParent")&&html.includes('id="stockReceiptPackaging"')],
  ["achat affiche le catalogue du produit et adapte le nombre à acheter à l’unité choisie",app.includes("function purchasePackagingCatalog")&&app.includes("function syncPurchaseQuantityLabels")&&app.includes("purchase-packaging-catalog")&&app.includes("à acheter")],
  ["réception affiche le nombre de conditionnements à réceptionner",app.includes("function syncStockReceiptLabels")&&app.includes("à réceptionner")&&app.includes("unitCountLabel(x.unit_code||'unité')")],
  ["les mêmes abréviations sont affichées dans les unités de vente et d’achat",app.includes("unitCountLabel(u.label)+' · '")&&app.includes("function fillProductUnitSelect")]
);
checks.push(
  ["contrôle historique des ventes rapides joint la table parent pour isoler l’entreprise",server.includes("JOIN quick_sales s ON s.id=i.sale_id WHERE s.company_id=$1 AND i.product_id=$2")],
  ["contrôle historique des factures joint la table parent pour isoler l’entreprise",server.includes("JOIN invoices v ON v.id=i.invoice_id WHERE v.company_id=$1 AND i.product_id=$2")],
  ["contrôle historique des achats joint la table parent pour isoler l’entreprise",server.includes("JOIN purchases p ON p.id=i.purchase_id WHERE p.company_id=$1 AND i.product_id=$2")],
  ["aucune table de lignes de vente ou facture n’est interrogée avec une colonne company_id inexistante",!server.includes("FROM quick_sale_items WHERE company_id=$1")&&!server.includes("FROM invoice_items WHERE company_id=$1")&&!server.includes("FROM purchase_items WHERE company_id=$1")]
);
const packagingStart=app.indexOf("function packagingUnitLabels(form){");
const packagingEnd=app.indexOf("function renderProductUnitConfig(form,config){",packagingStart);
let hierarchicalPackagingWorks=false,packagingCycleRejected=false;
if(packagingStart>=0&&packagingEnd>packagingStart){
  const packagingSource=app.slice(packagingStart,packagingEnd);
  const boxes=[{value:"carton",checked:true},{value:"sachet",checked:true}];
  const form={elements:{
    baseUnitLabel:{value:"Pièce"},
    "packagingFactor-carton":{value:"50"},
    "packagingParent-carton":{value:"sachet"},
    "packagingFactor-sachet":{value:"40"},
    "packagingParent-sachet":{value:"__base__"}
  },querySelectorAll:()=>boxes};
  try{
    const sandbox={form,result:null};
    vm.runInNewContext(packagingSource+"\nresult=readProductUnitConfig(form);",sandbox);
    const carton=sandbox.result.additionalUnits.find(unit=>unit.label==="Carton");
    const sachet=sandbox.result.additionalUnits.find(unit=>unit.label==="Sachet");
    hierarchicalPackagingWorks=carton?.factor===2000&&carton?.quantityInParent===50&&carton?.parentLabel==="Sachet"&&sachet?.factor===40;
  }catch(error){hierarchicalPackagingWorks=false;console.error('Diagnostic emballages :',error.stack||error);}
  form.elements["packagingParent-sachet"].value="carton";
  try{
    const sandbox={form,result:null};
    vm.runInNewContext(packagingSource+"\nresult=readProductUnitConfig(form);",sandbox);
  }catch(error){packagingCycleRejected=String(error.message||error).includes("se renvoient");if(!packagingCycleRejected)console.error('Diagnostic cycle emballages :',error.stack||error);}
}
checks.push(
  ["achat calcule les totaux C, Sts et Pce selon la quantité saisie",app.includes("function packagingQuantityBreakdown")&&app.includes("renderPackagingQuantityBreakdown(row.querySelector('.purchase-quantity-breakdown')")&&app.includes("purchase-qty').addEventListener('input'")],
  ["réception affiche les totaux C, Sts et Pce à partir de la configuration enregistrée",app.includes("const breakdown=packagingQuantityBreakdown(product,unit,quantity)")&&app.includes("Répartition du conditionnement")],
  ["les calculs de conditionnement ne modifient pas le stock avant validation",app.includes("function updateStockReceiptPreview(form)")&&!app.slice(app.indexOf("function updateStockReceiptPreview(form)"),app.indexOf("function syncStockReceiptLabels(form)")).includes("api(")]
);
checks.push(["conversion réelle : 1 carton = 50 sachets = 2 000 pièces",hierarchicalPackagingWorks]);
checks.push(["les emballages circulaires sont refusés",packagingCycleRejected]);

checks.push(
  ["fiche variante sans champs de prix d’achat ou de vente",!app.includes('class="variant-purchase"')&&!app.includes('class="variant-sale"')&&!app.includes('row.querySelector(".variant-purchase")')],
  ["modification d’une variante conserve ses prix existants",server.includes("SET sku=$1,label=$2,option_values=$3::jsonb,min_stock=$4,active=true")&&!server.includes("SET sku=$1,label=$2,option_values=$3::jsonb,min_stock=$4,purchase_price=$5,sale_price=$6")],
  ["nouvelle variante sans prix saisis dans la fiche produit",server.includes("VALUES($1,$2,$3,$4,$5::jsonb,0,$6,0,0)")],
  ["réception serveur utilise la configuration déjà enregistrée",server.includes("if(!productAttributes.unitConfig)")&&!server.includes("getProductUnitConfig({...productAttributes,unitConfig:req.body.unitConfig})")],
  ["fiche produit : prix de vente de l’unité de base visible et prix d’achat défini à la réception",html.includes('Prix de vente pour 1 unité de base (GNF)<input name="suggestedPrice" type="number"')&&html.includes('<input type="hidden" name="purchasePrice" value="0">')],
  ["prix d’achat saisi à la réception de marchandise",html.includes('Prix d’achat pour cette unité (GNF)<input name="unitCost"')&&app.includes("Number(form.elements.unitCost?.value)")]
);

checks.push(
  ["sorties de stock isolées par code et contenu réel du lot reçu",server.includes("unit_code=$4 AND unit_factor=$5")&&server.includes("{unitCode:bucket.unitCode,unitFactor:bucket.unitFactor}")&&server.includes("conditionnement « '+packaging.unitCode+' »")],
  ["ventes et factures regroupent séparément les conditionnements de contenus différents",server.includes("line.unit.label+\":\"+line.unit.factor")],
  ["coût d’achat réel conservé séparément pour chaque composition vendue",server.includes("actualUnitCostByBucket.get(Number(line.product.id)+\":\"+(line.variant?Number(line.variant.id):\"general\")+\":\"+line.unit.label+\":\"+line.unit.factor)")&&server.includes("actualUnitCostByBucket.get(Number(x.p.id)+\":\"+(x.variant?Number(x.variant.id):\"general\")+\":\"+x.unit.label+\":\"+x.unit.factor)")],
  ["prix de vente distinct enregistré pour chaque conditionnement",app.includes("packagingSalePrice-")&&app.includes("salePrice:n.salePrice")&&server.includes("salePrice:unit?.salePrice==null?null:Number(unit.salePrice)")],
  ["vente et facture utilisent le prix propre au conditionnement",app.includes("unit.salePrice==null?Number(p.suggested_price||0)*actual:Number(unit.salePrice)")&&app.includes("u.salePrice==null?Number(p?.suggested_price||0)*factor:Number(u.salePrice)")&&server.includes("unit.salePrice==null?Number(product.suggested_price||0)*unit.factor:unit.salePrice")],
  ["nouveau produit : unité de référence par défaut Unité",html.includes('name="baseUnitLabel" value="Unité"')],
  ["fiche produit : choix manuel des conditionnements Carton, Casier, Sachet et Lot",html.includes('id="productPackagingChoices"')&&["carton","casier","sachet","lot"].every(code=>html.includes('name="packagingEnabled" value="'+code+'"'))],
  ["fiche produit : aucun conditionnement ni facteur précoché",!html.includes('name="packagingEnabled" value="carton" checked')&&html.includes('name="packagingFactor-carton"')],
  ["fiche produit : aperçu des conversions du catalogue",html.includes('id="productPackagingCatalogPreview"')],
  ["fiche produit : informations complémentaires ouvertes et visibles",html.includes('data-feature-group="productExtras" open')&&["productCode","sku","barcode","brand","manufacturer","warranty","description","minStock"].every(name=>html.includes('name="'+name+'"'))],
  ["fiche produit : caractéristiques du secteur ouvertes et visibles",html.includes('data-feature="sectorAttributes" open')&&html.includes('id="productAttributesFields"')],
  ["fiche produit : catégorie visible par défaut",html.includes('data-feature="category">Catégorie')&&app.includes("category:true")],
  ["fiche produit : variantes visibles et ajoutables",html.includes('data-feature="variants"><h4>Variantes et déclinaisons</h4>')&&html.includes('id="addProductVariant"')&&app.includes("variants:true")],
  ["réception : les unités du produit sont proposées et le coefficient réel est modifiable",app.includes("fillProductUnitSelect(receiptUnit,product")&&app.includes('name="unitFactor"')&&(app.includes("form.elements.unitFactor.value=String(selected?.factor||1)")||app.includes("factorInput.value=String(selected?.factor||1)"))],
  ["réception : le conditionnement d’achat configuré est présélectionné",app.includes("unitConfig.purchaseUnit?.code||unitConfig.baseUnit?.code")],
  ["vente rapide : contenu réel du conditionnement modifiable",html.includes('id="quickUnitFactor"')&&app.includes("unitFactor,serialNumbers")],
  ["facture : contenu réel du conditionnement transmis par ligne",app.includes("unitFactor:Number(r.querySelector(\".line-unit-factor\")?.value||1)")&&app.includes("line-unit-factor")],
  ["serveur : conversion de vente contrôlée pour facture et vente rapide",server.includes("const requestedFactor=item.unitFactor")&&server.includes("const requestedFactor=it.unitFactor")],
);

checks.push(
  ["API de vente : compositions disponibles isolées par entreprise, produit, variante et unité", server.includes('/api/sales/packaging-options') && server.includes('variant_id IS NOT DISTINCT FROM $3') && server.includes('unit_code=$4')],
  ["vente rapide : choix automatique des contenus réellement reçus", app.includes('fillSalePackagingChoices') && app.includes('refreshQuickPackagingChoices') && html.includes('Composition disponible à vendre') && html.includes('id="quickUnitFactor"')],
  ["composition proposée uniquement parmi les lots encore disponibles et non expirés", server.includes('quantity_remaining>0 AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)') && app.includes('disponible') && app.includes('Math.floor(quantity/factor)')],
);

checks.push(
  ["facture : compositions disponibles proposées par les lots reçus",app.includes("fillSalePackagingChoices(factorInput,p,v?.id,u")&&app.includes("factorInput=document.createElement(\"select\")")],
  ["facture : le prix est recalculé selon la composition choisie",app.includes("factorInput.addEventListener(\"change\"")&&app.includes("Number(v.sale_price)*factor")],
);
let failed = false;
for (const [label, ok] of checks) {
  console.log((ok ? "OK — " : "ÉCHEC — ") + label);
  if (!ok) failed = true;
}
if (failed) process.exit(1);
console.log("Configuration multi-activités et variantes : contrôles statiques validés.");

