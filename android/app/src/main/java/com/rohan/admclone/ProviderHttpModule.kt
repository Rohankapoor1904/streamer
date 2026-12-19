package com.rohan.admclone

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.ReactPackage
import com.facebook.react.uimanager.ViewManager
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.Dispatcher
import okhttp3.Dns
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.io.ByteArrayOutputStream
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.UnknownHostException
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.TimeUnit

/**
 * Vega parity port of native-src/android/com/vega/ProviderHttpModule.kt.
 *
 * Provider sandbox fetches route through here instead of the RN axios/XHR
 * layer: XHR cannot send raw byte bodies, so provider modules' multipart
 * FormData POSTs (drive-leecher flows like UHDMovies modExtractor) arrive
 * corrupted and the leecher replies HTTP 400. OkHttp + bodyBase64 keeps the
 * body byte-perfect, matching Vega's transport exactly.
 *
 * Includes:
 *  - OkHttp CookieJar capturing all Set-Cookie headers across redirect chains
 *    and returning them to the JS layer in result.cookies.
 *  - Request cancellation tracking via cancel(requestId).
 *  - Streaming response buffer with 32MB cap.
 *  - Reused thread pool executor avoiding unbounded thread creation.
 */
class ProviderHttpModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val DNS_CACHE_TTL_NANOS = 60_000_000_000L
        private const val MAX_DNS_CACHE_ENTRIES = 256
    }

    private data class DnsCacheEntry(
        val addresses: List<InetAddress>,
        val resolvedAtNs: Long
    )

    private val dnsCache = ConcurrentHashMap<String, DnsCacheEntry>()

    private fun isPublicAddress(address: InetAddress): Boolean {
        if (
            address.isAnyLocalAddress ||
            address.isLoopbackAddress ||
            address.isLinkLocalAddress ||
            address.isSiteLocalAddress ||
            address.isMulticastAddress ||
            address.hostAddress == "169.254.169.254"
        ) {
            return false
        }
        // Block IPv6 Unique Local Addresses (fc00::/7)
        if (address is Inet6Address) {
            val raw = address.address
            if (raw.size == 16 && (raw[0].toInt() and 0xFE) == 0xFC) {
                return false
            }
        }
        return true
    }

    private val publicIpv4PreferredDns = object : Dns {
        override fun lookup(hostname: String): List<InetAddress> {
            val key = hostname.lowercase(Locale.US)
            val now = System.nanoTime()
            val cached = dnsCache[key]
            if (cached != null && (now - cached.resolvedAtNs) < DNS_CACHE_TTL_NANOS) {
                return cached.addresses
            }

            val raw = Dns.SYSTEM.lookup(hostname)
            if (raw.isEmpty()) {
                throw UnknownHostException("Provider host could not be resolved")
            }
            for (addr in raw) {
                if (!isPublicAddress(addr)) {
                    throw UnknownHostException("Provider request target is not allowed")
                }
            }
            val sorted = NetworkResilienceHelper.orderAddressesForNetwork(
                reactApplicationContext.applicationContext,
                raw,
                key
            )
            if (dnsCache.size >= MAX_DNS_CACHE_ENTRIES) {
                dnsCache.clear()
            }
            dnsCache[key] = DnsCacheEntry(sorted, now)
            return sorted
        }
    }

    private val baseClientInitialized = AtomicBoolean(false)
    @Volatile private var registeredNetworkCallback: ConnectivityManager.NetworkCallback? = null

    private fun registerNetworkCallbackIfNeeded() {
        if (registeredNetworkCallback != null) return
        try {
            val cm = reactApplicationContext.applicationContext
                .getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            val changeFilter = NetworkResilienceHelper.createNetworkChangeFilter(cm)
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    if (changeFilter.shouldEvictOnAvailable(network, cm)) {
                        evictNetworkPools()
                    }
                }
                override fun onLost(network: Network) {
                    if (changeFilter.shouldEvictOnLost(network)) {
                        evictNetworkPools()
                    }
                }
                override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
                    if (changeFilter.shouldEvictOnLinkPropertiesChanged(network, linkProperties)) {
                        evictNetworkPools()
                    }
                }
            }
            cm.registerDefaultNetworkCallback(cb)
            registeredNetworkCallback = cb
        } catch (_: Throwable) {
        }
    }

    private fun unregisterNetworkCallback() {
        val cb = registeredNetworkCallback ?: return
        registeredNetworkCallback = null
        try {
            val cm = reactApplicationContext.applicationContext
                .getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            cm.unregisterNetworkCallback(cb)
        } catch (_: Throwable) {
        }
    }

    private fun evictNetworkPools() {
        dnsCache.clear()
        if (baseClientInitialized.get()) {
            try {
                baseHttpClient.connectionPool.evictAll()
            } catch (_: Throwable) {
            }
        }
    }

    private val baseHttpClient: OkHttpClient by lazy {
        baseClientInitialized.set(true)
        registerNetworkCallbackIfNeeded()
        OkHttpClient.Builder()
            .dispatcher(Dispatcher().apply {
                maxRequests = 64
                maxRequestsPerHost = 16
            })
            .connectionPool(ConnectionPool(16, 30, TimeUnit.SECONDS))
            .retryOnConnectionFailure(true)
            .dns(publicIpv4PreferredDns)
            .eventListenerFactory(NetworkResilienceHelper.createEventListenerFactory { failedHost ->
                dnsCache.remove(failedHost)
            })
            .build()
    }

    private class FetchTask {
        val cancelled = AtomicBoolean(false)
        @Volatile var call: Call? = null
        fun cancel() {
            cancelled.set(true)
            call?.cancel()
        }
    }
    private val requests = ConcurrentHashMap<String, FetchTask>()
    private val threadCounter = AtomicInteger(1)
    private val executor = Executors.newFixedThreadPool(24) { r ->
        Thread(r, "AdmProviderHttp-${threadCounter.getAndIncrement()}").apply { isDaemon = true }
    }

    @ReactMethod
    fun cancel(requestId: String) {
        requests[requestId]?.cancel()
    }

    override fun invalidate() {
        unregisterNetworkCallback()
        requests.values.forEach { it.cancel() }
        executor.shutdownNow()
        dnsCache.clear()
        if (baseClientInitialized.get()) {
            try {
                baseHttpClient.dispatcher.executorService.shutdown()
                baseHttpClient.connectionPool.evictAll()
            } catch (_: Throwable) {
            }
        }
        super.invalidate()
    }

    override fun getName(): String = "ProviderHttpModule"

    @ReactMethod
    fun fetch(url: String, options: ReadableMap, promise: Promise) {
        val requestId = if (options.hasKey("requestId")) options.getString("requestId") else null
        val task = FetchTask()
        if (requestId != null) requests[requestId] = task
        executor.execute {
            try {
                if (task.cancelled.get()) throw IOException("Provider request aborted")

                val method = if (options.hasKey("method")) options.getString("method")?.uppercase() ?: "GET" else "GET"
                val followRedirects = if (options.hasKey("redirect")) options.getString("redirect") != "manual" else true
                val timeoutMs = if (options.hasKey("timeoutMs")) options.getInt("timeoutMs").toLong() else 30_000L

                // Provider cookies live in per-author jars on the JS side. Keep
                // the shared app cookie store out of these requests and hand
                // every Set-Cookie (redirects included) back to JS instead.
                val receivedCookies = mutableListOf<Pair<String, String>>()
                val recordingJar = object : CookieJar {
                    override fun loadForRequest(url: HttpUrl): List<Cookie> = emptyList()
                    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
                        synchronized(receivedCookies) {
                            cookies.forEach { receivedCookies.add(url.toString() to it.toString()) }
                        }
                    }
                }

                val connectTimeoutMs = minOf(timeoutMs, 10_000L)
                val client = baseHttpClient.newBuilder()
                    .cookieJar(recordingJar)
                    .followRedirects(followRedirects)
                    .followSslRedirects(followRedirects)
                    .connectTimeout(connectTimeoutMs, TimeUnit.MILLISECONDS)
                    .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                    .writeTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                    .build()

                val parsedUrl = url.toHttpUrlOrNull()
                    ?: throw IOException("Provider URL is not valid")
                NetworkResilienceHelper.warmHostFamily(parsedUrl.host, parsedUrl.port)
                val requestBuilder = Request.Builder().url(parsedUrl)

                // Headers
                if (options.hasKey("headers")) {
                    val headersArray = options.getArray("headers")
                    if (headersArray != null) {
                        for (i in 0 until headersArray.size()) {
                            val pair = headersArray.getArray(i)
                            if (pair != null && pair.size() >= 2) {
                                val key = pair.getString(0) ?: ""
                                val value = pair.getString(1) ?: ""
                                if (key.isNotBlank()) {
                                    requestBuilder.addHeader(key, value)
                                }
                            }
                        }
                    }
                }

                // Body
                var requestBody: RequestBody? = null
                if (options.hasKey("bodyBase64")) {
                    val bodyBase64 = options.getString("bodyBase64")
                    val contentType = if (options.hasKey("contentType")) options.getString("contentType")?.toMediaTypeOrNull() else null
                    if (bodyBase64 != null) {
                        val bytes = Base64.decode(bodyBase64, Base64.DEFAULT)
                        requestBody = bytes.toRequestBody(contentType)
                    }
                } else if (options.hasKey("bodyText")) {
                    val bodyText = options.getString("bodyText")
                    val contentType = if (options.hasKey("contentType")) options.getString("contentType")?.toMediaTypeOrNull() else null
                    if (bodyText != null) {
                        requestBody = bodyText.toRequestBody(contentType)
                    }
                }

                if (method == "POST" || method == "PUT" || method == "PATCH" || method == "DELETE") {
                    requestBuilder.method(method, requestBody ?: "".toRequestBody(null))
                } else {
                    requestBuilder.method(method, null)
                }

                if (task.cancelled.get()) throw IOException("Provider request aborted")
                val call = client.newCall(requestBuilder.build())
                task.call = call
                if (task.cancelled.get()) call.cancel()

                call.execute().use { response ->
                    val responseHeaders = Arguments.createArray()
                    for (name in response.headers.names()) {
                        for (value in response.headers.values(name)) {
                            val pair = Arguments.createArray()
                            pair.pushString(name)
                            pair.pushString(value)
                            responseHeaders.pushArray(pair)
                        }
                    }

                    val finalUrl = response.request.url.toString()
                    val status = response.code
                    val statusText = response.message

                    val isRedirect = status in 300..399
                    val maxBytes = 10 * 1024 * 1024 // 10MB

                    val bodyBase64: String = if (followRedirects || !isRedirect) {
                        val responseBody = response.body
                        if (responseBody != null) {
                            val contentLength = responseBody.contentLength()
                            if (contentLength > maxBytes) {
                                response.close()
                                throw IOException("Provider response is too large")
                            }
                            val initialCapacity = if (contentLength in 1..maxBytes) {
                                minOf(contentLength.toInt(), 512 * 1024)
                            } else {
                                8192
                            }
                            val bytes = ByteArrayOutputStream(initialCapacity)
                            responseBody.byteStream().use { stream ->
                                val buffer = ByteArray(8192)
                                while (true) {
                                    if (task.cancelled.get()) throw IOException("Provider request aborted")
                                    val count = stream.read(buffer)
                                    if (count < 0) break
                                    if (bytes.size() + count > maxBytes) throw IOException("Provider response is too large")
                                    bytes.write(buffer, 0, count)
                                }
                            }
                            Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
                        } else {
                            ""
                        }
                    } else {
                        response.close()
                        ""
                    }

                    val result = Arguments.createMap()
                    result.putInt("status", status)
                    result.putString("statusText", statusText)
                    result.putString("url", finalUrl)
                    result.putArray("headers", responseHeaders)
                    result.putString("bodyBase64", bodyBase64)

                    val cookies = Arguments.createArray()
                    synchronized(receivedCookies) {
                        for ((cookieUrl, cookie) in receivedCookies) {
                            val pair = Arguments.createArray()
                            pair.pushString(cookieUrl)
                            pair.pushString(cookie)
                            cookies.pushArray(pair)
                        }
                    }
                    result.putArray("cookies", cookies)

                    if (task.cancelled.get()) throw IOException("Provider request aborted")
                    promise.resolve(result)
                }
            } catch (e: Exception) {
                promise.reject(if (task.cancelled.get()) "FETCH_ABORTED" else "FETCH_ERROR", e.message ?: e.toString(), e)
            } finally {
                if (requestId != null) requests.remove(requestId, task)
            }
        }
    }
}

class ProviderHttpPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(ProviderHttpModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
