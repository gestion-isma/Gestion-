@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.ismaglobal.app

import android.os.Bundle
import java.io.FileOutputStream
import android.os.ParcelFileDescriptor
import android.os.CancellationSignal
import android.graphics.Paint
import android.print.pdf.PrintedPdfDocument
import android.print.PageRange
import android.print.PrintDocumentInfo
import android.print.PrintDocumentAdapter
import android.print.PrintAttributes
import android.print.PrintManager
import android.graphics.Bitmap
import android.content.Intent
import android.content.ClipData
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import android.graphics.pdf.PdfRenderer
import android.graphics.pdf.PdfDocument
import java.io.File
import android.graphics.BitmapFactory
import java.io.ByteArrayOutputStream
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.compose.setContent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.clickable
import androidx.compose.foundation.Image
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Inventory2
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
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.MediaType.Companion.toMediaType
import org.json.JSONObject
import java.io.IOException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import java.util.concurrent.TimeUnit
import java.util.UUID
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

private const val API_BASE = "https://gestion-p5z4.onrender.com"

// Affichage adapté aux unités guinéennes : quantités entières et GNF sans décimales.
private fun formatQuantity(value: Double): String =
    "%,.0f".format(value).replace(',', ' ')

data class AppUser(
    val name: String,
    val email: String,
    val company: String,
    val role: String,
    val isCompanyOwner: Boolean = false,
    val isPlatformAdmin: Boolean = false,
    val platformAdminType: String = "owner"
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

data class PurchaseDraftLine(val productId: Int, val productName: String, val quantity: Double, val unitCost: Double)
data class InvoiceDraftLine(val productId: Int, val productName: String, val quantity: Double, val unitPrice: Double)

object SessionCookies : CookieJar {
    private const val PREFS = "ismaglobal_secure_session"
    private const val COOKIE_KEY = "encrypted_cookies"
    private const val KEY_ALIAS = "ismaglobal_session_aes"
    private val cookies = mutableListOf<Cookie>()
    private var preferences: android.content.SharedPreferences? = null

    @Synchronized fun initialize(context: Context) {
        preferences = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        cookies.clear()
        restoreLocked()
    }

    private fun encryptionKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(KEY_ALIAS, null)
        if (existing is SecretKey) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build())
        return generator.generateKey()
    }

    private fun persistLocked() {
        try {
            val plain = cookies.joinToString("\n") { it.toString() }.toByteArray(Charsets.UTF_8)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, encryptionKey())
            val encrypted = cipher.doFinal(plain)
            val payload = cipher.iv + encrypted
            preferences?.edit()?.putString(COOKIE_KEY, Base64.encodeToString(payload, Base64.NO_WRAP))?.apply()
        } catch (_: Exception) {
            // Keep the live in-memory session working if secure persistence is unavailable.
        }
    }

    private fun restoreLocked() {
        try {
            val encoded = preferences?.getString(COOKIE_KEY, null) ?: return
            val payload = Base64.decode(encoded, Base64.NO_WRAP)
            if (payload.size <= 12) throw IllegalStateException("Session chiffrée invalide")
            val iv = payload.copyOfRange(0, 12)
            val encrypted = payload.copyOfRange(12, payload.size)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, encryptionKey(), GCMParameterSpec(128, iv))
            val plain = cipher.doFinal(encrypted).toString(Charsets.UTF_8)
            val baseUrl = API_BASE.toHttpUrl()
            plain.lineSequence().filter { it.isNotBlank() }.forEach { line ->
                Cookie.parse(baseUrl, line)?.let { cookie ->
                    if (cookie.expiresAt >= System.currentTimeMillis()) cookies.add(cookie)
                }
            }
        } catch (_: Exception) {
            cookies.clear()
            preferences?.edit()?.remove(COOKIE_KEY)?.apply()
        }
    }

    @Synchronized override fun saveFromResponse(url: HttpUrl, received: List<Cookie>) {
        cookies.removeAll { old -> received.any { it.name == old.name && it.domain == old.domain && it.path == old.path } }
        cookies.addAll(received.filterNot { it.expiresAt < System.currentTimeMillis() })
        persistLocked()
    }

    @Synchronized override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val before = cookies.size
        cookies.removeAll { it.expiresAt < System.currentTimeMillis() }
        if (cookies.size != before) persistLocked()
        return cookies.filter { it.matches(url) }
    }

    @Synchronized fun clear() {
        cookies.clear()
        preferences?.edit()?.remove(COOKIE_KEY)?.apply()
    }
}

private fun renderPdfProofPreview(context: Context, dataUrl: String): Bitmap? {
    var tempFile: File? = null
    var descriptor: ParcelFileDescriptor? = null
    var renderer: PdfRenderer? = null
    var page: PdfRenderer.Page? = null
    return try {
        if (!dataUrl.startsWith("data:application/pdf", ignoreCase = true)) return null
        val encoded = dataUrl.substringAfter(",", "")
        if (encoded.isBlank()) return null
        val bytes = Base64.decode(encoded, Base64.DEFAULT)
        if (bytes.isEmpty() || bytes.size > 12 * 1024 * 1024) return null
        tempFile = File.createTempFile("ismaglobal-proof-", ".pdf", context.cacheDir)
        tempFile.writeBytes(bytes)
        val openedDescriptor = ParcelFileDescriptor.open(tempFile, ParcelFileDescriptor.MODE_READ_ONLY)
        descriptor = openedDescriptor
        val openedRenderer = PdfRenderer(openedDescriptor)
        renderer = openedRenderer
        if (openedRenderer.pageCount < 1) return null
        val openedPage = openedRenderer.openPage(0)
        page = openedPage
        val scale = minOf(2f, 1600f / openedPage.width, 1600f / openedPage.height)
        val bitmap = Bitmap.createBitmap((openedPage.width * scale).toInt().coerceAtLeast(1), (openedPage.height * scale).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
        openedPage.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
        bitmap
    } catch (_: Exception) { null } finally {
        try { page?.close() } catch (_: Exception) {}
        try { renderer?.close() } catch (_: Exception) {}
        try { descriptor?.close() } catch (_: Exception) {}
        try { tempFile?.delete() } catch (_: Exception) {}
    }
}

private fun encodeImageDataUrl(context: Context, uri: android.net.Uri, maxBytes: Int): String {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    val boundsStream = context.contentResolver.openInputStream(uri) ?: throw IOException("Lecture de l'image impossible.")
    boundsStream.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw IOException("Image invalide.")
    var sample = 1
    while (maxOf(bounds.outWidth / sample, bounds.outHeight / sample) > 1800) sample *= 2
    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    var bitmap = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
        ?: throw IOException("Décodage de l'image impossible.")
    var quality = 88
    repeat(10) {
        val output = ByteArrayOutputStream()
        if (!bitmap.compress(Bitmap.CompressFormat.JPEG, quality, output)) throw IOException("Compression de l'image impossible.")
        val bytes = output.toByteArray()
        if (bytes.size <= maxBytes) return "data:image/jpeg;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
        if (quality > 52) {
            quality -= 9
        } else {
            val nextWidth = (bitmap.width * 0.78f).toInt().coerceAtLeast(1)
            val nextHeight = (bitmap.height * 0.78f).toInt().coerceAtLeast(1)
            if (nextWidth >= bitmap.width || nextHeight >= bitmap.height) throw IOException("Image trop volumineuse après optimisation.")
            val smaller = Bitmap.createScaledBitmap(bitmap, nextWidth, nextHeight, true)
            if (smaller !== bitmap) bitmap.recycle()
            bitmap = smaller
            quality = 82
        }
    }
    throw IOException("Impossible de réduire l'image à la taille autorisée.")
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

    suspend fun register(company: String, name: String, email: String, phone: String, address: String, password: String): JSONObject =
        request("/api/register", "POST", JSONObject().put("company", company.trim()).put("name", name.trim())
            .put("email", email.trim()).put("phone", phone.trim()).put("address", address.trim()).put("password", password))
    suspend fun verifyRegistration(email: String, code: String): JSONObject =
        request("/api/register/verify", "POST", JSONObject().put("email", email.trim()).put("code", code.trim()))
    suspend fun requestPasswordReset(email: String): JSONObject =
        request("/api/password/forgot", "POST", JSONObject().put("email", email.trim()))
    suspend fun resetPassword(email: String, code: String, password: String): JSONObject =
        request("/api/password/reset", "POST", JSONObject().put("email", email.trim()).put("code", code.trim()).put("password", password))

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


    suspend fun quickSale(items: List<Triple<Int, Double, Double>>, paymentMethod: String, requestKey: String): JSONObject {
        val lines = org.json.JSONArray()
        items.forEach { (productId, quantity, unitPrice) ->
            lines.put(JSONObject().put("productId", productId).put("quantity", quantity).put("unitPrice", unitPrice))
        }
        val payload = JSONObject()
            .put("items", lines)
            .put("paymentMethod", paymentMethod)
            .put("requestKey", requestKey)
        return request("/api/quick-sales", "POST", payload)
    }

    suspend fun purchases(): List<JSONObject> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/purchases").header("Accept", "application/json").get().build()
        client.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = try { JSONObject(raw).optString("error") } catch (_: Exception) { "Erreur serveur (${response.code})." }
                throw IOException(message.ifBlank { "Impossible de charger les achats." })
            }
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        }
    }

    suspend fun purchaseDetails(id: Int): JSONObject = request("/api/purchases/$id")

    suspend fun receivePurchase(purchaseId: Int, reference: String, requestKey: String, items: List<JSONObject>): JSONObject {
        val lines = org.json.JSONArray()
        items.forEach { lines.put(it) }
        return request("/api/purchases/$purchaseId/receipts", "POST", JSONObject()
            .put("reference", reference.trim()).put("requestKey", requestKey).put("items", lines))
    }

    suspend fun createPurchase(supplierId: Int?, reference: String, note: String, paid: Double, paymentMethod: String, requestKey: String, items: List<PurchaseDraftLine>): JSONObject {
        val lines = org.json.JSONArray()
        items.forEach { line -> lines.put(JSONObject().put("productId", line.productId).put("quantity", line.quantity).put("unitCost", line.unitCost)) }
        val payload = JSONObject().put("reference", reference.trim()).put("note", note.trim()).put("paid", paid)
            .put("paymentMethod", paymentMethod).put("requestKey", requestKey).put("items", lines)
        if (supplierId != null) payload.put("supplierId", supplierId)
        return request("/api/purchases", "POST", payload)
    }

    suspend fun reports(range: String): JSONObject = request("/api/reports?range=$range")

    suspend fun team(): List<JSONObject> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/team").header("Accept", "application/json").get().build()
        client.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = try { JSONObject(raw).optString("error") } catch (_: Exception) { "Erreur serveur (${response.code})." }
                throw IOException(message.ifBlank { "Impossible de charger l'équipe." })
            }
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        }
    }

    suspend fun createTeamMember(name: String, email: String, password: String, role: String): JSONObject {
        val payload = JSONObject().put("name", name.trim()).put("email", email.trim()).put("password", password).put("role", role)
        return request("/api/team", "POST", payload)
    }

    suspend fun setTeamMemberActive(id: Int, active: Boolean): JSONObject =
        request("/api/team/$id", "PATCH", JSONObject().put("active", active))

    suspend fun profile(): JSONObject = request("/api/profile")

    suspend fun appearance(): JSONObject = request("/api/appearance")
    suspend fun saveAppearance(payload: JSONObject): JSONObject = request("/api/appearance", "PUT", payload)

    suspend fun updateProfile(name: String, email: String, phone: String, avatarUrl: String): JSONObject =
        request("/api/profile", "PATCH", JSONObject().put("fullName", name.trim()).put("email", email.trim())
            .put("phone", phone.trim()).put("avatarUrl", avatarUrl))
    suspend fun deleteProfile(currentPassword: String, confirmEmail: String): JSONObject =
        request("/api/profile", "DELETE", JSONObject().put("currentPassword", currentPassword).put("confirmEmail", confirmEmail.trim()))
    suspend fun deleteCompany(currentPassword: String, confirmCompanyName: String): JSONObject =
        request("/api/company", "DELETE", JSONObject().put("currentPassword", currentPassword)
            .put("confirmCompanyName", confirmCompanyName.trim()).put("exportConfirmed", true))

    suspend fun changePassword(current: String, next: String): JSONObject =
        request("/api/security/password", "POST", JSONObject().put("currentPassword", current).put("newPassword", next))

    suspend fun securityActivity(): List<JSONObject> = jsonArray("/api/security/activity")
    suspend fun securitySessions(): List<JSONObject> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/security/sessions").header("Accept", "application/json").get().build()
        client.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw IOException("Impossible de charger les sessions.")
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        }
    }

    suspend fun revokeSession(id: String) { request("/api/security/sessions/$id", "DELETE") }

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

    suspend fun supplierPayments(): List<JSONObject> = jsonArray("/api/supplier-payments")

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

    suspend fun supplierPayment(supplierId: Int, amount: Double, note: String, paymentMethod: String, requestKey: String): JSONObject =
        request("/api/supplier-payments", "POST", JSONObject().put("supplierId", supplierId).put("amount", amount)
            .put("note", note.trim()).put("paymentMethod", paymentMethod).put("requestKey", requestKey))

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
    suspend fun createInvoice(customerName: String, dueDate: String, discount: Double, paid: Double, paymentMethod: String, requestKey: String, items: List<InvoiceDraftLine>): JSONObject {
        val lines = org.json.JSONArray()
        items.forEach { line -> lines.put(JSONObject().put("productId", line.productId).put("quantity", line.quantity).put("unitPrice", line.unitPrice)) }
        val payload = JSONObject().put("customerName", customerName.trim()).put("discount", discount)
            .put("paid", paid).put("paymentMethod", paymentMethod).put("requestKey", requestKey).put("items", lines)
        payload.put("dueDate", dueDate.trim().ifBlank { JSONObject.NULL })
        return request("/api/invoices", "POST", payload)
    }

    suspend fun payInvoice(id: Int, amount: Double, method: String, note: String, requestKey: String): JSONObject =
        request("/api/invoices/$id/payments", "POST", JSONObject()
            .put("amount", amount).put("method", method).put("note", note.trim()).put("requestKey", requestKey))

    suspend fun cancelSale(type: String, id: Int, reason: String, refundConfirmed: Boolean): JSONObject {
        require(type == "invoice" || type == "quick-sale")
        return request("/api/sales/$type/$id/cancel", "POST", JSONObject()
            .put("reason", reason.trim()).put("refundConfirmed", refundConfirmed))
    }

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


    private suspend fun jsonArray(path: String): List<JSONObject> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + path).header("Accept", "application/json").get().build()
        client.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = try { JSONObject(raw).optString("error") } catch (_: Exception) { "Erreur serveur (${response.code})." }
                throw IOException(message.ifBlank { "Chargement impossible." })
            }
            val array = org.json.JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        }
    }

    suspend fun stockMovements(): List<JSONObject> = jsonArray("/api/stock/movements")
    suspend fun trashItems(): List<JSONObject> = jsonArray("/api/trash")
    suspend fun archiveItem(type: String, id: Int) {
        request("/api/trash/${java.net.URLEncoder.encode(type, "UTF-8")}/$id/archive", "POST")
    }
    suspend fun emptyTrash(password: String): JSONObject =
        request("/api/trash", "DELETE", JSONObject().put("currentPassword", password))
    suspend fun restoreTrash(type: String, id: String) {
        request("/api/trash/${java.net.URLEncoder.encode(type, "UTF-8")}/${java.net.URLEncoder.encode(id, "UTF-8")}/restore", "POST")
    }
    suspend fun permanentlyDeleteTrash(type: String, id: String, password: String) {
        request("/api/trash/${java.net.URLEncoder.encode(type, "UTF-8")}/${java.net.URLEncoder.encode(id, "UTF-8")}", "DELETE", JSONObject().put("currentPassword", password))
    }


    suspend fun companySettings(): JSONObject = request("/api/settings/full")
    suspend fun saveCompanySettings(payload: JSONObject): JSONObject = request("/api/settings", "PUT", payload)
    suspend fun notificationSettings(): JSONObject = request("/api/settings/notifications")
    suspend fun saveNotificationSettings(payload: JSONObject): JSONObject = request("/api/settings/notifications", "PUT", payload)
    suspend fun markNotificationRead(id: Int): JSONObject = request("/api/settings/notifications/$id/read", "POST")
    suspend fun refreshNotifications(): JSONObject = request("/api/settings/notifications/refresh", "POST")

    suspend fun savePaymentMethods(items: org.json.JSONArray): JSONObject =
        request("/api/settings/payment-methods", "PUT", JSONObject().put("methods", items))
    suspend fun subscription(): JSONObject = request("/api/subscription")
    suspend fun subscriptionPayments(): List<JSONObject> = jsonArray("/api/subscription/payments")
    suspend fun requestSubscriptionPayment(planCode: String, cycle: String, senderPhone: String, reference: String, note: String, proofData: String): JSONObject =
        request("/api/subscription/payment-requests", "POST", JSONObject()
            .put("planCode", planCode).put("billingCycle", cycle).put("senderPhone", senderPhone.trim())
            .put("transactionReference", reference.trim()).put("note", note.trim()).put("proofData", proofData))
    suspend fun dataSummary(): JSONObject = request("/api/data/summary")
    suspend fun backupHistory(): List<JSONObject> = jsonArray("/api/data/backups")

    suspend fun auditLog(): List<JSONObject> = jsonArray("/api/audit")
    suspend fun restoreData(payload: JSONObject): JSONObject = request("/api/data/restore", "POST", payload)
    suspend fun exportDataPayload(): JSONObject = request("/api/data/export", "POST", JSONObject())
    suspend fun exportData(context: Context, destination: android.net.Uri) = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/data/export").post(JSONObject().toString().toRequestBody(jsonType)).header("Accept", "application/json").build()
        client.newCall(req).execute().use { response ->
            if (!response.isSuccessful) {
                val raw = response.body?.string().orEmpty()
                val message = try { JSONObject(raw).optString("error") } catch (_: Exception) { "Exportation impossible." }
                throw IOException(message.ifBlank { "Exportation impossible (${response.code})." })
            }
            val input = response.body?.byteStream() ?: throw IOException("Archive vide.")
            val output = context.contentResolver.openOutputStream(destination)
                ?: throw IOException("Impossible d'enregistrer le fichier.")
            input.use { source -> output.use { target -> source.copyTo(target) } }
        }
    }

    suspend fun platformSummary(): JSONObject = request("/api/platform/summary")
    suspend fun createPlatformCompany(company: String, name: String, email: String, password: String, phone: String, address: String): JSONObject =
        request("/api/platform/companies", "POST", JSONObject().put("company", company.trim()).put("name", name.trim())
            .put("email", email.trim()).put("password", password).put("phone", phone.trim()).put("address", address.trim()))

    suspend fun platformAdministrators(): List<JSONObject> = jsonArray("/api/platform/administrators")
    suspend fun createPlatformAdministrator(name: String, email: String, password: String): JSONObject =
        request("/api/platform/administrators", "POST", JSONObject().put("name", name.trim()).put("email", email.trim()).put("password", password))
    suspend fun setPlatformAdministratorActive(id: Int, active: Boolean): JSONObject =
        request("/api/platform/administrators/$id", "PATCH", JSONObject().put("active", active))
    suspend fun setPlatformSubscriptionStatus(id: Int, status: String): JSONObject =
        request("/api/platform/companies/$id/subscription", "PATCH", JSONObject().put("plan", "pro").put("status", status))
    suspend fun platformCompanies(): List<JSONObject> = jsonArray("/api/platform/companies")
    suspend fun platformPayments(): List<JSONObject> = jsonArray("/api/platform/payments")
    suspend fun platformCompanyLogo(id: Int): Bitmap? = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/platform/companies/$id/logo").header("Accept", "image/*").get().build()
        client.newCall(req).execute().use { response ->
            if (response.code == 404) return@withContext null
            if (!response.isSuccessful) throw IOException("Impossible de charger le logo de l'entreprise.")
            val stream = response.body?.byteStream() ?: return@withContext null
            BitmapFactory.decodeStream(stream)
        }
    }
    suspend fun platformCompanyPhoto(id: Int): Bitmap? = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val req = Request.Builder().url(API_BASE + "/api/platform/companies/$id/photo").header("Accept", "image/*").get().build()
        client.newCall(req).execute().use { response ->
            if (response.code == 404) return@withContext null
            if (!response.isSuccessful) throw IOException("Impossible de charger la photo de l'entreprise.")
            val stream = response.body?.byteStream() ?: return@withContext null
            BitmapFactory.decodeStream(stream)
        }
    }
    suspend fun platformPaymentProof(id: Int): JSONObject = request("/api/platform/payments/$id/proof")
    suspend fun approvePlatformPayment(id: Int): JSONObject = request("/api/platform/payments/$id/approve", "POST")
    suspend fun rejectPlatformPayment(id: Int, reason: String): JSONObject =
        request("/api/platform/payments/$id/reject", "POST", JSONObject().put("reason", reason))
    suspend fun setPlatformCompanyStatus(id: Int, status: String): JSONObject =
        request("/api/platform/companies/$id/status", "PATCH", JSONObject().put("status", status))

    suspend fun teamPermissions(): JSONObject = request("/api/team/permissions")
    suspend fun saveTeamPermissions(role: String, permissions: JSONObject): JSONObject =
        request("/api/team/permissions/${java.net.URLEncoder.encode(role, "UTF-8")}", "PUT", JSONObject().put("permissions", permissions))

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
        role = user.optString("role"),
        isCompanyOwner = user.optBoolean("isCompanyOwner"),
        isPlatformAdmin = user.optBoolean("isPlatformAdmin"),
        platformAdminType = user.optString("platformAdminType", "owner")
    )
}

private fun csvField(value: String): String = "\"" + value.replace("\"", "\"\"") + "\""

private fun tableToCsv(rows: org.json.JSONArray): String {
    val columns = linkedSetOf<String>()
    for (i in 0 until rows.length()) {
        val row = rows.optJSONObject(i) ?: continue
        val keys = row.keys()
        while (keys.hasNext()) columns.add(keys.next())
    }
    if (columns.isEmpty()) return "\uFEFFAucun enregistrement\r\n"
    val output = StringBuilder("\uFEFF")
    output.append(columns.joinToString(";") { csvField(it) }).append("\r\n")
    for (i in 0 until rows.length()) {
        val row = rows.optJSONObject(i) ?: JSONObject()
        output.append(columns.joinToString(";") { key ->
            val value = row.opt(key)
            csvField(if (value == null || value === JSONObject.NULL) "" else if (value is JSONObject || value is org.json.JSONArray) value.toString() else value.toString())
        }).append("\r\n")
    }
    return output.toString()
}

private fun writeCsvArchive(context: Context, destination: android.net.Uri, payload: JSONObject) {
    val tables = payload.optJSONObject("tables") ?: throw IOException("L'archive ne contient aucune table.")
    val output = context.contentResolver.openOutputStream(destination) ?: throw IOException("Impossible d'enregistrer le fichier CSV.")
    ZipOutputStream(output).use { zip ->
        val keys = tables.keys()
        var written = 0
        while (keys.hasNext()) {
            val tableName = keys.next()
            val rows = tables.optJSONArray(tableName) ?: org.json.JSONArray()
            val safeName = tableName.replace(Regex("[^A-Za-z0-9_-]"), "_")
            zip.putNextEntry(ZipEntry("$safeName.csv"))
            zip.write(tableToCsv(rows).toByteArray(Charsets.UTF_8))
            zip.closeEntry()
            written++
        }
        if (written == 0) throw IOException("Aucune donnée à exporter.")
    }
}

private fun writeDataSummaryPdf(context: Context, destination: android.net.Uri, payload: JSONObject) {
    val tables = payload.optJSONObject("tables") ?: throw IOException("L'archive ne contient aucune table.")
    val lines = mutableListOf<String>()
    lines.add("Rapport de sauvegarde ISMAGLOBAL")
    lines.add("Date : " + payload.optString("exported_at").replace("T", " ").take(16))
    lines.add("Entreprise ID : " + payload.optString("company_id"))
    lines.add("")
    lines.add("Volumes par rubrique")
    var total = 0
    val keys = tables.keys()
    while (keys.hasNext()) {
        val name = keys.next()
        val count = tables.optJSONArray(name)?.length() ?: 0
        total += count
        lines.add("$name : $count enregistrement(s)")
    }
    lines.add("")
    lines.add("Total : $total enregistrement(s)")
    val document = PdfDocument()
    try {
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 11f }
        val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 19f; typeface = android.graphics.Typeface.create(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD) }
        val pageHeight = 842
        val pageWidth = 595
        val linesPerPage = 48
        val pageCount = maxOf(1, (lines.size + linesPerPage - 1) / linesPerPage)
        for (pageIndex in 0 until pageCount) {
            val info = PdfDocument.PageInfo.Builder(pageWidth, pageHeight, pageIndex + 1).create()
            val page = document.startPage(info)
            val canvas = page.canvas
            var y = 54f
            val start = pageIndex * linesPerPage
            val end = minOf(lines.size, start + linesPerPage)
            for (index in start until end) {
                val line = lines[index]
                if (index == 0) {
                    canvas.drawText(line, 40f, y, titlePaint)
                    y += 34f
                } else {
                    canvas.drawText(line.take(95), 40f, y, paint)
                    y += 16f
                }
            }
            document.finishPage(page)
        }
        val output = context.contentResolver.openOutputStream(destination) ?: throw IOException("Impossible d'enregistrer le PDF.")
        output.use { document.writeTo(it) }
    } finally {
        document.close()
    }
}

private class InvoicePrintAdapter(
    private val context: Context,
    private val invoice: JSONObject,
    private val companyName: String,
    private val companyLogo: Bitmap? = null,
    private val documentLabel: String = "FACTURE",
    private val counterpartyLabel: String = "Client"
) : PrintDocumentAdapter() {
    private var document: PrintedPdfDocument? = null
    private var pageCount = 1

    override fun onLayout(
        oldAttributes: PrintAttributes?,
        newAttributes: PrintAttributes,
        cancellationSignal: CancellationSignal,
        callback: LayoutResultCallback,
        extras: android.os.Bundle?
    ) {
        if (cancellationSignal.isCanceled) {
            callback.onLayoutCancelled()
            return
        }
        document?.close()
        document = PrintedPdfDocument(context, newAttributes)
        val items = invoice.optJSONArray("items") ?: org.json.JSONArray()
        pageCount = maxOf(1, (items.length() + 23) / 24)
        val info = PrintDocumentInfo.Builder("Facture-${invoice.optString("invoice_no", "ISMAGLOBAL")}.pdf")
            .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
            .setPageCount(pageCount)
            .build()
        callback.onLayoutFinished(info, true)
    }

    override fun onWrite(
        pages: Array<out PageRange>,
        destination: ParcelFileDescriptor,
        cancellationSignal: CancellationSignal,
        callback: WriteResultCallback
    ) {
        val pdf = document
        if (pdf == null) {
            callback.onWriteFailed("Document PDF non initialisé.")
            return
        }
        try {
            val items = invoice.optJSONArray("items") ?: org.json.JSONArray()
            val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 10f }
            val bold = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 11f; typeface = android.graphics.Typeface.create(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD) }
            val title = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 20f; typeface = android.graphics.Typeface.create(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD) }
            val money = { value: Double -> "%,.0f".format(value).replace(',', ' ') + " GNF" }
            val written = mutableListOf<PageRange>()
            for (range in pages) {
                for (pageIndex in range.start..minOf(range.end, pageCount - 1)) {
                    if (cancellationSignal.isCanceled) {
                        callback.onWriteCancelled()
                        return
                    }
                    val page = pdf.startPage(pageIndex)
                    val canvas = page.canvas
                    val width = canvas.width.toFloat()
                    val margin = 38f
                    var y = 48f
                    if (companyLogo != null) canvas.drawBitmap(companyLogo, null, android.graphics.RectF(margin, y - 30f, margin + 52f, y + 22f), Paint(Paint.ANTI_ALIAS_FLAG))
                    canvas.drawText("ISMAGLOBAL", if (companyLogo != null) margin + 64f else margin, y, title)
                    y += 28f
                    canvas.drawText(companyName.take(60), margin, y, bold)
                    y += 28f
                    canvas.drawText("$documentLabel : ${invoice.optString("invoice_no")}", margin, y, bold)
                    y += 18f
                    canvas.drawText("$counterpartyLabel : ${invoice.optString("customer_name").ifBlank { "—" }}", margin, y, paint)
                    y += 16f
                    canvas.drawText("Date : ${invoice.optString("created_at")}", margin, y, paint)
                    y += 16f
                    canvas.drawText("Échéance : ${invoice.optString("due_date").ifBlank { "Non définie" }.take(10)}", margin, y, paint)
                    y += 26f
                    canvas.drawLine(margin, y, width - margin, y, paint)
                    y += 18f
                    canvas.drawText("Désignation", margin, y, bold)
                    canvas.drawText("Qté", width - 205f, y, bold)
                    canvas.drawText("Prix unitaire", width - 155f, y, bold)
                    canvas.drawText("Total", width - 75f, y, bold)
                    y += 12f
                    canvas.drawLine(margin, y, width - margin, y, paint)
                    y += 18f
                    val first = pageIndex * 24
                    val last = minOf(items.length(), first + 24)
                    for (index in first until last) {
                        val line = items.optJSONObject(index) ?: continue
                        val productName = line.optString("product_name").take(34)
                        canvas.drawText(productName, margin, y, paint)
                        canvas.drawText(formatQuantity(line.optDouble("quantity")), width - 205f, y, paint)
                        canvas.drawText(money(line.optDouble("unit_price")), width - 155f, y, paint)
                        canvas.drawText(money(line.optDouble("line_total")), width - 75f, y, paint)
                        y += 20f
                    }
                    if (pageIndex == pageCount - 1) {
                        y += 12f
                        canvas.drawLine(width - 230f, y, width - margin, y, paint)
                        y += 20f
                        canvas.drawText("Sous-total : ${money(invoice.optDouble("subtotal"))}", width - 220f, y, paint)
                        y += 18f
                        canvas.drawText("Remise : ${money(invoice.optDouble("discount"))}", width - 220f, y, paint)
                        y += 20f
                        canvas.drawText("TOTAL : ${money(invoice.optDouble("total"))}", width - 220f, y, bold)
                        y += 18f
                        canvas.drawText("Payé : ${money(invoice.optDouble("paid"))}", width - 220f, y, paint)
                        y += 18f
                        canvas.drawText("Reste : ${money((invoice.optDouble("total") - invoice.optDouble("paid")).coerceAtLeast(0.0))}", width - 220f, y, bold)
                        y += 30f
                        canvas.drawText("Merci pour votre confiance.", margin, y, paint)
                    }
                    pdf.finishPage(page)
                    written.add(PageRange(pageIndex, pageIndex))
                }
            }
            FileOutputStream(destination.fileDescriptor).use { pdf.writeTo(it) }
            callback.onWriteFinished(written.toTypedArray())
        } catch (e: Exception) {
            callback.onWriteFailed(e.message ?: "Échec de génération du PDF.")
        } finally {
            pdf.close()
            document = null
        }
    }
}

private class SupplierStatementPrintAdapter(
    private val context: Context,
    private val companyName: String,
    private val supplierName: String,
    private val rows: List<JSONObject>
) : PrintDocumentAdapter() {
    private var document: PrintedPdfDocument? = null
    private val rowsPerPage = 30

    override fun onLayout(
        oldAttributes: PrintAttributes?,
        newAttributes: PrintAttributes,
        cancellationSignal: CancellationSignal,
        callback: LayoutResultCallback,
        extras: android.os.Bundle?
    ) {
        if (cancellationSignal.isCanceled) {
            callback.onLayoutCancelled()
            return
        }
        document?.close()
        document = PrintedPdfDocument(context, newAttributes)
        val count = maxOf(1, (rows.size + rowsPerPage - 1) / rowsPerPage)
        val info = PrintDocumentInfo.Builder("Releve-fournisseur.pdf")
            .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
            .setPageCount(count)
            .build()
        callback.onLayoutFinished(info, true)
    }

    override fun onWrite(
        pages: Array<out PageRange>,
        destination: ParcelFileDescriptor,
        cancellationSignal: CancellationSignal,
        callback: WriteResultCallback
    ) {
        val pdf = document
        if (pdf == null) {
            callback.onWriteFailed("Document PDF non initialisé.")
            return
        }
        try {
            val regular = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 9f }
            val bold = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                textSize = 10f
                typeface = android.graphics.Typeface.create(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD)
            }
            val title = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                textSize = 19f
                typeface = android.graphics.Typeface.create(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD)
            }
            val money = { value: Double -> "%,.0f".format(value).replace(',', ' ') }
            var runningBalance = 0.0
            val balances = rows.map { row ->
                runningBalance += row.optDouble("debit") - row.optDouble("credit")
                runningBalance
            }
            val written = mutableListOf<PageRange>()
            for (range in pages) {
                for (pageIndex in range.start..minOf(range.end, maxOf(1, (rows.size + rowsPerPage - 1) / rowsPerPage) - 1)) {
                    if (cancellationSignal.isCanceled) {
                        callback.onWriteCancelled()
                        return
                    }
                    val page = pdf.startPage(pageIndex)
                    val canvas = page.canvas
                    val width = canvas.width.toFloat()
                    val margin = 34f
                    var y = 48f
                    canvas.drawText("RELEVÉ FOURNISSEUR", margin, y, title); y += 24f
                    canvas.drawText(companyName.take(55), margin, y, bold); y += 18f
                    canvas.drawText("Fournisseur : " + supplierName.take(55), margin, y, regular); y += 16f
                    canvas.drawText("Édité le : " + java.text.SimpleDateFormat("dd/MM/yyyy", java.util.Locale.getDefault()).format(java.util.Date()), margin, y, regular); y += 22f
                    canvas.drawLine(margin, y, width - margin, y, regular); y += 17f
                    canvas.drawText("Date", margin, y, bold)
                    canvas.drawText("Opération / référence", margin + 72f, y, bold)
                    canvas.drawText("Dette", width - 185f, y, bold)
                    canvas.drawText("Payé", width - 125f, y, bold)
                    canvas.drawText("Solde", width - 68f, y, bold); y += 10f
                    canvas.drawLine(margin, y, width - margin, y, regular); y += 17f
                    val start = pageIndex * rowsPerPage
                    val end = minOf(rows.size, start + rowsPerPage)
                    for (index in start until end) {
                        val row = rows[index]
                        canvas.drawText(row.optString("date").take(10), margin, y, regular)
                        canvas.drawText(row.optString("label").take(27), margin + 72f, y, regular)
                        canvas.drawText(if (row.optDouble("debit") > 0) money(row.optDouble("debit")) else "—", width - 185f, y, regular)
                        canvas.drawText(if (row.optDouble("credit") > 0) money(row.optDouble("credit")) else "—", width - 125f, y, regular)
                        canvas.drawText(money(balances[index]), width - 68f, y, regular)
                        y += 18f
                    }
                    if (pageIndex == maxOf(1, (rows.size + rowsPerPage - 1) / rowsPerPage) - 1) {
                        y += 12f
                        canvas.drawLine(width - 225f, y, width - margin, y, regular); y += 18f
                        canvas.drawText("Solde final dû : " + money(runningBalance.coerceAtLeast(0.0)) + " GNF", width - 225f, y, bold)
                        y += 18f
                        canvas.drawText("Avance fournisseur : " + money((-runningBalance).coerceAtLeast(0.0)) + " GNF", width - 225f, y, regular)
                    }
                    pdf.finishPage(page)
                    written.add(PageRange(pageIndex, pageIndex))
                }
            }
            FileOutputStream(destination.fileDescriptor).use { pdf.writeTo(it) }
            callback.onWriteFinished(written.toTypedArray())
        } catch (e: Exception) {
            callback.onWriteFailed(e.message ?: "Échec de génération du relevé.")
        } finally {
            pdf.close()
            document = null
        }
    }
}

private fun shareInvoicePdf(context: Context, invoice: JSONObject, companyName: String, companyLogo: Bitmap? = null) {
    val items = invoice.optJSONArray("items") ?: org.json.JSONArray()
    val document = android.graphics.pdf.PdfDocument()
    val regular = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 10f }
    val bold = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 11f; typeface = android.graphics.Typeface.create(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD) }
    val heading = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 20f; typeface = android.graphics.Typeface.create(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD) }
    val money = { value: Double -> "%,.0f".format(value).replace(',', ' ') + " GNF" }
    val pageCount = maxOf(1, (items.length() + 23) / 24)
    try {
        for (pageIndex in 0 until pageCount) {
            val info = android.graphics.pdf.PdfDocument.PageInfo.Builder(595, 842, pageIndex + 1).create()
            val page = document.startPage(info)
            val canvas = page.canvas
            val margin = 38f
            var y = 48f
            if (companyLogo != null) canvas.drawBitmap(companyLogo, null, android.graphics.RectF(margin, y - 30f, margin + 52f, y + 22f), Paint(Paint.ANTI_ALIAS_FLAG))
            canvas.drawText("ISMAGLOBAL", if (companyLogo != null) margin + 64f else margin, y, heading); y += 28f
            canvas.drawText(companyName.take(60), margin, y, bold); y += 28f
            canvas.drawText("FACTURE : " + invoice.optString("invoice_no"), margin, y, bold); y += 18f
            canvas.drawText("Client : " + invoice.optString("customer_name").ifBlank { "Client comptoir" }, margin, y, regular); y += 16f
            canvas.drawText("Date : " + invoice.optString("created_at"), margin, y, regular); y += 26f
            canvas.drawLine(margin, y, 557f, y, regular); y += 18f
            canvas.drawText("Désignation", margin, y, bold)
            canvas.drawText("Qté", 360f, y, bold)
            canvas.drawText("Prix unitaire", 405f, y, bold)
            canvas.drawText("Total", 510f, y, bold); y += 24f
            val first = pageIndex * 24
            val last = minOf(items.length(), first + 24)
            for (index in first until last) {
                val line = items.optJSONObject(index) ?: continue
                canvas.drawText(line.optString("product_name").take(30), margin, y, regular)
                canvas.drawText(formatQuantity(line.optDouble("quantity")), 360f, y, regular)
                canvas.drawText(money(line.optDouble("unit_price")).take(13), 405f, y, regular)
                canvas.drawText(money(line.optDouble("line_total")).take(13), 510f, y, regular)
                y += 20f
            }
            if (pageIndex == pageCount - 1) {
                y += 20f
                canvas.drawText("Sous-total : " + money(invoice.optDouble("subtotal")), 360f, y, regular); y += 18f
                canvas.drawText("Remise : " + money(invoice.optDouble("discount")), 360f, y, regular); y += 20f
                canvas.drawText("TOTAL : " + money(invoice.optDouble("total")), 360f, y, bold); y += 18f
                canvas.drawText("Payé : " + money(invoice.optDouble("paid")), 360f, y, regular); y += 18f
                canvas.drawText("Reste : " + money((invoice.optDouble("total") - invoice.optDouble("paid")).coerceAtLeast(0.0)), 360f, y, bold)
                canvas.drawText("Merci pour votre confiance.", margin, 790f, regular)
            }
            document.finishPage(page)
        }
        val safeName = invoice.optString("invoice_no", "facture").replace(Regex("[^A-Za-z0-9._-]"), "_")
        val directory = File(context.cacheDir, "shared-invoices").apply { mkdirs() }
        val output = File(directory, "Facture-" + safeName + ".pdf")
        FileOutputStream(output).use { document.writeTo(it) }
        val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", output)
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "application/pdf"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, "Facture " + invoice.optString("invoice_no"))
            putExtra(Intent.EXTRA_TEXT, "Veuillez trouver ci-joint votre facture ISMAGLOBAL.")
            clipData = ClipData.newUri(context.contentResolver, "Facture PDF", uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(sendIntent, "Partager la facture"))
    } finally { document.close() }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Android 15 cible SDK 35 : dessin edge-to-edge avec contenu protégé par les insets Compose.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = android.graphics.Color.TRANSPARENT
        window.navigationBarColor = android.graphics.Color.TRANSPARENT
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }
        SessionCookies.initialize(applicationContext)
        setContent { IsmaGlobalApp() }
    }
}

@Composable
private fun IsmaGlobalApp() {
    var user by remember { mutableStateOf<AppUser?>(null) }
    var dashboard by remember { mutableStateOf<DashboardData?>(null) }
    var page by remember { mutableStateOf("dashboard") }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var appearance by remember { mutableStateOf(JSONObject()) }
    var showPublicHome by remember { mutableStateOf(true) }
    var showSettingsPanel by remember { mutableStateOf(false) }
    var settingsSection by remember { mutableStateOf("company") }
    var profileSection by remember { mutableStateOf("profile") }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val drawerState = rememberDrawerState(DrawerValue.Closed)

    // Relie le bouton Retour Android à la navigation interne de l'application.
    BackHandler(
        enabled = drawerState.isOpen || showSettingsPanel ||
            (user != null && page != "dashboard") ||
            (user == null && !loading && !showPublicHome)
    ) {
        when {
            drawerState.isOpen -> scope.launch { drawerState.close() }
            showSettingsPanel -> showSettingsPanel = false
            user == null -> showPublicHome = true
            page in setOf("settings", "permissions", "data", "subscription", "platform") -> showSettingsPanel = true
            page == "platform-admins" -> page = "settings-hub"
            else -> page = "dashboard"
        }
    }

    LaunchedEffect(Unit) {
        try {
            user = IsmaApi.currentUser()
            if (user != null) {
                if (user!!.isPlatformAdmin) {
                    page = "platform"
                } else {
                    val navigationPrefs = context.getSharedPreferences("ismaglobal_navigation", Context.MODE_PRIVATE)
                    val savedPageKey = "last_page_${user!!.email.lowercase()}_${user!!.company}"
                    val savedPage = navigationPrefs.getString(savedPageKey, "dashboard") ?: "dashboard"
                    val allowedPages = setOf("dashboard", "products", "inventory", "sales", "invoices", "trash", "customers", "suppliers", "purchases", "expenses", "cash", "team", "reports", "guide", "profile", "settings-hub", "settings", "permissions", "data", "subscription")
                    val roleCanManageCompany = user!!.isCompanyOwner || user!!.role in listOf("Administrateur", "Gérant")
                    page = savedPage.takeIf { it in allowedPages &&
                        (it !in setOf("settings", "permissions", "data") || roleCanManageCompany) } ?: "dashboard"
                    dashboard = IsmaApi.dashboard()
                }
                appearance = IsmaApi.appearance().optJSONObject("preferences") ?: JSONObject()
            }
        } catch (e: Exception) {
            user = null
            error = e.message ?: "Impossible de vérifier la session. Vérifiez votre connexion."
        } finally { loading = false }
    }

    LaunchedEffect(user?.email, user?.company, page, loading) {
        val activeUser = user
        if (activeUser != null && !loading) {
            context.getSharedPreferences("ismaglobal_navigation", Context.MODE_PRIVATE)
                .edit()
                .putString("last_page_${activeUser.email.lowercase()}_${activeUser.company}", page)
                .apply()
        }
    }

    val accentColor = when (appearance.optString("accent", "blue")) {
        "indigo" -> androidx.compose.ui.graphics.Color(0xFF4F46E5)
        "teal" -> androidx.compose.ui.graphics.Color(0xFF0F766E)
        "green" -> androidx.compose.ui.graphics.Color(0xFF15803D)
        "violet" -> androidx.compose.ui.graphics.Color(0xFF7C3AED)
        "orange" -> androidx.compose.ui.graphics.Color(0xFFEA580C)
        else -> androidx.compose.ui.graphics.Color(0xFF2563EB)
    }
    val selectedTheme = appearance.optString("theme", "system")
    val darkMode = when (selectedTheme) {
        "dark" -> true
        "light" -> false
        else -> isSystemInDarkTheme()
    }
    // Identité visuelle ISMAGLOBAL : bleu pour les actions principales, orange pour les accents.
    val brandBlue = if (appearance.optString("accent", "blue") == "blue") accentColor else accentColor
    val brandOrange = androidx.compose.ui.graphics.Color(0xFFF28C28)
    val scheme = if (darkMode) darkColorScheme(
        primary = brandBlue,
        onPrimary = androidx.compose.ui.graphics.Color.White,
        primaryContainer = androidx.compose.ui.graphics.Color(0xFF173B68),
        onPrimaryContainer = androidx.compose.ui.graphics.Color(0xFFD8E9FF),
        secondary = brandOrange,
        onSecondary = androidx.compose.ui.graphics.Color(0xFF251300),
        secondaryContainer = androidx.compose.ui.graphics.Color(0xFF59330F),
        onSecondaryContainer = androidx.compose.ui.graphics.Color(0xFFFFE2C2),
        tertiary = brandOrange,
        background = androidx.compose.ui.graphics.Color(0xFF101827),
        surface = androidx.compose.ui.graphics.Color(0xFF1B2638),
        surfaceVariant = androidx.compose.ui.graphics.Color(0xFF263449),
        onSurface = androidx.compose.ui.graphics.Color(0xFFE8EEF6),
        onSurfaceVariant = androidx.compose.ui.graphics.Color(0xFFB2C0D1),
        outline = androidx.compose.ui.graphics.Color(0xFF6689B8),
        outlineVariant = androidx.compose.ui.graphics.Color(0xFF3B5270)
    ) else lightColorScheme(
        primary = brandBlue,
        onPrimary = androidx.compose.ui.graphics.Color.White,
        primaryContainer = androidx.compose.ui.graphics.Color(0xFFDCEBFF),
        onPrimaryContainer = androidx.compose.ui.graphics.Color(0xFF123B70),
        secondary = brandOrange,
        onSecondary = androidx.compose.ui.graphics.Color(0xFF2B1700),
        secondaryContainer = androidx.compose.ui.graphics.Color(0xFFFFE8D0),
        onSecondaryContainer = androidx.compose.ui.graphics.Color(0xFF713900),
        tertiary = brandOrange,
        background = androidx.compose.ui.graphics.Color(0xFFF2F6FC),
        surface = androidx.compose.ui.graphics.Color(0xFFFFFFFF),
        surfaceVariant = androidx.compose.ui.graphics.Color(0xFFE8F1FF),
        onSurface = androidx.compose.ui.graphics.Color(0xFF18283D),
        onSurfaceVariant = androidx.compose.ui.graphics.Color(0xFF60748D),
        outline = androidx.compose.ui.graphics.Color(0xFF9AB8DF),
        outlineVariant = androidx.compose.ui.graphics.Color(0xFFD2E1F3)
    )
    val appShapes = androidx.compose.material3.Shapes(
        small = androidx.compose.foundation.shape.RoundedCornerShape(11.dp),
        medium = androidx.compose.foundation.shape.RoundedCornerShape(15.dp),
        large = androidx.compose.foundation.shape.RoundedCornerShape(21.dp)
    )
    val selectedFontFamily = if (appearance.optString("fontFamily", "system") == "georgia")
        androidx.compose.ui.text.font.FontFamily.Serif
    else androidx.compose.ui.text.font.FontFamily.SansSerif
    val baseTypography = androidx.compose.material3.Typography()
    val appTypography = baseTypography.copy(
        displayLarge = baseTypography.displayLarge.copy(fontFamily = selectedFontFamily),
        displayMedium = baseTypography.displayMedium.copy(fontFamily = selectedFontFamily),
        displaySmall = baseTypography.displaySmall.copy(fontFamily = selectedFontFamily),
        headlineLarge = baseTypography.headlineLarge.copy(fontFamily = selectedFontFamily),
        headlineMedium = baseTypography.headlineMedium.copy(fontFamily = selectedFontFamily),
        headlineSmall = baseTypography.headlineSmall.copy(fontFamily = selectedFontFamily),
        titleLarge = baseTypography.titleLarge.copy(fontFamily = selectedFontFamily),
        titleMedium = baseTypography.titleMedium.copy(fontFamily = selectedFontFamily),
        titleSmall = baseTypography.titleSmall.copy(fontFamily = selectedFontFamily),
        bodyLarge = baseTypography.bodyLarge.copy(fontFamily = selectedFontFamily),
        bodyMedium = baseTypography.bodyMedium.copy(fontFamily = selectedFontFamily),
        bodySmall = baseTypography.bodySmall.copy(fontFamily = selectedFontFamily),
        labelLarge = baseTypography.labelLarge.copy(fontFamily = selectedFontFamily),
        labelMedium = baseTypography.labelMedium.copy(fontFamily = selectedFontFamily),
        labelSmall = baseTypography.labelSmall.copy(fontFamily = selectedFontFamily)
    )
    MaterialTheme(colorScheme = scheme, typography = appTypography, shapes = appShapes) {
        val density = LocalDensity.current
        val textScale = appearance.optString("fontScale", "1").toFloatOrNull()?.coerceIn(0.85f, 1.3f) ?: 1f
        val densityScale = if (appearance.optString("density", "comfortable") == "compact") 0.94f else 1f
        CompositionLocalProvider(LocalDensity provides androidx.compose.ui.unit.Density(density.density * densityScale, density.fontScale * textScale)) {
        Surface(
            Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding(),
            color = MaterialTheme.colorScheme.background
        ) {
            if (loading && user == null) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            } else if (user == null) {
                if (showPublicHome) PublicHomeScreen(onStart = { showPublicHome = false })
                else LoginScreen(loading = loading, error = error, onBackHome = { showPublicHome = true }, onLogin = { email, password ->
                    scope.launch {
                        loading = true; error = null
                        try {
                            val loggedIn = IsmaApi.login(email.trim(), password)
                            user = loggedIn
                            if (loggedIn.isPlatformAdmin) {
                                page = "platform"
                            } else {
                                dashboard = IsmaApi.dashboard()
                                page = "dashboard"
                            }
                            appearance = IsmaApi.appearance().optJSONObject("preferences") ?: JSONObject()
                        }
                        catch (e: Exception) { error = e.message ?: "Connexion impossible." }
                        finally { loading = false }
                    }
                })
            } else {
                val navigation = buildList {
                    if (user?.isPlatformAdmin == true) {
                        add("platform" to if (user?.platformAdminType == "secondary") "Validation des abonnements" else "Administration centrale")
                        if (user?.platformAdminType != "secondary") add("platform-admins" to "Administrateurs plateforme")
                        add("guide" to "Guide d'utilisation")
                    } else {
                        addAll(listOf(
                            "dashboard" to "Tableau de bord",
                            "products" to "Produits & stocks",
                            "inventory" to "Inventaire & mouvements",
                            "sales" to "Ventes rapides",
                            "invoices" to "Facturier",
                            "trash" to "Corbeille",
                            "customers" to "Clients",
                            "suppliers" to "Fournisseurs",
                            "purchases" to "Achats & livraisons",
                            "expenses" to "Dépenses",
                            "cash" to "Gestion de caisse",
                            "team" to "Équipe & accès",
                            "reports" to "Rapports",
                            "guide" to "Guide d'utilisation",
                        ))
                    }
                }

                ModalNavigationDrawer(
                    drawerState = drawerState,
                    drawerContent = {
                        ModalDrawerSheet(
                            drawerContainerColor = if (darkMode) androidx.compose.ui.graphics.Color(0xFF101827) else androidx.compose.ui.graphics.Color(0xFF102A43),
                            drawerContentColor = androidx.compose.ui.graphics.Color.White
                        ) {
                            Column(
                                Modifier.fillMaxSize()
                                    .verticalScroll(rememberScrollState())
                                    .padding(horizontal = 12.dp, vertical = 16.dp)
                            ) {
                                Column(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 8.dp)) {
                                    Image(painterResource(R.drawable.ismaglobal_mark), contentDescription = "Logo ISMAGLOBAL", modifier = Modifier.size(46.dp))
                                    Spacer(Modifier.height(10.dp))
                                    Text("ISMAGLOBAL", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = androidx.compose.ui.graphics.Color.White)
                                    Text(user?.company.orEmpty(), style = MaterialTheme.typography.bodySmall, color = androidx.compose.ui.graphics.Color(0xFFB8C9DC), maxLines = 1)
                                }
                                Spacer(Modifier.height(10.dp))
                                HorizontalDivider(color = androidx.compose.ui.graphics.Color(0x33FFFFFF))
                                Spacer(Modifier.height(10.dp))
                                Text("ESPACE DE GESTION", modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp), style = MaterialTheme.typography.labelSmall, color = androidx.compose.ui.graphics.Color(0xFF9FB4CA), fontWeight = FontWeight.Bold)
                                navigation.forEach { (key, label) ->
                                    NavigationDrawerItem(
                                        icon = {
                                            val glyph = when (key) {
                                                "dashboard" -> "▦"
                                                "products" -> "▤"
                                                "inventory" -> "⇄"
                                                "sales" -> "＋"
                                                "invoices" -> "▧"
                                                "trash" -> "♲"
                                                "customers" -> "♙"
                                                "suppliers" -> "♧"
                                                "purchases" -> "⇧"
                                                "expenses" -> "−"
                                                "cash" -> "▣"
                                                "team" -> "♙"
                                                "reports" -> "▥"
                                                "guide" -> "ⓘ"
                                                "profile" -> "♙"
                                                "subscription" -> "◇"
                                                else -> "⚙"
                                            }
                                            Text(glyph, style = MaterialTheme.typography.titleMedium, color = androidx.compose.ui.graphics.Color.White)
                                        },
                                        label = { Text(label, maxLines = 1) },
                                        selected = page == key,
                                        onClick = { page = key; scope.launch { drawerState.close() } },
                                        modifier = Modifier.fillMaxWidth().padding(vertical = if (appearance.optString("sidebar", "normal") == "compact") 0.dp else 2.dp),
                                        colors = NavigationDrawerItemDefaults.colors(
                                            selectedContainerColor = accentColor,
                                            selectedTextColor = androidx.compose.ui.graphics.Color.White,
                                            unselectedTextColor = androidx.compose.ui.graphics.Color(0xFFD0DCE8),
                                            unselectedIconColor = androidx.compose.ui.graphics.Color(0xFFD0DCE8)
                                        )
                                    )
                                }
                                Spacer(Modifier.height(16.dp))
                                HorizontalDivider(color = androidx.compose.ui.graphics.Color(0x33FFFFFF))
                            }
                        }
                    }
                ) {
                    Column(Modifier.fillMaxSize()) {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            IconButton(onClick = { scope.launch { drawerState.open() } }) { Text("☰", style = MaterialTheme.typography.titleLarge) }
                            Column(Modifier.weight(1f)) {
                                Text("ESPACE DE TRAVAIL", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(navigation.firstOrNull { it.first == page }?.second ?: "ISMAGLOBAL", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            }
                            TextButton(onClick = { showSettingsPanel = true }) { Text("⚙ Paramètres") }
                            TextButton(onClick = {
                                scope.launch {
                                    loading = true; error = null
                                    try { dashboard = IsmaApi.dashboard() }
                                    catch (e: Exception) { error = e.message ?: "Actualisation impossible." }
                                    finally { loading = false }
                                }
                            }, enabled = !loading) { Text("Actualiser") }
                        }
                        HorizontalDivider(color = androidx.compose.ui.graphics.Color(0xFFE7ECF2))
                        if (showSettingsPanel) {
                            androidx.compose.ui.window.Dialog(
                                onDismissRequest = { showSettingsPanel = false },
                                properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)
                            ) {
                                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.CenterEnd) {
                                    Surface(
                                        modifier = Modifier.fillMaxHeight().fillMaxWidth(0.92f).widthIn(max = 420.dp),
                                        shape = androidx.compose.foundation.shape.RoundedCornerShape(topStart = 22.dp, bottomStart = 22.dp),
                                        color = MaterialTheme.colorScheme.surface,
                                        shadowElevation = 16.dp
                                    ) {
                                        SettingsHubScreen(
                                            onBack = { showSettingsPanel = false },
                                            onLogout = { scope.launch { loading = true; try { IsmaApi.logout() } finally { SessionCookies.clear(); user = null; dashboard = null; page = "dashboard"; showSettingsPanel = false; loading = false } } },
                                            onProfile = { section -> profileSection = section; showSettingsPanel = false; page = "profile" },
                                            onSubscription = { showSettingsPanel = false; page = "subscription" },
                                            onCompanySettings = { section -> settingsSection = section; showSettingsPanel = false; page = "settings" },
                                            onPermissions = { showSettingsPanel = false; page = "permissions" },
                                            onData = { showSettingsPanel = false; page = "data" },
                                            onPlatform = { showSettingsPanel = false; page = "platform" },
                                            canManageCompany = if (user?.isPlatformAdmin == true) user?.platformAdminType != "secondary" else user?.isCompanyOwner == true || user?.role == "Administrateur" || user?.role == "Gérant",
                                            isPlatformAdmin = user?.isPlatformAdmin == true,
                                            isSecondaryPlatformAdmin = user?.platformAdminType == "secondary"
                                        )
                                    }
                                }
                            }
                        }
                        // La zone de travail conserve un espace final pour que le dernier élément
                        // des formulaires et historiques reste entièrement accessible.
                        Box(Modifier.fillMaxSize().padding(bottom = 12.dp)) {
                            when (page) {
                                "dashboard" -> DashboardScreen(
                                    onProducts = { page = "products" }, onSales = { page = "sales" },
                                    onCash = { page = "cash" }, onHistory = { page = "sales-history" },
                                    onInvoices = { page = "invoices" }, onContacts = { page = "customers" },
                                    onExpenses = { page = "expenses" }, onPurchases = { page = "purchases" },
                                    onReports = { page = "reports" }, onTeam = { page = "team" },
                                    onProfile = { profileSection = "profile"; page = "profile" }, user = user!!, data = dashboard,
                                    loading = loading, error = error,
                                    onRefresh = { scope.launch { loading = true; try { dashboard = IsmaApi.dashboard() } catch (e: Exception) { error = e.message } finally { loading = false } } },
                                    onLogout = { scope.launch { loading = true; try { IsmaApi.logout() } finally { user = null; dashboard = null; loading = false } } }
                                )
                                "products" -> ProductsScreen(onBack = { page = "dashboard" })
                                "sales" -> QuickSalesScreen(onBack = { page = "dashboard" })
                                "sales-history" -> SalesHistoryScreen(onBack = { page = "dashboard" }, canCancel = user?.role == "Administrateur" || user?.role == "Gérant")
                                "invoices" -> InvoicesScreen(onBack = { page = "dashboard" }, companyName = user?.company.orEmpty())
                                "customers", "suppliers" -> ContactsScreen(onBack = { page = "dashboard" }, initialKind = if (page == "suppliers") "suppliers" else "customers", companyName = user?.company.orEmpty())
                                "expenses" -> ExpensesScreen(onBack = { page = "dashboard" })
                                "purchases" -> PurchasesScreen(onBack = { page = "dashboard" })
                                "cash" -> CashScreen(onBack = { page = "dashboard" })
                                "reports" -> ReportsScreen(onBack = { page = "dashboard" })
                                "team" -> TeamScreen(onBack = { page = "dashboard" }, onPermissions = { page = "permissions" }, currentUserEmail = user?.email.orEmpty(), currentUserRole = user?.role.orEmpty(), isCompanyOwner = user?.isCompanyOwner == true)
                                "profile" -> ProfileScreen(
                                    initialSection = profileSection,
                                    onBack = { page = "dashboard" },
                                    onAppearanceSaved = { appearance = it },
                                    onAccountDeleted = { SessionCookies.clear(); user = null; dashboard = null; page = "dashboard" }
                                )
                                "settings-hub" -> SettingsHubScreen(
                                    onBack = { page = "dashboard" },
                                    onLogout = { scope.launch { loading = true; try { IsmaApi.logout() } finally { SessionCookies.clear(); user = null; dashboard = null; page = "dashboard"; loading = false } } },
                                    onProfile = { page = "profile" },
                                    onSubscription = { page = "subscription" },
                                    onCompanySettings = { section -> settingsSection = section; page = "settings" },
                                    onPermissions = { page = "permissions" },
                                    onData = { page = "data" },
                                    onPlatform = { page = "platform" },
                                    canManageCompany = if (user?.isPlatformAdmin == true) user?.platformAdminType != "secondary" else user?.isCompanyOwner == true || user?.role == "Administrateur" || user?.role == "Gérant",
                                    isPlatformAdmin = user?.isPlatformAdmin == true,
                                    isSecondaryPlatformAdmin = user?.platformAdminType == "secondary"
                                )
                                "settings" -> CompanySettingsScreen(
                                    initialSection = settingsSection,
                                    onBack = { showSettingsPanel = true },
                                    companyName = user?.company.orEmpty(),
                                    isCompanyOwner = user?.isCompanyOwner == true,
                                    onCompanyDeleted = { SessionCookies.clear(); user = null; dashboard = null; page = "dashboard" }
                                )
                                "permissions" -> RolePermissionsScreen(onBack = { showSettingsPanel = true })
                                "data" -> DataManagementScreen(onBack = { showSettingsPanel = true })
                                "subscription" -> SubscriptionScreen(onBack = { showSettingsPanel = true }, canManage = user?.isCompanyOwner == true || user?.role == "Administrateur" || user?.role == "Gérant" || (user?.isPlatformAdmin == true && user?.platformAdminType != "secondary"))
                                "inventory" -> InventoryScreen(onBack = { page = "dashboard" })
                                "trash" -> TrashScreen(onBack = { page = "dashboard" }, canDelete = user?.role == "Administrateur")
                                "guide" -> GuideScreen(onBack = { page = "dashboard" })
                                "platform" -> PlatformAdminScreen(onBack = { showSettingsPanel = true }, secondaryOnly = user?.platformAdminType == "secondary")
                                "platform-admins" -> PlatformAdministratorsScreen(onBack = { page = "settings-hub" })
                                else -> DashboardScreen(
                                    onProducts = { page = "products" }, onSales = { page = "sales" }, onCash = { page = "cash" },
                                    onHistory = { page = "sales-history" }, onInvoices = { page = "invoices" }, onContacts = { page = "customers" },
                                    onExpenses = { page = "expenses" }, onPurchases = { page = "purchases" }, onReports = { page = "reports" },
                                    onTeam = { page = "team" }, onProfile = { page = "profile" }, user = user!!, data = dashboard,
                                    loading = loading, error = error, onRefresh = {}, onLogout = {}
                                )
                            }
                        }
                    }
                }
            }
        }
        }
    }
}

@Composable
private fun PlatformAdministratorsScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var administrators by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    fun refresh() {
        scope.launch {
            loading = true; error = null
            try { administrators = IsmaApi.platformAdministrators() }
            catch (e: Exception) { error = e.message ?: "Chargement des administrateurs impossible." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Administrateurs plateforme", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = onBack) { Text("Retour") }
        }
        Text("Seul le propriétaire principal peut créer ou suspendre les administrateurs secondaires.")
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        Text("Créer un administrateur secondaire", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        OutlinedTextField(name, { name = it }, label = { Text("Nom complet") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(email, { email = it }, label = { Text("E-mail") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(password, { password = it }, label = { Text("Mot de passe initial (12 caractères minimum)") }, modifier = Modifier.fillMaxWidth(), singleLine = true, visualTransformation = PasswordVisualTransformation())
        Button(onClick = {
            scope.launch {
                saving = true; error = null; message = null
                try {
                    IsmaApi.createPlatformAdministrator(name, email, password)
                    name = ""; email = ""; password = ""; message = "Administrateur secondaire créé."; refresh()
                } catch (e: Exception) { error = e.message ?: "Création impossible." }
                finally { saving = false }
            }
        }, enabled = !saving && !loading && name.isNotBlank() && email.isNotBlank() && password.length >= 12, modifier = Modifier.fillMaxWidth()) {
            Text("Créer l'administrateur")
        }
        Text("Administrateurs secondaires", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 16.dp))
        administrators.forEach { admin ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(admin.optString("full_name"), fontWeight = FontWeight.SemiBold)
                        Text(admin.optString("email"), style = MaterialTheme.typography.bodySmall)
                        Text(if (admin.optBoolean("active")) "Actif" else "Suspendu", style = MaterialTheme.typography.labelSmall)
                    }
                    TextButton(enabled = !saving, onClick = {
                        scope.launch {
                            saving = true
                            try { IsmaApi.setPlatformAdministratorActive(admin.optInt("id"), !admin.optBoolean("active")); refresh() }
                            catch (e: Exception) { error = e.message ?: "Modification impossible." }
                            finally { saving = false }
                        }
                    }) { Text(if (admin.optBoolean("active")) "Suspendre" else "Réactiver") }
                }
            }
        }
    }
}

@Composable
private fun DataManagementScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var summary by remember { mutableStateOf<JSONObject?>(null) }
    var backups by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var audit by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var showBackupHistory by remember { mutableStateOf(false) }
    var showAuditHistory by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    var working by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    fun refreshData() {
        scope.launch {
            loading = true; error = null
            try {
                summary = IsmaApi.dataSummary()
                backups = IsmaApi.backupHistory()
                audit = try { IsmaApi.auditLog() } catch (_: Exception) { emptyList() }
            } catch (e: Exception) { error = e.message ?: "Chargement des données impossible." }
            finally { loading = false }
        }
    }
    val exportPicker = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) scope.launch {
            working = true; error = null; message = null
            try {
                IsmaApi.exportData(context, uri)
                message = "Export terminé. Le fichier de sauvegarde a été enregistré."
                refreshData()
            } catch (e: Exception) { error = e.message ?: "Exportation impossible." }
            finally { working = false }
        }
    }
    val csvPicker = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        if (uri != null) scope.launch {
            working = true; error = null; message = null
            try {
                val payload = IsmaApi.exportDataPayload()
                writeCsvArchive(context, uri, payload)
                message = "Export CSV terminé. Chaque rubrique est disponible dans un fichier séparé."
                refreshData()
            } catch (e: Exception) { error = e.message ?: "Export CSV impossible." }
            finally { working = false }
        }
    }
    val pdfPicker = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/pdf")) { uri ->
        if (uri != null) scope.launch {
            working = true; error = null; message = null
            try {
                val payload = IsmaApi.exportDataPayload()
                writeDataSummaryPdf(context, uri, payload)
                message = "Rapport PDF enregistré."
                refreshData()
            } catch (e: Exception) { error = e.message ?: "Export PDF impossible." }
            finally { working = false }
        }
    }
    val restorePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            working = true; error = null; message = null
            try {
                val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                    ?: throw IOException("Impossible de lire l'archive.")
                val payload = JSONObject(bytes.toString(Charsets.UTF_8))
                val result = IsmaApi.restoreData(payload)
                message = result.optString("message", "Restauration terminée.")
                refreshData()
            } catch (e: Exception) { error = e.message ?: "Restauration impossible." }
            finally { working = false }
        }
    }
    LaunchedEffect(Unit) { refreshData() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Données & sauvegardes", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = onBack) { Text("Retour") }
        }
        Text("Les exports et restaurations concernent uniquement les données de votre entreprise. Une archive d'une autre entreprise sera refusée par le serveur.")
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        summary?.let { data ->
            Text("Volume des données", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            data.keys().asSequence().toList().sorted().forEach { key ->
                Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(key.replace('_', ' '), modifier = Modifier.weight(1f))
                    Text(data.optInt(key).toString(), fontWeight = FontWeight.SemiBold)
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        Button(onClick = { exportPicker.launch("ismaglobal-sauvegarde.json") }, enabled = !working && !loading, modifier = Modifier.fillMaxWidth()) {
            Text("Exporter toutes les données (JSON)")
        }
        OutlinedButton(onClick = { csvPicker.launch("ismaglobal-donnees-csv.zip") }, enabled = !working && !loading, modifier = Modifier.fillMaxWidth()) {
            Text("Exporter les données en CSV (ZIP)")
        }
        OutlinedButton(onClick = { pdfPicker.launch("ismaglobal-rapport-sauvegarde.pdf") }, enabled = !working && !loading, modifier = Modifier.fillMaxWidth()) {
            Text("Créer un rapport PDF")
        }
        OutlinedButton(onClick = { restorePicker.launch(arrayOf("application/json", "text/json", "application/octet-stream")) }, enabled = !working && !loading, modifier = Modifier.fillMaxWidth()) {
            Text("Restaurer depuis une archive JSON")
        }
        if (working) LinearProgressIndicator(Modifier.fillMaxWidth())
        OutlinedButton(onClick = { showBackupHistory = !showBackupHistory }, modifier = Modifier.fillMaxWidth()) {
            Text(if (showBackupHistory) "Masquer l’historique des sauvegardes" else "Afficher l’historique des sauvegardes (${backups.size})")
        }
        if (showBackupHistory) {
            Text("Historique des sauvegardes", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 12.dp))
            if (backups.isEmpty() && !loading) Text("Aucune sauvegarde enregistrée.")
            backups.forEach { item ->
                ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                    Column(Modifier.padding(10.dp)) {
                        Text(item.optString("file_name"), fontWeight = FontWeight.SemiBold)
                        Text("${item.optString("backup_type")} · ${item.optString("record_count")} enregistrement(s)")
                        Text(item.optString("created_at"), style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
        OutlinedButton(onClick = { showAuditHistory = !showAuditHistory }, modifier = Modifier.fillMaxWidth()) {
            Text(if (showAuditHistory) "Masquer le journal d’activité" else "Afficher le journal d’activité (${audit.size})")
        }
        if (showAuditHistory) {
            Text("Journal d'activité", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 12.dp))
            if (audit.isEmpty() && !loading) Text("Aucune activité disponible.")
            audit.take(100).forEach { item ->
                Column(Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
                    Text(item.optString("action"), fontWeight = FontWeight.Medium)
                    Text("${item.optString("created_at")} · ${item.optString("details")}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                HorizontalDivider()
            }
            if (audit.size > 100) Text("100 entrées affichées sur ${audit.size}.", style = MaterialTheme.typography.labelSmall)
        }
        TextButton(onClick = { refreshData() }, enabled = !loading && !working, modifier = Modifier.fillMaxWidth()) { Text("Actualiser") }
    }
}

@Composable
private fun RolePermissionsScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    val editableRoles = listOf("Caissier", "Vendeur", "Magasinier", "Comptable")
    var role by remember { mutableStateOf("Vendeur") }
    var defaults by remember { mutableStateOf<JSONObject?>(null) }
    var overrides by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var values by remember { mutableStateOf<Map<String, Boolean>>(emptyMap()) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    fun loadRole(selectedRole: String, data: JSONObject, overrideRows: List<JSONObject>) {
        val defaultsArray = data.optJSONArray(selectedRole) ?: org.json.JSONArray()
        val override = overrideRows.firstOrNull { it.optString("role") == selectedRole }?.optJSONObject("permissions")
        val keys = linkedSetOf<String>()
        val all = data.keys()
        while (all.hasNext()) {
            val arr = data.optJSONArray(all.next()) ?: continue
            for (i in 0 until arr.length()) {
                val permission = arr.optString(i)
                if (permission != "*") keys.add(permission)
            }
        }
        val map = keys.associateWith { key ->
            if (override != null && override.has(key)) override.optBoolean(key)
            else (0 until defaultsArray.length()).any { defaultsArray.optString(it) == key || defaultsArray.optString(it) == "*" }
        }
        values = map
    }
    fun refresh() {
        scope.launch {
            loading = true; error = null
            try {
                val result = IsmaApi.teamPermissions()
                val d = result.optJSONObject("defaults") ?: JSONObject()
                val arr = result.optJSONArray("overrides") ?: org.json.JSONArray()
                val rows = (0 until arr.length()).map { arr.getJSONObject(it) }
                defaults = d; overrides = rows
                loadRole(role, d, rows)
            } catch (e: Exception) { error = e.message ?: "Chargement des permissions impossible." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }
    val labels = mapOf(
        "dashboard.view" to "Voir le tableau de bord",
        "products.view" to "Consulter les produits",
        "products.manage" to "Gérer les produits",
        "stock.view" to "Consulter les stocks",
        "stock.manage" to "Ajuster les stocks",
        "customers.view" to "Consulter les clients",
        "customers.manage" to "Gérer les clients",
        "suppliers.view" to "Consulter les fournisseurs",
        "purchases.view" to "Consulter les achats",
        "purchases.manage" to "Gérer les achats",
        "expenses.view" to "Consulter les dépenses",
        "expenses.manage" to "Gérer les dépenses",
        "invoices.view" to "Consulter les factures",
        "invoices.create" to "Créer des factures",
        "invoices.pay" to "Enregistrer les paiements",
        "invoices.price_override" to "Modifier les prix sur facture",
        "cash.view" to "Consulter la caisse",
        "cash.manage" to "Gérer la caisse",
        "reports.view" to "Consulter les rapports",
        "audit.view" to "Consulter l'historique et la corbeille"
    )
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Permissions des rôles", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = onBack) { Text("Retour") }
        }
        Text("Les droits sont contrôlés par le serveur. Les rôles Administrateur et Gérant conservent leurs droits de direction.")
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        Column(verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.fillMaxWidth()) {
            editableRoles.chunked(2).forEach { rowRoles ->
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    rowRoles.forEach { item ->
                        FilterChip(selected = role == item, onClick = {
                            role = item
                            val d = defaults
                            if (d != null) loadRole(item, d, overrides)
                        }, label = { Text(item) })
                    }
                }
            }
        }
        Text("Autorisations de $role", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        values.toSortedMap().forEach { (key, enabled) ->
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Checkbox(checked = enabled, onCheckedChange = { checked -> values = values + (key to checked) })
                Text(labels[key] ?: key, modifier = Modifier.weight(1f))
            }
        }
        Button(onClick = {
            scope.launch {
                saving = true; error = null; message = null
                try {
                    val payload = JSONObject()
                    values.forEach { (key, enabled) -> payload.put(key, enabled) }
                    IsmaApi.saveTeamPermissions(role, payload)
                    message = "Permissions du rôle $role enregistrées."
                    refresh()
                } catch (e: Exception) { error = e.message ?: "Enregistrement impossible." }
                finally { saving = false }
            }
        }, enabled = !loading && !saving && values.isNotEmpty(), modifier = Modifier.fillMaxWidth()) {
            if (saving) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else Text("Enregistrer les permissions")
        }
    }
}

@Composable
private fun PlatformAdminScreen(onBack: () -> Unit, secondaryOnly: Boolean = false) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var summary by remember { mutableStateOf<JSONObject?>(null) }
    var companies by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var payments by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var showPaymentHistory by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var pendingPayment by remember { mutableStateOf<JSONObject?>(null) }
    var action by remember { mutableStateOf("") }
    var subscriptionMenuFor by remember { mutableStateOf<Int?>(null) }
    var proofDialog by remember { mutableStateOf<String?>(null) }
    var companyLogos by remember { mutableStateOf<Map<Int, Bitmap>>(emptyMap()) }
    var companyPhotos by remember { mutableStateOf<Map<Int, Bitmap>>(emptyMap()) }
    var companyFilter by remember { mutableStateOf("all") }
    var companySearch by remember { mutableStateOf("") }
    var newCompany by remember { mutableStateOf("") }
    var ownerName by remember { mutableStateOf("") }
    var ownerEmail by remember { mutableStateOf("") }
    var initialPassword by remember { mutableStateOf("") }
    var companyPhone by remember { mutableStateOf("") }
    var companyAddress by remember { mutableStateOf("") }

    fun refresh() {
        scope.launch {
            loading = true; error = null
            try {
                if (secondaryOnly) {
                    summary = null; companies = emptyList(); companyLogos = emptyMap(); companyPhotos = emptyMap()
                } else {
                    summary = IsmaApi.platformSummary()
                    val refreshedCompanies = IsmaApi.platformCompanies()
                    companies = refreshedCompanies
                    val logos = mutableMapOf<Int, Bitmap>()
                    val photos = mutableMapOf<Int, Bitmap>()
                    refreshedCompanies.filter { it.optBoolean("has_logo") || it.optBoolean("has_photo") }.take(40).forEach { company ->
                        val id = company.optInt("id")
                        if (company.optBoolean("has_logo")) try { IsmaApi.platformCompanyLogo(id)?.let { logos[id] = it } } catch (_: Exception) { }
                        if (company.optBoolean("has_photo")) try { IsmaApi.platformCompanyPhoto(id)?.let { photos[id] = it } } catch (_: Exception) { }
                    }
                    companyLogos = logos
                    companyPhotos = photos
                }
                payments = IsmaApi.platformPayments()
            } catch (e: Exception) { error = e.message ?: "Chargement de l'administration centrale impossible." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }
    if (proofDialog != null) {
        val proof = proofDialog.orEmpty()
        val bitmap = remember(proof, context) {
            try {
                val encoded = proof.substringAfter(",", "")
                when {
                    proof.startsWith("data:image/") && encoded.isNotBlank() -> {
                        val bytes = Base64.decode(encoded, Base64.DEFAULT)
                        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
                    }
                    proof.startsWith("data:application/pdf", ignoreCase = true) -> renderPdfProofPreview(context, proof)?.asImageBitmap()
                    else -> null
                }
            } catch (_: Exception) { null }
        }
        AlertDialog(
            onDismissRequest = { proofDialog = null },
            title = { Text("Justificatif de paiement") },
            text = {
                if (bitmap != null) {
                    Column {
                        Image(bitmap, contentDescription = "Aperçu du justificatif de paiement", modifier = Modifier.fillMaxWidth().heightIn(max = 360.dp), contentScale = ContentScale.Fit)
                        if (proof.startsWith("data:application/pdf", ignoreCase = true)) Text("Aperçu de la première page du PDF.", style = MaterialTheme.typography.labelSmall)
                    }
                } else Text("Aperçu indisponible ou format non pris en charge. Vérifiez le dépôt dans le compte Orange Money avant toute décision.")
            },
            confirmButton = { TextButton(onClick = { proofDialog = null }) { Text("Fermer") } }
        )
    }
    if (pendingPayment != null) {
        AlertDialog(
            onDismissRequest = { if (!saving) pendingPayment = null },
            title = { Text(if (action == "approve") "Confirmer le paiement" else "Refuser le paiement") },
            text = { Text(if (action == "approve") "Confirmez-vous avoir vérifié la réception réelle de ce dépôt Orange Money ? Cette action active l'abonnement de l'entreprise." else "Confirmez-vous le refus de cette demande ? L'abonnement ne sera pas activé.") },
            confirmButton = {
                TextButton(enabled = !saving, onClick = {
                    val item = pendingPayment ?: return@TextButton
                    scope.launch {
                        saving = true; error = null; message = null
                        try {
                            if (action == "approve") {
                                val result = IsmaApi.approvePlatformPayment(item.optInt("id"))
                                message = result.optString("message", "Paiement validé.")
                            } else {
                                val result = IsmaApi.rejectPlatformPayment(item.optInt("id"), "Paiement non confirmé après vérification.")
                                message = result.optString("message", "Demande refusée.")
                            }
                            pendingPayment = null
                            refresh()
                        } catch (e: Exception) { error = e.message ?: "Action impossible." }
                        finally { saving = false }
                    }
                }) { Text(if (action == "approve") "Valider" else "Refuser") }
            },
            dismissButton = { TextButton(onClick = { pendingPayment = null }, enabled = !saving) { Text("Annuler") } }
        )
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (secondaryOnly) "Validation des abonnements" else "Administration centrale", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = onBack) { Text("Retour") }
        }
        Text(if (secondaryOnly) "Accès limité à la consultation des justificatifs et à la validation ou au refus des paiements." else "Vue réservée au compte créateur de la plateforme ISMAGLOBAL.", style = MaterialTheme.typography.bodySmall)
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        if (!secondaryOnly) {
        summary?.let { data ->
            Text("Vue d'ensemble", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            MetricCard("Entreprises", data.optString("total", "0"), "Actives : ${data.optString("active", "0")} · Suspendues : ${data.optString("suspended", "0")}", Icons.Default.People)
            MetricCard("Abonnements actifs", data.optString("subscribers", "0"), "Essais en cours : ${data.optString("trials", "0")}", Icons.Default.ReceiptLong)
            MetricCard("Revenus récurrents", "${data.optString("recurring_amount", "0")} GNF", "Paiements collectés ce mois : ${data.optString("collected_month", "0")} GNF", Icons.Default.Payments)
        }
        Text("Créer un espace entreprise", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text("Création réservée à l'administration centrale. Le compte reçoit un essai initial de 21 jours.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(newCompany, { newCompany = it }, label = { Text("Nom de l'entreprise *") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(ownerName, { ownerName = it }, label = { Text("Nom du responsable *") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(ownerEmail, { ownerEmail = it }, label = { Text("E-mail de connexion *") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(initialPassword, { initialPassword = it }, label = { Text("Mot de passe initial (8 caractères minimum) *") }, modifier = Modifier.fillMaxWidth(), singleLine = true, visualTransformation = PasswordVisualTransformation())
        OutlinedTextField(companyPhone, { companyPhone = it }, label = { Text("Téléphone") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(companyAddress, { companyAddress = it }, label = { Text("Adresse") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = {
            scope.launch {
                saving = true; error = null; message = null
                try {
                    IsmaApi.createPlatformCompany(newCompany, ownerName, ownerEmail, initialPassword, companyPhone, companyAddress)
                    newCompany = ""; ownerName = ""; ownerEmail = ""; initialPassword = ""; companyPhone = ""; companyAddress = ""
                    message = "Espace entreprise créé avec succès."
                    refresh()
                } catch (e: Exception) { error = e.message ?: "Création de l'entreprise impossible." }
                finally { saving = false }
            }
        }, enabled = !saving && !loading && newCompany.isNotBlank() && ownerName.isNotBlank() && ownerEmail.contains("@") && initialPassword.length >= 8, modifier = Modifier.fillMaxWidth()) {
            Text(if (saving) "Création en cours..." else "Créer l'espace entreprise")
        }
        }
        Spacer(Modifier.height(14.dp))
        Text("Demandes de paiement en attente", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        val pending = payments.filter { it.optString("status") == "pending" }
        if (pending.isEmpty()) Text("Aucune demande en attente.")
        pending.forEach { p ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text(p.optString("company_name", "Entreprise"), fontWeight = FontWeight.Bold)
                    Text("${p.optString("amount_gnf")} GNF · ${p.optString("billing_cycle")} · ${p.optString("sender_phone")}")
                    Text("Référence : ${p.optString("provider_reference").ifBlank { "Non fournie" }}")
                    Text("Preuve jointe : ${if (p.optBoolean("proof_available")) "Oui" else "Non"}")
                    if (p.optBoolean("proof_available")) {
                        TextButton(onClick = {
                            scope.launch {
                                try { proofDialog = IsmaApi.platformPaymentProof(p.optInt("id")).optString("proofData") }
                                catch (e: Exception) { error = e.message ?: "Chargement du justificatif impossible." }
                            }
                        }) { Text("Afficher le justificatif") }
                    }
                    Text(p.optString("created_at"), style = MaterialTheme.typography.bodySmall)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { action = "approve"; pendingPayment = p }) { Text("Valider") }
                        OutlinedButton(onClick = { action = "reject"; pendingPayment = p }) { Text("Refuser") }
                    }
                }
            }
        }
        if (!secondaryOnly) {
        OutlinedButton(onClick = { showPaymentHistory = !showPaymentHistory }, modifier = Modifier.fillMaxWidth()) {
            val resolvedCount = payments.count { it.optString("status") != "pending" }
            Text(if (showPaymentHistory) "Masquer l’historique des paiements" else "Afficher l’historique des paiements ($resolvedCount)")
        }
        if (showPaymentHistory) {
            val resolvedPayments = payments.filter { it.optString("status") != "pending" }
            if (resolvedPayments.isEmpty()) Text("Aucun paiement traité pour le moment.")
            resolvedPayments.forEach { payment ->
                ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                    Column(Modifier.padding(10.dp)) {
                        Text(payment.optString("company_name", "Entreprise"), fontWeight = FontWeight.SemiBold)
                        Text("${payment.optString("amount_gnf")} GNF · ${payment.optString("billing_cycle")} · ${payment.optString("status")}")
                        Text(payment.optString("created_at"), style = MaterialTheme.typography.bodySmall)
                        if (payment.optString("rejection_reason").isNotBlank()) Text(payment.optString("rejection_reason"), color = MaterialTheme.colorScheme.error)
                    }
                }
            }
        }
        }
        if (!secondaryOnly) {
        Text("Entreprises clientes", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 14.dp))
        OutlinedTextField(companySearch, { companySearch = it }, label = { Text("Rechercher une entreprise") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("all" to "Toutes", "active" to "Actives", "trialing" to "En essai", "suspended" to "Suspendues", "disabled" to "Désactivées").forEach { (key, label) ->
                FilterChip(selected = companyFilter == key, onClick = { companyFilter = key }, label = { Text(label) })
            }
        }
        val filteredCompanies = companies.filter { company ->
            val matchesFilter = when (companyFilter) {
                "active" -> company.optString("status") == "active" && company.optString("subscription_status") == "active"
                "trialing" -> company.optString("subscription_status") == "trialing"
                "suspended" -> company.optString("status") == "suspended" || company.optString("subscription_status") == "suspended"
                "disabled" -> company.optString("status") == "disabled"
                else -> true
            }
            matchesFilter && listOf(company.optString("name"), company.optString("owner_name"), company.optString("email"), company.optString("phone")).any { it.contains(companySearch, ignoreCase = true) }
        }
        if (filteredCompanies.isEmpty()) Text("Aucune entreprise ne correspond à ce filtre.")
        filteredCompanies.forEach { c ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        val companyId = c.optInt("id")
                        val photo = companyPhotos[companyId]
                        val logo = companyLogos[companyId]
                        if (photo != null) {
                            Image(bitmap = photo.asImageBitmap(), contentDescription = "Photo du commerce ${c.optString("name")}", modifier = Modifier.size(width = 86.dp, height = 58.dp), contentScale = ContentScale.Crop)
                        } else if (logo == null) {
                            Box(Modifier.size(58.dp), contentAlignment = Alignment.Center) { Text("🏪", style = MaterialTheme.typography.headlineSmall) }
                        }
                        if (logo != null) {
                            Image(bitmap = logo.asImageBitmap(), contentDescription = "Logo de ${c.optString("name")}", modifier = Modifier.size(54.dp), contentScale = ContentScale.Fit)
                        }
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(c.optString("name"), fontWeight = FontWeight.Bold)
                            Text("ID ${c.optInt("id")} · ${c.optString("owner_name")}", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                    Text(c.optString("email"))
                    Text("État : ${c.optString("status")} · Abonnement : ${c.optString("subscription_status")}")
                    Text("Utilisateurs : ${c.optInt("users_count")} · Formule : ${c.optString("plan")}")
                    Box {
                        OutlinedButton(onClick = { subscriptionMenuFor = c.optInt("id") }, enabled = !saving) { Text("Gérer l'abonnement") }
                        DropdownMenu(expanded = subscriptionMenuFor == c.optInt("id"), onDismissRequest = { subscriptionMenuFor = null }) {
                            listOf("trialing" to "Mettre en essai", "active" to "Activer l'abonnement", "suspended" to "Suspendre l'abonnement", "cancelled" to "Annuler l'abonnement").forEach { (status, label) ->
                                DropdownMenuItem(text = { Text(label) }, onClick = {
                                    subscriptionMenuFor = null
                                    scope.launch {
                                        saving = true; error = null
                                        try { IsmaApi.setPlatformSubscriptionStatus(c.optInt("id"), status); message = "Statut d'abonnement mis à jour."; refresh() }
                                        catch (e: Exception) { error = e.message ?: "Modification impossible." }
                                        finally { saving = false }
                                    }
                                })
                            }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (c.optString("status") != "active") OutlinedButton(enabled = !saving, onClick = {
                            scope.launch { saving = true; try { IsmaApi.setPlatformCompanyStatus(c.optInt("id"), "active"); message = "Entreprise réactivée."; refresh() } catch (e: Exception) { error = e.message } finally { saving = false } }
                        }) { Text("Activer") }
                        if (c.optString("status") == "active") OutlinedButton(enabled = !saving, onClick = {
                            scope.launch { saving = true; try { IsmaApi.setPlatformCompanyStatus(c.optInt("id"), "suspended"); message = "Entreprise suspendue."; refresh() } catch (e: Exception) { error = e.message } finally { saving = false } }
                        }) { Text("Suspendre") }
                    }
                }
            }
        }
        }
        TextButton(onClick = { refresh() }, enabled = !loading && !saving, modifier = Modifier.fillMaxWidth()) { Text("Actualiser les données") }
    }
}

@Composable
private fun CompanySettingsScreen(initialSection: String = "company", onBack: () -> Unit, companyName: String = "", isCompanyOwner: Boolean = false, onCompanyDeleted: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var settings by remember { mutableStateOf<JSONObject?>(null) }
    var notifications by remember { mutableStateOf<JSONObject?>(null) }
    var legalName by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var currency by remember { mutableStateOf("GNF") }
    var invoicePrefix by remember { mutableStateOf("GES") }
    var footer by remember { mutableStateOf("Merci pour votre confiance.") }
    var logoUrl by remember { mutableStateOf("") }
    var logoName by remember { mutableStateOf("") }
    var companyPhotoUrl by remember { mutableStateOf("") }
    var companyPhotoName by remember { mutableStateOf("") }
    var showPlatformBranding by remember { mutableStateOf(true) }
    var language by remember { mutableStateOf("fr") }
    var timezone by remember { mutableStateOf("Africa/Conakry") }
    var defaultPaymentMethod by remember { mutableStateOf("Espèces") }
    var paymentMethods by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var appNotifications by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var showNotificationHistory by remember { mutableStateOf(false) }
    var minStock by remember { mutableStateOf("5") }
    var taxRate by remember { mutableStateOf("0") }
    var taxEnabled by remember { mutableStateOf(false) }
    var requireCustomer by remember { mutableStateOf(false) }
    var requireSupplier by remember { mutableStateOf(false) }
    var lowStock by remember { mutableStateOf(true) }
    var salesNotifications by remember { mutableStateOf(true) }
    var paymentNotifications by remember { mutableStateOf(true) }
    var securityNotifications by remember { mutableStateOf(true) }
    var recipients by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var deleteCompanyPassword by remember { mutableStateOf("") }
    var deleteCompanyName by remember { mutableStateOf(companyName) }
    var exportConfirmed by remember { mutableStateOf(false) }
    var confirmCompanyDeletion by remember { mutableStateOf(false) }

    fun refresh() {
        scope.launch {
            loading = true; error = null
            try {
                val data = IsmaApi.companySettings()
                settings = data
                val company = data.optJSONObject("company") ?: JSONObject()
                legalName = company.optString("legal_name", company.optString("name"))
                phone = company.optString("phone")
                email = company.optString("email")
                address = company.optString("address")
                currency = company.optString("currency", "GNF")
                invoicePrefix = company.optString("invoice_prefix", "GES")
                footer = company.optString("document_footer", "Merci pour votre confiance.")
                logoUrl = company.optString("logo_url")
                companyPhotoUrl = company.optString("company_photo_url")
                companyPhotoName = ""
                showPlatformBranding = company.optBoolean("show_platform_branding", true)
                language = company.optString("language", "fr")
                timezone = company.optString("timezone", "Africa/Conakry")
                defaultPaymentMethod = company.optString("default_invoice_payment_method", "Espèces")
                val methodArray = data.optJSONArray("methods") ?: org.json.JSONArray()
                paymentMethods = (0 until methodArray.length()).map { methodArray.getJSONObject(it) }
                minStock = company.optString("default_min_stock", "5")
                taxRate = company.optString("tax_rate", "0")
                taxEnabled = company.optBoolean("tax_enabled")
                requireCustomer = company.optBoolean("require_customer_on_invoice")
                requireSupplier = company.optBoolean("require_supplier_on_purchase")
                val n = IsmaApi.notificationSettings()
                notifications = n
                val notificationArray = n.optJSONArray("notifications") ?: org.json.JSONArray()
                appNotifications = (0 until notificationArray.length()).map { notificationArray.getJSONObject(it) }
                val p = n.optJSONObject("preferences") ?: JSONObject()
                lowStock = p.optBoolean("low_stock", true)
                salesNotifications = p.optBoolean("sales", true)
                paymentNotifications = p.optBoolean("payments", true)
                securityNotifications = p.optBoolean("security", true)
                recipients = p.optString("recipients")
            } catch (e: Exception) { error = e.message ?: "Chargement des paramètres impossible." }
            finally { loading = false }
        }
    }
    val logoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            try {
                val mime = context.contentResolver.getType(uri).orEmpty().lowercase()
                if (mime !in listOf("image/png", "image/jpeg", "image/webp")) throw IOException("Choisissez une image PNG, JPEG ou WebP.")
                logoUrl = encodeImageDataUrl(context, uri, 700 * 1024)
                logoName = uri.lastPathSegment ?: "Logo"
                error = null
            } catch (e: Exception) { error = e.message ?: "Chargement du logo impossible." }
        }
    }
    val companyPhotoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            try {
                val mime = context.contentResolver.getType(uri).orEmpty().lowercase()
                if (mime !in listOf("image/png", "image/jpeg", "image/webp")) throw IOException("Choisissez une image PNG, JPEG ou WebP.")
                companyPhotoUrl = encodeImageDataUrl(context, uri, 1200 * 1024)
                companyPhotoName = uri.lastPathSegment ?: "Photo du commerce"
                error = null
            } catch (e: Exception) { error = e.message ?: "Chargement de la photo impossible." }
        }
    }
    LaunchedEffect(Unit) { refresh() }
    val logoPreview = remember(logoUrl) {
        try {
            val encoded = logoUrl.substringAfter(",", "")
            if (logoUrl.startsWith("data:image/") && encoded.isNotBlank()) {
                val bytes = Base64.decode(encoded, Base64.DEFAULT)
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
            } else null
        } catch (_: Exception) { null }
    }
    val companyPhotoPreview = remember(companyPhotoUrl) {
        try {
            val encoded = companyPhotoUrl.substringAfter(",", "")
            if (companyPhotoUrl.startsWith("data:image/") && encoded.isNotBlank()) {
                val bytes = Base64.decode(encoded, Base64.DEFAULT)
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
            } else null
        } catch (_: Exception) { null }
    }
    if (confirmCompanyDeletion) {
        AlertDialog(
            onDismissRequest = { if (!saving) confirmCompanyDeletion = false },
            title = { Text("Supprimer définitivement l'entreprise ?") },
            text = { Text("Cette action supprimera l'espace et ses données. Elle est irréversible. Vérifiez que l'export est conservé et que le nom exact est saisi.") },
            confirmButton = {
                TextButton(enabled = !saving, onClick = {
                    scope.launch {
                        saving = true; error = null
                        try {
                            IsmaApi.deleteCompany(deleteCompanyPassword, deleteCompanyName)
                            SessionCookies.clear()
                            onCompanyDeleted()
                        } catch (e: Exception) { error = e.message ?: "Suppression de l'entreprise impossible." }
                        finally { saving = false; confirmCompanyDeletion = false }
                    }
                }) { Text("Confirmer la suppression") }
            },
            dismissButton = { TextButton(onClick = { confirmCompanyDeletion = false }, enabled = !saving) { Text("Annuler") } }
        )
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(when (initialSection) { "modules" -> "Fonctionnement des modules"; "locale" -> "Langue et région"; "payments" -> "Paiement"; "notifications" -> "Notifications"; "deletion" -> "Suppression définitive"; else -> "Entreprise et documents" }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = onBack) { Text("Retour") }
        }
        Text("Ces réglages sont enregistrés sur le compte de votre entreprise.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        if (initialSection == "company") {
        Text("Identité de l'entreprise", modifier = Modifier, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        OutlinedTextField(legalName, { legalName = it }, label = { Text("Nom légal / commercial") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        logoPreview?.let { Image(it, contentDescription = "Logo de l'entreprise", modifier = Modifier.size(100.dp), contentScale = ContentScale.Fit) }
        OutlinedButton(onClick = { logoPicker.launch("image/*") }, modifier = Modifier.fillMaxWidth()) { Text(if (logoName.isBlank() && logoUrl.isBlank()) "Ajouter le logo de l'entreprise" else if (logoName.isNotBlank()) "Logo sélectionné : $logoName" else "Remplacer le logo de l'entreprise") }
        if (logoUrl.isNotBlank()) TextButton(onClick = { logoUrl = ""; logoName = "" }) { Text("Retirer le logo de l'entreprise") }
        Spacer(Modifier.height(12.dp))
        Text("Photo de l'entreprise ou de la boutique", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
        Text("Ajoutez une photo représentative de votre commerce. Elle est distincte du logo utilisé sur les factures et documents.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        companyPhotoPreview?.let { Image(it, contentDescription = "Photo de l'entreprise", modifier = Modifier.fillMaxWidth().heightIn(max = 190.dp), contentScale = ContentScale.Crop) }
        OutlinedButton(onClick = { companyPhotoPicker.launch("image/*") }, modifier = Modifier.fillMaxWidth()) {
            Text(if (companyPhotoName.isBlank() && companyPhotoUrl.isBlank()) "Ajouter une photo du commerce" else if (companyPhotoName.isNotBlank()) "Photo sélectionnée : $companyPhotoName" else "Remplacer la photo du commerce")
        }
        if (companyPhotoUrl.isNotBlank()) TextButton(onClick = { companyPhotoUrl = ""; companyPhotoName = "" }) { Text("Retirer la photo du commerce") }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(showPlatformBranding, { showPlatformBranding = it })
            Text("Afficher la marque ISMAGLOBAL sur les documents")
        }
        OutlinedTextField(phone, { phone = it }, label = { Text("Téléphone") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(email, { email = it }, label = { Text("E-mail") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(address, { address = it }, label = { Text("Adresse") }, modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(14.dp))
        }
        if (initialSection == "modules") {
        Text("Facturation et stock", modifier = Modifier, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        OutlinedTextField(currency, { currency = it }, label = { Text("Devise (ex. GNF)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(invoicePrefix, { invoicePrefix = it }, label = { Text("Préfixe des factures") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(minStock, { minStock = it }, label = { Text("Seuil de stock par défaut") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(taxRate, { taxRate = it }, label = { Text("Taux de taxe (%)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(taxEnabled, { taxEnabled = it }); Text("Activer la taxe") }
        Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(requireCustomer, { requireCustomer = it }); Text("Client obligatoire sur les factures") }
        Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(requireSupplier, { requireSupplier = it }); Text("Fournisseur obligatoire sur les achats") }
        OutlinedTextField(footer, { footer = it }, label = { Text("Pied de page des documents") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
        Spacer(Modifier.height(14.dp))
        }
        if (initialSection == "locale") {
        Text("Langue et région", modifier = Modifier, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text("Ces préférences sont enregistrées pour l'entreprise. La traduction complète des écrans Android reste à finaliser.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        PreferenceDropdown("Langue de l'interface", language, listOf("fr" to "Français", "en" to "English", "es" to "Español", "pt" to "Português", "ar" to "العربية")) { language = it }
        PreferenceDropdown("Fuseau horaire", timezone, listOf(
            "Africa/Conakry" to "Guinée — Conakry (GMT)",
            "Africa/Dakar" to "Sénégal — Dakar",
            "Africa/Abidjan" to "Côte d'Ivoire — Abidjan",
            "Africa/Lagos" to "Nigeria — Lagos",
            "Europe/Paris" to "Europe — Paris",
            "Europe/London" to "Europe — Londres",
            "America/New_York" to "Amérique — New York"
        )) { timezone = it }
        Spacer(Modifier.height(14.dp))
        }
        if (initialSection == "payments") {
        Text("Moyens de paiement", modifier = Modifier, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        PreferenceDropdown("Moyen de paiement par défaut", defaultPaymentMethod, listOf(
            "Espèces" to "Espèces", "Orange Money" to "Orange Money", "MTN Mobile Money" to "MTN Mobile Money",
            "Visa" to "Visa", "Mastercard" to "Mastercard", "Virement" to "Virement", "Autre" to "Autre"
        )) { defaultPaymentMethod = it }
        Text("Le choix du moyen par défaut ne connecte pas automatiquement un prestataire de paiement.", style = MaterialTheme.typography.bodySmall)
        paymentMethods.forEachIndexed { index, method ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Column(Modifier.fillMaxWidth().padding(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(method.optBoolean("enabled"), { checked ->
                            paymentMethods = paymentMethods.mapIndexed { i, item -> if (i == index) JSONObject(item.toString()).put("enabled", checked) else item }
                        })
                        Text(method.optString("method_code"), fontWeight = FontWeight.SemiBold)
                    }
                    OutlinedTextField(
                        value = method.optString("label"),
                        onValueChange = { value -> paymentMethods = paymentMethods.mapIndexed { i, item -> if (i == index) JSONObject(item.toString()).put("label", value) else item } },
                        label = { Text("Libellé affiché") }, singleLine = true, modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = method.optString("instructions"),
                        onValueChange = { value -> paymentMethods = paymentMethods.mapIndexed { i, item -> if (i == index) JSONObject(item.toString()).put("instructions", value) else item } },
                        label = { Text("Instructions ou référence facultative") }, modifier = Modifier.fillMaxWidth(), minLines = 2
                    )
                }
            }
        }
        }
        if (initialSection == "notifications") {
        Text("Notifications de l'entreprise", modifier = Modifier, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(lowStock, { lowStock = it }); Text("Alertes de stock faible") }
        Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(salesNotifications, { salesNotifications = it }); Text("Notifications de ventes") }
        Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(paymentNotifications, { paymentNotifications = it }); Text("Notifications de paiements") }
        Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(securityNotifications, { securityNotifications = it }); Text("Alertes de sécurité") }
        OutlinedTextField(recipients, { recipients = it }, label = { Text("Destinataires des notifications") }, modifier = Modifier.fillMaxWidth())
        Text("Centre de notifications", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        OutlinedButton(onClick = {
            scope.launch {
                try {
                    val result = IsmaApi.refreshNotifications()
                    message = "${result.optInt("created")} nouvelle(s) alerte(s) générée(s)."
                    refresh()
                } catch (e: Exception) { error = e.message ?: "Actualisation des alertes impossible." }
            }
        }, modifier = Modifier.fillMaxWidth()) { Text("Détecter les stocks faibles") }
        OutlinedButton(onClick = { showNotificationHistory = !showNotificationHistory }, modifier = Modifier.fillMaxWidth()) { Text(if (showNotificationHistory) "Masquer les notifications" else "Afficher les notifications (${appNotifications.size})") }
        if (showNotificationHistory) {
        if (appNotifications.isEmpty()) Text("Aucune notification enregistrée.")
        appNotifications.forEach { notification ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                Column(Modifier.padding(10.dp)) {
                    Text(notification.optString("title"), fontWeight = FontWeight.SemiBold)
                    Text(notification.optString("message"))
                    Text(notification.optString("created_at"), style = MaterialTheme.typography.bodySmall)
                    if (notification.isNull("read_at")) {
                        TextButton(onClick = {
                            scope.launch { try { IsmaApi.markNotificationRead(notification.optInt("id")); refresh() } catch (e: Exception) { error = e.message } }
                        }) { Text("Marquer comme lue") }
                    } else Text("Lue", style = MaterialTheme.typography.labelSmall)
                }
            }
        }
        }
        }
        Spacer(Modifier.height(18.dp))
        Button(
            onClick = {
                scope.launch {
                    saving = true; error = null; message = null
                    try {
                        val payload = JSONObject()
                            .put("legalName", legalName.trim()).put("phone", phone.trim()).put("email", email.trim())
                            .put("address", address.trim()).put("currency", currency.trim().uppercase())
                            .put("invoicePrefix", invoicePrefix.trim()).put("documentFooter", footer)
                            .put("defaultMinStock", minStock.toDoubleOrNull() ?: throw IOException("Seuil de stock invalide."))
                            .put("taxRate", taxRate.toDoubleOrNull() ?: throw IOException("Taux de taxe invalide."))
                            .put("taxEnabled", taxEnabled).put("language", language.trim()).put("timezone", timezone.trim())
                            .put("defaultInvoicePaymentMethod", defaultPaymentMethod.trim())
                            .put("logoUrl", logoUrl)
                            .put("companyPhotoUrl", companyPhotoUrl)
                            .put("showPlatformBranding", showPlatformBranding)
                            .put("requireCustomerOnInvoice", requireCustomer).put("requireSupplierOnPurchase", requireSupplier)
                        IsmaApi.saveCompanySettings(payload)
                        IsmaApi.saveNotificationSettings(JSONObject().put("low_stock", lowStock).put("sales", salesNotifications)
                            .put("payments", paymentNotifications).put("security", securityNotifications).put("recipients", recipients))
                        val methodsPayload = org.json.JSONArray()
                        paymentMethods.forEach { method -> methodsPayload.put(JSONObject()
                            .put("code", method.optString("method_code")).put("label", method.optString("label"))
                            .put("enabled", method.optBoolean("enabled")).put("instructions", method.optString("instructions"))) }
                        if (methodsPayload.length() > 0) IsmaApi.savePaymentMethods(methodsPayload)
                        message = "Paramètres enregistrés."
                        refresh()
                    } catch (e: Exception) { error = e.message ?: "Enregistrement impossible." }
                    finally { saving = false }
                }
            },
            enabled = !saving && !loading && legalName.isNotBlank() && currency.isNotBlank() && invoicePrefix.isNotBlank(),
            modifier = Modifier.fillMaxWidth()
        ) { if (saving) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else Text("Enregistrer les paramètres") }
        TextButton(onClick = { refresh() }, enabled = !loading && !saving, modifier = Modifier.fillMaxWidth()) { Text("Actualiser") }
        if (isCompanyOwner && initialSection == "deletion") {
            Spacer(Modifier.height(24.dp))
            HorizontalDivider()
            Text("Suppression définitive de l'entreprise", modifier = Modifier, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold)
            Text("Cette opération supprime l'espace entreprise et toutes ses données. Exportez d'abord une sauvegarde et conservez-la hors du téléphone.", style = MaterialTheme.typography.bodySmall)
            OutlinedTextField(deleteCompanyName, { deleteCompanyName = it }, label = { Text("Nom exact de l'entreprise") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(deleteCompanyPassword, { deleteCompanyPassword = it }, label = { Text("Mot de passe actuel") }, modifier = Modifier.fillMaxWidth(), singleLine = true, visualTransformation = PasswordVisualTransformation())
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(exportConfirmed, { exportConfirmed = it })
                Text("J'ai exporté et conservé une copie de mes données.")
            }
            Button(onClick = { confirmCompanyDeletion = true }, enabled = !saving && !loading && exportConfirmed && deleteCompanyName == companyName && deleteCompanyPassword.isNotBlank(), modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)) {
                Text("Supprimer définitivement l'entreprise")
            }
        }
    }
}

@Composable
private fun SubscriptionScreen(onBack: () -> Unit, canManage: Boolean) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var subscription by remember { mutableStateOf<JSONObject?>(null) }
    var payments by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var showPaymentHistory by remember { mutableStateOf(false) }
    var senderPhone by remember { mutableStateOf("") }
    var transactionReference by remember { mutableStateOf("") }
    var paymentNote by remember { mutableStateOf("") }
    var proofData by remember { mutableStateOf("") }
    var proofName by remember { mutableStateOf("") }
    var cycle by remember { mutableStateOf("monthly") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    val proofPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            try {
                val mime = context.contentResolver.getType(uri).orEmpty().lowercase()
                if (mime !in listOf("image/png", "image/jpeg", "image/webp", "application/pdf")) {
                    error = "Format non accepté. Choisissez une image PNG, JPEG, WebP ou un PDF."
                } else {
                    val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                        ?: throw IOException("Impossible de lire le fichier sélectionné.")
                    if (bytes.size > 6 * 1024 * 1024) throw IOException("La preuve doit faire 6 Mo maximum.")
                    val encodedProof = "data:$mime;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
                    if (encodedProof.length > 8 * 1024 * 1024) throw IOException("Le justificatif est trop volumineux pour être transmis.")
                    proofData = encodedProof
                    proofName = uri.lastPathSegment ?: "Preuve de paiement"
                    error = null
                }
            } catch (e: Exception) { error = e.message ?: "Lecture du fichier impossible." }
        }
    }

    fun refresh() {
        scope.launch {
            loading = true; error = null
            try { subscription = IsmaApi.subscription(); payments = IsmaApi.subscriptionPayments() }
            catch (e: Exception) { error = e.message ?: "Chargement de l'abonnement impossible." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }
    val cycles = remember(subscription) {
        val plans = subscription?.optJSONArray("plans") ?: org.json.JSONArray()
        val pro = (0 until plans.length()).map { plans.optJSONObject(it) ?: JSONObject() }.firstOrNull { it.optString("code") == "pro" }
        val options = pro?.optJSONArray("cycles") ?: org.json.JSONArray()
        (0 until options.length()).map { options.optJSONObject(it) ?: JSONObject() }
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Mon abonnement", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = onBack) { Text("Retour") }
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        subscription?.let { sub ->
            ElevatedCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp)) {
                    Text(sub.optString("name", "ISMAGLOBAL"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text("Formule : ${sub.optString("plan", "—").uppercase()}")
                    Text("État : ${sub.optString("subscription_status", "—")}")
                    Text("Cycle : ${sub.optString("billing_cycle", "—")}")
                    if (sub.has("trial_days_remaining")) Text("Jours d'essai restants : ${sub.optInt("trial_days_remaining")}")
                    Text("Fin de période : ${sub.optString("current_period_end", sub.optString("trial_ends_at", "—"))}")
                    Text("Numéro Orange Money : ${sub.optString("orange_money_number", "—")}")
                }
            }
        }
        Spacer(Modifier.height(14.dp))
        if (canManage) {
        Text("Renouveler avec Orange Money", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text("Effectuez le dépôt sur le numéro indiqué, puis joignez la preuve. L'abonnement ne sera activé qu'après vérification réelle du paiement par l'administration ISMAGLOBAL.")
        if (cycles.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                cycles.forEach { option ->
                    val selected = cycle == option.optString("code")
                    FilterChip(selected = selected, onClick = { cycle = option.optString("code") },
                        label = { Text("${option.optString("label", option.optString("code"))} · ${option.optString("price")} GNF") })
                }
            }
        }
        OutlinedTextField(senderPhone, { senderPhone = it }, label = { Text("Numéro Orange Money utilisé") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(transactionReference, { transactionReference = it }, label = { Text("Référence de transaction (facultatif)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(paymentNote, { paymentNote = it }, label = { Text("Note (facultatif)") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
        OutlinedButton(onClick = { proofPicker.launch("*/*") }, enabled = !saving, modifier = Modifier.fillMaxWidth()) {
            Text(if (proofName.isBlank()) "Joindre la preuve de paiement (image ou PDF)" else "Preuve : $proofName")
        }
        Button(onClick = {
            scope.launch {
                saving = true; error = null; message = null
                try {
                    val result = IsmaApi.requestSubscriptionPayment("pro", cycle, senderPhone, transactionReference, paymentNote, proofData)
                    message = result.optString("message", "Demande envoyée pour vérification.")
                    proofData = ""; proofName = ""; senderPhone = ""; transactionReference = ""; paymentNote = ""
                    refresh()
                } catch (e: Exception) { error = e.message ?: "Envoi de la demande impossible." }
                finally { saving = false }
            }
        }, enabled = !saving && !loading && senderPhone.isNotBlank() && proofData.isNotBlank() && cycles.isNotEmpty(), modifier = Modifier.fillMaxWidth()) {
            if (saving) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else Text("Envoyer la demande de paiement")
        }
        Spacer(Modifier.height(16.dp))
        } else {
            Text("Seul le propriétaire ou un administrateur de l'entreprise peut envoyer une demande de renouvellement. Après vérification du dépôt par l'administration ISMAGLOBAL, l'abonnement est activé automatiquement.", style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.height(18.dp))
        OutlinedButton(onClick = { showPaymentHistory = !showPaymentHistory }, modifier = Modifier.fillMaxWidth()) { Text(if (showPaymentHistory) "Masquer l’historique des paiements" else "Afficher l’historique des paiements (${payments.size})") }
        if (showPaymentHistory) {
        Text("Historique des paiements", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        if (payments.isEmpty() && !loading) Text("Aucun paiement enregistré.")
        payments.forEach { p ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text("${p.optString("plan_code").uppercase()} · ${p.optString("billing_cycle")}", fontWeight = FontWeight.SemiBold)
                    Text("${p.optString("amount_gnf")} GNF · ${p.optString("status")}")
                    Text(p.optString("created_at"), style = MaterialTheme.typography.bodySmall)
                    if (p.optString("rejection_reason").isNotBlank()) Text(p.optString("rejection_reason"), color = MaterialTheme.colorScheme.error)
                }
            }
        }
        }
        TextButton(onClick = { refresh() }, enabled = !loading && !saving, modifier = Modifier.fillMaxWidth()) { Text("Actualiser") }
    }
}

@Composable
private fun InventoryScreen(onBack: () -> Unit) {
    var rows by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var products by remember { mutableStateOf<List<ProductItem>>(emptyList()) }
    var showMovementHistory by remember { mutableStateOf(false) }
    var movementSearch by remember { mutableStateOf("") }
    var selectedProductId by remember { mutableStateOf("") }
    var quantityDelta by remember { mutableStateOf("") }
    var adjustmentReason by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    fun refresh() {
        scope.launch {
            loading = true; error = null
            try {
                rows = IsmaApi.stockMovements()
                products = IsmaApi.products()
                if (selectedProductId.isBlank() && products.isNotEmpty()) selectedProductId = products.first().id.toString()
            } catch (e: Exception) { error = e.message ?: "Chargement impossible." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Inventaire & mouvements", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = onBack) { Text("Retour") }
        }
        Text("Ajustez les écarts après inventaire physique et consultez le journal des mouvements.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(14.dp))
        ElevatedCard(Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth().padding(14.dp)) {
                Text("Nouvel ajustement d'inventaire", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                if (products.isEmpty() && !loading) Text("Ajoutez d'abord un produit dans Produits & stocks.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                else if (products.isNotEmpty()) {
                    PreferenceDropdown(
                        "Produit",
                        selectedProductId,
                        products.map { it.id.toString() to "${it.name} — stock : ${formatQuantity(it.stock)}" }
                    ) { selectedProductId = it }
                    OutlinedTextField(
                        quantityDelta, { quantityDelta = it },
                        label = { Text("Écart de quantité (+ entrée / - sortie)") },
                        placeholder = { Text("Ex. 5 ou -2") }, singleLine = true, modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        adjustmentReason, { adjustmentReason = it },
                        label = { Text("Motif de l'ajustement") },
                        placeholder = { Text("Inventaire physique, casse, correction…") },
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            val delta = quantityDelta.replace(',', '.').toDoubleOrNull()
                            val productId = selectedProductId.toIntOrNull()
                            if (delta == null || delta == 0.0 || productId == null || adjustmentReason.isBlank()) {
                                error = "Saisissez un écart non nul et un motif."
                            } else scope.launch {
                                saving = true; error = null; message = null
                                try {
                                    IsmaApi.adjustStock(productId, delta, adjustmentReason)
                                    quantityDelta = ""; adjustmentReason = ""
                                    message = "Ajustement enregistré et tracé dans le journal."
                                    refresh()
                                } catch (e: Exception) { error = e.message ?: "Ajustement impossible." }
                                finally { saving = false }
                            }
                        },
                        enabled = !saving && !loading && products.isNotEmpty() && quantityDelta.isNotBlank() && adjustmentReason.isNotBlank(),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(if (saving) "Enregistrement…" else "Valider l'ajustement") }
                }
            }
        }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(vertical = 8.dp)) }
        OutlinedButton(onClick = { showMovementHistory = !showMovementHistory }, modifier = Modifier.fillMaxWidth()) {
            Text(if (showMovementHistory) "Masquer le journal des mouvements" else "Afficher le journal des mouvements (${rows.size})")
        }
        if (showMovementHistory) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Journal des mouvements", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
            }
            OutlinedTextField(movementSearch, { movementSearch = it }, modifier = Modifier.fillMaxWidth(),
                label = { Text("Rechercher un mouvement") }, singleLine = true)
            if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            val filteredMovements = rows.filter { item ->
                listOf(item.optString("product_name"), item.optString("movement_type"), item.optString("quantity"),
                    item.optString("note"), item.optString("created_at")).any { it.contains(movementSearch, ignoreCase = true) }
            }
            if (!loading && rows.isEmpty() && error == null) Text("Aucun mouvement de stock enregistré.", modifier = Modifier.padding(top = 20.dp))
            if (!loading && rows.isNotEmpty() && filteredMovements.isEmpty()) Text("Aucun mouvement ne correspond à votre recherche.")
            filteredMovements.forEach { item ->
                ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
                    Column(Modifier.padding(14.dp)) {
                        Text(item.optString("product_name", "Produit"), fontWeight = FontWeight.SemiBold)
                        Text("${item.optString("movement_type")} · ${formatQuantity(item.optString("quantity").toDoubleOrNull() ?: 0.0)}", color = MaterialTheme.colorScheme.primary)
                        Text(item.optString("note").ifBlank { "Aucune note" }, style = MaterialTheme.typography.bodySmall)
                        Text(item.optString("created_at"), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

@Composable
private fun TrashScreen(onBack: () -> Unit, canDelete: Boolean) {
    var rows by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var target by remember { mutableStateOf<JSONObject?>(null) }
    var currentPassword by remember { mutableStateOf("") }
    var confirmEmptyTrash by remember { mutableStateOf(false) }
    var emptyTrashPassword by remember { mutableStateOf("") }
    var search by remember { mutableStateOf("") }
    var selectedType by remember { mutableStateOf("Tous") }
    val scope = rememberCoroutineScope()
    fun refresh() {
        scope.launch {
            loading = true; error = null
            try { rows = IsmaApi.trashItems() } catch (e: Exception) { error = e.message ?: "Chargement impossible." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }
    val types = listOf("Tous") + rows.map { it.optString("type").ifBlank { "Autre" } }.distinct().sorted()
    val filteredRows = rows.filter { item ->
        val type = item.optString("type").ifBlank { "Autre" }
        val query = search.trim().lowercase()
        (selectedType == "Tous" || type == selectedType) &&
            (query.isBlank() || listOf(item.optString("label"), type, item.optString("deleted_at"), item.optString("deleted_by_name"), item.optString("record_id"))
                .any { it.lowercase().contains(query) })
    }
    if (confirmEmptyTrash) {
        AlertDialog(
            onDismissRequest = { if (!saving) { confirmEmptyTrash = false; emptyTrashPassword = "" } },
            title = { Text("Vider la corbeille ?") },
            text = {
                Column {
                    Text("Les éléments supprimables seront effacés définitivement. Les factures, achats et éléments liés à un historique restent protégés par le serveur. Saisissez votre mot de passe pour confirmer.")
                    OutlinedTextField(emptyTrashPassword, { emptyTrashPassword = it }, label = { Text("Mot de passe actuel") }, visualTransformation = PasswordVisualTransformation(), singleLine = true)
                }
            },
            confirmButton = {
                TextButton(enabled = !saving && emptyTrashPassword.isNotBlank(), onClick = {
                    scope.launch {
                        saving = true; error = null
                        try {
                            val result = IsmaApi.emptyTrash(emptyTrashPassword)
                            message = result.optString("message", "Corbeille vidée.")
                            confirmEmptyTrash = false; emptyTrashPassword = ""; refresh()
                        } catch (e: Exception) { error = e.message ?: "Vidage de la corbeille impossible." }
                        finally { saving = false }
                    }
                }) { Text("Vider définitivement") }
            },
            dismissButton = { TextButton(onClick = { confirmEmptyTrash = false; emptyTrashPassword = "" }, enabled = !saving) { Text("Annuler") } }
        )
    }
    if (target != null) {
        AlertDialog(
            onDismissRequest = { if (!saving) { target = null; currentPassword = "" } },
            title = { Text("Suppression définitive") },
            text = {
                Column {
                    Text("Cette action est irréversible. Saisissez votre mot de passe actuel pour confirmer.")
                    OutlinedTextField(currentPassword, { currentPassword = it }, label = { Text("Mot de passe actuel") },
                        visualTransformation = PasswordVisualTransformation(), singleLine = true)
                }
            },
            confirmButton = {
                TextButton(enabled = !saving && currentPassword.isNotBlank(), onClick = {
                    val item = target ?: return@TextButton
                    scope.launch {
                        saving = true; error = null
                        try {
                            IsmaApi.permanentlyDeleteTrash(item.optString("type"), item.optString("record_id"), currentPassword)
                            target = null; currentPassword = ""; refresh()
                        } catch (e: Exception) { error = e.message ?: "Suppression impossible." }
                        finally { saving = false }
                    }
                }) { Text("Supprimer définitivement") }
            },
            dismissButton = { TextButton(onClick = { target = null; currentPassword = "" }, enabled = !saving) { Text("Annuler") } }
        )
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Corbeille", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            if (canDelete && rows.isNotEmpty()) TextButton(onClick = { confirmEmptyTrash = true }, enabled = !saving) { Text("Vider la corbeille") }
            TextButton(onClick = onBack) { Text("Retour") }
        }
        Text("Les éléments archivés restent récupérables selon les règles du serveur.")
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(vertical = 6.dp)) }
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(search, { search = it }, modifier = Modifier.fillMaxWidth(),
            label = { Text("Rechercher dans la corbeille") }, singleLine = true)
        if (types.size > 1) {
            Text("Type d’élément", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 10.dp, bottom = 4.dp))
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                types.forEach { type -> FilterChip(selected = selectedType == type, onClick = { selectedType = type }, label = { Text(type) }) }
            }
        }
        Text("${filteredRows.size} élément(s) affiché(s) sur ${rows.size}", style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 8.dp))
        OutlinedButton(onClick = { refresh() }, enabled = !loading && !saving) { Text("Actualiser") }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        if (!loading && rows.isEmpty() && error == null) Text("La corbeille est vide.", modifier = Modifier.padding(top = 20.dp))
        if (!loading && rows.isNotEmpty() && filteredRows.isEmpty()) Text("Aucun élément ne correspond à votre recherche ou à ce filtre.", modifier = Modifier.padding(top = 20.dp))
        filteredRows.forEach { item ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
                Column(Modifier.padding(14.dp)) {
                    Text(item.optString("label", "Élément archivé"), fontWeight = FontWeight.SemiBold)
                    Text("${item.optString("type")} · ${item.optString("deleted_at")}", style = MaterialTheme.typography.bodySmall)
                    Text("Archivé par : ${item.optString("deleted_by_name").ifBlank { "—" }}", style = MaterialTheme.typography.bodySmall)
                    Spacer(Modifier.height(8.dp))
                    Button(onClick = {
                        scope.launch {
                            saving = true; error = null
                            try { IsmaApi.restoreTrash(item.optString("type"), item.optString("record_id")); refresh() }
                            catch (e: Exception) { error = e.message ?: "Restauration impossible." }
                            finally { saving = false }
                        }
                    }, enabled = !saving) { Text("Restaurer") }
                    if (canDelete) {
                        OutlinedButton(onClick = { target = item }, enabled = !saving, modifier = Modifier.fillMaxWidth()) { Text("Supprimer définitivement") }
                    }
                }
            }
        }
    }
}

@Composable
private fun GuideScreen(onBack: () -> Unit, platform: Boolean = false) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (platform) "Administration centrale" else "Guide d'utilisation", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = onBack) { Text("Retour") }
        }
        if (platform) {
            Text("Les opérations d’administration centrale sont réservées aux administrateurs plateforme autorisés.")
            GuideBlock("Entreprises", "Consultez les espaces professionnels, vérifiez leur état et utilisez les actions d’administration uniquement après avoir contrôlé l’entreprise concernée.")
            GuideBlock("Abonnements et paiements", "Examinez la formule, les échéances et l’historique. Pour un paiement manuel, vérifiez le reçu et la réception effective des fonds avant toute validation.")
            GuideBlock("Justificatifs", "Contrôlez le montant, la référence, la date et l’entreprise. Un fichier envoyé par un client n’est jamais, à lui seul, une preuve de réception d’argent.")
            GuideBlock("Administrateurs plateforme", "Attribuez les accès avec prudence. Ne partagez pas les identifiants et conservez au minimum les privilèges nécessaires.")
        } else {
            Text("CENTRE D’ASSISTANCE", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            Text("Bienvenue dans votre guide", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Text("Suivez les étapes dans l’ordre lors de votre première utilisation. Vous pouvez revenir ici à tout moment pour retrouver une explication.")
            GuideBlock("1. Configurez votre entreprise", "Ouvrez Paramètres pour renseigner le nom, les coordonnées, le logo, la devise, le fuseau horaire et les informations de facturation. Vérifiez les informations qui apparaîtront sur vos documents.")
            GuideBlock("2. Ajoutez vos produits", "Dans Produits et stocks, créez une fiche par article avec son nom, sa référence, son prix d’achat, son prix de vente et son stock initial. Utilisez des références faciles à retrouver.")
            GuideBlock("3. Organisez votre équipe", "Invitez chaque collaborateur avec son propre compte et attribuez uniquement les permissions nécessaires à son rôle. Vérifiez les droits avant de confier des opérations sensibles.")
            Text("Les opérations quotidiennes", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            GuideBlock("Produits et stocks", "Consultez les articles, recherchez un produit, créez ou modifiez une fiche et surveillez les quantités disponibles. Enregistrez les entrées et sorties dans les fonctions prévues pour conserver un historique cohérent.")
            GuideBlock("Inventaire et mouvements", "Effectuez un comptage physique, comparez les quantités réelles à celles du système et contrôlez les écarts avant de valider un ajustement.")
            GuideBlock("Ventes rapides", "Sélectionnez les articles, indiquez les quantités et vérifiez le montant avant d’enregistrer la vente. Contrôlez le moyen de paiement et le rendu éventuel de monnaie.")
            GuideBlock("Factures", "Créez une facture, ajoutez les articles et les informations du client, vérifiez les prix et les totaux, puis enregistrez-la. Suivez les paiements partiels et utilisez l’impression ou le partage PDF pour transmettre le document.")
            GuideBlock("Clients", "Enregistrez les coordonnées utiles et consultez l’historique des opérations associées à chaque client. Vérifiez les informations avant de créer une facture.")
            GuideBlock("Fournisseurs, achats et livraisons", "Créez les fiches fournisseurs, enregistrez les achats et les livraisons réellement reçues, puis suivez les avances, paiements et soldes dus. Vérifiez le fournisseur concerné avant chaque règlement.")
            GuideBlock("Dépenses et caisse", "Enregistrez chaque dépense avec sa date, son montant et son motif. Comparez les mouvements de caisse avec l’argent réellement disponible et justifiez les écarts.")
            GuideBlock("Rapports", "Analysez les ventes, achats, dépenses et stocks sur la période choisie. Vérifiez les dates et la période avant de tirer une conclusion.")
            Text("Bonnes pratiques et sécurité", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            GuideBlock("Saisir les opérations au bon moment", "Enregistrez ventes, achats, dépenses et règlements lorsqu’ils ont réellement lieu. Évitez les doubles saisies et contrôlez les confirmations.")
            GuideBlock("Protéger votre compte", "Ne partagez jamais votre mot de passe ou vos codes de connexion. Déconnectez-vous sur un appareil partagé et révoquez les sessions inconnues.")
            GuideBlock("Vérifier avant de valider", "Contrôlez les montants, quantités, clients et fournisseurs avant toute validation définitive. Les suppressions définitives peuvent être irréversibles.")
            GuideBlock("Conserver des sauvegardes", "Exportez régulièrement les données et conservez les justificatifs importants dans un endroit sûr. Vérifiez qu’une sauvegarde peut être restaurée avant de vous y fier.")
            Text("En cas de difficulté, notez le nom de la rubrique, l’action effectuée et le message d’erreur exact afin de faciliter le diagnostic.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun GuideBlock(title: String, description: String) {
    ElevatedCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            Text(description, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun PublicHomeScreen(onStart: () -> Unit) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Image(painterResource(R.drawable.ismaglobal_mark), contentDescription = "Logo ISMAGLOBAL", modifier = Modifier.size(52.dp))
            Column(Modifier.weight(1f)) {
                Text("ISMAGLOBAL", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                Text("Votre gestion, notre vision globale.", style = MaterialTheme.typography.bodySmall)
            }
            TextButton(onClick = onStart) { Text("Connexion") }
        }
        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
            Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("PILOTEZ VOTRE ACTIVITÉ", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                Text("Votre gestion, notre vision globale.", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                Text("Gérez vos ventes, vos stocks, vos clients, votre équipe et vos finances depuis un seul espace.")
                Button(onClick = onStart, modifier = Modifier.fillMaxWidth()) { Text("Créer mon espace gratuitement") }
                OutlinedButton(onClick = onStart, modifier = Modifier.fillMaxWidth()) { Text("J'ai déjà un compte") }
                Text("Essai gratuit de 21 jours")
            }
        }
        Text("Les outils pour piloter votre activité", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        val features = listOf(
            "Ventes & facturation" to "Créez des ventes multi-articles, suivez les paiements et préparez des factures professionnelles.",
            "Stocks & produits" to "Suivez les quantités, les mouvements et les alertes de réapprovisionnement.",
            "Clients & fournisseurs" to "Centralisez les contacts, historiques, achats, créances et dettes.",
            "Caisse & dépenses" to "Suivez les entrées, les sorties et les dépenses de votre entreprise.",
            "Équipe & permissions" to "Attribuez des rôles et des accès adaptés à chaque collaborateur.",
            "Rapports de gestion" to "Consultez vos indicateurs de ventes, marges, stocks et charges."
        )
        features.forEach { (title, description) ->
            Card { Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(title, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                Text(description)
            } }
        }
        Text("Une formule complète", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Card { Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Pro — toutes les fonctionnalités", fontWeight = FontWeight.Bold)
            Text("50 000 GNF / 1 mois", style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
            Text("280 000 GNF / 6 mois")
            Text("500 000 GNF / 12 mois")
            Text("Une seule formule complète, sans fonctionnalités réservées à des niveaux supérieurs.")
            Text("Essai gratuit de 21 jours.")
            Button(onClick = onStart, modifier = Modifier.fillMaxWidth()) { Text("Commencer maintenant") }
        } }
        Text("Questions fréquentes", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        val faq = listOf(
            "Qui peut créer un espace ISMAGLOBAL ?" to "Toute entreprise ou tout commerçant peut créer son propre espace et le configurer.",
            "Mes données sont-elles séparées des autres entreprises ?" to "Chaque entreprise dispose de son propre espace de gestion et de données isolées.",
            "La plateforme fonctionne-t-elle sur téléphone ?" to "Oui, l'interface est conçue pour les téléphones, tablettes et ordinateurs.",
            "Comment commencer ?" to "Créez un compte, renseignez votre entreprise et commencez par votre catalogue."
        )
        faq.forEach { (question, answer) ->
            Card { Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(question, fontWeight = FontWeight.SemiBold)
                Text(answer)
            } }
        }
        Card { Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Parlons de votre activité", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text("Une question sur ISMAGLOBAL ou besoin d'accompagnement ? Contactez-nous.")
            Text("Fondateur : Ismaila Ahmad Diallo")
            Text("Pays : Guinée, Conakry")
            Text("Téléphone / WhatsApp : +224 612 36 93 54")
            OutlinedButton(onClick = onStart, modifier = Modifier.fillMaxWidth()) { Text("Accéder à ISMAGLOBAL") }
        } }
        Text("© 2026 ISMAGLOBAL · Votre gestion, notre vision globale.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun LoginScreen(
    loading: Boolean,
    error: String?,
    onBackHome: () -> Unit = {},
    onLogin: (String, String) -> Unit
) {
    var mode by remember { mutableStateOf("login") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var company by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var localError by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    val title = when (mode) {
        "register" -> "Créer mon espace professionnel"
        "verify" -> "Vérifier mon adresse e-mail"
        "forgot" -> "Mot de passe oublié"
        "reset" -> "Réinitialiser le mot de passe"
        else -> "Connexion"
    }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        TextButton(onClick = onBackHome, modifier = Modifier.align(Alignment.Start)) { Text("Accueil ISMAGLOBAL") }
        Image(painterResource(R.drawable.ismaglobal_mark), contentDescription = "Logo ISMAGLOBAL", modifier = Modifier.size(88.dp), contentScale = ContentScale.Fit)
        Spacer(Modifier.height(12.dp))
        Text("ISMAGLOBAL", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
        Text("Votre gestion, notre vision globale.", style = MaterialTheme.typography.bodyLarge)
        Spacer(Modifier.height(28.dp))
        Text(title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(14.dp))

        if (mode == "register") {
            OutlinedTextField(company, { company = it }, label = { Text("Nom de l'entreprise *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(name, { name = it }, label = { Text("Votre nom complet *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(phone, { phone = it }, label = { Text("Téléphone") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(address, { address = it }, label = { Text("Adresse") }, modifier = Modifier.fillMaxWidth())
        }
        if (mode in listOf("login", "register", "verify", "forgot", "reset")) {
            OutlinedTextField(email, { email = it }, label = { Text("Adresse e-mail") }, singleLine = true, modifier = Modifier.fillMaxWidth(), enabled = mode != "verify" && mode != "reset")
        }
        if (mode == "login" || mode == "register") {
            OutlinedTextField(password, { password = it }, label = { Text("Mot de passe") }, singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
        }
        if (mode == "verify" || mode == "reset") {
            OutlinedTextField(code, { code = it.filter(Char::isDigit).take(6) }, label = { Text("Code reçu par e-mail (6 chiffres)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        }
        if (mode == "reset") {
            OutlinedTextField(newPassword, { newPassword = it }, label = { Text("Nouveau mot de passe") }, singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
        }

        localError?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 10.dp)) }
        if (mode == "login") error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 10.dp)) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 10.dp)) }
        Spacer(Modifier.height(16.dp))

        val enabled = !saving && !loading
        Button(
            onClick = {
                localError = null; message = null
                when (mode) {
                    "login" -> onLogin(email.trim(), password)
                    "register" -> scope.launch {
                        saving = true
                        try {
                            val result = IsmaApi.register(company, name, email, phone, address, password)
                            mode = "verify"
                            message = result.optString("message", "Un code de vérification a été envoyé par e-mail.")
                        } catch (e: Exception) { localError = e.message ?: "Inscription impossible." }
                        finally { saving = false }
                    }
                    "verify" -> scope.launch {
                        saving = true
                        try {
                            IsmaApi.verifyRegistration(email, code)
                            message = "Compte créé. Connexion en cours…"
                            onLogin(email.trim(), password)
                        } catch (e: Exception) { localError = e.message ?: "Vérification impossible." }
                        finally { saving = false }
                    }
                    "forgot" -> scope.launch {
                        saving = true
                        try {
                            val result = IsmaApi.requestPasswordReset(email)
                            mode = "reset"
                            message = result.optString("message", "Si le compte existe, un code a été envoyé.")
                        } catch (e: Exception) { localError = e.message ?: "Demande impossible." }
                        finally { saving = false }
                    }
                    "reset" -> scope.launch {
                        saving = true
                        try {
                            val result = IsmaApi.resetPassword(email, code, newPassword)
                            message = result.optString("message", "Mot de passe modifié.")
                            mode = "login"; password = ""; newPassword = ""; code = ""
                        } catch (e: Exception) { localError = e.message ?: "Réinitialisation impossible." }
                        finally { saving = false }
                    }
                }
            },
            enabled = enabled && when (mode) {
                "login" -> email.isNotBlank() && password.isNotBlank()
                "register" -> company.isNotBlank() && name.isNotBlank() && email.isNotBlank() && password.length >= 8
                "verify" -> email.isNotBlank() && code.length == 6
                "forgot" -> email.isNotBlank()
                else -> email.isNotBlank() && code.length == 6 && newPassword.length >= 8
            },
            modifier = Modifier.fillMaxWidth().height(52.dp)
        ) {
            if (saving || loading) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            else Text(when (mode) {
                "register" -> "Envoyer le code de vérification"
                "verify" -> "Vérifier et créer mon compte"
                "forgot" -> "Recevoir un code"
                "reset" -> "Changer le mot de passe"
                else -> "Se connecter"
            })
        }

        Spacer(Modifier.height(8.dp))
        when (mode) {
            "login" -> {
                TextButton(onClick = { mode = "forgot"; localError = null; message = null }, modifier = Modifier.fillMaxWidth()) { Text("Mot de passe oublié ?") }
                OutlinedButton(onClick = { mode = "register"; localError = null; message = null }, modifier = Modifier.fillMaxWidth()) { Text("Créer un compte ISMAGLOBAL") }
                Text("Connectez-vous avec les mêmes identifiants que sur le site ISMAGLOBAL.", style = MaterialTheme.typography.bodySmall)
            }
            "register" -> TextButton(onClick = { mode = "login"; localError = null; message = null }, modifier = Modifier.fillMaxWidth()) { Text("J'ai déjà un compte · Connexion") }
            "verify" -> TextButton(onClick = { mode = "register"; localError = null; message = null }, modifier = Modifier.fillMaxWidth()) { Text("Modifier les informations d'inscription") }
            "forgot", "reset" -> TextButton(onClick = { mode = "login"; localError = null; message = null }, modifier = Modifier.fillMaxWidth()) { Text("Retour à la connexion") }
        }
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
    onPurchases: () -> Unit,
    onReports: () -> Unit,
    onTeam: () -> Unit,
    onProfile: () -> Unit,
    data: DashboardData?,
    loading: Boolean,
    error: String?,
    onRefresh: () -> Unit,
    onLogout: () -> Unit
) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Image(painterResource(R.drawable.ismaglobal_mark), contentDescription = "Logo ISMAGLOBAL", modifier = Modifier.size(44.dp))
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text("ISMAGLOBAL", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text(user.company.ifBlank { user.name }, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            }
            IconButton(onClick = onRefresh, enabled = !loading) { Icon(Icons.Default.Refresh, "Actualiser") }
        }
        Spacer(Modifier.height(22.dp))
        Text("Bonjour, ${user.name}", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text("${user.role} · ${user.email}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(18.dp))
        Text("Vue d'ensemble", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        if (loading && data == null) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(vertical = 8.dp)) }
        data?.let {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                DashboardMetric("Chiffre d'affaires", "${it.revenue.toLong()} GNF", "Aujourd'hui", Modifier.weight(1f))
                DashboardMetric("Ventes", it.salesCount.toString(), "Transactions du jour", Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                DashboardMetric("Produits", it.products.toString(), "Catalogue", Modifier.weight(1f))
                DashboardMetric("Alertes de stock", it.lowStock.toString(), "À réapprovisionner", Modifier.weight(1f))
            }
            ElevatedCard(Modifier.fillMaxWidth().padding(top = 2.dp, bottom = 16.dp)) {
                Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Inventory2, null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text("Unités en stock", style = MaterialTheme.typography.bodySmall)
                        Text(formatQuantity(it.stockUnits), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text("Montant encaissé", style = MaterialTheme.typography.bodySmall)
                        Text("${it.paid.toLong()} GNF", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
        Text("Accès rapides", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            DashboardActionCard("Nouvelle vente", Icons.Default.PointOfSale, onSales, Modifier.weight(1f))
            DashboardActionCard("Produits & stocks", Icons.Default.Inventory2, onProducts, Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            DashboardActionCard("Créer / suivre une facture", Icons.Default.ReceiptLong, onInvoices, Modifier.weight(1f))
            DashboardActionCard("Gestion de caisse", Icons.Default.Payments, onCash, Modifier.weight(1f))
        }
        Text("Gestion de l'entreprise", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 16.dp, bottom = 8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            DashboardActionCard("Historique des ventes", Icons.Default.ReceiptLong, onHistory, Modifier.weight(1f))
            DashboardActionCard("Clients", Icons.Default.People, onContacts, Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            DashboardActionCard("Achats & livraisons", Icons.Default.Inventory2, onPurchases, Modifier.weight(1f))
            DashboardActionCard("Dépenses", Icons.Default.Payments, onExpenses, Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            DashboardActionCard("Rapports", Icons.Default.ReceiptLong, onReports, Modifier.weight(1f))
            DashboardActionCard("Mon profil", Icons.Default.People, onProfile, Modifier.weight(1f))
        }
        if (user.role in listOf("Administrateur", "Gérant", "Comptable")) {
            DashboardActionCard("Équipe & employés", Icons.Default.People, onTeam, Modifier.fillMaxWidth())
        }
        Spacer(Modifier.height(12.dp))
        Text("Les données affichées proviennent de votre espace ISMAGLOBAL sécurisé.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun DashboardMetric(title: String, value: String, detail: String, modifier: Modifier = Modifier) {
    ElevatedCard(modifier.padding(bottom = 10.dp)) {
        Column(Modifier.padding(14.dp)) {
            Text(title, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(value, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
            Text(detail, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun DashboardActionCard(title: String, icon: androidx.compose.ui.graphics.vector.ImageVector, onClick: () -> Unit, modifier: Modifier = Modifier) {
    OutlinedButton(onClick = onClick, modifier = modifier.padding(bottom = 8.dp).heightIn(min = 72.dp)) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            Icon(icon, contentDescription = null)
            Spacer(Modifier.height(4.dp))
            Text(title, style = MaterialTheme.typography.labelMedium, maxLines = 2)
        }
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
    var saleRequestKey by remember { mutableStateOf(java.util.UUID.randomUUID().toString()) }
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
                        Text("${product.salePrice.toLong()} GNF · Stock : ${formatQuantity(product.stock)}", style = MaterialTheme.typography.bodySmall)
                    }
                    IconButton(onClick = {
                        val current = quantities[product.id] ?: 0.0
                        if (current > 0) { quantities = quantities + (product.id to (current - 1).coerceAtLeast(0.0)); saleRequestKey = java.util.UUID.randomUUID().toString() }
                    }) { Text("−") }
                    Text((quantities[product.id] ?: 0.0).toInt().toString(), modifier = Modifier.padding(horizontal = 4.dp))
                    IconButton(onClick = {
                        val current = quantities[product.id] ?: 0.0
                        if (current < product.stock) { quantities = quantities + (product.id to (current + 1)); saleRequestKey = java.util.UUID.randomUUID().toString() }
                    }) { Text("+") }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        Text("Mode de paiement", fontWeight = FontWeight.SemiBold)
        Row(verticalAlignment = Alignment.CenterVertically) {
            listOf("Orange Money", "MTN Mobile Money", "Espèces").forEach { method ->
                FilterChip(selected = paymentMethod == method, onClick = { if (paymentMethod != method) { paymentMethod = method; saleRequestKey = java.util.UUID.randomUUID().toString() } }, label = { Text(method) }, modifier = Modifier.padding(end = 4.dp))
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
                        val result = IsmaApi.quickSale(lines, paymentMethod, saleRequestKey)
                        val sale = result.optJSONObject("sale")
                        success = "Vente enregistrée · ${sale?.optString("id", "") ?: ""} · ${total().toLong()} GNF"
                        quantities = emptyMap()
                        saleRequestKey = java.util.UUID.randomUUID().toString()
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
    var showCashHistory by remember { mutableStateOf(false) }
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
        OutlinedButton(onClick = { showCashHistory = !showCashHistory }, modifier = Modifier.fillMaxWidth()) { Text(if (showCashHistory) "Masquer l’historique des caisses" else "Afficher l’historique des caisses (${history.size})") }
        if (showCashHistory) {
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
}


@Composable
private fun SalesHistoryScreen(onBack: () -> Unit, canCancel: Boolean = false) {
    val scope = rememberCoroutineScope()
    var sales by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var search by remember { mutableStateOf("") }
    var cancelTarget by remember { mutableStateOf<JSONObject?>(null) }
    var cancelReason by remember { mutableStateOf("") }
    var refundConfirmed by remember { mutableStateOf(false) }
    var cancelling by remember { mutableStateOf(false) }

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

    val target = cancelTarget
    if (target != null) {
        val electronicRefundRequired = target.optDouble("paid") > 0 && target.optString("payment_method") != "Espèces"
        AlertDialog(
            onDismissRequest = { if (!cancelling) { cancelTarget = null; cancelReason = ""; refundConfirmed = false } },
            title = { Text("Confirmer l'annulation") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Cette opération réintégrera les quantités au stock général. Une vente déjà annulée ne pourra pas être annulée une deuxième fois.")
                    OutlinedTextField(cancelReason, { cancelReason = it }, label = { Text("Motif obligatoire") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
                    if (electronicRefundRequired) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(refundConfirmed, { refundConfirmed = it })
                            Text("Je confirme que le remboursement électronique a déjà été effectué au client.")
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !cancelling && cancelReason.isNotBlank() && (!electronicRefundRequired || refundConfirmed),
                    onClick = {
                        val saleId = target.optInt("id")
                        val type = if (target.optString("sale_type") == "Vente rapide") "quick-sale" else "invoice"
                        scope.launch {
                            cancelling = true; error = null
                            try {
                                val result = IsmaApi.cancelSale(type, saleId, cancelReason, refundConfirmed)
                                cancelTarget = null; cancelReason = ""; refundConfirmed = false
                                refresh()
                                message = result.optString("message", "Vente annulée et stock restauré.")
                            } catch (e: Exception) { error = e.message ?: "Annulation impossible." }
                            finally { cancelling = false }
                        }
                    }
                ) { Text(if (cancelling) "Annulation..." else "Confirmer l'annulation") }
            },
            dismissButton = {
                TextButton(onClick = { cancelTarget = null; cancelReason = ""; refundConfirmed = false }, enabled = !cancelling) { Text("Retour") }
            }
        )
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("← Retour") }
            Text("Historique des ventes", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text("${sales.size} opération(s) récentes", style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
            TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
        }
        OutlinedTextField(search, { search = it }, modifier = Modifier.fillMaxWidth(), label = { Text("Rechercher une vente") }, singleLine = true)
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        if (!loading && sales.isEmpty() && error == null) {
            Text("Aucune vente enregistrée.", style = MaterialTheme.typography.bodyMedium)
        }
        val filteredSales = sales.filter { sale -> listOf(sale.optString("reference"), sale.optString("sale_type"), sale.optString("customer_name"), sale.optString("items"), sale.optString("payment_method"), sale.optString("created_at")).any { it.contains(search, ignoreCase = true) } }
        if (!loading && sales.isNotEmpty() && filteredSales.isEmpty()) Text("Aucune vente ne correspond à votre recherche.")
        filteredSales.forEach { sale ->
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
                    val cancelled = sale.optString("cancelled_at").isNotBlank() && sale.optString("cancelled_at") != "null"
                    if (cancelled) {
                        Text("ANNULÉE", color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelMedium)
                    } else if (canCancel) {
                        TextButton(onClick = { cancelTarget = sale; cancelReason = ""; refundConfirmed = false }) {
                            Text("Annuler cette vente")
                        }
                    }
                }
            }
        }
    }
}


@Composable
private fun InvoicesScreen(onBack: () -> Unit, companyName: String) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var invoices by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var companyLogo by remember { mutableStateOf<Bitmap?>(null) }
    var products by remember { mutableStateOf<List<ProductItem>>(emptyList()) }
    var draftLines by remember { mutableStateOf<List<InvoiceDraftLine>>(emptyList()) }
    var customerName by remember { mutableStateOf("") }
    var invoiceDueDate by remember { mutableStateOf("") }
    var discount by remember { mutableStateOf("0") }
    var initialPaid by remember { mutableStateOf("0") }
    var selectedProduct by remember { mutableStateOf<ProductItem?>(null) }
    var lineQuantity by remember { mutableStateOf("1") }
    var linePrice by remember { mutableStateOf("") }
    var productMenu by remember { mutableStateOf(false) }
    var createPaymentMethod by remember { mutableStateOf("Espèces") }
    var requestKey by remember { mutableStateOf(UUID.randomUUID().toString()) }
    var selected by remember { mutableStateOf<JSONObject?>(null) }
    var paymentAmount by remember { mutableStateOf("") }
    var paymentMethod by remember { mutableStateOf("Espèces") }
    var paymentNote by remember { mutableStateOf("") }
    var invoicePaymentRequestKey by remember { mutableStateOf(UUID.randomUUID().toString()) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var invoiceSearch by remember { mutableStateOf("") }

    fun money(value: Double): String = "%,.0f".format(value).replace(',', ' ')
    fun refresh() {
        scope.launch {
            loading = true; error = null
            try {
                invoices = IsmaApi.invoices()
                products = IsmaApi.products()
                val id = selected?.optInt("id") ?: 0
                if (id > 0) selected = IsmaApi.invoiceDetails(id)
            } catch (e: Exception) { error = e.message ?: "Impossible de charger les factures." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) {
        refresh()
        try {
            val settings = IsmaApi.companySettings().optJSONObject("company") ?: JSONObject()
            val logoData = settings.optString("logo_url")
            if (logoData.startsWith("data:image/")) {
                val encoded = logoData.substringAfter(",", "")
                val bytes = Base64.decode(encoded, Base64.DEFAULT)
                companyLogo = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            }
        } catch (_: Exception) { }
    }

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
            Text("Créer une facture", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            OutlinedTextField(customerName, { customerName = it }, label = { Text("Nom du client (facultatif)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(invoiceDueDate, { invoiceDueDate = it }, label = { Text("Date d'échéance (AAAA-MM-JJ, facultative)") }, modifier = Modifier.fillMaxWidth(), singleLine = true, placeholder = { Text("2027-01-31") })
            Box {
                OutlinedButton(onClick = { productMenu = true }, modifier = Modifier.fillMaxWidth()) {
                    Text(selectedProduct?.name ?: "Choisir un produit")
                }
                DropdownMenu(expanded = productMenu, onDismissRequest = { productMenu = false }) {
                    products.forEach { product ->
                        DropdownMenuItem(text = { Text("${product.name} · Stock ${formatQuantity(product.stock)}") }, onClick = {
                            selectedProduct = product; linePrice = product.salePrice.toString(); productMenu = false
                        })
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(lineQuantity, { lineQuantity = it }, label = { Text("Quantité") }, modifier = Modifier.weight(1f), singleLine = true)
                OutlinedTextField(linePrice, { linePrice = it }, label = { Text("Prix unitaire") }, modifier = Modifier.weight(1f), singleLine = true)
            }
            OutlinedButton(onClick = {
                val product = selectedProduct
                val qty = lineQuantity.toDoubleOrNull()
                val price = linePrice.toDoubleOrNull()
                if (product == null || qty == null || !qty.isFinite() || qty <= 0 || price == null || !price.isFinite() || price < 0) {
                    error = "Choisissez un produit et vérifiez la quantité et le prix."
                } else {
                    draftLines = draftLines + InvoiceDraftLine(product.id, product.name, qty, price)
                    selectedProduct = null; lineQuantity = "1"; linePrice = ""; error = null
                }
            }, enabled = selectedProduct != null, modifier = Modifier.fillMaxWidth()) { Text("Ajouter à la facture") }
            draftLines.forEachIndexed { index, line ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("${line.productName} × ${formatQuantity(line.quantity)} · ${money(line.quantity * line.unitPrice)} GNF", modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
                    TextButton(onClick = { draftLines = draftLines.filterIndexed { i, _ -> i != index } }) { Text("Retirer") }
                }
            }
            val subtotal = draftLines.sumOf { it.quantity * it.unitPrice }
            Text("Sous-total : ${money(subtotal)} GNF", fontWeight = FontWeight.SemiBold)
            OutlinedTextField(discount, { discount = it }, label = { Text("Remise (GNF)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(initialPaid, { initialPaid = it }, label = { Text("Versement initial (GNF)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            var createMethodMenu by remember { mutableStateOf(false) }
            Box {
                OutlinedButton(onClick = { createMethodMenu = true }, modifier = Modifier.fillMaxWidth()) { Text("Mode de paiement : $createPaymentMethod") }
                DropdownMenu(expanded = createMethodMenu, onDismissRequest = { createMethodMenu = false }) {
                    listOf("Espèces","Orange Money","MTN Mobile Money","Visa","Mastercard","Virement","Autre").forEach { method ->
                        DropdownMenuItem(text = { Text(method) }, onClick = { createPaymentMethod = method; createMethodMenu = false })
                    }
                }
            }
            Button(onClick = {
                scope.launch {
                    saving = true; error = null; message = null
                    try {
                        if (draftLines.isEmpty()) throw IOException("Ajoutez au moins un produit à la facture.")
                        val reduction = discount.toDoubleOrNull() ?: throw IOException("Remise invalide.")
                        val paid = initialPaid.toDoubleOrNull() ?: throw IOException("Versement initial invalide.")
                        if (reduction < 0 || reduction > subtotal || paid < 0 || paid > subtotal - reduction) throw IOException("Vérifiez la remise et le versement initial.")
                        if (invoiceDueDate.isNotBlank()) {
                            try { java.time.LocalDate.parse(invoiceDueDate) }
                            catch (_: Exception) { throw IOException("Saisissez une date d'échéance valide au format AAAA-MM-JJ.") }
                        }
                        val result = IsmaApi.createInvoice(customerName, invoiceDueDate, reduction, paid, createPaymentMethod, requestKey, draftLines)
                        message = "Facture ${result.optString("invoiceNo")} créée."
                        draftLines = emptyList(); customerName = ""; invoiceDueDate = ""; discount = "0"; initialPaid = "0"; requestKey = UUID.randomUUID().toString()
                        invoices = IsmaApi.invoices()
                    } catch (e: Exception) { error = e.message ?: "Création de facture impossible." }
                    finally { saving = false }
                }
            }, enabled = !saving && !loading && draftLines.isNotEmpty(), modifier = Modifier.fillMaxWidth()) {
                if (saving) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else Text("Créer la facture")
            }
            Spacer(Modifier.height(16.dp))
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text("${invoices.size} facture(s)", modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
                TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
            }
            OutlinedTextField(invoiceSearch, { invoiceSearch = it }, modifier = Modifier.fillMaxWidth(), label = { Text("Rechercher une facture") }, singleLine = true)
            val filteredInvoices = invoices.filter { item -> listOf(item.optString("invoice_no"), item.optString("customer_name"), item.optString("status"), item.optString("created_at")).any { it.contains(invoiceSearch, ignoreCase = true) } }
            if (!loading && filteredInvoices.isEmpty() && error == null) Text("Aucune facture ne correspond à votre recherche.")
            filteredInvoices.forEach { item ->
                ElevatedCard(
                    onClick = {
                        val id = item.optInt("id")
                        if (id > 0) scope.launch {
                            loading = true; error = null
                            try { selected = IsmaApi.invoiceDetails(id) }
                            catch (e: Exception) { error = e.message ?: "Impossible d'ouvrir la facture." }
                            finally { loading = false }
                        }
                    },
                    modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp)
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
            OutlinedButton(onClick = { shareInvoicePdf(context, invoice, companyName, companyLogo) }, modifier = Modifier.fillMaxWidth()) { Text("Partager la facture en PDF") }
            OutlinedButton(onClick = {
                val manager = context.getSystemService(Context.PRINT_SERVICE) as PrintManager
                val adapter = InvoicePrintAdapter(context, invoice, companyName, companyLogo)
                val attributes = PrintAttributes.Builder()
                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                    .setResolution(PrintAttributes.Resolution("ismaglobal", "ISMAGLOBAL", 300, 300))
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                    .build()
                manager.print("Facture ${invoice.optString("invoice_no")}", adapter, attributes)
            }, modifier = Modifier.fillMaxWidth()) { Text("Imprimer / enregistrer en PDF (A4)") }
            Text("Client : ${invoice.optString("customer_name")}")
            Text("Date d'échéance : ${invoice.optString("due_date").ifBlank { "Non définie" }.take(10)}")
            Text("Total : ${money(total)} GNF")
            Text("Déjà payé : ${money(paid)} GNF")
            Text("Reste à payer : ${money(remaining)} GNF", color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(12.dp))
            Text("Articles", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            val items = invoice.optJSONArray("items")
            if (items != null) {
                for (i in 0 until items.length()) {
                    val line = items.optJSONObject(i) ?: continue
                    Text("${line.optString("product_name")} × ${formatQuantity(line.optDouble("quantity"))} — ${money(line.optDouble("line_total"))} GNF", style = MaterialTheme.typography.bodySmall)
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
                                IsmaApi.payInvoice(id, amount, paymentMethod, paymentNote, invoicePaymentRequestKey)
                                invoicePaymentRequestKey = UUID.randomUUID().toString()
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
private fun ContactsScreen(onBack: () -> Unit, initialKind: String = "customers", companyName: String = "ISMAGLOBAL") {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var kind by remember(initialKind) { mutableStateOf(initialKind) }
    var customers by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var suppliers by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var balances by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var selectedCustomer by remember { mutableStateOf<JSONObject?>(null) }
    var selectedSupplier by remember { mutableStateOf<JSONObject?>(null) }
    var supplierPurchaseHistory by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var supplierPaymentHistory by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var customerHistory by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var customerPaymentInvoiceId by remember { mutableStateOf<Int?>(null) }
    var customerPaymentAmount by remember { mutableStateOf("") }
    var customerPaymentNote by remember { mutableStateOf("") }
    var customerPaymentMethod by remember { mutableStateOf("Espèces") }
    var customerPaymentRequestKey by remember { mutableStateOf(UUID.randomUUID().toString()) }
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var paymentId by remember { mutableStateOf<Int?>(null) }
    var paymentAmount by remember { mutableStateOf("") }
    var paymentNote by remember { mutableStateOf("") }
    var supplierPaymentMethod by remember { mutableStateOf("Espèces") }
    var supplierPaymentRequestKey by remember { mutableStateOf(UUID.randomUUID().toString()) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var customersLoadError by remember { mutableStateOf<String?>(null) }
    var suppliersLoadError by remember { mutableStateOf<String?>(null) }
    var contactSearch by remember { mutableStateOf("") }
    var archiveContact by remember { mutableStateOf<Pair<JSONObject, String>?>(null) }

    fun money(value: Double): String = "%,.0f".format(value).replace(',', ' ')
    fun refresh() {
        scope.launch {
            loading = true
            customersLoadError = null; suppliersLoadError = null; error = null
            try { customers = IsmaApi.contacts("customers") }
            catch (e: Exception) { customersLoadError = e.message ?: "Accès aux clients indisponible." }
            try {
                suppliers = IsmaApi.contacts("suppliers")
                balances = IsmaApi.supplierBalances()
            } catch (e: Exception) { suppliersLoadError = e.message ?: "Accès aux fournisseurs indisponible." }
            error = if (kind == "customers") customersLoadError else suppliersLoadError
            if (customersLoadError != null && suppliersLoadError != null) error = "Votre rôle ne permet pas de consulter ces répertoires."
            loading = false
        }
    }
    LaunchedEffect(Unit) { refresh() }

    if (archiveContact != null) {
        AlertDialog(
            onDismissRequest = { if (!saving) archiveContact = null },
            title = { Text("Placer ce contact dans la corbeille ?") },
            text = { Text("Le contact pourra être restauré depuis la corbeille. Les historiques comptables restent protégés par le serveur.") },
            confirmButton = {
                TextButton(enabled = !saving, onClick = {
                    val target = archiveContact ?: return@TextButton
                    scope.launch {
                        saving = true; error = null
                        try {
                            IsmaApi.archiveItem(target.second, target.first.optInt("id"))
                            archiveContact = null; message = "Contact placé dans la corbeille."; refresh()
                        } catch (e: Exception) { error = e.message ?: "Archivage impossible." }
                        finally { saving = false }
                    }
                }) { Text("Confirmer") }
            },
            dismissButton = { TextButton(onClick = { archiveContact = null }, enabled = !saving) { Text("Annuler") } }
        )
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = {
                when {
                    selectedCustomer != null -> { selectedCustomer = null; customerPaymentInvoiceId = null }
                    selectedSupplier != null -> selectedSupplier = null
                    else -> onBack()
                }
            }) {
                Text(if (selectedCustomer != null) "← Clients" else if (selectedSupplier != null) "← Fournisseurs" else "← Retour")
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
            val customerTotal = customerHistory.sumOf { it.optDouble("total") }
            val customerPaid = customerHistory.sumOf { it.optDouble("paid") }
            val customerBalance = (customerTotal - customerPaid).coerceAtLeast(0.0)
            Spacer(Modifier.height(8.dp))
            ElevatedCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp)) {
                    Text("Total des factures : ${money(customerTotal)} GNF")
                    Text("Total encaissé : ${money(customerPaid)} GNF")
                    Text("Reste à payer : ${money(customerBalance)} GNF", fontWeight = FontWeight.Bold, color = if (customerBalance > 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary)
                }
            }
            Spacer(Modifier.height(12.dp))
            Text("Historique des factures", fontWeight = FontWeight.SemiBold)
            customerHistory.forEach { inv ->
                val invoiceId = inv.optInt("id")
                val remaining = (inv.optDouble("total") - inv.optDouble("paid")).coerceAtLeast(0.0)
                ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    Column(Modifier.padding(10.dp)) {
                        Text(inv.optString("invoice_no"), fontWeight = FontWeight.SemiBold)
                        Text("Date : ${inv.optString("created_at").take(10)}")
                        Text("Montant : ${money(inv.optDouble("total"))} GNF · Payé : ${money(inv.optDouble("paid"))} GNF")
                        Text("Reste : ${money(remaining)} GNF", color = if (remaining > 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary)
                        if (remaining > 0 && invoiceId > 0) {
                            TextButton(onClick = {
                                customerPaymentInvoiceId = invoiceId
                                customerPaymentAmount = remaining.toLong().toString()
                                customerPaymentNote = ""
                            }, enabled = !saving) { Text("Encaisser un règlement") }
                        }
                    }
                }
            }
            if (customerHistory.isEmpty() && !loading) Text("Aucune facture trouvée.", style = MaterialTheme.typography.bodySmall)
            val targetInvoice = customerHistory.firstOrNull { it.optInt("id") == customerPaymentInvoiceId }
            if (targetInvoice != null) {
                Spacer(Modifier.height(12.dp))
                Text("Règlement de la facture ${targetInvoice.optString("invoice_no")}", fontWeight = FontWeight.SemiBold)
                OutlinedTextField(customerPaymentAmount, { customerPaymentAmount = it }, label = { Text("Montant à encaisser (GNF)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                var customerMethodMenu by remember { mutableStateOf(false) }
                Box {
                    OutlinedButton(onClick = { customerMethodMenu = true }, modifier = Modifier.fillMaxWidth()) { Text("Mode de paiement : $customerPaymentMethod") }
                    DropdownMenu(expanded = customerMethodMenu, onDismissRequest = { customerMethodMenu = false }) {
                        listOf("Espèces","Orange Money","MTN Mobile Money","Visa","Mastercard","Virement","Autre").forEach { method ->
                            DropdownMenuItem(text = { Text(method) }, onClick = { customerPaymentMethod = method; customerMethodMenu = false })
                        }
                    }
                }
                OutlinedTextField(customerPaymentNote, { customerPaymentNote = it }, label = { Text("Note (facultatif)") }, modifier = Modifier.fillMaxWidth())
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { customerPaymentInvoiceId = null; customerPaymentAmount = ""; customerPaymentNote = "" }, enabled = !saving) { Text("Annuler") }
                    Spacer(Modifier.weight(1f))
                    Button(
                        onClick = {
                            scope.launch {
                                saving = true; error = null; message = null
                                try {
                                    val amount = customerPaymentAmount.toDoubleOrNull()
                                    val due = (targetInvoice.optDouble("total") - targetInvoice.optDouble("paid")).coerceAtLeast(0.0)
                                    if (amount == null || !amount.isFinite() || amount <= 0 || amount % 1.0 != 0.0) throw IOException("Saisissez un montant entier positif.")
                                    if (amount > due) throw IOException("Le règlement dépasse le reste à payer.")
                                    IsmaApi.payInvoice(customerPaymentInvoiceId!!, amount, customerPaymentMethod, customerPaymentNote, customerPaymentRequestKey)
                                    customerPaymentRequestKey = UUID.randomUUID().toString()
                                    customerPaymentInvoiceId = null; customerPaymentAmount = ""; customerPaymentNote = ""
                                    customerHistory = IsmaApi.customerHistory(customer.optInt("id"))
                                    message = "Règlement client enregistré."
                                } catch (e: Exception) { error = e.message ?: "Règlement impossible." }
                                finally { saving = false }
                            }
                        },
                        enabled = !saving && customerPaymentAmount.toDoubleOrNull()?.let { it.isFinite() && it > 0 && it % 1.0 == 0.0 } == true
                    ) { Text(if (saving) "Validation..." else "Valider le règlement") }
                }
            }
        } else if (selectedSupplier != null) {
            val supplier = selectedSupplier!!
            val supplierId = supplier.optInt("id")
            val purchasesForSupplier = supplierPurchaseHistory.filter { it.optInt("supplier_id") == supplierId }
            val paymentsForSupplier = supplierPaymentHistory.filter { it.optInt("supplier_id") == supplierId }
            val purchasesTotal = purchasesForSupplier.sumOf { it.optDouble("total") }
            val paymentsTotal = paymentsForSupplier.sumOf { it.optDouble("amount") }
            val supplierBalance = (purchasesTotal - paymentsTotal).coerceAtLeast(0.0)
            Text(supplier.optString("name"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Text("Téléphone : ${supplier.optString("phone")}")
            Text("E-mail : ${supplier.optString("email")}")
            Text("Adresse : ${supplier.optString("address")}")
            Spacer(Modifier.height(8.dp))
            ElevatedCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp)) {
                    Text("Total des achats : ${money(purchasesTotal)} GNF")
                    Text("Total déjà payé : ${money(paymentsTotal)} GNF")
                    Text("Dette envers le fournisseur : ${money(supplierBalance)} GNF", fontWeight = FontWeight.Bold, color = if (supplierBalance > 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary)
                    Text("Avance : ${money((paymentsTotal - purchasesTotal).coerceAtLeast(0.0))} GNF")
                }
            }
            Text("Historique des achats", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 12.dp))
            purchasesForSupplier.forEach { purchase ->
                ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                    Column(Modifier.padding(10.dp)) {
                        Text(purchase.optString("reference").ifBlank { "Achat #${purchase.optInt("id")}" }, fontWeight = FontWeight.SemiBold)
                        Text("Date : ${purchase.optString("created_at").take(10)}")
                        Text("Total : ${money(purchase.optDouble("total"))} GNF · Payé : ${money(purchase.optDouble("paid"))} GNF")
                    }
                }
            }
            if (purchasesForSupplier.isEmpty()) Text("Aucun achat enregistré pour ce fournisseur.")
            Text("Historique des règlements", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 12.dp))
            paymentsForSupplier.forEach { payment ->
                ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                    Column(Modifier.padding(10.dp)) {
                        Text("${money(payment.optDouble("amount"))} GNF", fontWeight = FontWeight.SemiBold)
                        Text("Date : ${payment.optString("created_at").take(10)} · ${payment.optString("payment_method", payment.optString("method"))}")
                        Text(payment.optString("note"))
                    }
                }
            }
            if (paymentsForSupplier.isEmpty()) Text("Aucun règlement enregistré pour ce fournisseur.")
            val statementRows = (purchasesForSupplier.map { purchase ->
                JSONObject().put("date", purchase.optString("created_at"))
                    .put("label", "Achat " + purchase.optString("reference").ifBlank { "#" + purchase.optInt("id") })
                    .put("debit", purchase.optDouble("total")).put("credit", 0.0)
            } + paymentsForSupplier.map { payment ->
                JSONObject().put("date", payment.optString("created_at"))
                    .put("label", "Règlement " + payment.optString("payment_method"))
                    .put("debit", 0.0).put("credit", payment.optDouble("amount"))
            }).sortedBy { it.optString("date") }
            OutlinedButton(onClick = {
                val manager = context.getSystemService(Context.PRINT_SERVICE) as PrintManager
                manager.print(
                    "Relevé fournisseur - ${supplier.optString("name")}",
                    SupplierStatementPrintAdapter(context, companyName, supplier.optString("name"), statementRows),
                    PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build()
                )
            }, modifier = Modifier.fillMaxWidth()) { Text("Imprimer le relevé fournisseur (A4)") }
            Button(onClick = { paymentId = supplierId }, modifier = Modifier.fillMaxWidth()) { Text("Enregistrer un règlement fournisseur") }
        } else {
            Row(verticalAlignment = Alignment.CenterVertically) {
                FilterChip(selected = kind == "customers", onClick = { kind = "customers"; message = null; error = customersLoadError }, label = { Text("Clients (${customers.size})") })
                Spacer(Modifier.width(8.dp))
                FilterChip(selected = kind == "suppliers", onClick = { kind = "suppliers"; message = null; error = suppliersLoadError }, label = { Text("Fournisseurs (${suppliers.size})") })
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
            OutlinedTextField(contactSearch, { contactSearch = it }, modifier = Modifier.fillMaxWidth(), label = { Text(if (kind == "customers") "Rechercher un client" else "Rechercher un fournisseur") }, singleLine = true)
            val filteredContacts = list.filter { item -> listOf(item.optString("name"), item.optString("phone"), item.optString("email"), item.optString("address")).any { it.contains(contactSearch, ignoreCase = true) } }
            filteredContacts.forEach { item ->
                val id = item.optInt("id")
                val balance = balances.firstOrNull { it.optInt("id") == id }
                ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    Column(Modifier.padding(12.dp)) {
                        Text(item.optString("name"), fontWeight = FontWeight.SemiBold)
                        Text(item.optString("phone"), style = MaterialTheme.typography.bodySmall)
                        if (kind == "suppliers") {
                            Text("Solde fournisseur : ${money(balance?.optDouble("balance") ?: 0.0)} GNF", style = MaterialTheme.typography.bodySmall)
                            TextButton(onClick = {
                                scope.launch {
                                    loading = true; error = null
                                    try {
                                        val loadedPurchases = IsmaApi.purchases()
                                        val loadedPayments = IsmaApi.supplierPayments()
                                        supplierPurchaseHistory = loadedPurchases
                                        supplierPaymentHistory = loadedPayments
                                        selectedSupplier = item
                                    } catch (e: Exception) { error = e.message ?: "Fiche fournisseur indisponible." }
                                    finally { loading = false }
                                }
                            }) { Text("Fiche fournisseur") }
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
                        TextButton(onClick = { archiveContact = item to if (kind == "customers") "Client" else "Fournisseur" }, enabled = !saving) {
                            Text("Placer dans la corbeille")
                        }
                    }
                }
            }
            if (list.isEmpty() && !loading) Text("Aucun contact enregistré.")
            else if (filteredContacts.isEmpty() && !loading) Text("Aucun contact ne correspond à votre recherche.")
            if (paymentId != null) {
                val supplier = suppliers.firstOrNull { it.optInt("id") == paymentId }
                Spacer(Modifier.height(12.dp))
                Text("Règlement : ${supplier?.optString("name")}", fontWeight = FontWeight.SemiBold)
                OutlinedTextField(paymentAmount, { paymentAmount = it }, label = { Text("Montant (GNF)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                var supplierMethodMenu by remember { mutableStateOf(false) }
                Box {
                    OutlinedButton(onClick = { supplierMethodMenu = true }, modifier = Modifier.fillMaxWidth()) { Text("Mode de paiement : $supplierPaymentMethod") }
                    DropdownMenu(expanded = supplierMethodMenu, onDismissRequest = { supplierMethodMenu = false }) {
                        listOf("Espèces","Orange Money","MTN Mobile Money","Visa","Mastercard","Virement","Autre").forEach { method ->
                            DropdownMenuItem(text = { Text(method) }, onClick = { supplierPaymentMethod = method; supplierMethodMenu = false })
                        }
                    }
                }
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
                                    val paidSupplierId = paymentId!!
                                    IsmaApi.supplierPayment(paidSupplierId, amount, paymentNote, supplierPaymentMethod, supplierPaymentRequestKey)
                                    supplierPaymentRequestKey = UUID.randomUUID().toString()
                                    paymentId = null; paymentAmount = ""; paymentNote = ""
                                    if (selectedSupplier?.optInt("id") == paidSupplierId) {
                                        supplierPurchaseHistory = IsmaApi.purchases()
                                        supplierPaymentHistory = IsmaApi.supplierPayments()
                                    }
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
private fun PurchasesScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var products by remember { mutableStateOf<List<ProductItem>>(emptyList()) }
    var suppliers by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var purchases by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    val draftLines = remember { mutableStateListOf<PurchaseDraftLine>() }
    var selectedProductId by remember { mutableStateOf<Int?>(null) }
    var selectedSupplierId by remember { mutableStateOf<Int?>(null) }
    var quantity by remember { mutableStateOf("1") }
    var unitCost by remember { mutableStateOf("") }
    var reference by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    var paid by remember { mutableStateOf("0") }
    var purchasePaymentMethod by remember { mutableStateOf("Espèces") }
    var purchaseRequestKey by remember { mutableStateOf(UUID.randomUUID().toString()) }
    var receiptRequestKey by remember { mutableStateOf(UUID.randomUUID().toString()) }
    var receiptReference by remember { mutableStateOf("") }
    var receiptQuantities by remember { mutableStateOf<Map<Int, String>>(emptyMap()) }
    var receiptExpiries by remember { mutableStateOf<Map<Int, String>>(emptyMap()) }
    var selectedPurchase by remember { mutableStateOf<JSONObject?>(null) }
    var archivePurchase by remember { mutableStateOf<JSONObject?>(null) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var purchaseSearch by remember { mutableStateOf("") }
    var showPurchaseHistory by remember { mutableStateOf(false) }
    var productMenu by remember { mutableStateOf(false) }
    var supplierMenu by remember { mutableStateOf(false) }

    fun money(value: Double): String = "%,.0f".format(value).replace(',', ' ')
    fun refresh() {
        scope.launch {
            loading = true; error = null
            try {
                products = IsmaApi.products()
                purchases = IsmaApi.purchases()
                try { suppliers = IsmaApi.contacts("suppliers") } catch (_: Exception) { suppliers = emptyList() }
                if (selectedProductId == null) selectedProductId = products.firstOrNull()?.id
            } catch (e: Exception) { error = e.message ?: "Impossible de charger les achats." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }

    if (archivePurchase != null) {
        AlertDialog(
            onDismissRequest = { if (!saving) archivePurchase = null },
            title = { Text("Placer cet achat dans la corbeille ?") },
            text = { Text("L'achat sera archivé. Les enregistrements liés et historiques comptables restent soumis aux protections du serveur.") },
            confirmButton = {
                TextButton(enabled = !saving, onClick = {
                    val target = archivePurchase ?: return@TextButton
                    scope.launch {
                        saving = true; error = null
                        try {
                            IsmaApi.archiveItem("Achat", target.optInt("id"))
                            archivePurchase = null; selectedPurchase = null; message = "Achat placé dans la corbeille."; refresh()
                        } catch (e: Exception) { error = e.message ?: "Archivage impossible." }
                        finally { saving = false }
                    }
                }) { Text("Confirmer") }
            },
            dismissButton = { TextButton(onClick = { archivePurchase = null }, enabled = !saving) { Text("Annuler") } }
        )
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = { if (selectedPurchase != null) selectedPurchase = null else onBack() }) {
                Text(if (selectedPurchase != null) "← Achats" else "← Retour")
            }
            Text("Achats et approvisionnements", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }

        val detail = selectedPurchase
        if (detail != null) {
            Text("Référence : ${detail.optString("reference").ifBlank { "Achat #${detail.optInt("id")}" }}", fontWeight = FontWeight.Bold)
            Text("Fournisseur : ${detail.optString("supplier_name").ifBlank { "Non renseigné" }}")
            Text("Total : ${money(detail.optDouble("total"))} GNF")
            Text("Payé : ${money(detail.optDouble("paid"))} GNF")
            Text("Reste : ${money((detail.optDouble("total")-detail.optDouble("paid")).coerceAtLeast(0.0))} GNF")
            Text("Articles", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            val lines = detail.optJSONArray("items")
            if (lines != null) for (i in 0 until lines.length()) {
                val line = lines.optJSONObject(i) ?: continue
                val itemId = line.optInt("id")
                val remainingQuantity = line.optInt("remaining_quantity", (line.optDouble("quantity") - line.optDouble("quantity_received")).toInt()).coerceAtLeast(0)
                Text("${line.optString("product_name")} · commandé ${formatQuantity(line.optDouble("quantity"))} · reçu ${formatQuantity(line.optDouble("quantity_received"))} · restant ${formatQuantity(remainingQuantity.toDouble())}")
                Text("Coût unitaire : ${money(line.optDouble("unit_cost"))} GNF · total : ${money(line.optDouble("line_total"))} GNF", style = MaterialTheme.typography.bodySmall)
                if (remainingQuantity > 0) {
                    OutlinedTextField(
                        value = receiptQuantities[itemId] ?: remainingQuantity.toString(),
                        onValueChange = { receiptQuantities = receiptQuantities + (itemId to it) },
                        label = { Text("Quantité à réceptionner (maximum $remainingQuantity)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = receiptExpiries[itemId] ?: "",
                        onValueChange = { receiptExpiries = receiptExpiries + (itemId to it) },
                        label = { Text("Date d'expiration (AAAA-MM-JJ, facultatif)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
            val receivableItems = if (lines == null) emptyList() else (0 until lines.length()).mapNotNull { index ->
                val line = lines.optJSONObject(index) ?: return@mapNotNull null
                val itemId = line.optInt("id")
                val remainingQuantity = line.optInt("remaining_quantity", (line.optDouble("quantity") - line.optDouble("quantity_received")).toInt()).coerceAtLeast(0)
                val entered = (receiptQuantities[itemId] ?: remainingQuantity.toString()).toIntOrNull()
                val expiry = receiptExpiries[itemId].orEmpty().trim()
                if (entered == null || entered <= 0) return@mapNotNull null
                if (entered > remainingQuantity) return@mapNotNull null
                if (expiry.isNotBlank() && !expiry.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) return@mapNotNull null
                JSONObject().put("purchaseItemId", itemId).put("quantity", entered).put("expiryDate", expiry.ifBlank { JSONObject.NULL })
            }
            if (receivableItems.isNotEmpty()) {
                Text("Réception des marchandises", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text("Seules les quantités réellement livrées seront ajoutées au stock. Chaque réception crée les lots correspondants.", style = MaterialTheme.typography.bodySmall)
                OutlinedTextField(receiptReference, { receiptReference = it }, label = { Text("Référence de livraison (facultatif)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(onClick = {
                    scope.launch {
                        saving = true; error = null; message = null
                        try {
                            val hasInvalidQuantity = lines != null && (0 until lines.length()).any { index ->
                                val line = lines.optJSONObject(index) ?: return@any false
                                val itemId = line.optInt("id")
                                val remainingQuantity = line.optInt("remaining_quantity", (line.optDouble("quantity") - line.optDouble("quantity_received")).toInt()).coerceAtLeast(0)
                                val raw = receiptQuantities[itemId] ?: remainingQuantity.toString()
                                val parsed = raw.toIntOrNull()
                                parsed == null || parsed < 0 || parsed > remainingQuantity
                            }
                            val hasInvalidExpiry = receiptExpiries.values.any { it.isNotBlank() && !it.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) }
                            if (hasInvalidQuantity || hasInvalidExpiry) throw IOException("Vérifiez les quantités et les dates d'expiration au format AAAA-MM-JJ.")
                            if (receivableItems.isEmpty()) throw IOException("Saisissez au moins une quantité à réceptionner.")
                            IsmaApi.receivePurchase(detail.optInt("id"), receiptReference, receiptRequestKey, receivableItems)
                            receiptRequestKey = UUID.randomUUID().toString()
                            receiptReference = ""; receiptQuantities = emptyMap(); receiptExpiries = emptyMap()
                            selectedPurchase = IsmaApi.purchaseDetails(detail.optInt("id"))
                            message = "Réception enregistrée. Le stock a été mis à jour avec les quantités livrées."
                            purchases = IsmaApi.purchases()
                        } catch (e: Exception) { error = e.message ?: "Réception impossible." }
                        finally { saving = false }
                    }
                }, enabled = !saving && !loading, modifier = Modifier.fillMaxWidth()) {
                    Text(if (saving) "Réception en cours..." else "Valider la réception")
                }
            } else if (lines != null && (0 until lines.length()).all { (lines.optJSONObject(it)?.optInt("remaining_quantity") ?: 0) <= 0 }) {
                Text("Toutes les quantités de cet achat ont été réceptionnées.", color = MaterialTheme.colorScheme.primary)
            }
            Text("Note : ${detail.optString("note").ifBlank { "Aucune" }}")
            OutlinedButton(onClick = {
                try {
                    val sourceItems = detail.optJSONArray("items") ?: org.json.JSONArray()
                    val printableItems = org.json.JSONArray()
                    for (index in 0 until sourceItems.length()) {
                        val line = sourceItems.optJSONObject(index) ?: continue
                        printableItems.put(JSONObject()
                            .put("product_name", line.optString("product_name"))
                            .put("quantity", line.optDouble("quantity"))
                            .put("unit_price", line.optDouble("unit_cost"))
                            .put("line_total", line.optDouble("line_total")))
                    }
                    val printable = JSONObject()
                        .put("invoice_no", detail.optString("reference").ifBlank { "ACHAT-${detail.optInt("id")}" })
                        .put("customer_name", detail.optString("supplier_name").ifBlank { "Fournisseur non renseigné" })
                        .put("created_at", detail.optString("created_at"))
                        .put("items", printableItems)
                        .put("subtotal", detail.optDouble("total"))
                        .put("discount", 0)
                        .put("total", detail.optDouble("total"))
                        .put("paid", detail.optDouble("paid"))
                    val manager = context.getSystemService(Context.PRINT_SERVICE) as PrintManager
                    val adapter = InvoicePrintAdapter(context, printable, "ISMAGLOBAL", null, "BON D'ACHAT", "Fournisseur")
                    val attributes = PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .setResolution(PrintAttributes.Resolution("ismaglobal-purchase", "ISMAGLOBAL", 300, 300))
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .build()
                    manager.print("Bon d'achat ${detail.optString("reference")}", adapter, attributes)
                } catch (e: Exception) { error = e.message ?: "Préparation du bon d'achat impossible." }
            }, modifier = Modifier.fillMaxWidth()) { Text("Imprimer / enregistrer le bon d'achat (A4)") }
            OutlinedButton(onClick = { archivePurchase = detail }, enabled = !saving, modifier = Modifier.fillMaxWidth()) {
                Text("Placer cet achat dans la corbeille")
            }
        } else {
            Text("Nouvel approvisionnement", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            OutlinedTextField(reference, { reference = it }, label = { Text("Référence / numéro du reçu") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Box {
                OutlinedButton(onClick = { supplierMenu = true }, modifier = Modifier.fillMaxWidth()) {
                    Text("Fournisseur : ${suppliers.firstOrNull { it.optInt("id") == selectedSupplierId }?.optString("name") ?: "Aucun (facultatif)"}")
                }
                DropdownMenu(expanded = supplierMenu, onDismissRequest = { supplierMenu = false }) {
                    DropdownMenuItem(text = { Text("Aucun fournisseur") }, onClick = { selectedSupplierId = null; supplierMenu = false })
                    suppliers.forEach { supplier ->
                        DropdownMenuItem(text = { Text(supplier.optString("name")) }, onClick = { selectedSupplierId = supplier.optInt("id"); supplierMenu = false })
                    }
                }
            }
            Box {
                OutlinedButton(onClick = { productMenu = true }, modifier = Modifier.fillMaxWidth()) {
                    Text("Produit : ${products.firstOrNull { it.id == selectedProductId }?.name ?: "Choisir"}")
                }
                DropdownMenu(expanded = productMenu, onDismissRequest = { productMenu = false }) {
                    products.forEach { product ->
                        DropdownMenuItem(text = { Text("${product.name} · stock ${formatQuantity(product.stock)}") }, onClick = {
                            selectedProductId = product.id
                            unitCost = product.purchasePrice.toString()
                            productMenu = false
                        })
                    }
                }
            }
            OutlinedTextField(quantity, { quantity = it }, label = { Text("Quantité") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(unitCost, { unitCost = it }, label = { Text("Coût unitaire (GNF)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Button(onClick = {
                val product = products.firstOrNull { it.id == selectedProductId }
                val q = quantity.toDoubleOrNull(); val cost = unitCost.toDoubleOrNull()
                if (product == null || q == null || !q.isFinite() || q <= 0 || cost == null || !cost.isFinite() || cost < 0) {
                    error = "Choisissez un produit et saisissez une quantité et un coût valides."
                } else {
                    draftLines.add(PurchaseDraftLine(product.id, product.name, q, cost))
                    quantity = "1"; unitCost = product.purchasePrice.toString(); error = null
                }
            }, enabled = !loading && products.isNotEmpty(), modifier = Modifier.fillMaxWidth()) { Text("Ajouter cet article à l'achat") }

            draftLines.forEachIndexed { index, line ->
                ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(line.productName, fontWeight = FontWeight.SemiBold)
                            Text("${formatQuantity(line.quantity)} × ${money(line.unitCost)} GNF = ${money(line.quantity*line.unitCost)} GNF", style = MaterialTheme.typography.bodySmall)
                        }
                        TextButton(onClick = { draftLines.removeAt(index) }) { Text("Retirer") }
                    }
                }
            }
            val total = draftLines.sumOf { it.quantity * it.unitCost }
            Text("Total achat : ${money(total)} GNF", fontWeight = FontWeight.Bold)
            OutlinedTextField(paid, { paid = it }, label = { Text("Montant déjà payé (GNF)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            var purchaseMethodMenu by remember { mutableStateOf(false) }
            Box {
                OutlinedButton(onClick = { purchaseMethodMenu = true }, modifier = Modifier.fillMaxWidth()) { Text("Mode de paiement : $purchasePaymentMethod") }
                DropdownMenu(expanded = purchaseMethodMenu, onDismissRequest = { purchaseMethodMenu = false }) {
                    listOf("Espèces","Orange Money","MTN Mobile Money","Visa","Mastercard","Virement","Autre").forEach { method ->
                        DropdownMenuItem(text = { Text(method) }, onClick = { purchasePaymentMethod = method; purchaseMethodMenu = false })
                    }
                }
            }
            OutlinedTextField(note, { note = it }, label = { Text("Note (facultatif)") }, modifier = Modifier.fillMaxWidth())
            Button(onClick = {
                scope.launch {
                    saving = true; error = null; message = null
                    try {
                        val paidValue = paid.toDoubleOrNull()
                        if (draftLines.isEmpty()) throw IOException("Ajoutez au moins un article.")
                        if (paidValue == null || !paidValue.isFinite() || paidValue < 0 || paidValue > total) throw IOException("Le montant payé doit être compris entre 0 et le total.")
                        IsmaApi.createPurchase(selectedSupplierId, reference, note, paidValue, purchasePaymentMethod, purchaseRequestKey, draftLines.toList())
                        purchaseRequestKey = UUID.randomUUID().toString()
                        draftLines.clear(); reference = ""; note = ""; paid = "0"
                        message = "Achat enregistré. Enregistrez ensuite les réceptions pour mettre les quantités réellement livrées en stock."
                        refresh()
                    } catch (e: Exception) { error = e.message ?: "Enregistrement impossible." }
                    finally { saving = false }
                }
            }, enabled = !saving && !loading && draftLines.isNotEmpty() && paid.toDoubleOrNull()?.let { it.isFinite() && it >= 0 && it <= total } == true, modifier = Modifier.fillMaxWidth()) {
                Text(if (saving) "Enregistrement..." else "Valider l'approvisionnement")
            }
            OutlinedButton(onClick = { showPurchaseHistory = !showPurchaseHistory }, modifier = Modifier.fillMaxWidth()) { Text(if (showPurchaseHistory) "Masquer l’historique des achats" else "Afficher l’historique des achats (${purchases.size})") }
            if (showPurchaseHistory) {
            Text("Historique des achats", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            OutlinedTextField(purchaseSearch, { purchaseSearch = it }, modifier = Modifier.fillMaxWidth(), label = { Text("Rechercher un achat") }, singleLine = true)
            val filteredPurchases = purchases.filter { item -> listOf(item.optString("reference"), item.optString("supplier_name"), item.optString("note"), item.optString("created_at")).any { it.contains(purchaseSearch, ignoreCase = true) } }
            if (purchases.isNotEmpty() && filteredPurchases.isEmpty()) Text("Aucun achat ne correspond à votre recherche.")
            filteredPurchases.forEach { purchase ->
                ElevatedCard(onClick = {
                    scope.launch {
                        loading = true; error = null
                        try { selectedPurchase = IsmaApi.purchaseDetails(purchase.optInt("id")) }
                        catch (e: Exception) { error = e.message ?: "Détail indisponible." }
                        finally { loading = false }
                    }
                }, modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    Column(Modifier.padding(12.dp)) {
                        Text(purchase.optString("reference").ifBlank { "Achat #${purchase.optInt("id")}" }, fontWeight = FontWeight.SemiBold)
                        Text(purchase.optString("supplier_name").ifBlank { "Sans fournisseur" })
                        Text("Total : ${money(purchase.optDouble("total"))} GNF · payé : ${money(purchase.optDouble("paid"))} GNF")
                    }
                }
            }
            if (purchases.isEmpty() && !loading) Text("Aucun achat enregistré.")
            }
        }
    }
}

@Composable
private fun ReportsScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var range by remember { mutableStateOf("day") }
    var report by remember { mutableStateOf<JSONObject?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    fun money(value: Double): String = "%,.0f".format(value).replace(',', ' ')
    fun refresh(selectedRange: String = range) {
        scope.launch {
            loading = true; error = null
            try { report = IsmaApi.reports(selectedRange) }
            catch (e: Exception) { error = e.message ?: "Impossible de charger les rapports." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("← Retour") }
            Text("Rapports et analyses", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = range == "day", onClick = { range = "day"; refresh("day") }, label = { Text("Aujourd'hui") })
            FilterChip(selected = range == "month", onClick = { range = "month"; refresh("month") }, label = { Text("Ce mois") })
            FilterChip(selected = range == "year", onClick = { range = "year"; refresh("year") }, label = { Text("Cette année") })
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        report?.let { data ->
            val sales = data.optJSONObject("sales") ?: JSONObject()
            MetricCard("Ventes", "${sales.optInt("count")}", "Chiffre d'affaires : ${money(sales.optDouble("revenue"))} GNF", Icons.Default.PointOfSale)
            MetricCard("Encaissements", "${money(sales.optDouble("collected"))} GNF", "Créances période : ${money(sales.optDouble("receivables"))} GNF", Icons.Default.Payments)
            MetricCard("Dépenses", "${money(data.optDouble("expenses"))} GNF", "Période sélectionnée", Icons.Default.Payments)
            MetricCard("Achats", "${money(data.optDouble("purchases"))} GNF", "Approvisionnements de la période", Icons.Default.Inventory2)
            MetricCard("Marge brute estimée", "${money(data.optDouble("grossMargin"))} GNF", "Selon les coûts enregistrés sur les ventes", Icons.Default.ReceiptLong)
            val stock = data.optJSONObject("stock") ?: JSONObject()
            MetricCard("Valeur du stock", "${money(stock.optDouble("valuation"))} GNF", "${stock.optInt("count")} produits", Icons.Default.Inventory2)
            MetricCard("Créances clients globales", "${money(data.optDouble("allReceivables"))} GNF", "Toutes les factures encore à régler", Icons.Default.ReceiptLong)
        }
        TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser les rapports") }
        Text("Les chiffres suivent les calculs fournis par le serveur ISMAGLOBAL et les droits du compte connecté.", style = MaterialTheme.typography.bodySmall)
    }
}


@Composable
private fun TeamScreen(onBack: () -> Unit, onPermissions: () -> Unit, currentUserEmail: String, currentUserRole: String, isCompanyOwner: Boolean) {
    val scope = rememberCoroutineScope()
    var members by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var role by remember { mutableStateOf("Vendeur") }
    var roleMenu by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    fun refresh() {
        scope.launch {
            loading = true; error = null
            try {
                members = IsmaApi.team()
            } catch (e: Exception) { error = e.message ?: "Impossible de charger l'équipe." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("← Retour") }
            Text("Équipe et employés", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        if (currentUserRole in listOf("Administrateur", "Gérant")) {
            OutlinedButton(onClick = onPermissions, modifier = Modifier.fillMaxWidth()) {
                Text("Configurer les permissions personnalisées par rôle")
            }
        }

        val canCreateMembers = currentUserRole in listOf("Administrateur", "Gérant")
        if (canCreateMembers) {
        Text("Créer un compte employé", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        OutlinedTextField(name, { name = it }, label = { Text("Nom complet *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(email, { email = it }, label = { Text("Adresse e-mail *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(password, { password = it }, label = { Text("Mot de passe (8 caractères minimum) *") }, singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
        Box {
            OutlinedButton(onClick = { roleMenu = true }, modifier = Modifier.fillMaxWidth()) { Text("Rôle : $role") }
            DropdownMenu(expanded = roleMenu, onDismissRequest = { roleMenu = false }) {
                (listOf("Vendeur", "Caissier", "Magasinier", "Comptable") + if (isCompanyOwner) listOf("Gérant", "Administrateur") else emptyList()).forEach { option ->
                    DropdownMenuItem(text = { Text(option) }, onClick = { role = option; roleMenu = false })
                }
            }
        }
        Button(onClick = {
            scope.launch {
                saving = true; error = null; message = null
                try {
                    if (name.isBlank() || !email.contains("@") || password.length < 8) throw IOException("Vérifiez le nom, l'adresse e-mail et le mot de passe (8 caractères minimum).")
                    IsmaApi.createTeamMember(name, email, password, role)
                    name = ""; email = ""; password = ""; role = "Vendeur"
                    message = "Compte employé créé."
                    refresh()
                } catch (e: Exception) { error = e.message ?: "Création impossible." }
                finally { saving = false }
            }
        }, enabled = !saving && !loading && name.isNotBlank() && email.contains("@") && password.length >= 8, modifier = Modifier.fillMaxWidth()) {
            Text(if (saving) "Création..." else "Créer l'employé")
        }
        }

        Spacer(Modifier.height(20.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Comptes de l'entreprise", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
        }
        members.forEach { member ->
            val memberEmail = member.optString("email")
            val active = member.optBoolean("active")
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text(member.optString("full_name"), fontWeight = FontWeight.SemiBold)
                    Text(memberEmail, style = MaterialTheme.typography.bodySmall)
                    Text(member.optString("role"))
                    Text(if (active) "Compte actif" else "Compte suspendu", color = if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelMedium)
                    if (!memberEmail.equals(currentUserEmail, ignoreCase = true)) {
                        TextButton(onClick = {
                            scope.launch {
                                saving = true; error = null; message = null
                                try {
                                    IsmaApi.setTeamMemberActive(member.optInt("id"), !active)
                                    message = if (active) "Compte employé suspendu." else "Compte employé réactivé."
                                    refresh()
                                } catch (e: Exception) { error = e.message ?: "Modification impossible." }
                                finally { saving = false }
                            }
                        }, enabled = !saving) { Text(if (active) "Suspendre" else "Réactiver") }
                    }
                }
            }
        }
        if (members.isEmpty() && !loading) Text("Aucun compte employé trouvé.")
        Text("La création et la suspension sont vérifiées par le serveur selon les droits du compte connecté. Le compte propriétaire reste protégé.", style = MaterialTheme.typography.bodySmall)
    }
}


@Composable
private fun SettingsHubScreen(
    onBack: () -> Unit,
    onLogout: () -> Unit,
    onProfile: (String) -> Unit,
    onSubscription: () -> Unit,
    onCompanySettings: (String) -> Unit,
    onPermissions: () -> Unit,
    onData: () -> Unit,
    onPlatform: () -> Unit,
    canManageCompany: Boolean,
    isPlatformAdmin: Boolean,
    isSecondaryPlatformAdmin: Boolean = false
) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 18.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("ESPACE PERSONNEL & ENTREPRISE", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.secondary, fontWeight = FontWeight.Bold)
                Text("Paramètres", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text("Compte, abonnement et configuration", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            TextButton(onClick = onBack) { Text("✕ Fermer") }
        }
        Spacer(Modifier.height(14.dp))
        Text("RUBRIQUES DES PARAMÈTRES", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text("COMPTE PERSONNEL", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
        SettingsHubEntry("Mon profil", "Informations personnelles, photo et coordonnées du compte.", { onProfile("profile") })
        SettingsHubEntry("Apparence et personnalisation", "Thème clair, sombre ou automatique, couleurs, taille et police du texte, densité et menu.", { onProfile("appearance") })
        SettingsHubEntry("Sécurité et confidentialité", "Mot de passe, sessions actives, révocation des autres appareils et suppression du compte personnel.", { onProfile("security") })
        SettingsHubEntry("Déconnexion", "Fermer votre session ISMAGLOBAL sur cet appareil.", onLogout)
        Spacer(Modifier.height(12.dp))
        if (canManageCompany) {
            Text("CONFIGURATION DE L'ENTREPRISE", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
            SettingsHubEntry("Entreprise et documents", "Identité, coordonnées, logo, photo du commerce, devise et documents.", { onCompanySettings("company") })
            SettingsHubEntry("Langue et région", "Langue de l'interface et fuseau horaire de l'entreprise.", { onCompanySettings("locale") })
            SettingsHubEntry("Utilisateurs et permissions", "Comptes de l'équipe, rôles et autorisations d'accès.", onPermissions)
            SettingsHubEntry("Fonctionnement des modules", "Règles de facturation, achats, taxes et seuils de stock.", { onCompanySettings("modules") })
            SettingsHubEntry("Paiement", "Moyen de paiement par défaut, moyens acceptés et instructions.", { onCompanySettings("payments") })
            SettingsHubEntry("Notifications", "Alertes de stock, ventes, paiements, sécurité et centre de notifications.", { onCompanySettings("notifications") })
            SettingsHubEntry("Suppression définitive", "Suppression du compte personnel ou de l'entreprise selon les droits et confirmations exigées.", { onCompanySettings("deletion") })
            SettingsHubEntry("Sauvegarde et données", "Volumes, exportation, restauration, historique des sauvegardes et journal d'activité.", onData)
        }
        Spacer(Modifier.height(12.dp))
        Text("ABONNEMENT", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
        if (!isSecondaryPlatformAdmin) SettingsHubEntry("Abonnement et facturation", "Formule active, période d'essai, échéances et demandes de paiement.", onSubscription)
        if (isPlatformAdmin) {
            Spacer(Modifier.height(12.dp))
            Text("ADMINISTRATION ISMAGLOBAL", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
            SettingsHubEntry("Administration centrale", "Entreprises, abonnements, paiements et validation des justificatifs.", onPlatform)
        }
    }
}
@Composable
private fun SettingsHubEntry(title: String, description: String, onClick: () -> Unit) {
    val glyph = when (title) {
        "Mon profil" -> "♙"
        "Apparence et personnalisation" -> "◐"
        "Sécurité et confidentialité" -> "◇"
        "Entreprise et documents" -> "▣"
        "Langue et région" -> "文"
        "Utilisateurs et permissions" -> "♧"
        "Fonctionnement des modules" -> "⚙"
        "Paiement" -> "₣"
        "Notifications" -> "♢"
        "Suppression définitive" -> "!"
        "Sauvegarde et données" -> "▤"
        "Abonnement et facturation" -> "★"
        else -> "•"
    }
    val accent = if (title in listOf("Paiement", "Notifications", "Abonnement et facturation")) {
        MaterialTheme.colorScheme.secondary
    } else MaterialTheme.colorScheme.primary
    Surface(
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        shadowElevation = 1.dp
    ) {
        Row(
            Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 14.dp, vertical = 13.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Surface(
                shape = androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
                color = accent.copy(alpha = 0.12f)
            ) {
                Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
                    Text(glyph, style = MaterialTheme.typography.titleLarge, color = accent, fontWeight = FontWeight.Bold)
                }
            }
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface)
                Spacer(Modifier.height(3.dp))
                Text(description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text("›", style = MaterialTheme.typography.headlineSmall, color = accent)
        }
    }
}

@Composable
private fun PreferenceDropdown(
    label: String,
    value: String,
    options: List<Pair<String, String>>,
    onSelected: (String) -> Unit
) {
    var expanded by remember(label) { mutableStateOf(false) }
    val selectedLabel = options.firstOrNull { it.first == value }?.second ?: options.firstOrNull()?.second.orEmpty()
    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Box(Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = { expanded = true }, modifier = Modifier.fillMaxWidth()) {
                Text(selectedLabel, modifier = Modifier.weight(1f))
                Text("▾")
            }
            DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                options.forEach { (key, title) ->
                    DropdownMenuItem(
                        text = { Text(title) },
                        onClick = { onSelected(key); expanded = false }
                    )
                }
            }
        }
    }
}

@Composable
private fun ProfileScreen(initialSection: String = "profile", onBack: () -> Unit, onAppearanceSaved: (JSONObject) -> Unit = {}, onAccountDeleted: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var profile by remember { mutableStateOf<JSONObject?>(null) }
    var theme by remember { mutableStateOf("light") }
    var fontScale by remember { mutableStateOf("1") }
    var accent by remember { mutableStateOf("blue") }
    var fontFamily by remember { mutableStateOf("system") }
    var density by remember { mutableStateOf("comfortable") }
    var sidebar by remember { mutableStateOf("normal") }
    var sessions by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var showSessions by remember { mutableStateOf(false) }
    var securityActivities by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var showSecurityHistory by remember { mutableStateOf(false) }
    var fullName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var avatarUrl by remember { mutableStateOf("") }
    var avatarName by remember { mutableStateOf("") }
    var currentPassword by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var deletePassword by remember { mutableStateOf("") }
    var deleteConfirmEmail by remember { mutableStateOf("") }
    var confirmAccountDeletion by remember { mutableStateOf(false) }

    val profilePhotoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            try {
                val mime = context.contentResolver.getType(uri).orEmpty().lowercase()
                if (mime !in listOf("image/png", "image/jpeg", "image/webp")) throw IOException("Choisissez une image PNG, JPEG ou WebP.")
                avatarUrl = encodeImageDataUrl(context, uri, 380 * 1024)
                avatarName = uri.lastPathSegment ?: "Photo de profil"
                error = null
            } catch (e: Exception) { error = e.message ?: "Chargement de la photo impossible." }
        }
    }

    fun refresh() {
        scope.launch {
            loading = true; error = null
            try {
                val p = IsmaApi.profile()
                profile = p
                fullName = p.optString("full_name")
                email = p.optString("email")
                phone = p.optString("phone")
                avatarUrl = p.optString("avatar_url")
                val appearanceData = IsmaApi.appearance().optJSONObject("preferences") ?: JSONObject()
                theme = appearanceData.optString("theme", "system")
                fontScale = appearanceData.optString("fontScale", "1")
                accent = appearanceData.optString("accent", "blue")
                fontFamily = appearanceData.optString("fontFamily", "system")
                density = appearanceData.optString("density", "comfortable")
                sidebar = appearanceData.optString("sidebar", "normal")
                sessions = try { IsmaApi.securitySessions() } catch (_: Exception) { emptyList() }
                securityActivities = try { IsmaApi.securityActivity() } catch (_: Exception) { emptyList() }
            } catch (e: Exception) { error = e.message ?: "Impossible de charger le profil." }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { refresh() }
    val avatarPreview = remember(avatarUrl) {
        try {
            val encoded = avatarUrl.substringAfter(",", "")
            if (avatarUrl.startsWith("data:image/") && encoded.isNotBlank()) {
                val bytes = Base64.decode(encoded, Base64.DEFAULT)
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
            } else null
        } catch (_: Exception) { null }
    }
    if (confirmAccountDeletion) {
        AlertDialog(
            onDismissRequest = { if (!saving) confirmAccountDeletion = false },
            title = { Text("Supprimer le compte personnel ?") },
            text = { Text("Seul votre utilisateur sera supprimé. L'entreprise et ses données seront conservées. Le propriétaire principal et le dernier administrateur actif ne peuvent pas utiliser cette opération.") },
            confirmButton = {
                TextButton(enabled = !saving, onClick = {
                    scope.launch {
                        saving = true; error = null
                        try {
                            IsmaApi.deleteProfile(deletePassword, deleteConfirmEmail)
                            SessionCookies.clear()
                            onAccountDeleted()
                        } catch (e: Exception) { error = e.message ?: "Suppression du compte impossible." }
                        finally { saving = false; confirmAccountDeletion = false }
                    }
                }) { Text("Confirmer la suppression") }
            },
            dismissButton = { TextButton(onClick = { confirmAccountDeletion = false }, enabled = !saving) { Text("Annuler") } }
        )
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("← Retour") }
            Text(when (initialSection) { "appearance" -> "Apparence et personnalisation"; "security" -> "Sécurité et confidentialité"; else -> "Mon profil" }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }

        if (initialSection == "profile") {
        Text("Informations personnelles", modifier = Modifier, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        OutlinedTextField(fullName, { fullName = it }, label = { Text("Nom complet") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        avatarPreview?.let { Image(it, contentDescription = "Photo de profil", modifier = Modifier.size(88.dp), contentScale = ContentScale.Crop) }
        OutlinedButton(onClick = { profilePhotoPicker.launch("image/*") }, modifier = Modifier.fillMaxWidth()) {
            Text(if (avatarName.isNotBlank()) "Photo sélectionnée : $avatarName" else if (avatarUrl.isNotBlank()) "Remplacer la photo de profil" else "Ajouter une photo de profil")
        }
        if (avatarUrl.isNotBlank()) TextButton(onClick = { avatarUrl = ""; avatarName = "" }) { Text("Retirer la photo") }
        Text("PNG, JPEG ou WebP · 400 Ko maximum.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(email, { email = it }, label = { Text("Adresse e-mail") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(phone, { phone = it }, label = { Text("Téléphone") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Text("Rôle : ${profile?.optString("role").orEmpty()}", style = MaterialTheme.typography.bodySmall)
        Button(onClick = {
            scope.launch {
                saving = true; error = null; message = null
                try {
                    if (fullName.trim().length < 2) throw IOException("Le nom doit contenir au moins 2 caractères.")
                    IsmaApi.updateProfile(fullName, email, phone, avatarUrl)
                    message = "Profil mis à jour."
                    refresh()
                } catch (e: Exception) { error = e.message ?: "Mise à jour impossible." }
                finally { saving = false }
            }
        }, enabled = !saving && !loading && fullName.trim().length >= 2, modifier = Modifier.fillMaxWidth()) {
            Text(if (saving) "Enregistrement..." else "Enregistrer le profil")
        }

        }
        Spacer(Modifier.height(20.dp))
        if (initialSection == "security") {
        Text("Changer le mot de passe", modifier = Modifier, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        OutlinedTextField(currentPassword, { currentPassword = it }, label = { Text("Mot de passe actuel") }, visualTransformation = PasswordVisualTransformation(), singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(newPassword, { newPassword = it }, label = { Text("Nouveau mot de passe (10 caractères minimum)") }, visualTransformation = PasswordVisualTransformation(), singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(confirmPassword, { confirmPassword = it }, label = { Text("Confirmer le nouveau mot de passe") }, visualTransformation = PasswordVisualTransformation(), singleLine = true, modifier = Modifier.fillMaxWidth())
        Button(onClick = {
            scope.launch {
                saving = true; error = null; message = null
                try {
                    if (newPassword.length < 10 || newPassword != confirmPassword) throw IOException("Le nouveau mot de passe doit contenir au moins 10 caractères et les deux saisies doivent correspondre.")
                    IsmaApi.changePassword(currentPassword, newPassword)
                    currentPassword = ""; newPassword = ""; confirmPassword = ""
                    message = "Mot de passe modifié. Déconnectez les autres appareils si nécessaire."
                } catch (e: Exception) { error = e.message ?: "Modification du mot de passe impossible." }
                finally { saving = false }
            }
        }, enabled = !saving && currentPassword.isNotBlank() && newPassword.length >= 10 && newPassword == confirmPassword, modifier = Modifier.fillMaxWidth()) {
            Text("Modifier le mot de passe")
        }

        }
        Spacer(Modifier.height(20.dp))
        if (initialSection == "appearance") {
        Text("Préférences d'affichage", modifier = Modifier, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text("Choisissez un thème et une couleur : les changements seront appliqués à l'ensemble de l'application après l'enregistrement.", style = MaterialTheme.typography.bodySmall)
        PreferenceDropdown("Thème", theme, listOf("system" to "Automatique (selon le téléphone)", "light" to "Clair", "dark" to "Sombre")) { theme = it }
        PreferenceDropdown("Couleur principale", accent, listOf("blue" to "Bleu", "indigo" to "Indigo", "teal" to "Turquoise", "green" to "Vert", "violet" to "Violet", "orange" to "Orange")) { accent = it }
        PreferenceDropdown("Taille du texte", fontScale, listOf("0.9" to "Très petite", "0.95" to "Petite", "1" to "Normale", "1.1" to "Grande", "1.2" to "Très grande")) { fontScale = it }
        PreferenceDropdown("Police", fontFamily, listOf("system" to "Système", "arial" to "Arial", "georgia" to "Georgia", "verdana" to "Verdana")) { fontFamily = it }
        PreferenceDropdown("Densité de l'interface", density, listOf("comfortable" to "Confortable", "compact" to "Compacte")) { density = it }
        PreferenceDropdown("Présentation du menu", sidebar, listOf("normal" to "Normale", "compact" to "Compacte")) { sidebar = it }
        Button(onClick = {
            scope.launch {
                saving = true; error = null; message = null
                try {
                    val saved = IsmaApi.saveAppearance(JSONObject().put("theme", theme).put("fontScale", fontScale).put("accent", accent)
                        .put("fontFamily", fontFamily).put("density", density).put("sidebar", sidebar))
                    onAppearanceSaved(saved.optJSONObject("preferences") ?: JSONObject())
                    message = "Préférences enregistrées et appliquées."
                } catch (e: Exception) { error = e.message ?: "Enregistrement des préférences impossible." }
                finally { saving = false }
            }
        }, enabled = !saving && !loading, modifier = Modifier.fillMaxWidth()) { Text("Enregistrer les préférences") }
        }
        Spacer(Modifier.height(20.dp))
        if (initialSection == "security") {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Sessions actives", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
        }
        OutlinedButton(onClick = { showSessions = !showSessions }, modifier = Modifier.fillMaxWidth()) { Text(if (showSessions) "Masquer les sessions actives" else "Afficher les sessions actives (${sessions.size})") }
        if (showSessions) {
        sessions.forEach { session ->
            val current = session.optBoolean("current")
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(if (current) "Cet appareil" else "Autre session", fontWeight = FontWeight.SemiBold)
                        Text("Expiration : ${session.optString("expires_at")}", style = MaterialTheme.typography.bodySmall)
                    }
                    if (!current) TextButton(onClick = {
                        scope.launch {
                            saving = true; error = null; message = null
                            try {
                                IsmaApi.revokeSession(session.optString("id"))
                                message = "Session révoquée."
                                refresh()
                            } catch (e: Exception) { error = e.message ?: "Révocation impossible." }
                            finally { saving = false }
                        }
                    }, enabled = !saving) { Text("Révoquer") }
                }
            }
        }
        if (sessions.isEmpty() && !loading) Text("Aucune session supplémentaire.", style = MaterialTheme.typography.bodySmall)
        Text("La session actuelle ne peut pas être révoquée depuis cet écran. Le changement de mot de passe ne ferme pas automatiquement les autres sessions.", style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.height(16.dp))
        OutlinedButton(onClick = { showSecurityHistory = !showSecurityHistory }, modifier = Modifier.fillMaxWidth()) { Text(if (showSecurityHistory) "Masquer l’historique de sécurité" else "Afficher l’historique de sécurité (${securityActivities.size})") }
        if (showSecurityHistory) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Historique des activités de sécurité", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
        }
        if (securityActivities.isEmpty() && !loading) {
            Text("Aucune activité de sécurité enregistrée.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        securityActivities.forEach { activity ->
            ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text(activity.optString("action", "Activité"), fontWeight = FontWeight.SemiBold)
                    val details = activity.optJSONObject("details")?.toString().orEmpty()
                    if (details.isNotBlank() && details != "{}") Text(details, style = MaterialTheme.typography.bodySmall)
                    Text(activity.optString("created_at"), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        }
        Spacer(Modifier.height(24.dp))
        HorizontalDivider()
        Text("Suppression de mon compte personnel", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold)
        Text("Cette action supprime uniquement votre compte utilisateur, pas l'entreprise. Le propriétaire principal doit transférer la propriété avant de pouvoir supprimer son compte.", style = MaterialTheme.typography.bodySmall)
        OutlinedTextField(deletePassword, { deletePassword = it }, label = { Text("Mot de passe actuel") }, visualTransformation = PasswordVisualTransformation(), singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(deleteConfirmEmail, { deleteConfirmEmail = it }, label = { Text("Confirmer votre adresse e-mail") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Button(onClick = { confirmAccountDeletion = true }, enabled = !saving && deletePassword.isNotBlank() && deleteConfirmEmail.equals(email, ignoreCase = true), modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)) {
            Text("Supprimer mon compte personnel")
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
    var expenseSearch by remember { mutableStateOf("") }
    var showExpenseHistory by remember { mutableStateOf(false) }
    var archiveExpense by remember { mutableStateOf<JSONObject?>(null) }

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

    if (archiveExpense != null) {
        AlertDialog(
            onDismissRequest = { if (!saving) archiveExpense = null },
            title = { Text("Placer la dépense dans la corbeille ?") },
            text = { Text("La dépense pourra être restaurée depuis la corbeille selon les droits de votre compte.") },
            confirmButton = {
                TextButton(enabled = !saving, onClick = {
                    val target = archiveExpense ?: return@TextButton
                    scope.launch {
                        saving = true; error = null
                        try {
                            IsmaApi.archiveItem("Dépense", target.optInt("id"))
                            archiveExpense = null; message = "Dépense placée dans la corbeille."; refresh()
                        } catch (e: Exception) { error = e.message ?: "Archivage impossible." }
                        finally { saving = false }
                    }
                }) { Text("Confirmer") }
            },
            dismissButton = { TextButton(onClick = { archiveExpense = null }, enabled = !saving) { Text("Annuler") } }
        )
    }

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
        OutlinedButton(onClick = { showExpenseHistory = !showExpenseHistory }, modifier = Modifier.fillMaxWidth()) { Text(if (showExpenseHistory) "Masquer l’historique des dépenses" else "Afficher l’historique des dépenses (${expenses.size})") }
        if (showExpenseHistory) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Historique des dépenses", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            TextButton(onClick = { refresh() }, enabled = !loading) { Text("Actualiser") }
        }
        val total = expenses.sumOf { it.optDouble("amount") }
        Text("Total affiché : ${money(total)} GNF", fontWeight = FontWeight.SemiBold)
        OutlinedTextField(expenseSearch, { expenseSearch = it }, modifier = Modifier.fillMaxWidth(), label = { Text("Rechercher une dépense") }, singleLine = true)
        val filteredExpenses = expenses.filter { item -> listOf(item.optString("label"), item.optString("category"), item.optString("note"), item.optString("created_at")).any { it.contains(expenseSearch, ignoreCase = true) } }
        if (expenses.isNotEmpty() && filteredExpenses.isEmpty()) Text("Aucune dépense ne correspond à votre recherche.")
        filteredExpenses.forEach { item ->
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
                    TextButton(onClick = { archiveExpense = item }, enabled = !saving) { Text("Placer dans la corbeille") }
                }
            }
        }
        if (expenses.isEmpty() && !loading) Text("Aucune dépense enregistrée.")
        }
    }
}
