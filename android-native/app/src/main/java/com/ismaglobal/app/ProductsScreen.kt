package com.ismaglobal.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale

@Composable
fun ProductsScreen(onBack: () -> Unit) {
    var products by remember { mutableStateOf<List<ProductItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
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

    LaunchedEffect(Unit) { reload() }
    val filtered = products.filter {
        it.name.contains(query, ignoreCase = true) ||
            it.sku.contains(query, ignoreCase = true) ||
            it.category.contains(query, ignoreCase = true)
    }
    val money = NumberFormat.getNumberInstance(Locale.FRANCE)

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
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            label = { Text("Rechercher un produit") },
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) }
        )
        Spacer(Modifier.height(12.dp))
        if (loading && products.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        } else if (error != null && products.isEmpty()) {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(error!!, color = MaterialTheme.colorScheme.error)
                Spacer(Modifier.height(8.dp))
                Button(onClick = { reload() }) { Text("Réessayer") }
            }
        } else if (filtered.isEmpty()) {
            Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                Text(if (products.isEmpty()) "Aucun produit enregistré." else "Aucun résultat.")
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(filtered, key = { it.id }) { product ->
                    val low = product.stock <= product.minStock
                    ElevatedCard(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(product.name, modifier = Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                                SuggestionChip(
                                    onClick = {},
                                    label = { Text(if (low) "Stock bas" else "Disponible") },
                                    colors = SuggestionChipDefaults.suggestionChipColors(
                                        labelColor = if (low) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary
                                    )
                                )
                            }
                            val meta = listOf(product.sku, product.category).filter { it.isNotBlank() }.joinToString(" · ")
                            if (meta.isNotBlank()) Text(meta, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Spacer(Modifier.height(8.dp))
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Column {
                                    Text("Stock", style = MaterialTheme.typography.labelMedium)
                                    Text("${product.stock}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text("Prix de vente", style = MaterialTheme.typography.labelMedium)
                                    Text("${money.format(product.salePrice)} GNF", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                }
                            }
                            Text("Seuil d'alerte : ${product.minStock}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
}
