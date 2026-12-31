"use strict";

/*
 * Nouveau catalogue ISMAGLOBAL.
 * Il remplace uniquement l'interface et le chargement du catalogue.
 * Les données restent dans products et dans les API existantes :
 * stock, ventes, factures, achats, variantes et MARKET conservent leurs liens.
 */
(function () {
  const $catalog = (selector) => document.querySelector(selector);
  const safe = (value) => typeof window.esc === "function"
    ? window.esc(value)
    : String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const number = (value) => typeof window.wholeNumber === "function"
    ? window.wholeNumber(value)
    : Math.round(Number(value) || 0).toLocaleString("fr-FR");
  const currency = (value) => typeof window.money === "function"
    ? window.money(value)
    : number(value) + " GNF";

  function currentProducts() {
    return Array.isArray(products) ? products : [];
  }

  function renderCatalog() {
    const root = $catalog("#productsBody");
    if (!root) return;
    root.setAttribute("aria-busy", "false");
    const query = ($catalog("#productSearch")?.value || "").trim().toLocaleLowerCase("fr");
    const all = currentProducts();
    const filtered = all.filter((p) => {
      const haystack = [
        p.name, p.product_code, p.sku, p.category, p.barcode,
        JSON.stringify(p.attributes || {}), JSON.stringify(p.variants || [])
      ].join(" ").toLocaleLowerCase("fr");
      return haystack.includes(query);
    });

    const totalUnits = all.reduce((sum, p) => sum + Math.max(0, Number(p.stock) || 0), 0);
    const lowStock = all.filter((p) => Number(p.stock) <= Number(p.min_stock ?? 5)).length;
    const count = $catalog("#catalogProductCount");
    const units = $catalog("#catalogStockUnits");
    const alerts = $catalog("#catalogLowStock");
    const shown = $catalog("#catalogShownCount");
    if (count) count.textContent = number(all.length);
    if (units) units.textContent = number(totalUnits);
    if (alerts) alerts.textContent = number(lowStock);
    if (shown) shown.textContent = filtered.length + " résultat(s)";

    root.innerHTML = '<div class="catalog-table-wrap"><table class="catalog-table"><thead><tr><th>Photo</th><th>Produit</th><th>Référence</th><th>Prix d’achat</th><th>Prix de vente</th><th>Stock</th><th>Actions</th></tr></thead><tbody>' +
      filtered.map((p) => {
        const variants = Array.isArray(p.variants) ? p.variants : [];
        const baseUnit = p.attributes?.unitConfig?.baseUnit?.label || "unité";
        const image = p.primary_image_id
          ? '<img class="catalog-table-image" src="/api/products/' + encodeURIComponent(p.id) + '/images/' + encodeURIComponent(p.primary_image_id) + '" alt="Photo de ' + safe(p.name) + '" loading="lazy">'
          : '<span class="catalog-table-image catalog-image-empty" aria-label="Aucune photo">—</span>';
        const stock = Math.max(0, Number(p.stock) || 0);
        const minimum = Math.max(0, Number(p.min_stock ?? 5) || 0);
        const low = stock <= minimum;
        const reference = p.sku || p.barcode || p.product_code || "—";
        const variantSummary = variants.length
          ? '<div class="catalog-table-variants">' + variants.map((v) =>
              '<span class="catalog-variant-chip">' +
                (v.image_id
                  ? '<img src="/api/products/' + encodeURIComponent(p.id) + '/variants/' + encodeURIComponent(v.id) + '/image" alt="' + safe(v.label || "Variante") + '" loading="lazy">'
                  : '<span class="catalog-variant-placeholder">—</span>') +
                '<span><b>' + safe(v.label || "Variante") + '</b><small>' + safe(v.sku || "Sans référence") + '</small></span>' +
              '</span>'
            ).join("") + '</div>'
          : '';
        return '<tr>' +
          '<td class="catalog-table-photo">' + image + '</td>' +
          '<td class="catalog-table-name"><strong>' + safe(p.name || "Produit sans nom") + '</strong><small>' + safe(p.category || "Sans catégorie") + ' · Code : ' + safe(p.product_code || "—") + '</small>' + variantSummary + '</td>' +
          '<td>' + safe(reference) + '</td>' +
          '<td class="catalog-table-number">' + currency(p.purchase_price || 0) + '</td>' +
          '<td class="catalog-table-number">' + currency(p.suggested_price || 0) + '</td>' +
          '<td><strong class="catalog-table-stock">' + number(stock) + ' ' + safe(baseUnit) + '</strong><small class="' + (low ? "catalog-low" : "catalog-ok") + '">' + (low ? "Seuil atteint" : "Disponible") + '</small></td>' +
          '<td class="catalog-table-actions"><button type="button" class="secondary small" data-edit="' + safe(p.id) + '">Modifier</button><button type="button" class="danger small" data-delete="' + safe(p.id) + '">Corbeille</button></td>' +
        '</tr>';
      }).join("") +
      '</tbody></table></div>';

    const empty = $catalog("#emptyProducts");
    if (empty) {
      empty.classList.toggle("hidden", filtered.length > 0);
      empty.textContent = all.length
        ? "Aucun produit ne correspond à votre recherche."
        : "Votre catalogue est vide. Ajoutez votre premier produit pour le relier au stock, aux ventes et aux factures.";
    }
  }

  async function loadCatalog() {
    const requestVersion = ++productLoadVersion;
    const companyKey = currentProductCompanyKey();
    const root = $catalog("#productsBody");
    if (root) root.setAttribute("aria-busy", "true");
    setProductsLoadStatus("Chargement du catalogue de votre entreprise…");
    try {
      const rows = await api("/api/products");
      if (requestVersion !== productLoadVersion || companyKey !== currentProductCompanyKey()) return products;
      if (!Array.isArray(rows)) throw new Error("Le serveur a renvoyé un catalogue invalide.");
      products = rows;
      renderCatalog();
      setProductsLoadStatus(rows.length
        ? rows.length + " produit(s) synchronisé(s) avec les modules de gestion."
        : "Aucun produit enregistré dans cet espace commercial.");
      return products;
    } catch (error) {
      if (requestVersion !== productLoadVersion || companyKey !== currentProductCompanyKey()) return products;
      const root = $catalog("#productsBody");
      if (root) root.setAttribute("aria-busy", "false");
      const empty = $catalog("#emptyProducts");
      if (empty) { empty.textContent = "Impossible de charger les produits : " + (error.message || "erreur de connexion") + ". Vérifiez la connexion puis réessayez."; empty.classList.remove("hidden"); }
      setProductsLoadStatus("Échec du chargement du catalogue.");
      if (typeof toast === "function") toast(error.message || "Impossible de charger le catalogue.", true);
      return products;
    }
  }

  // Les autres rubriques continuent d'appeler loadProducts() et partagent le même tableau.
  window.renderProducts = renderCatalog;
  window.loadProducts = loadCatalog;
  window.ISMAGLOBALProductsCatalog = Object.freeze({
    render: renderCatalog,
    reload: loadCatalog,
    source: "/api/products",
    sharedData: "products"
  });

  // Le gestionnaire historique est conservé pour les actions Modifier / Corbeille.
  $catalog("#productSearch")?.addEventListener("input", renderCatalog);
  renderCatalog();
})();
