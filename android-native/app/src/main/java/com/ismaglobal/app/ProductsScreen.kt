package com.ismaglobal.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale

private fun formatProductQuantity(value: Double): String =
    NumberFormat.getIntegerInstance(Locale.FRANCE).format(value)

@Composable
fun ProductsScreen(onBack: () -> Unit) {
    var products by remember { mutableStateOf<List<ProductItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    var dialog by remember { mutableStateOf("") }
    var selected by remember { mutableStateOf<ProductItem?>(null) }
    var name by remember { mutableStateOf("") }
    var sku by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("") }
    var barcode by remember { mutableStateOf("") }
    var minStock by remember { mutableStateOf("5") }
    var purchasePrice by remember { mutableStateOf("0") }
    var salePrice by remember { mutableStateOf("0") }
    var initialStock by remember { mutableStateOf("0") }
    var stockDelta by remember { mutableStateOf("") }
    var stockReason by remember { mutableStateOf("") }
    var formError by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun reload() {
        scope.launch {
            loading = true
            error = null
            try { products = IsmaApi.products() }
            catch (e: Exception) { error = e.message ?: "Impossible de charger les produits." }
            finally { loading = false }
        }
    }

    fun openProduct(product: ProductItem?) {
        selected = product
        name = product?.name.orEmpty()
        sku = product?.sku.orEmpty()
        category = product?.category.orEmpty()
        barcode = product?.barcode.orEmpty()
        minStock = (product?.minStock ?: 5.0).toString()
        purchasePrice = (product?.purchasePrice ?: 0.0).toString()
        salePrice = (product?.salePrice ?: 0.0).toString()
        initialStock = "0"
        formError = null
        dialog = "product"
    }

    LaunchedEffect(Unit) { reload() }
    val filtered = products.filter {
        it.name.contains(query, ignoreCase = true) ||
            it.sku.contains(query, ignoreCase = true) ||
            it.category.contains(query, ignoreCase = true) ||
            it.barcode.contains(query, ignoreCase = true)
    }
    val money = NumberFormat.getNumberInstance(Locale.FRANCE).apply { maximumFractionDigits = 0; minimumFractionDigits = 0 }

    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            IconButton(onClick = onBack) { Icon(Icons.Default.ArrowBack, contentDescription = "Retour") }
            Column(Modifier.weight(1f)) {
                Text("Produits et stocks", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text("${products.size} produit(s)", style = MaterialTheme.typography.bodySmall)
            }
            IconButton(onClick = { reload() }, enabled = !loading) {
                Icon(Icons.Default.Inventory2, contentDescription = "Actualiser")
            }
        }
        Button(onClick = { openProduct(null) }, modifier = Modifier.fillMaxWidth(), enabled = !saving) {
            Icon(Icons.Default.Add, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text("Ajouter un produit")
        }
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = query, onValueChange = { query = it }, modifier = Modifier.fillMaxWidth(),
            singleLine = true, label = { Text("Rechercher un produit") },
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) }
        )
        Spacer(Modifier.height(12.dp))
        if (error != null) {
            Text(error!!, color = MaterialTheme.colorScheme.error)
            TextButton(onClick = { reload() }) { Text("Réessayer") }
        }
        if (loading && products.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        } else if (filtered.isEmpty()) {
            Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                Text(if (products.isEmpty()) "Aucun produit enregistré." else "Aucun résultat.")
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.weight(1f)) {
                items(filtered, key = { it.id }) { product ->
                    val low = product.stock <= product.minStock
                    ElevatedCard(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(14.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(product.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                                    val meta = listOf(product.sku, product.category, product.barcode).filter { it.isNotBlank() }.joinToString(" · ")
                                    if (meta.isNotBlank()) Text(meta, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                SuggestionChip(onClick = {}, label = { Text(if (low) "Stock bas" else "Disponible") })
                            }
                            Spacer(Modifier.height(8.dp))
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Column {
                                    Text("Stock : ${formatProductQuantity(product.stock)}", fontWeight = FontWeight.Bold)
                                    Text("Seuil : ${formatProductQuantity(product.minStock)}", style = MaterialTheme.typography.bodySmall)
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text("${money.format(product.salePrice)} GNF", fontWeight = FontWeight.Bold)
                                    Text("Prix de vente", style = MaterialTheme.typography.bodySmall)
                                }
                            }
                            Spacer(Modifier.height(8.dp))
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                TextButton(onClick = {
                                    selected = product; stockDelta = ""; stockReason = ""; formError = null; dialog = "stock"
                                }) { Icon(Icons.Default.Tune, null); Text("Stock") }
                                TextButton(onClick = { openProduct(product) }) { Icon(Icons.Default.Edit, null); Text("Modifier") }
                                TextButton(onClick = { selected = product; formError = null; dialog = "delete" }) {
                                    Icon(Icons.Default.Delete, null, tint = MaterialTheme.colorScheme.error)
                                    Text("Supprimer", color = MaterialTheme.colorScheme.error)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (dialog == "product") {
        AlertDialog(
            onDismissRequest = { if (!saving) dialog = "" },
            title = { Text(if (selected == null) "Nouveau produit" else "Modifier le produit") },
            text = {
                Column(Modifier.heightIn(max = 480.dp).verticalScroll(rememberScrollState())) {
                    @Composable fun field(value: String, update: (String) -> Unit, label: String) {
                        OutlinedTextField(value, update, label = { Text(label) }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                        Spacer(Modifier.height(8.dp))
                    }
                    field(name, { name = it }, "Nom du produit *")
                    field(sku, { sku = it }, "Référence / SKU")
                    field(category, { category = it }, "Catégorie")
                    field(barcode, { barcode = it }, "Code-barres")
                    field(minStock, { minStock = it }, "Seuil d'alerte")
                    field(purchasePrice, { purchasePrice = it }, "Prix d'achat (GNF)")
                    field(salePrice, { salePrice = it }, "Prix de vente (GNF)")
                    if (selected == null) field(initialStock, { initialStock = it }, "Stock initial")
                    if (formError != null) Text(formError!!, color = MaterialTheme.colorScheme.error)
                }
            },
            confirmButton = {
                Button(enabled = !saving, onClick = {
                    val min = minStock.replace(',', '.').toDoubleOrNull()
                    val purchase = purchasePrice.replace(',', '.').toDoubleOrNull()
                    val sale = salePrice.replace(',', '.').toDoubleOrNull()
                    val initial = initialStock.replace(',', '.').toDoubleOrNull() ?: 0.0
                    if (name.isBlank() || min == null || purchase == null || sale == null || (selected == null && initialStock.isNotBlank() && initialStock.replace(',', '.').toDoubleOrNull() == null) || listOfNotNull(min, purchase, sale).any { it < 0 } || initial < 0) {
                        formError = "Vérifiez le nom, les quantités et les prix (valeurs positives)."
                    } else {
                        scope.launch {
                            saving = true; formError = null
                            try {
                                IsmaApi.saveProduct(selected?.id, name, sku, category, barcode, min, purchase, sale, initial)
                                dialog = ""; reload()
                            } catch (e: Exception) { formError = e.message ?: "Enregistrement impossible." }
                            finally { saving = false }
                        }
                    }
                }) { if (saving) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else Text("Enregistrer") }
            },
            dismissButton = { TextButton(onClick = { dialog = "" }, enabled = !saving) { Text("Annuler") } }
        )
    }

    if (dialog == "stock") {
        AlertDialog(
            onDismissRequest = { if (!saving) dialog = "" },
            title = { Text("Ajuster le stock") },
            text = {
                Column {
                    Text(selected?.name.orEmpty(), fontWeight = FontWeight.SemiBold)
                    Text("Stock actuel : ${formatProductQuantity(selected?.stock ?: 0.0)}")
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(stockDelta, { stockDelta = it }, label = { Text("Écart (+ entrée / - sortie)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    OutlinedTextField(stockReason, { stockReason = it }, label = { Text("Motif obligatoire") }, modifier = Modifier.fillMaxWidth())
                    if (formError != null) Text(formError!!, color = MaterialTheme.colorScheme.error)
                }
            },
            confirmButton = {
                Button(enabled = !saving, onClick = {
                    val delta = stockDelta.replace(',', '.').toDoubleOrNull()
                    if (delta == null || delta == 0.0 || stockReason.isBlank()) formError = "Saisissez un écart non nul et un motif."
                    else scope.launch {
                        saving = true
                        try {
                            IsmaApi.adjustStock(selected!!.id, delta, stockReason)
                            dialog = ""; reload()
                        } catch (e: Exception) { formError = e.message ?: "Ajustement impossible." }
                        finally { saving = false }
                    }
                }) { Text("Valider l'ajustement") }
            },
            dismissButton = { TextButton(onClick = { dialog = "" }, enabled = !saving) { Text("Annuler") } }
        )
    }

    if (dialog == "delete") {
        AlertDialog(
            onDismissRequest = { dialog = "" },
            title = { Text("Supprimer ce produit ?") },
            text = { Text("« ${selected?.name.orEmpty()} » sera placé dans la corbeille du site. Les données ne seront pas effacées définitivement.") },
            confirmButton = {
                Button(onClick = {
                    scope.launch {
                        saving = true
                        try { IsmaApi.deleteProduct(selected!!.id); dialog = ""; reload() }
                        catch (e: Exception) { formError = e.message ?: "Suppression impossible."; dialog = "delete" }
                        finally { saving = false }
                    }
                }, enabled = !saving) { Text("Mettre à la corbeille") }
            },
            dismissButton = { TextButton(onClick = { dialog = "" }) { Text("Annuler") } }
        )
    }
}
