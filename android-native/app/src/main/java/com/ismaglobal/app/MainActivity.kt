package com.ismaglobal.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.Image
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.layout.ContentScale
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.PointOfSale
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.MediaType.Companion.toMediaType
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

private const val API_BASE = "https://gestion-p5z4.onrender.com"

data class AppUser(
    val name: String,
    val email: String,
    val company: String,
    val role: String
)

data class ProductItem(val id: Int, val name: String, val sku: String, val category: String, val stock: Double, val minStock: Double, val salePrice: Double, val purchasePrice: Double = 0.0, val barcode: String = "")

data class DashboardData(
    val products: Int = 0,
    val stockUnits: Double = 0.0,
    val salesCount: Int = 0,
    val revenue: Double = 0.0,
    val paid: Double = 0.0,
    val lowStock: Int = 0
)

object SessionCookies : CookieJar {
    private val cookies = mutableListOf<Cookie>()
    @Synchronized override fun saveFromResponse(url: HttpUrl, received: List<Cookie>) {
        cookies.removeAll { old -> received.any { it.name == old.name && it.domain == old.domain && it.path == old.path } }
        cookies.addAll(received.filterNot { it.expiresAt < System.currentTimeMillis() })
    }
    @Synchronized override fun loadForRequest(url: HttpUrl): List<Cookie> {
        cookies.removeAll { it.expiresAt < System.currentTimeMillis() }
        return cookies.filter { it.matches(url) }
    }
    @Synchronized fun clear() = cookies.clear()
}

object IsmaApi {
    private val client = OkHttpClient.Builder()
        .cookieJar(SessionCookies)
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .build()
    private val jsonType = "application/json; charset=utf-8".toMediaType()

    private suspend fun request(path: String, method: String = "GET", body: JSONObject? = null): JSONObject =
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            val normalizedMethod = method.uppercase()
            val builder = Request.Builder().url(API_BASE + path).header("Accept", "application/json")
            val requestBody = body?.toString()?.toRequestBody(jsonType)
            when (normalizedMethod) {
                "GET", "HEAD" -> builder.method(normalizedMethod, null)
                "POST", "PUT", "PATCH" -> builder.method(
                    normalizedMethod,
                    requestBody ?: JSONObject().toString().toRequestBody(jsonType)
                )
                "DELETE" -> builder.method(normalizedMethod, requestBody)
                else -> throw IOException("Méthode HTTP non prise en charge : $normalizedMethod")
            }
            client.newCall(builder.build()).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                val data = try { JSONObject(raw) } catch (_: Exception) { JSONObject() }
                if (!response.isSuccessful) throw IOException(data.optString("error").ifBlank { "Erreur serveur (${response.code})." })
                data
            }
        }

    suspend fun login(email: String, password: String): AppUser {
        val data = request("/api/login", "POST", JSONObject().put("email", email).put("password", password))
        return parseUser(data.getJSONObject("user"))
    }

    suspend fun currentUser(): AppUser? {
        val data = request("/api/me")
        val user = data.optJSONObject("user") ?: return null
        return parseUser(user)
    }

    suspend fun logout() {
        try { request("/api/logout", "POST") } finally { SessionCookies.clear() }
    }

    suspend fun products(): List<ProductItem> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val request = Request.Builder().url(API_BASE + "/api/products").header("Accept", "application/json").get().build()
        client.newCall(request).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = try { JSONObject(raw).optString("error") } catch (_: Exception) { "Erreur serveur (${response.code})." }
                throw IOException(message.ifBlank { "Impossible de charger les produits." })
            }
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { i ->
                val item = array.getJSONObject(i)
                ProductItem(item.optInt("id"), item.optString("name"), item.optString("sku"), item.optString("category"), item.optDouble("stock"), item.optDouble("min_stock", 5.0), item.optDouble("suggested_price"), item.optDouble("purchase_price"), item.optString("barcode"))
            }
        }
    }

    suspend fun saveProduct(id: Int?, name: String, sku: String, category: String, barcode: String, minStock: Double, purchasePrice: Double, salePrice: Double, initialStock: Double = 0.0) {
        val payload = JSONObject()
            .put("name", name.trim()).put("sku", sku.trim()).put("category", category.trim())
            .put("barcode", barcode.trim().ifBlank { JSONObject.NULL })
            .put("minStock", minStock).put("purchasePrice", purchasePrice).put("suggestedPrice", salePrice)
        if (id == null) payload.put("stock", initialStock)
        request(if (id == null) "/api/products" else "/api/products/$id", if (id == null) "POST" else "PUT", payload)
    }

    suspend fun deleteProduct(id: Int) { request("/api/products/$id", "DELETE") }

    suspend fun adjustStock(productId: Int, quantity: Double, reason: String) {
        request("/api/stock/adjustments", "POST", JSONObject()
            .put("productId", productId).put("quantity", quantity).put("reason", reason.trim()))
    }


    suspend fun quickSale(items: List<Triple<Int, Double, Double>>, paymentMethod: String): JSONObject {
        val lines = org.json.JSONArray()
        items.forEach { (productId, quantity, unitPrice) ->
            lines.put(JSONObject().put("productId", productId).put("quantity", quantity).put("unitPrice", unitPrice))
        }
        val payload = JSONObject()
            .put("items", lines)
            .put("paymentMethod", paymentMethod)
            .put("requestKey", java.util.UUID.randomUUID().toString())
        return request("/api/quick-sales", "POST", payload)
    }

    suspend fun expenses(): List<JSONObject> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/expenses").header("Accept", "application/json").get().build()
        client.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = try { JSONObject(raw).optString("error") } catch (_: Exception) { "Erreur serveur (${response.code})." }
                throw IOException(message.ifBlank { "Impossible de charger les dépenses." })
            }
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        }
    }

    suspend fun createExpense(label: String, amount: Double, category: String, note: String): JSONObject =
        request("/api/expenses", "POST", JSONObject().put("label", label.trim()).put("amount", amount).put("category", category).put("note", note.trim()))

    suspend fun contacts(kind: String): List<JSONObject> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        require(kind == "customers" || kind == "suppliers")
        val req = Request.Builder().url(API_BASE + "/api/$kind").header("Accept", "application/json").get().build()
        client.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = try { JSONObject(raw).optString("error") } catch (_: Exception) { "Erreur serveur (${response.code})." }
                throw IOException(message.ifBlank { "Impossible de charger les contacts." })
            }
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        }
    }

    suspend fun supplierBalances(): List<JSONObject> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/suppliers/balances").header("Accept", "application/json").get().build()
        client.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = try { JSONObject(raw).optString("error") } catch (_: Exception) { "Erreur serveur (${response.code})." }
                throw IOException(message.ifBlank { "Impossible de charger les soldes fournisseurs." })
            }
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        }
    }

    suspend fun createContact(kind: String, name: String, phone: String, email: String, address: String): JSONObject =
        request("/api/$kind", "POST", JSONObject().put("name", name.trim()).put("phone", phone.trim()).put("email", email.trim()).put("address", address.trim()))

    suspend fun supplierPayment(supplierId: Int, amount: Double, note: String): JSONObject =
        request("/api/supplier-payments", "POST", JSONObject().put("supplierId", supplierId).put("amount", amount).put("note", note.trim()))

    suspend fun customerHistory(id: Int): List<JSONObject> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/customers/$id/history").header("Accept", "application/json").get().build()
        client.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw IOException("Impossible de charger l'historique du client.")
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        }
    }

    suspend fun invoices(): List<JSONObject> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/invoices").header("Accept", "application/json").get().build()
        client.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = try { JSONObject(raw).optString("error") } catch (_: Exception) { "Erreur serveur (${response.code})." }
                throw IOException(message.ifBlank { "Impossible de charger les factures." })
            }
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        }
    }

    suspend fun invoiceDetails(id: Int): JSONObject = request("/api/invoices/$id")

    suspend fun payInvoice(id: Int, amount: Double, method: String, note: String): JSONObject =
        request("/api/invoices/$id/payments", "POST", JSONObject()
            .put("amount", amount).put("method", method).put("note", note.trim()))

    suspend fun salesHistory(): List<JSONObject> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/sales-history").header("Accept", "application/json").get().build()
        client.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = try { JSONObject(raw).optString("error") } catch (_: Exception) { "Erreur serveur (${response.code})." }
                throw IOException(message.ifBlank { "Impossible de charger l'historique des ventes." })
            }
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        }
    }

    suspend fun cashCurrent(): JSONObject? {
        val data = request("/api/cash/current")
        return data.takeIf { it.has("id") }
    }

    suspend fun cashSummary(): JSONObject? {
        val data = request("/api/cash/summary")
        return data.takeIf { it.has("id") }
    }

    suspend fun openCash(openingAmount: Double): JSONObject =
        request("/api/cash/open", "POST", JSONObject().put("openingAmount", openingAmount))

    suspend fun addCashMovement(type: String, label: String, amount: Double): JSONObject =
        request("/api/cash/movements", "POST", JSONObject()
            .put("type", type).put("label", label.trim()).put("amount", amount))

    suspend fun closeCash(closingAmount: Double, note: String): JSONObject =
        request("/api/cash/close", "POST", JSONObject()
            .put("closingAmount", closingAmount).put("note", note.trim()))

    suspend fun cashHistory(): List<JSONObject> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/cash/history").header("Accept", "application/json").get().build()
        client.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = try { JSONObject(raw).optString("error") } catch (_: Exception) { "Erreur serveur (${response.code})." }
                throw IOException(message.ifBlank { "Impossible de charger l'historique de caisse." })
            }
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        }
    }

    suspend fun dashboard(): DashboardData {
        val data = request("/api/dashboard")
        val products = data.optJSONObject("products") ?: JSONObject()
        val sales = data.optJSONObject("sales") ?: JSONObject()
        return DashboardData(
            products = products.optInt("count"),
            stockUnits = products.optDouble("units"),
            salesCount = sales.optInt("count"),
            revenue = sales.optDouble("revenue"),
            paid = sales.optDouble("paid"),
            lowStock = data.optInt("lowStock")
        )
    }

    private fun parseUser(user: JSONObject) = AppUser(
        name = user.optString("name"),
        email = user.optString("email"),
        company = user.optString("companyName"),
        role = user.optString("role")
    )
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { IsmaGlobalApp() }
    }
}

@Composable
private fun IsmaGlobalApp() {
    var user by remember { mutableStateOf<AppUser?>(null) }
    var dashboard by remember { mutableStateOf<DashboardData?>(null) }
    var showingProducts by remember { mutableStateOf(false) }
    var showingSales by remember { mutableStateOf(false) }
    var showingCash by remember { mutableStateOf(false) }
    var showingHistory by remember { mutableStateOf(false) }
    var showingInvoices by remember { mutableStateOf(false) }
    var showingContacts by remember { mutableStateOf(false) }
    var showingExpenses by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) {
        try {
            user = IsmaApi.currentUser()
            if (user != null) dashboard = IsmaApi.dashboard()
        } catch (_: Exception) {
            user = null
        } finally {
            loading = false
        }
    }

    MaterialTheme(
        colorScheme = lightColorScheme(
            primary = androidx.compose.ui.graphics.Color(0xFF142B45),
            secondary = androidx.compose.ui.graphics.Color(0xFF2878B8),
            background = androidx.compose.ui.graphics.Color(0xFFF4F7FB)
        )
    ) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            if (loading && user == null) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            } else if (user == null) {
                LoginScreen(
                    loading = loading,
                    error = error,
                    onLogin = { email, password ->
                        scope.launch {
                            loading = true; error = null
                            try { user = IsmaApi.login(email.trim(), password); dashboard = IsmaApi.dashboard() }
                            catch (e: Exception) { error = e.message ?: "Connexion impossible." }
                            finally { loading = false }
                        }
                    }
                )
            } else if (showingProducts) {
                ProductsScreen(onBack = { showingProducts = false })
            } else if (showingSales) {
                QuickSalesScreen(onBack = { showingSales = false })
            } else if (showingCash) {
                CashScreen(onBack = { showingCash = false })
            } else if (showingHistory) {
                SalesHistoryScreen(onBack = { showingHistory = false })
            } else if (showingInvoices) {
                InvoicesScreen(onBack = { showingInvoices = false })
            } else if (showingContacts) {
                ContactsScreen(onBack = { showingContacts = false })
            } else if (showingExpenses) {
                ExpensesScreen(onBack = { showingExpenses = false })
            } else {
                DashboardScreen(
                    onProducts = { showingProducts = true },
                    onSales = { showingSales = true },
                    onCash = { showingCash = true },
                    onHistory = { showingHistory = true },
                    onInvoices = { showingInvoices = true },
                    onContacts = { showingContacts = true },
                    onExpenses = { showingExpenses = true },
                    user = user!!,
                    data = dashboard,
                    loading = loading,
                    error = error,
                    onRefresh = {
                        scope.launch {
                            loading = true; error = null
                            try { dashboard = IsmaApi.dashboard() }
                            catch (e: Exception) { error = e.message ?: "Actualisation impossible." }
                            finally { loading = false }
                        }
                    },
                    onLogout = {
                        scope.launch {
                            loading = true
                            try { IsmaApi.logout() } finally { user = null; dashboard = null; loading = false }
                        }
                    }
                )
            }
        }
    }
}

@Composable
private fun LoginScreen(
    loading: Boolean,
    error: String?,
    onLogin: (String, String) -> Unit
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Image(painterResource(R.drawable.ismaglobal_mark), contentDescription = "Logo ISMAGLOBAL", modifier = Modifier.size(88.dp), contentScale = ContentScale.Fit)
        Spacer(Modifier.height(12.dp))
        Text("ISMAGLOBAL", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
        Text("Votre entreprise, votre gestion.", style = MaterialTheme.typography.bodyLarge)
        Spacer(Modifier.height(32.dp))
        Text("Connexion", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(16.dp))
        OutlinedTextField(email, { email = it }, label = { Text("Adresse e-mail") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(password, { password = it }, label = { Text("Mot de passe") }, singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
        if (error != null) { Spacer(Modifier.height(12.dp)); Text(error, color = MaterialTheme.colorScheme.error) }
        Spacer(Modifier.height(20.dp))
        Button(onClick = { onLogin(email, password) }, enabled = !loading && email.isNotBlank() && password.isNotBlank(), modifier = Modifier.fillMaxWidth().height(52.dp)) {
            if (loading) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp) else Text("Se connecter")
        }
        Spacer(Modifier.height(16.dp))
        Text("Connectez-vous avec les mêmes identifiants que sur votre site ISMAGLOBAL.", style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun DashboardScreen(
    user: AppUser,
    onProducts: () -> Unit,
    onSales: () -> Unit,
    onCash: () -> Unit,
    onHistory: () -> Unit,
    onInvoices: () -> Unit,
    onContacts: () -> Unit,
    onExpenses: () -> Unit,
    data: DashboardData?,
    loading: Boolean,
    error: String?,
    onRefresh: () -> Unit,
    onLogout: () -> Unit
) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Image(painterResource(R.drawable.ismaglobal_mark), contentDescription = "Logo ISMAGLOBAL", modifier = Modifier.size(42.dp))
                    Spacer(Modifier.width(10.dp))
                    Text("ISMAGLOBAL", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                }
                Text(user.company.ifBlank { user.name }, style = MaterialTheme.typography.bodyMedium)
            }
            IconButton(onClick = onRefresh, enabled = !loading) { Icon(Icons.Default.Refresh, "Actualiser") }
            IconButton(onClick = onLogout, enabled = !loading) { Icon(Icons.Default.Logout, "Déconnexion") }
        }
        Spacer(Modifier.height(24.dp))
        FilledTonalButton(onClick = onSales, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Default.PointOfSale, null)
            Spacer(Modifier.width(8.dp))
            Text("Effectuer une vente rapide")
        }
        Spacer(Modifier.height(8.dp))
        FilledTonalButton(onClick = onProducts, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Default.Inventory2, null)
            Spacer(Modifier.width(8.dp))
            Text("Consulter les produits et les stocks")
        }
        Spacer(Modifier.height(8.dp))
        FilledTonalButton(onClick = onCash, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Default.PointOfSale, null)
            Spacer(Modifier.width(8.dp))
            Text("Gérer la caisse")
        }
        Spacer(Modifier.height(8.dp))
        FilledTonalButton(onClick = onHistory, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Default.History, null)
            Spacer(Modifier.width(8.dp))
            Text("Historique des ventes")
        }
        Spacer(Modifier.height(8.dp))
        FilledTonalButton(onClick = onInvoices, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Default.ReceiptLong, null)
            Spacer(Modifier.width(8.dp))
            Text("Factures et règlements")
        }
        Spacer(Modifier.height(8.dp))
        FilledTonalButton(onClick = onContacts, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Default.People, null)
            Spacer(Modifier.width(8.dp))
            Text("Clients et fournisseurs")
        }
        Spacer(Modifier.height(8.dp))
        FilledTonalButton(onClick = onExpenses, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Default.Payments, null)
            Spacer(Modifier.width(8.dp))
            Text("Dépenses")
        }
        Spacer(Modifier.height(20.dp))
        Text("Bonjour, ${user.name}", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text("${user.role} · ${user.email}", style = MaterialTheme.typography.bodySmall)
        Spacer(Modifier.height(20.dp))
        if (loading && data == null) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (error != null) { Text(error, color = MaterialTheme.colorScheme.error); Spacer(Modifier.height(12.dp)) }
        data?.let {
            MetricCard("Ventes aujourd'hui", it.salesCount.toString(), "Chiffre d'affaires : ${it.revenue.toLong()} GNF", Icons.Default.PointOfSale)
            MetricCard("Produits", it.products.toString(), "Stock total : ${it.stockUnits}", Icons.Default.Inventory2)
            MetricCard("Alertes de stock", it.lowStock.toString(), "Produits à réapprovisionner", Icons.Default.Inventory2)
            MetricCard("Montant encaissé", "${it.paid.toLong()} GNF", "Sur les ventes du jour", Icons.Default.PointOfSale)
        }
        Spacer(Modifier.height(16.dp))
        Text("Application native — première étape", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text("La connexion et le tableau de bord utilisent directement les API sécurisées du site. Les autres modules seront ajoutés progressivement avant la version complète.", style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun MetricCard(title: String, value: String, detail: String, icon: androidx.compose.ui.graphics.vector.ImageVector) {
    ElevatedCard(Modifier.fillMaxWidth().padding(bottom = 12.dp)) {
        Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(30.dp))
            Spacer(Modifier.width(16.dp))
            Column {
                Text(title, style = MaterialTheme.typography.bodyMedium)
                Text(value, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text(detail, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}


@Composable
private fun QuickSalesScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var products by remember { mutableStateOf<List<ProductItem>>(emptyList()) }
    var quantities by remember { mutableStateOf<Map<Int, Double>>(emptyMap()) }
    var paymentMethod by remember { mutableStateOf("Orange Money") }
    var loading by remember { mutableStateOf(false) }
    var loadingProducts by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var success by remember { mutableStateOf<String?>(null) }

    fun total(): Double = products.filter { (quantities[it.id] ?: 0.0) > 0.0 }
        .sumOf { it.salePrice * (quantities[it.id] ?: 0.0) }

    LaunchedEffect(Unit) {
        try { products = IsmaApi.products() }
        catch (e: Exception) { error = e.message ?: "Chargement impossible." }
        finally { loadingProducts = false }
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("← Retour") }
            Text("Vente rapide", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        Text("Sélectionnez les articles et leurs quantités.", style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(12.dp))
        if (loadingProducts) LinearProgressIndicator(Modifier.fillMaxWidth())
        products.forEach { product ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(product.name, fontWeight = FontWeight.SemiBold)
                        Text("${product.salePrice.toLong()} GNF · Stock : ${product.stock}", style = MaterialTheme.typography.bodySmall)
                    }
                    IconButton(onClick = {
                        val current = quantities[product.id] ?: 0.0
                        if (current > 0) quantities = quantities + (product.id to (current - 1).coerceAtLeast(0.0))
                    }) { Text("−") }
                    Text((quantities[product.id] ?: 0.0).toInt().toString(), modifier = Modifier.padding(horizontal = 4.dp))
                    IconButton(onClick = {
                        val current = quantities[product.id] ?: 0.0
                        if (current < product.stock) quantities = quantities + (product.id to (current + 1))
                    }) { Text("+") }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        Text("Mode de paiement", fontWeight = FontWeight.SemiBold)
        Row(verticalAlignment = Alignment.CenterVertically) {
            listOf("Orange Money", "MTN Mobile Money", "Espèces").forEach { method ->
                FilterChip(selected = paymentMethod == method, onClick = { paymentMethod = method }, label = { Text(method) }, modifier = Modifier.padding(end = 4.dp))
            }
        }
        Text("Total : ${total().toLong()} GNF", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        if (paymentMethod == "Espèces") Text("Une caisse ouverte est obligatoire pour une vente en espèces.", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        success?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        Spacer(Modifier.height(12.dp))
        Button(
            onClick = {
                scope.launch {
                    loading = true; error = null; success = null
                    try {
                        val lines = products.filter { (quantities[it.id] ?: 0.0) > 0.0 }
                            .map { Triple(it.id, quantities[it.id] ?: 0.0, it.salePrice) }
                        val result = IsmaApi.quickSale(lines, paymentMethod)
                        val sale = result.optJSONObject("sale")
                        success = "Vente enregistrée · ${sale?.optString("id", "") ?: ""} · ${total().toLong()} GNF"
                        quantities = emptyMap()
                        products = IsmaApi.products()
                    } catch (e: Exception) { error = e.message ?: "Vente impossible." }
                    finally { loading = false }
                }
            },
            enabled = !loading && !loadingProducts && quantities.values.any { it > 0.0 } &&
                products.filter { (quantities[it.id] ?: 0.0) > 0.0 }.all { (quantities[it.id] ?: 0.0) <= it.stock },
            modifier = Modifier.fillMaxWidth()
        ) { if (loading) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else Text("Valider la vente") }
    }
}



@Composable
private fun CashScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var current by remember { mutableStateOf<JSONObject?>(null) }
    var summary by remember { mutableStateOf<JSONObject?>(null) }
    var history by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var openingAmount by remember { mutableStateOf("0") }
    var movementLabel by remember { mutableStateOf("") }
    var movementAmount by remember { mutableStateOf("") }
    var movementType by remember { mutableStateOf("in") }
    var countedAmount by remember { mutableStateOf("") }
    var closingNote by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    fun money(value: Double): String = "%,.0f".format(value).replace(',', ' ')
    fun refresh() {
        scope.launch {
            loading = true
            error = null
            try {
                current = IsmaApi.cashCurrent()
                summary = IsmaApi.cashSummary()
                history = IsmaApi.cashHistory()
            } catch (e: Exception) {
                error = e.message ?: "Impossible de charger la caisse."
            } finally { loading = false }
        }
    }

    LaunchedEffect(Unit) { refresh() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("← Retour") }
            Text("Gestion de caisse", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }

        if (current == null) {
            Text("Aucune caisse ouverte", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            OutlinedTextField(
                value = openingAmount, onValueChange = { openingAmount = it },
                label = { Text("Solde initial (GNF)") }, singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Button(
                onClick = {
                    scope.launch {
                        saving = true; error = null; message = null
                        try {
                            val amount = openingAmount.toDoubleOrNull()
                            if (amount == null || !amount.isFinite() || amount < 0) throw IOException("Saisissez un solde initial valide.")
                            IsmaApi.openCash(amount)
                            message = "Caisse ouverte avec succès."
                            refresh()
                        } catch (e: Exception) { error = e.message ?: "Ouverture impossible." }
                        finally { saving = false }
                    }
                },
                enabled = !saving && !loading && openingAmount.toDoubleOrNull()?.let { it.isFinite() && it >= 0 } == true,
                modifier = Modifier.fillMaxWidth()
            ) { Text(if (saving) "Ouverture..." else "Ouvrir la caisse") }
        } else {
            Text("Caisse ouverte", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
            val opening = current?.optDouble("opening_amount") ?: 0.0
            val expected = summary?.optDouble("expected_amount") ?: opening
            MetricCard("Solde initial", "${money(opening)} GNF", "Montant déclaré à l'ouverture", Icons.Default.PointOfSale)
            MetricCard("Solde théorique", "${money(expected)} GNF", "Selon les ventes et mouvements enregistrés", Icons.Default.PointOfSale)

            Text("Mouvement de caisse", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Row(verticalAlignment = Alignment.CenterVertically) {
                FilterChip(selected = movementType == "in", onClick = { movementType = "in" }, label = { Text("Entrée") })
                Spacer(Modifier.width(8.dp))
                FilterChip(selected = movementType == "out", onClick = { movementType = "out" }, label = { Text("Sortie") })
            }
            OutlinedTextField(value = movementLabel, onValueChange = { movementLabel = it }, label = { Text("Libellé du mouvement") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = movementAmount, onValueChange = { movementAmount = it }, label = { Text("Montant (GNF)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Button(
                onClick = {
                    scope.launch {
                        saving = true; error = null; message = null
                        try {
                            val amount = movementAmount.toDoubleOrNull()
                            if (movementLabel.isBlank() || movementLabel.length > 160) throw IOException("Le libellé est obligatoire (160 caractères maximum).")
                            if (amount == null || !amount.isFinite() || amount <= 0) throw IOException("Saisissez un montant positif.")
                            IsmaApi.addCashMovement(movementType, movementLabel, amount)
                            movementLabel = ""; movementAmount = ""
                            message = "Mouvement enregistré."
                            refresh()
                        } catch (e: Exception) { error = e.message ?: "Mouvement impossible." }
                        finally { saving = false }
                    }
                },
                enabled = !saving && !loading && movementLabel.isNotBlank() && movementAmount.toDoubleOrNull()?.let { it.isFinite() && it > 0 } == true,
                modifier = Modifier.fillMaxWidth()
            ) { Text("Enregistrer le mouvement") }

            Divider(Modifier.padding(vertical = 12.dp))
            Text("Clôturer la caisse", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            OutlinedTextField(value = countedAmount, onValueChange = { countedAmount = it }, label = { Text("Montant réellement compté (GNF)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = closingNote, onValueChange = { closingNote = it }, label = { Text("Note (facultatif)") }, modifier = Modifier.fillMaxWidth())
            Button(
                onClick = {
                    scope.launch {
                        saving = true; error = null; message = null
                        try {
                            val amount = countedAmount.toDoubleOrNull()
                            if (amount == null || !amount.isFinite() || amount < 0) throw IOException("Saisissez le montant réellement compté.")
                            IsmaApi.closeCash(amount, closingNote)
                            countedAmount = ""; closingNote = ""
                            message = "Caisse clôturée."
                            refresh()
                        } catch (e: Exception) { error = e.message ?: "Clôture impossible." }
                        finally { saving = false }
                    }
                },
                enabled = !saving && !loading && countedAmount.toDoubleOrNull()?.let { it.isFinite() && it >= 0 } == true,
                modifier = Modifier.fillMaxWidth()
            ) { Text("Confirmer la clôture") }
        }

        Spacer(Modifier.height(20.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Historique des caisses", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
        }
        if (history.isEmpty() && !loading) Text("Aucun historique disponible.", style = MaterialTheme.typography.bodySmall)
        history.forEach { item ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Column(Modifier.padding(12.dp)) {
                    val closed = item.optString("closed_at").isNotBlank() && item.optString("closed_at") != "null"
                    Text(if (closed) "Caisse clôturée" else "Caisse ouverte", fontWeight = FontWeight.SemiBold)
                    Text("Ouverture : ${money(item.optDouble("opening_amount"))} GNF", style = MaterialTheme.typography.bodySmall)
                    if (closed) {
                        Text("Compté : ${money(item.optDouble("closing_amount"))} GNF", style = MaterialTheme.typography.bodySmall)
                        Text("Théorique : ${money(item.optDouble("expected_amount"))} GNF", style = MaterialTheme.typography.bodySmall)
                    }
                    if (item.optString("note").isNotBlank() && item.optString("note") != "null") Text(item.optString("note"), style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}


@Composable
private fun SalesHistoryScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var sales by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    fun refresh() {
        scope.launch {
            loading = true
            error = null
            try { sales = IsmaApi.salesHistory() }
            catch (e: Exception) { error = e.message ?: "Impossible de charger les ventes." }
            finally { loading = false }
        }
    }
    fun money(value: Double): String = "%,.0f".format(value).replace(',', ' ')

    LaunchedEffect(Unit) { refresh() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("← Retour") }
            Text("Historique des ventes", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text("${sales.size} opération(s) récentes", style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
            TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        if (!loading && sales.isEmpty() && error == null) {
            Text("Aucune vente enregistrée.", style = MaterialTheme.typography.bodyMedium)
        }
        sales.forEach { sale ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
                Column(Modifier.padding(14.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(sale.optString("sale_type", "Vente"), fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        Text(sale.optString("reference"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                    }
                    Text(sale.optString("customer_name", "Client comptoir"), style = MaterialTheme.typography.bodyMedium)
                    val items = sale.optString("items")
                    if (items.isNotBlank() && items != "null") Text(items, style = MaterialTheme.typography.bodySmall)
                    Spacer(Modifier.height(6.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Total : ${money(sale.optDouble("total"))} GNF", fontWeight = FontWeight.SemiBold)
                            Text("Payé : ${money(sale.optDouble("paid"))} GNF", style = MaterialTheme.typography.bodySmall)
                        }
                        Text(sale.optString("payment_method"), style = MaterialTheme.typography.labelMedium)
                    }
                    val created = sale.optString("created_at")
                    if (created.isNotBlank() && created != "null") {
                        Spacer(Modifier.height(4.dp))
                        Text(created.replace("T", " ").take(16), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}


@Composable
private fun InvoicesScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var invoices by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var selected by remember { mutableStateOf<JSONObject?>(null) }
    var paymentAmount by remember { mutableStateOf("") }
    var paymentMethod by remember { mutableStateOf("Espèces") }
    var paymentNote by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    fun money(value: Double): String = "%,.0f".format(value).replace(',', ' ')
    fun refresh() {
        scope.launch {
            loading = true; error = null
            try {
                invoices = IsmaApi.invoices()
                val id = selected?.optInt("id") ?: 0
                if (id > 0) selected = IsmaApi.invoiceDetails(id)
            } catch (e: Exception) { error = e.message ?: "Impossible de charger les factures." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = { if (selected != null) selected = null else onBack() }) {
                Text(if (selected != null) "← Factures" else "← Retour")
            }
            Text(if (selected != null) "Détail de la facture" else "Factures", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }

        val invoice = selected
        if (invoice == null) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text("${invoices.size} facture(s)", modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
                TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
            }
            if (!loading && invoices.isEmpty() && error == null) Text("Aucune facture disponible.")
            invoices.forEach { item ->
                ElevatedCard(
                    Modifier.fillMaxWidth().padding(vertical = 5.dp),
                    onClick = {
                        val id = item.optInt("id")
                        if (id > 0) scope.launch {
                            loading = true; error = null
                            try { selected = IsmaApi.invoiceDetails(id) }
                            catch (e: Exception) { error = e.message ?: "Impossible d'ouvrir la facture." }
                            finally { loading = false }
                        }
                    }
                ) {
                    Column(Modifier.padding(14.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(item.optString("invoice_no"), fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            Text(if (item.optDouble("paid") >= item.optDouble("total")) "Payée" else "À régler", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelMedium)
                        }
                        Text(item.optString("customer_name").ifBlank { "Client comptoir" })
                        Text("Total : ${money(item.optDouble("total"))} GNF", fontWeight = FontWeight.SemiBold)
                        Text("Payé : ${money(item.optDouble("paid"))} GNF · Reste : ${money((item.optDouble("total")-item.optDouble("paid")).coerceAtLeast(0.0))} GNF", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        } else {
            val id = invoice.optInt("id")
            val total = invoice.optDouble("total")
            val paid = invoice.optDouble("paid")
            val remaining = (total-paid).coerceAtLeast(0.0)
            Text(invoice.optString("invoice_no"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Text("Client : ${invoice.optString("customer_name")}")
            Text("Total : ${money(total)} GNF")
            Text("Déjà payé : ${money(paid)} GNF")
            Text("Reste à payer : ${money(remaining)} GNF", color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(12.dp))
            Text("Articles", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            val items = invoice.optJSONArray("items")
            if (items != null) {
                for (i in 0 until items.length()) {
                    val line = items.optJSONObject(i) ?: continue
                    Text("${line.optString("product_name")} × ${line.optDouble("quantity")} — ${money(line.optDouble("line_total"))} GNF", style = MaterialTheme.typography.bodySmall)
                }
            }
            if (remaining > 0.0) {
                Spacer(Modifier.height(16.dp))
                Text("Enregistrer un règlement", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                OutlinedTextField(value = paymentAmount, onValueChange = { paymentAmount = it }, label = { Text("Montant (GNF)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                var expanded by remember { mutableStateOf(false) }
                Box {
                    OutlinedButton(onClick = { expanded = true }, modifier = Modifier.fillMaxWidth()) { Text("Mode : $paymentMethod") }
                    DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                        listOf("Espèces","Orange Money","MTN Mobile Money","Visa","Mastercard","Virement","Autre").forEach { method ->
                            DropdownMenuItem(text = { Text(method) }, onClick = { paymentMethod = method; expanded = false })
                        }
                    }
                }
                OutlinedTextField(value = paymentNote, onValueChange = { paymentNote = it }, label = { Text("Note (facultatif)") }, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = {
                        scope.launch {
                            saving = true; error = null; message = null
                            try {
                                val amount = paymentAmount.toDoubleOrNull()
                                if (amount == null || !amount.isFinite() || amount <= 0 || amount > remaining) throw IOException("Montant invalide ou supérieur au reste à payer.")
                                IsmaApi.payInvoice(id, amount, paymentMethod, paymentNote)
                                paymentAmount = ""; paymentNote = ""
                                selected = IsmaApi.invoiceDetails(id)
                                invoices = IsmaApi.invoices()
                                message = "Règlement enregistré."
                            } catch (e: Exception) { error = e.message ?: "Règlement impossible." }
                            finally { saving = false }
                        }
                    },
                    enabled = !saving && !loading && paymentAmount.toDoubleOrNull()?.let { it.isFinite() && it > 0 && it <= remaining } == true,
                    modifier = Modifier.fillMaxWidth()
                ) { Text(if (saving) "Enregistrement..." else "Enregistrer le règlement") }
            }
        }
    }
}


@Composable
private fun ContactsScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var kind by remember { mutableStateOf("customers") }
    var customers by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var suppliers by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var balances by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var selectedCustomer by remember { mutableStateOf<JSONObject?>(null) }
    var customerHistory by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var paymentId by remember { mutableStateOf<Int?>(null) }
    var paymentAmount by remember { mutableStateOf("") }
    var paymentNote by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    fun money(value: Double): String = "%,.0f".format(value).replace(',', ' ')
    fun refresh() {
        scope.launch {
            loading = true; error = null
            try {
                customers = IsmaApi.contacts("customers")
                suppliers = IsmaApi.contacts("suppliers")
                balances = IsmaApi.supplierBalances()
            } catch (e: Exception) { error = e.message ?: "Impossible de charger les contacts." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = { if (selectedCustomer != null) selectedCustomer = null else onBack() }) {
                Text(if (selectedCustomer != null) "← Clients" else "← Retour")
            }
            Text("Répertoire", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }

        val customer = selectedCustomer
        if (customer != null) {
            Text(customer.optString("name"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Text("Téléphone : ${customer.optString("phone")}")
            Text("E-mail : ${customer.optString("email")}")
            Text("Adresse : ${customer.optString("address")}")
            Spacer(Modifier.height(12.dp))
            Text("Historique des factures", fontWeight = FontWeight.SemiBold)
            customerHistory.forEach { inv ->
                Text("${inv.optString("invoice_no")} · ${money(inv.optDouble("total"))} GNF · payé ${money(inv.optDouble("paid"))} GNF", style = MaterialTheme.typography.bodySmall)
            }
            if (customerHistory.isEmpty() && !loading) Text("Aucune facture trouvée.", style = MaterialTheme.typography.bodySmall)
        } else {
            Row(verticalAlignment = Alignment.CenterVertically) {
                FilterChip(selected = kind == "customers", onClick = { kind = "customers"; message = null }, label = { Text("Clients (${customers.size})") })
                Spacer(Modifier.width(8.dp))
                FilterChip(selected = kind == "suppliers", onClick = { kind = "suppliers"; message = null }, label = { Text("Fournisseurs (${suppliers.size})") })
                Spacer(Modifier.weight(1f))
                TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
            }
            Text(if (kind == "customers") "Ajouter un client" else "Ajouter un fournisseur", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            OutlinedTextField(name, { name = it }, label = { Text("Nom *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(phone, { phone = it }, label = { Text("Téléphone") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(email, { email = it }, label = { Text("E-mail") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(address, { address = it }, label = { Text("Adresse") }, modifier = Modifier.fillMaxWidth())
            Button(
                onClick = {
                    scope.launch {
                        saving = true; error = null; message = null
                        try {
                            if (name.isBlank()) throw IOException("Le nom est obligatoire.")
                            IsmaApi.createContact(kind, name, phone, email, address)
                            name = ""; phone = ""; email = ""; address = ""
                            message = if (kind == "customers") "Client ajouté." else "Fournisseur ajouté."
                            refresh()
                        } catch (e: Exception) { error = e.message ?: "Enregistrement impossible." }
                        finally { saving = false }
                    }
                },
                enabled = !saving && !loading && name.isNotBlank(),
                modifier = Modifier.fillMaxWidth()
            ) { Text(if (saving) "Enregistrement..." else "Ajouter") }

            Spacer(Modifier.height(16.dp))
            Text(if (kind == "customers") "Liste des clients" else "Liste des fournisseurs", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            val list = if (kind == "customers") customers else suppliers
            list.forEach { item ->
                val id = item.optInt("id")
                val balance = balances.firstOrNull { it.optInt("id") == id }
                ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    Column(Modifier.padding(12.dp)) {
                        Text(item.optString("name"), fontWeight = FontWeight.SemiBold)
                        Text(item.optString("phone"), style = MaterialTheme.typography.bodySmall)
                        if (kind == "suppliers") {
                            Text("Solde fournisseur : ${money(balance?.optDouble("balance") ?: 0.0)} GNF", style = MaterialTheme.typography.bodySmall)
                            TextButton(onClick = { paymentId = id }) { Text("Enregistrer un règlement") }
                        } else {
                            TextButton(onClick = {
                                scope.launch {
                                    loading = true; error = null
                                    try { selectedCustomer = item; customerHistory = IsmaApi.customerHistory(id) }
                                    catch (e: Exception) { error = e.message ?: "Historique indisponible." }
                                    finally { loading = false }
                                }
                            }) { Text("Voir l'historique") }
                        }
                    }
                }
            }
            if (list.isEmpty() && !loading) Text("Aucun contact enregistré.")
            if (paymentId != null) {
                val supplier = suppliers.firstOrNull { it.optInt("id") == paymentId }
                Spacer(Modifier.height(12.dp))
                Text("Règlement : ${supplier?.optString("name")}", fontWeight = FontWeight.SemiBold)
                OutlinedTextField(paymentAmount, { paymentAmount = it }, label = { Text("Montant (GNF)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(paymentNote, { paymentNote = it }, label = { Text("Note (facultatif)") }, modifier = Modifier.fillMaxWidth())
                Row {
                    TextButton(onClick = { paymentId = null; paymentAmount = ""; paymentNote = "" }) { Text("Annuler") }
                    Spacer(Modifier.weight(1f))
                    Button(
                        onClick = {
                            scope.launch {
                                saving = true; error = null; message = null
                                try {
                                    val amount = paymentAmount.toDoubleOrNull()
                                    if (amount == null || !amount.isFinite() || amount <= 0) throw IOException("Saisissez un montant positif.")
                                    IsmaApi.supplierPayment(paymentId!!, amount, paymentNote)
                                    paymentId = null; paymentAmount = ""; paymentNote = ""
                                    message = "Règlement fournisseur enregistré."
                                    refresh()
                                } catch (e: Exception) { error = e.message ?: "Règlement impossible." }
                                finally { saving = false }
                            }
                        },
                        enabled = !saving && paymentAmount.toDoubleOrNull()?.let { it.isFinite() && it > 0 } == true
                    ) { Text("Valider") }
                }
            }
        }
    }
}


@Composable
private fun ExpensesScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var expenses by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var label by remember { mutableStateOf("") }
    var amount by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("Autre") }
    var note by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    fun money(value: Double): String = "%,.0f".format(value).replace(',', ' ')
    fun refresh() {
        scope.launch {
            loading = true; error = null
            try { expenses = IsmaApi.expenses() }
            catch (e: Exception) { error = e.message ?: "Impossible de charger les dépenses." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("← Retour") }
            Text("Dépenses", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }

        Text("Enregistrer une dépense", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        OutlinedTextField(label, { label = it }, label = { Text("Libellé *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(amount, { amount = it }, label = { Text("Montant (GNF) *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        var expanded by remember { mutableStateOf(false) }
        Box {
            OutlinedButton(onClick = { expanded = true }, modifier = Modifier.fillMaxWidth()) { Text("Catégorie : $category") }
            DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                listOf("Loyer","Transport","Électricité","Eau","Salaires","Fournitures","Entretien","Autre").forEach { option ->
                    DropdownMenuItem(text = { Text(option) }, onClick = { category = option; expanded = false })
                }
            }
        }
        OutlinedTextField(note, { note = it }, label = { Text("Note (facultatif)") }, modifier = Modifier.fillMaxWidth())
        Button(
            onClick = {
                scope.launch {
                    saving = true; error = null; message = null
                    try {
                        val value = amount.toDoubleOrNull()
                        if (label.isBlank() || value == null || !value.isFinite() || value <= 0) throw IOException("Saisissez un libellé et un montant positif.")
                        IsmaApi.createExpense(label, value, category, note)
                        label = ""; amount = ""; note = ""
                        message = "Dépense enregistrée."
                        refresh()
                    } catch (e: Exception) { error = e.message ?: "Enregistrement impossible." }
                    finally { saving = false }
                }
            },
            enabled = !saving && !loading && label.isNotBlank() && amount.toDoubleOrNull()?.let { it.isFinite() && it > 0 } == true,
            modifier = Modifier.fillMaxWidth()
        ) { Text(if (saving) "Enregistrement..." else "Enregistrer la dépense") }

        Spacer(Modifier.height(18.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Historique des dépenses", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
        }
        val total = expenses.sumOf { it.optDouble("amount") }
        Text("Total affiché : ${money(total)} GNF", fontWeight = FontWeight.SemiBold)
        expenses.forEach { item ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(item.optString("label"), fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        Text("${money(item.optDouble("amount"))} GNF", fontWeight = FontWeight.SemiBold)
                    }
                    Text(item.optString("category"), style = MaterialTheme.typography.bodySmall)
                    if (item.optString("note").isNotBlank()) Text(item.optString("note"), style = MaterialTheme.typography.bodySmall)
                    val created = item.optString("created_at")
                    if (created.isNotBlank()) Text(created.replace("T", " ").take(16), style = MaterialTheme.typography.labelSmall)
                }
            }
        }
        if (expenses.isEmpty() && !loading) Text("Aucune dépense enregistrée.")
    }
}
