package com.rohan.admclone

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.wifi.WifiManager
import android.os.Build
import android.util.Base64
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.network.OkHttpClientProvider
import com.facebook.react.uimanager.ViewManager
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.Dispatcher
import okhttp3.Dns
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.Locale
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.locks.ReentrantLock

/**
 * Local loopback HTTP proxy for libVLC progressive HTTP/HTTPS streams.
 *
 * Bridges two limitations in libVLC's built-in HTTP access module:
 *  1. Forwards arbitrary custom HTTP headers (Origin, Authorization, Cookie, Referer, X-*)
 *     through React Native's shared OkHttp ConnectionPool (HTTP/2 + keep-alive).
 *  2. Automatically upgrades throttled single-connection Range streams (< 1.8 MB/s) into
 *     ordered multi-connection parallel Range fetches (up to 4 concurrent workers with
 *     429/503 host backoff), matching Vega's ParallelDataSource throughput.
 */
class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val PATH_PREFIX = "/local-stream-proxy/"
        private const val MAX_REGISTERED_STREAMS = 32
        private const val MAX_URL_STATES = 64
        private const val MAX_CONNECTIONS = 4
        private const val WORKER_POOL_THREADS = 12
        private const val MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY = 2
        private const val STALE_LARGE_STREAM_NANOS = 3_000_000_000L
        private const val SLOW_BYTES_PER_SECOND = 650_000L
        private const val SEVERELY_STARVED_BYTES_PER_SECOND = 300_000L
        private const val MEASURE_MIN_NANOS = 1_000_000_000L
        private const val FORCE_SAMPLE_NANOS = 2_000_000_000L
        private const val MEASURE_MIN_BYTES = 128L * 1024L
        private const val READ_AHEAD_LOW_WATER_BYTES = 512L * 1024L
        private const val READ_AHEAD_STARVED_BYTES = 256L * 1024L
        private const val MIN_PARALLEL_BYTES = 12L * 1024L * 1024L
        private const val FIRST_CHUNK_BYTES = 256 * 1024
        private const val MAX_CHUNK_BYTES = 2 * 1024 * 1024
        private const val MAX_PARALLEL_CHUNK_BYTES = 4 * 1024 * 1024
        private const val IO_BUFFER_BYTES = 128 * 1024
        private const val OUTPUT_BUFFER_BYTES = 64 * 1024
        private const val FLUSH_SMALL_READ_BYTES = 16 * 1024
        private const val READ_AHEAD_MAX_BYTES = 32L * 1024L * 1024L
        private const val SLOW_HOST_TTL_NANOS = 15L * 60_000_000_000L
        private const val MAX_SLOW_HOSTS = 128
        private const val MAX_UPSTREAM_RECONNECTS = 5
        private const val MAX_CHUNK_ATTEMPTS = 4
        private const val MAX_NON_RANGE_SKIP_BYTES = 48L * 1024L * 1024L
        private const val HOST_LIMIT_RECOVERY_NANOS = 60_000_000_000L
        private const val UNSUITABLE_EXPIRY_NANOS = 60_000_000_000L
        private const val DNS_CACHE_TTL_NANOS = 45_000_000_000L
        private const val MAX_DNS_CACHE_ENTRIES = 128
        private const val MAX_HLS_MANIFEST_BYTES = 8 * 1024 * 1024
        private val HLS_URI_ATTR_REGEX = Regex("""URI="([^"]+)"""")

        private val HOP_BY_HOP_REQUEST_HEADERS = setOf(
            "host", "connection", "keep-alive", "proxy-authenticate",
            "proxy-authorization", "te", "trailers", "transfer-encoding",
            "upgrade", "content-length", "range", "accept-encoding"
        )
    }

    private data class StreamEntry(
        val id: String,
        val url: String,
        val headers: Map<String, String>
    )

    private class UrlProbeState {
        @Volatile var parallel: Boolean = false
        @Volatile var unsuitable: Boolean = false
        @Volatile var unsuitableAtNs: Long = 0L
        @Volatile var requiresBoundedRanges: Boolean = false
        @Volatile var boundedChunkBytes: Long = MAX_CHUNK_BYTES.toLong()
        @Volatile var rangeUnsupported: Boolean = false
        @Volatile var totalLength: Long = -1L
        @Volatile var contentType: String = "video/mp4"
        @Volatile var resolvedUrl: String? = null
    }

    private class ActiveStreamHandle(
        val cancelled: AtomicBoolean,
        val lastWriteAtNs: AtomicLong = AtomicLong(System.nanoTime())
    )

    private class ParallelFallbackException(message: String) : IOException(message)

    private sealed class ReadAheadItem {
        class Data(val bytes: ByteArray) : ReadAheadItem()
        class UpgradeParallel(val nextPos: Long) : ReadAheadItem()
        class Error(val error: IOException) : ReadAheadItem()
        object Eof : ReadAheadItem()
    }

    private class BufferedFlushTracker(
        private val onClientWrite: (() -> Unit)? = null
    ) {
        private var firstWriteFlushed = false
        private var unflushedBytes = 0

        fun writeAndMaybeFlush(output: OutputStream, buffer: ByteArray, length: Int) {
            output.write(buffer, 0, length)
            onClientWrite?.invoke()
            unflushedBytes += length
            if (!firstWriteFlushed || length < FLUSH_SMALL_READ_BYTES || unflushedBytes >= OUTPUT_BUFFER_BYTES) {
                output.flush()
                firstWriteFlushed = true
                unflushedBytes = 0
            }
        }
    }

    private val authToken: String = ByteArray(16).let { bytes ->
        SecureRandom().nextBytes(bytes)
        bytes.joinToString("") { "%02x".format(it) }
    }

    private val streams = LinkedHashMap<String, StreamEntry>(16, 0.75f, true)
    private val urlStates = LinkedHashMap<String, UrlProbeState>(MAX_URL_STATES, 0.75f, true)
    private val activeLargeStreams = ConcurrentHashMap<String, MutableList<ActiveStreamHandle>>()
    private val hostLimits = ConcurrentHashMap<String, AtomicInteger>()
    private val hostLimitDroppedAt = ConcurrentHashMap<String, Long>()
    private val slowParallelHosts = ConcurrentHashMap<String, Long>()
    private val wifiLockGuard = Any()
    @Volatile private var highPerfWifiLock: WifiManager.WifiLock? = null
    @Volatile private var jsWifiLockRequested: Boolean = false

    private data class DnsCacheEntry(
        val addresses: List<InetAddress>,
        val resolvedAtNs: Long
    )
    private val dnsCache = ConcurrentHashMap<String, DnsCacheEntry>()
    private val proxyClientInitialized = AtomicBoolean(false)
    private val proxyConnectionPool = ConnectionPool(16, 30, TimeUnit.SECONDS)
    @Volatile private var registeredNetworkCallback: ConnectivityManager.NetworkCallback? = null

    private val serverLock = Any()
    @Volatile private var serverSocket: ServerSocket? = null
    @Volatile private var serverPort: Int = -1
    @Volatile private var running: Boolean = false
    private val nextId = AtomicInteger(1)

    private val connectionExecutor: ExecutorService = Executors.newCachedThreadPool { r ->
        Thread(r, "AdmStreamProxyConn").apply { isDaemon = true }
    }
    private val workerExecutor: ExecutorService = Executors.newFixedThreadPool(WORKER_POOL_THREADS) { r ->
        Thread(r, "AdmStreamProxyWorker").apply { isDaemon = true }
    }

    private fun hasActiveIpv4Route(): Boolean =
        NetworkResilienceHelper.hasNativeIpv4Route(reactApplicationContext.applicationContext)

    private val ipv4PreferredDns = object : Dns {
        override fun lookup(hostname: String): List<InetAddress> {
            val key = hostname.lowercase(Locale.US)
            val nowNs = System.nanoTime()
            val cached = dnsCache[key]
            if (cached != null && (nowNs - cached.resolvedAtNs) < DNS_CACHE_TTL_NANOS) {
                return cached.addresses
            }
            val ordered = NetworkResilienceHelper.orderAddressesForNetwork(
                reactApplicationContext.applicationContext,
                Dns.SYSTEM.lookup(hostname),
                key
            )
            if (dnsCache.size >= MAX_DNS_CACHE_ENTRIES) {
                dnsCache.clear()
            }
            dnsCache[key] = DnsCacheEntry(ordered, nowNs)
            return ordered
        }
    }

    private fun buildProxyDispatcher(): Dispatcher = Dispatcher().apply {
        maxRequests = 64
        maxRequestsPerHost = 16
    }

    private fun getOrCreateUrlState(url: String): UrlProbeState {
        synchronized(urlStates) {
            urlStates[url]?.let { return it }
            val created = UrlProbeState()
            urlStates[url] = created
            while (urlStates.size > MAX_URL_STATES) {
                val eldest = urlStates.keys.firstOrNull() ?: break
                urlStates.remove(eldest)
            }
            return created
        }
    }

    private fun removeUrlStateIfUnused(url: String) {
        val stillReferenced = synchronized(streams) {
            streams.values.any { it.url == url }
        }
        if (!stillReferenced) {
            synchronized(urlStates) {
                urlStates.remove(url)
            }
        }
    }

    private fun isSameHost(urlA: String, urlB: String): Boolean {
        val hostA = urlA.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: return false
        val hostB = urlB.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: return false
        return hostA == hostB
    }

    private fun resolveRequestTarget(entry: StreamEntry, urlState: UrlProbeState): Pair<String, Map<String, String>> {
        val resolved = urlState.resolvedUrl
        if (resolved.isNullOrBlank() || resolved == entry.url) {
            return entry.url to entry.headers
        }
        if (isSameHost(entry.url, resolved)) {
            return resolved to entry.headers
        }
        val filteredHeaders = entry.headers.filterKeys { key ->
            val lower = key.lowercase(Locale.US)
            lower != "authorization" && lower != "cookie"
        }
        return resolved to filteredHeaders
    }

    private fun rememberResolvedUrl(entry: StreamEntry, urlState: UrlProbeState, response: okhttp3.Response) {
        if (!response.isSuccessful && response.code != 206) return
        val finalUrl = response.request.url.toString()
        if (finalUrl.isNotBlank() && finalUrl != entry.url) {
            urlState.resolvedUrl = finalUrl
        }
    }

    private fun markUnsuitable(urlState: UrlProbeState) {
        urlState.unsuitableAtNs = System.nanoTime()
        urlState.unsuitable = true
        urlState.parallel = false
    }

    private fun isUnsuitable(urlState: UrlProbeState): Boolean {
        if (!urlState.unsuitable) return false
        val markedAt = urlState.unsuitableAtNs
        if (markedAt > 0L && (System.nanoTime() - markedAt) >= UNSUITABLE_EXPIRY_NANOS) {
            urlState.unsuitable = false
            urlState.unsuitableAtNs = 0L
            return false
        }
        return true
    }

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
                        if (!NetworkResilienceHelper.isWifiTransportActive(reactApplicationContext.applicationContext)) {
                            releaseWifiLock()
                        }
                    }
                }
                override fun onLost(network: Network) {
                    if (changeFilter.shouldEvictOnLost(network)) {
                        evictNetworkPools()
                        releaseWifiLock()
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
        if (proxyClientInitialized.get()) {
            try {
                proxyConnectionPool.evictAll()
            } catch (_: Throwable) {
            }
        }
    }

    private val httpClient: OkHttpClient by lazy {
        proxyClientInitialized.set(true)
        registerNetworkCallbackIfNeeded()
        OkHttpClientProvider.getOkHttpClient().newBuilder()
            .cache(null)
            .dispatcher(buildProxyDispatcher())
            .connectionPool(proxyConnectionPool)
            .dns(ipv4PreferredDns)
            .eventListenerFactory(NetworkResilienceHelper.createEventListenerFactory { failedHost ->
                dnsCache.remove(failedHost)
            })
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .retryOnConnectionFailure(true)
            .build()
    }

    // Force HTTP/1.1 on progressive streams and parallel Range workers so each socket
    // uses kernel TCP receive-window auto-tuning without HTTP/2 64 KB flow-control
    // bottlenecks or single-TCP multiplexing head-of-line blocking, with aggressive
    // 4s connect / 8s read timeouts so silent mobile carrier stalls failover rapidly.
    private val mediaHttpClient: OkHttpClient by lazy {
        httpClient.newBuilder()
            .protocols(listOf(Protocol.HTTP_1_1))
            .connectTimeout(4, TimeUnit.SECONDS)
            .readTimeout(8, TimeUnit.SECONDS)
            .writeTimeout(10, TimeUnit.SECONDS)
            .build()
    }

    private val parallelHttpClient: OkHttpClient
        get() = mediaHttpClient

    private fun acquireHighPerfWifiLock() {
        val ctx = reactApplicationContext.applicationContext
        if (!NetworkResilienceHelper.isWifiTransportActive(ctx)) {
            releaseWifiLock()
            return
        }
        synchronized(wifiLockGuard) {
            try {
                if (highPerfWifiLock == null) {
                    val wm = ctx.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
                    // API 34+ deprecates HIGH_PERF and aliases it to LOW_LATENCY; on Android 10-13
                    // HIGH_PERF favors bulk RX/TX frame aggregation over gaming RTT optimization.
                    val lockMode = if (Build.VERSION.SDK_INT >= 34) {
                        WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    } else {
                        @Suppress("DEPRECATION")
                        WifiManager.WIFI_MODE_FULL_HIGH_PERF
                    }
                    val lock = wm.createWifiLock(lockMode, "AdmStreamProxyWifiLock")
                    lock.setReferenceCounted(false)
                    highPerfWifiLock = lock
                }
                if (highPerfWifiLock?.isHeld == false) {
                    highPerfWifiLock?.acquire()
                }
            } catch (_: Throwable) {
            }
        }
    }

    private fun releaseWifiLock() {
        synchronized(wifiLockGuard) {
            try {
                if (highPerfWifiLock?.isHeld == true) {
                    highPerfWifiLock?.release()
                }
            } catch (_: Throwable) {
            }
        }
    }

    @ReactMethod
    fun setStreamingWifiLock(enabled: Boolean) {
        jsWifiLockRequested = enabled
        if (enabled) {
            registerNetworkCallbackIfNeeded()
            acquireHighPerfWifiLock()
        } else {
            val noActiveStreams = synchronized(streams) { streams.isEmpty() }
            if (noActiveStreams) {
                releaseWifiLock()
            }
        }
    }

    override fun getName(): String = "LocalStreamProxyModule"

    override fun invalidate() {
        unregisterNetworkCallback()
        dnsCache.clear()
        stopServer()
        connectionExecutor.shutdownNow()
        workerExecutor.shutdownNow()
        super.invalidate()
    }

    @ReactMethod
    fun registerStream(url: String, headers: ReadableMap?, promise: Promise) {
        try {
            val parsed = url.toHttpUrlOrNull()
            if (parsed == null) {
                promise.reject("INVALID_URL", "Invalid stream URL")
                return
            }
            // Refuse proxying loopback to prevent self-proxy loops.
            val hostLower = parsed.host.lowercase(Locale.US)
            if (hostLower == "127.0.0.1" || hostLower == "localhost" || hostLower == "::1") {
                promise.resolve(url)
                return
            }

            val port = ensureServerStarted()
            val headerMap = LinkedHashMap<String, String>()
            if (headers != null) {
                val iter = headers.keySetIterator()
                while (iter.hasNextKey()) {
                    val key = iter.nextKey().trim()
                    if (key.isEmpty() || HOP_BY_HOP_REQUEST_HEADERS.contains(key.lowercase(Locale.US))) {
                        continue
                    }
                    val valStr = try {
                        headers.getString(key)
                    } catch (_: Throwable) {
                        null
                    }
                    if (!valStr.isNullOrEmpty() && !valStr.contains('\r') && !valStr.contains('\n')) {
                        headerMap[key] = valStr
                    }
                }
            }

            val streamId = "s${nextId.getAndIncrement()}"
            synchronized(streams) {
                streams[streamId] = StreamEntry(streamId, url, headerMap)
                while (streams.size > MAX_REGISTERED_STREAMS) {
                    val eldest = streams.keys.firstOrNull() ?: break
                    streams.remove(eldest)
                }
            }
            acquireHighPerfWifiLock()

            promise.resolve("http://127.0.0.1:$port$PATH_PREFIX$authToken/$streamId/video")
        } catch (t: Throwable) {
            promise.reject("PROXY_START_FAILED", t.message ?: "Failed to start local stream proxy", t)
        }
    }

    @ReactMethod
    fun unregisterStream(proxyUrlOrId: String?) {
        if (proxyUrlOrId.isNullOrBlank()) return
        val key = if (proxyUrlOrId.contains(PATH_PREFIX)) {
            val afterPrefix = proxyUrlOrId.substringAfter(PATH_PREFIX)
            val segments = afterPrefix.split('/')
            segments.getOrNull(1) ?: ""
        } else {
            proxyUrlOrId.trim()
        }
        if (key.isNotEmpty()) {
            activeLargeStreams.remove(key)?.let { handles ->
                synchronized(handles) {
                    handles.forEach { it.cancelled.set(true) }
                    handles.clear()
                }
            }
            var removedEntry: StreamEntry? = null
            val isEmptyAfter = synchronized(streams) {
                removedEntry = streams.remove(key)
                streams.isEmpty()
            }
            removedEntry?.let { removeUrlStateIfUnused(it.url) }
            if (isEmptyAfter && !jsWifiLockRequested) {
                releaseWifiLock()
            }
        }
    }

    private fun ensureServerStarted(): Int {
        synchronized(serverLock) {
            val existing = serverSocket
            if (running && existing != null && !existing.isClosed && serverPort > 0) {
                return serverPort
            }
            val ss = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
            serverSocket = ss
            serverPort = ss.localPort
            running = true
            val acceptThread = Thread({
                while (running && !ss.isClosed) {
                    try {
                        val client = ss.accept()
                        client.tcpNoDelay = true
                        client.soTimeout = 30_000
                        connectionExecutor.execute { handleClientSocket(client) }
                    } catch (_: IOException) {
                        if (!running) break
                    } catch (_: Throwable) {
                    }
                }
            }, "AdmStreamProxyAccept").apply { isDaemon = true }
            acceptThread.start()
            return serverPort
        }
    }

    private fun stopServer() {
        synchronized(serverLock) {
            running = false
            try {
                serverSocket?.close()
            } catch (_: Throwable) {
            }
            serverSocket = null
            serverPort = -1
        }
        activeLargeStreams.values.forEach { handles ->
            synchronized(handles) {
                handles.forEach { it.cancelled.set(true) }
                handles.clear()
            }
        }
        activeLargeStreams.clear()
        synchronized(streams) {
            streams.clear()
        }
        jsWifiLockRequested = false
        releaseWifiLock()
        synchronized(urlStates) {
            urlStates.clear()
        }
    }

    private fun isValidLoopbackHost(hostHeader: String?): Boolean {
        if (hostHeader.isNullOrBlank()) return true
        val hostOnly = if (hostHeader.startsWith("[")) {
            hostHeader.substringBefore(']') + "]"
        } else {
            hostHeader.substringBefore(':')
        }.lowercase(Locale.US)
        return hostOnly == "127.0.0.1" || hostOnly == "localhost" || hostOnly == "::1" || hostOnly == "[::1]"
    }

    private fun isLikelyHlsUrl(url: String): Boolean {
        val cleanUrl = url.substringBefore('?').substringBefore('#')
        val path = (url.toHttpUrlOrNull()?.encodedPath ?: cleanUrl).lowercase(Locale.US)
        return path.endsWith(".m3u8") || Regex("""(?:^|/)playlist\b""").containsMatchIn(path)
    }

    private fun isHlsManifestResponse(finalUrl: HttpUrl, contentType: String): Boolean {
        val ctLower = contentType.lowercase(Locale.US)
        if (ctLower.contains("mpegurl")) return true
        return finalUrl.encodedPath.lowercase(Locale.US).endsWith(".m3u8")
    }

    private fun extractQueryParam(query: String, key: String): String? {
        if (query.isEmpty()) return null
        for (pair in query.split('&')) {
            val eq = pair.indexOf('=')
            val k = if (eq >= 0) pair.substring(0, eq) else pair
            if (k == key && eq >= 0) {
                return pair.substring(eq + 1)
            }
        }
        return null
    }

    private fun decodeBase64Url(encoded: String?): String? {
        if (encoded.isNullOrBlank()) return null
        return try {
            val bytes = Base64.decode(encoded, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
            String(bytes, Charsets.UTF_8)
        } catch (_: Throwable) {
            null
        }
    }

    private fun encodeHlsProxyUrl(entry: StreamEntry, resolvedUrl: HttpUrl): String {
        val b64 = Base64.encodeToString(
            resolvedUrl.toString().toByteArray(Charsets.UTF_8),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )
        return "http://127.0.0.1:$serverPort$PATH_PREFIX$authToken/${entry.id}/hls?u=$b64"
    }

    private fun rewriteHlsManifest(manifestText: String, baseUrl: HttpUrl, entry: StreamEntry): String {
        val out = StringBuilder(manifestText.length + 512)
        val lines = manifestText.split('\n')
        for (i in lines.indices) {
            val line = lines[i].trimEnd('\r')
            val trimmed = line.trim()
            if (trimmed.isEmpty()) {
                out.append('\n')
                continue
            }
            if (trimmed.startsWith('#')) {
                val rewrittenTag = HLS_URI_ATTR_REGEX.replace(line) { match ->
                    val rawAttrUri = match.groupValues[1]
                    val resolved = baseUrl.resolve(rawAttrUri)
                    if (resolved != null && (resolved.scheme == "http" || resolved.scheme == "https")) {
                        "URI=\"${encodeHlsProxyUrl(entry, resolved)}\""
                    } else {
                        match.value
                    }
                }
                out.append(rewrittenTag).append('\n')
            } else {
                val resolved = baseUrl.resolve(trimmed)
                if (resolved != null && (resolved.scheme == "http" || resolved.scheme == "https")) {
                    out.append(encodeHlsProxyUrl(entry, resolved)).append('\n')
                } else {
                    out.append(line).append('\n')
                }
            }
        }
        return out.toString()
    }

    private fun buildHlsTargetHeaders(entry: StreamEntry, targetUrl: String): Map<String, String> {
        if (isSameHost(entry.url, targetUrl)) {
            return entry.headers
        }
        return entry.headers.filterKeys { key ->
            val lower = key.lowercase(Locale.US)
            lower != "authorization" && lower != "cookie"
        }
    }

    private fun readBoundedBytes(stream: InputStream, maxBytes: Int): ByteArray {
        val baos = ByteArrayOutputStream(8192)
        val buf = ByteArray(16 * 1024)
        var total = 0
        while (true) {
            val read = stream.read(buf)
            if (read < 0) break
            if (read == 0) continue
            total += read
            if (total > maxBytes) {
                throw IOException("HLS manifest exceeded $maxBytes bytes")
            }
            baos.write(buf, 0, read)
        }
        return baos.toByteArray()
    }

    private fun serveHlsManifestResponse(output: OutputStream, entry: StreamEntry, res: okhttp3.Response) {
        val body = res.body
        val rawBytes = if (body != null) readBoundedBytes(body.byteStream(), MAX_HLS_MANIFEST_BYTES) else ByteArray(0)
        val rawText = String(rawBytes, Charsets.UTF_8)
        val payloadBytes = if (rawText.trimStart().startsWith("#EXTM3U")) {
            rewriteHlsManifest(rawText, res.request.url, entry).toByteArray(Charsets.UTF_8)
        } else {
            rawBytes
        }
        val outType = if (rawText.trimStart().startsWith("#EXTM3U")) {
            "application/vnd.apple.mpegurl; charset=utf-8"
        } else {
            res.header("Content-Type") ?: "application/octet-stream"
        }
        val hdr = "HTTP/1.1 200 OK\r\n" +
            "Content-Type: $outType\r\n" +
            "Content-Length: ${payloadBytes.size}\r\n" +
            "Accept-Ranges: none\r\n" +
            "Cache-Control: no-cache\r\n" +
            "Connection: close\r\n\r\n"
        output.write(hdr.toByteArray(Charsets.US_ASCII))
        if (payloadBytes.isNotEmpty()) {
            output.write(payloadBytes)
        }
        output.flush()
    }

    private fun proxyHlsTarget(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        targetUrl: String,
        method: String,
        rangeHeader: String?
    ) {
        val headers = buildHlsTargetHeaders(entry, targetUrl)
        var lastIo: IOException? = null
        for (attempt in 1..2) {
            val req = buildUpstreamRequest(targetUrl, headers, method, rangeHeader)
            val call = httpClient.newCall(req)
            var headersSent = false
            var clientWriteFailed = false
            try {
                call.execute().use { res ->
                    val status = res.code
                    val ct = res.header("Content-Type") ?: "video/mp2t"
                    if (method == "GET" && status in 200..299 && rangeHeader == null && isHlsManifestResponse(res.request.url, ct)) {
                        val body = res.body
                        val rawBytes = if (body != null) readBoundedBytes(body.byteStream(), MAX_HLS_MANIFEST_BYTES) else ByteArray(0)
                        val rawText = String(rawBytes, Charsets.UTF_8)
                        val payloadBytes = if (rawText.trimStart().startsWith("#EXTM3U")) {
                            rewriteHlsManifest(rawText, res.request.url, entry).toByteArray(Charsets.UTF_8)
                        } else {
                            rawBytes
                        }
                        val outType = if (rawText.trimStart().startsWith("#EXTM3U")) {
                            "application/vnd.apple.mpegurl; charset=utf-8"
                        } else {
                            res.header("Content-Type") ?: "application/octet-stream"
                        }
                        val hdr = "HTTP/1.1 200 OK\r\n" +
                            "Content-Type: $outType\r\n" +
                            "Content-Length: ${payloadBytes.size}\r\n" +
                            "Accept-Ranges: none\r\n" +
                            "Cache-Control: no-cache\r\n" +
                            "Connection: close\r\n\r\n"
                        try {
                            headersSent = true
                            output.write(hdr.toByteArray(Charsets.US_ASCII))
                            if (payloadBytes.isNotEmpty()) {
                                output.write(payloadBytes)
                            }
                            output.flush()
                        } catch (writeErr: IOException) {
                            clientWriteFailed = true
                            throw writeErr
                        }
                        return
                    }
                    val body = res.body
                    val respLen = body?.contentLength() ?: -1L
                    val crHeader = res.header("Content-Range")
                    val acceptRanges = res.header("Accept-Ranges")?.lowercase(Locale.US) == "bytes" || status == 206
                    try {
                        headersSent = true
                        writeResponseHeaders(
                            output = output,
                            status = status,
                            contentType = ct,
                            start = 0L,
                            endInclusive = -1L,
                            totalLength = -1L,
                            contentLength = respLen,
                            acceptRanges = acceptRanges,
                            rawContentRange = if (status == 206) crHeader else null
                        )
                    } catch (writeErr: IOException) {
                        clientWriteFailed = true
                        throw writeErr
                    }
                    if (method == "HEAD" || body == null || status >= 400) {
                        return
                    }
                    val stream = body.byteStream()
                    val buffer = ByteArray(IO_BUFFER_BYTES)
                    val flushTracker = BufferedFlushTracker()
                    while (!socket.isClosed && !socket.isOutputShutdown) {
                        val read = stream.read(buffer)
                        if (read < 0) break
                        if (read == 0) continue
                        try {
                            flushTracker.writeAndMaybeFlush(output, buffer, read)
                        } catch (writeErr: IOException) {
                            clientWriteFailed = true
                            throw writeErr
                        }
                    }
                    try {
                        output.flush()
                    } catch (writeErr: IOException) {
                        clientWriteFailed = true
                        throw writeErr
                    }
                    return
                }
            } catch (ioe: IOException) {
                lastIo = ioe
                try { call.cancel() } catch (_: Throwable) {}
                if (attempt == 1 && !headersSent && !clientWriteFailed && !socket.isClosed && !socket.isOutputShutdown) {
                    continue
                }
                throw ioe
            }
        }
        if (lastIo != null) throw lastIo
    }

    private fun handleClientSocket(socket: Socket) {
        try {
            socket.use { sock ->
                val input = BufferedInputStream(sock.getInputStream(), 8192)
                val output = BufferedOutputStream(sock.getOutputStream(), OUTPUT_BUFFER_BYTES)

                val requestLine = readHttpLine(input) ?: return
                val parts = requestLine.split(' ')
                if (parts.size < 2) return
                val method = parts[0].uppercase(Locale.US)
                val fullTarget = parts[1]
                val rawPath = fullTarget.substringBefore('?')
                val rawQuery = fullTarget.substringAfter('?', "")

                val reqHeaders = HashMap<String, String>()
                while (true) {
                    val line = readHttpLine(input) ?: break
                    if (line.isEmpty()) break
                    val colon = line.indexOf(':')
                    if (colon > 0) {
                        reqHeaders[line.substring(0, colon).trim().lowercase(Locale.US)] =
                            line.substring(colon + 1).trim()
                    }
                }
                // Timeout applies only while reading HTTP request headers; a paused
                // playback socket must not trigger SocketTimeoutException mid-pause.
                try { sock.soTimeout = 0 } catch (_: Throwable) {}

                if (!isValidLoopbackHost(reqHeaders["host"])) {
                    writeSimpleError(output, 403, "Forbidden")
                    return
                }

                if (!rawPath.startsWith(PATH_PREFIX)) {
                    writeSimpleError(output, 404, "Not Found")
                    return
                }
                val rel = rawPath.removePrefix(PATH_PREFIX)
                val segs = rel.split('/')
                if (segs.size < 2 || segs[0] != authToken) {
                    writeSimpleError(output, 403, "Forbidden")
                    return
                }
                val streamId = segs[1]
                val entry = synchronized(streams) { streams[streamId] }
                if (entry == null) {
                    writeSimpleError(output, 404, "Stream Not Found")
                    return
                }

                if (method == "OPTIONS") {
                    val resp = "HTTP/1.1 204 No Content\r\n" +
                        "Accept-Ranges: bytes\r\n" +
                        "Connection: close\r\n\r\n"
                    output.write(resp.toByteArray(Charsets.US_ASCII))
                    output.flush()
                    return
                }

                if (method != "GET" && method != "HEAD") {
                    writeSimpleError(output, 405, "Method Not Allowed")
                    return
                }

                val rangeHeader = reqHeaders["range"]
                if (segs.size >= 3 && segs[2] == "hls") {
                    val encodedTarget = extractQueryParam(rawQuery, "u")
                    val decodedUrl = decodeBase64Url(encodedTarget)
                    val parsedTarget = decodedUrl?.toHttpUrlOrNull()
                    if (parsedTarget == null || (parsedTarget.scheme != "http" && parsedTarget.scheme != "https")) {
                        writeSimpleError(output, 400, "Invalid HLS target")
                        return
                    }
                    proxyHlsTarget(sock, output, entry, parsedTarget.toString(), method, rangeHeader)
                    return
                }
                proxyStreamRequest(sock, output, entry, method, rangeHeader)
            }
        } catch (_: Throwable) {
            // Normal on client disconnect / fast VLC seek cancel
        }
    }

    private fun readHttpLine(input: InputStream): String? {
        val baos = ByteArrayOutputStream(128)
        while (true) {
            val b = input.read()
            if (b < 0) {
                return if (baos.size() == 0) null else baos.toString("ISO-8859-1")
            }
            if (b == '\n'.code) {
                val bytes = baos.toByteArray()
                val len = if (bytes.isNotEmpty() && bytes[bytes.size - 1] == '\r'.code.toByte()) {
                    bytes.size - 1
                } else {
                    bytes.size
                }
                return String(bytes, 0, len, Charsets.ISO_8859_1)
            }
            baos.write(b)
            if (baos.size() > 16 * 1024) return null
        }
    }

    private fun writeSimpleError(output: OutputStream, code: Int, message: String) {
        val body = message.toByteArray(Charsets.UTF_8)
        val hdr = "HTTP/1.1 $code $message\r\n" +
            "Content-Type: text/plain\r\n" +
            "Content-Length: ${body.size}\r\n" +
            "Connection: close\r\n\r\n"
        output.write(hdr.toByteArray(Charsets.US_ASCII))
        output.write(body)
        output.flush()
    }

    private fun parseRangeHeader(rangeHeader: String?, totalLength: Long): Pair<Long, Long?> {
        if (rangeHeader.isNullOrBlank()) return 0L to null
        val trimmed = rangeHeader.trim()
        if (!trimmed.startsWith("bytes=", ignoreCase = true)) return 0L to null
        val spec = trimmed.substring(6).substringBefore(',').trim()
        val dash = spec.indexOf('-')
        if (dash < 0) return 0L to null
        val startStr = spec.substring(0, dash).trim()
        val endStr = spec.substring(dash + 1).trim()
        if (startStr.isEmpty() && endStr.isNotEmpty()) {
            val suffix = endStr.toLongOrNull() ?: return 0L to null
            if (totalLength > 0 && suffix > 0) {
                val start = maxOf(0L, totalLength - suffix)
                return start to (totalLength - 1)
            }
            return 0L to null
        }
        val start = startStr.toLongOrNull() ?: 0L
        val end = if (endStr.isNotEmpty()) endStr.toLongOrNull() else null
        return maxOf(0L, start) to end
    }

    private fun parseTotalLength(contentRange: String?, contentLength: Long, start: Long, status: Int): Long {
        if (!contentRange.isNullOrBlank()) {
            val slash = contentRange.lastIndexOf('/')
            if (slash > 0) {
                val totalStr = contentRange.substring(slash + 1).trim()
                val total = totalStr.toLongOrNull()
                if (total != null && total > 0) return total
            }
        }
        if (status == 200 && contentLength > 0) return contentLength
        if (status == 206 && contentLength > 0 && start == 0L) return -1L
        return -1L
    }

    private fun isMediaStreamSuitableForParallel(contentType: String?, totalLength: Long): Boolean {
        val ct = (contentType ?: "").lowercase(Locale.US)
        if (ct.contains("mpegurl") || ct.contains("dash+xml") || ct.contains("text/") || ct.contains("json")) {
            return false
        }
        return totalLength >= MIN_PARALLEL_BYTES
    }

    private fun buildUpstreamRequest(url: String, headers: Map<String, String>, method: String, rangeSpec: String?): Request {
        val builder = Request.Builder().url(url).method(method, null)
        headers.forEach { (k, v) -> builder.header(k, v) }
        if (!rangeSpec.isNullOrBlank()) {
            builder.header("Range", rangeSpec)
        }
        // Prevent gzip on byte-range media transfers
        builder.header("Accept-Encoding", "identity")
        return builder.build()
    }

    private fun proxyStreamRequest(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        method: String,
        rawRangeHeader: String?
    ) {
        val cancelled = AtomicBoolean(false)
        val streamHandle = ActiveStreamHandle(cancelled)
        val urlState = getOrCreateUrlState(entry.url)
        val (reqStart, reqEnd) = parseRangeHeader(rawRangeHeader, urlState.totalLength)
        val remainingEstimate = if (reqEnd != null) {
            reqEnd - reqStart + 1
        } else if (urlState.totalLength > 0) {
            urlState.totalLength - reqStart
        } else {
            Long.MAX_VALUE
        }
        val isLargeStreamRequest = method == "GET" && remainingEstimate >= MIN_PARALLEL_BYTES
        if (isLargeStreamRequest) {
            val nowNs = System.nanoTime()
            activeLargeStreams.compute(entry.id) { _, existing ->
                val list = existing ?: mutableListOf()
                synchronized(list) {
                    val iter = list.iterator()
                    while (iter.hasNext()) {
                        val h = iter.next()
                        if (h.cancelled.get()) {
                            iter.remove()
                        } else if ((nowNs - h.lastWriteAtNs.get()) > STALE_LARGE_STREAM_NANOS) {
                            h.cancelled.set(true)
                            iter.remove()
                        }
                    }
                    while (list.size >= MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY) {
                        val oldest = list.removeAt(0)
                        oldest.cancelled.set(true)
                    }
                    list.add(streamHandle)
                }
                list
            }
        }
        try {
            proxyStreamRequestInner(
                socket = socket,
                output = output,
                entry = entry,
                method = method,
                rawRangeHeader = rawRangeHeader,
                urlState = urlState,
                reqStart = reqStart,
                reqEnd = reqEnd,
                cancelled = cancelled,
                streamHandle = streamHandle
            )
        } finally {
            if (isLargeStreamRequest) {
                activeLargeStreams.compute(entry.id) { _, existing ->
                    if (existing == null) return@compute null
                    synchronized(existing) {
                        existing.remove(streamHandle)
                        if (existing.isEmpty()) null else existing
                    }
                }
            }
        }
    }

    private fun proxyStreamRequestInner(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        method: String,
        rawRangeHeader: String?,
        urlState: UrlProbeState,
        reqStart: Long,
        reqEnd: Long?,
        cancelled: AtomicBoolean,
        streamHandle: ActiveStreamHandle
    ) {
        val touchClientWrite: () -> Unit = { streamHandle.lastWriteAtNs.set(System.nanoTime()) }
        // Route hosts requiring bounded Range chunks through the 16 MB async read-ahead
        // queue so chunk boundaries never stall VLC synchronously. Normal Range seeks always
        // open via streamSingleWithReadAhead first and upgrade to parallel only if starved.
        if (method == "GET" && urlState.totalLength > 0 && urlState.requiresBoundedRanges) {
            val clampedEnd = minOf(reqEnd ?: (urlState.totalLength - 1), urlState.totalLength - 1)
            val endInclusive = clampedEnd
            if (reqStart >= urlState.totalLength || reqStart > endInclusive) {
                writeRangeNotSatisfiable(output, urlState.totalLength)
                return
            }
            val remaining = endInclusive - reqStart + 1
            val outStatus = if (rawRangeHeader != null) 206 else 200
            writeResponseHeaders(
                output = output,
                status = outStatus,
                contentType = urlState.contentType,
                start = reqStart,
                endInclusive = endInclusive,
                totalLength = urlState.totalLength,
                contentLength = remaining
            )
            touchClientWrite()
            val boundedHostKey = resolveRequestTarget(entry, urlState).first
            val boundedUpgradePos = if (
                !isUnsuitable(urlState) &&
                isKnownSlowHost(boundedHostKey) &&
                isMediaStreamSuitableForParallel(urlState.contentType, urlState.totalLength) &&
                endInclusive >= reqStart &&
                (endInclusive - reqStart + 1) >= MIN_PARALLEL_BYTES &&
                hostLimitFor(boundedHostKey).get() > 1
            ) {
                reqStart
            } else {
                streamSingleWithReadAhead(
                    socket = socket,
                    output = output,
                    entry = entry,
                    initialCall = null,
                    initialResponse = null,
                    startPos = reqStart,
                    computedEnd = endInclusive,
                    totalLength = urlState.totalLength,
                    contentType = urlState.contentType,
                    acceptRanges = true,
                    urlState = urlState,
                    cancelled = cancelled,
                    onClientWrite = touchClientWrite
                )
            }
            if (boundedUpgradePos != null && !cancelled.get() && !socket.isClosed && endInclusive >= boundedUpgradePos) {
                executeParallelWithBufferedFallback(
                    socket = socket,
                    output = output,
                    entry = entry,
                    upgradePos = boundedUpgradePos,
                    streamEnd = endInclusive,
                    totalLength = urlState.totalLength,
                    contentType = urlState.contentType,
                    acceptRanges = true,
                    urlState = urlState,
                    cancelled = cancelled,
                    touchClientWrite = touchClientWrite
                )
                return
            }
            output.flush()
            return
        }

        // Initial request: ask for the requested range (or full stream from 0- if non-HLS GET)
        val (initUrl, initHeaders) = resolveRequestTarget(entry, urlState)
        val parsedInitUrl = initUrl.toHttpUrlOrNull()
        if (parsedInitUrl != null) {
            NetworkResilienceHelper.warmHostFamily(parsedInitUrl.host, parsedInitUrl.port)
        }
        val effectiveRange = rawRangeHeader ?: if (method == "GET" && !isLikelyHlsUrl(initUrl)) "bytes=0-" else null
        val openClient = if (method == "GET" && !isLikelyHlsUrl(initUrl)) mediaHttpClient else httpClient
        var call: Call? = null
        var headersSent = false
        try {
            val req = buildUpstreamRequest(initUrl, initHeaders, method, effectiveRange)
            call = openClient.newCall(req)
            var response = call.execute()
            if ((response.code == 401 || response.code == 403 || response.code == 404 || response.code == 410) && initUrl != entry.url) {
                response.close()
                urlState.resolvedUrl = null
                val retryReq = buildUpstreamRequest(entry.url, entry.headers, method, effectiveRange)
                call = openClient.newCall(retryReq)
                response = call.execute()
            }
            var probedBoundedOnOpen = false

            // Vega RangeFallback parity: if open-ended bytes=0- is rejected with 403, probe
            // bounded Range first so seeks stay range-capable; only drop Range if bounded fails too.
            if (response.code == 403 && effectiveRange == "bytes=0-") {
                response.close()
                val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
                val boundedReq = buildUpstreamRequest(
                    targetUrl,
                    targetHeaders,
                    method,
                    "bytes=0-${MAX_CHUNK_BYTES - 1}"
                )
                call = openClient.newCall(boundedReq)
                response = call.execute()
                if (response.code == 206) {
                    probedBoundedOnOpen = true
                } else if (response.code == 403) {
                    response.close()
                    val fallbackReq = buildUpstreamRequest(targetUrl, targetHeaders, method, null)
                    call = openClient.newCall(fallbackReq)
                    response = call.execute()
                }
            } else if (response.code == 403 && effectiveRange == null) {
                response.close()
                val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
                val fallbackReq = buildUpstreamRequest(targetUrl, targetHeaders, method, "bytes=0-${MAX_CHUNK_BYTES - 1}")
                call = openClient.newCall(fallbackReq)
                response = call.execute()
                if (response.code == 206) {
                    probedBoundedOnOpen = true
                }
            }

            response.use { res ->
                rememberResolvedUrl(entry, urlState, res)
                val status = res.code
                val ct = res.header("Content-Type") ?: "video/mp4"
                if (method == "GET" && status in 200..299 && rawRangeHeader == null && isHlsManifestResponse(res.request.url, ct)) {
                    urlState.contentType = "application/vnd.apple.mpegurl"
                    headersSent = true
                    serveHlsManifestResponse(output, entry, res)
                    return
                }
                urlState.contentType = ct
                val body = res.body
                val respLen = body?.contentLength() ?: -1L
                val crHeader = res.header("Content-Range")
                val acceptRanges = res.header("Accept-Ranges")?.lowercase(Locale.US) == "bytes" || status == 206
                val totalLength = parseTotalLength(crHeader, respLen, reqStart, status)
                if (totalLength > 0) {
                    urlState.totalLength = totalLength
                }

                if (probedBoundedOnOpen && status == 206 && totalLength > 0) {
                    urlState.requiresBoundedRanges = true
                }

                // Download-only hosts that ignore Range and return HTTP 200 OK from byte 0
                // would silently restart playback at 0:00 if forwarded raw. Skip small forward
                // seeks (+10s / +30s) cleanly to serve 206, or reject huge skips with 416.
                if (method == "GET" && rawRangeHeader != null && reqStart > 0 && status == 200) {
                    urlState.rangeUnsupported = true
                    markUnsuitable(urlState)
                    if (reqStart > MAX_NON_RANGE_SKIP_BYTES || body == null) {
                        writeRangeNotSatisfiable(output, totalLength)
                        return
                    }
                    val stream = body.byteStream()
                    val buffer = ByteArray(IO_BUFFER_BYTES)
                    var remainingSkip = reqStart
                    while (remainingSkip > 0L && !cancelled.get() && !socket.isClosed) {
                        val toRead = minOf(remainingSkip, buffer.size.toLong()).toInt()
                        val skipped = stream.read(buffer, 0, toRead)
                        if (skipped < 0) {
                            writeRangeNotSatisfiable(output, reqStart - remainingSkip)
                            return
                        }
                        remainingSkip -= skipped
                    }
                    val effectiveEnd = when {
                        reqEnd != null -> if (totalLength > 0) minOf(reqEnd, totalLength - 1) else reqEnd
                        totalLength > reqStart -> totalLength - 1
                        respLen > reqStart -> respLen - 1
                        else -> -1L
                    }
                    if (effectiveEnd in 0 until reqStart) {
                        writeRangeNotSatisfiable(output, totalLength)
                        return
                    }
                    val effectiveOutLen = if (effectiveEnd >= reqStart) effectiveEnd - reqStart + 1 else -1L
                    writeResponseHeaders(
                        output = output,
                        status = 206,
                        contentType = ct,
                        start = reqStart,
                        endInclusive = effectiveEnd,
                        totalLength = totalLength,
                        contentLength = effectiveOutLen,
                        acceptRanges = true,
                        rawContentRange = null
                    )
                    var leftToCopy = effectiveOutLen
                    val flushTracker = BufferedFlushTracker()
                    while (!cancelled.get() && !socket.isClosed) {
                        val maxRead = if (leftToCopy >= 0) minOf(leftToCopy, buffer.size.toLong()).toInt() else buffer.size
                        if (maxRead == 0) break
                        val read = stream.read(buffer, 0, maxRead)
                        if (read < 0) break
                        if (read == 0) continue
                        flushTracker.writeAndMaybeFlush(output, buffer, read)
                        if (leftToCopy >= 0) leftToCopy -= read
                    }
                    output.flush()
                    return
                }

                // Never emit unsolicited 206 Partial Content for a non-Range GET request.
                val outStatus = when {
                    rawRangeHeader == null && status == 206 -> 200
                    rawRangeHeader != null && status == 206 -> 206
                    else -> status
                }
                val rawEndClamped = reqEnd != null && totalLength > 0 && reqEnd >= totalLength
                val computedEnd = when {
                    reqEnd != null -> if (totalLength > 0) minOf(reqEnd, totalLength - 1) else reqEnd
                    totalLength > 0 -> totalLength - 1
                    respLen > 0 -> reqStart + respLen - 1
                    else -> -1L
                }
                if (rawRangeHeader != null && totalLength > 0 && (reqStart >= totalLength || (computedEnd in 0 until reqStart))) {
                    writeRangeNotSatisfiable(output, totalLength)
                    return
                }
                val expectedRequestedLen = if (computedEnd >= reqStart) (computedEnd - reqStart + 1) else -1L
                val unexpectedBounded206 =
                    status == 206 &&
                    totalLength > reqStart &&
                    respLen > 0 &&
                    expectedRequestedLen > 0 &&
                    respLen < expectedRequestedLen
                if ((probedBoundedOnOpen || unexpectedBounded206) && status == 206 && totalLength > 0 && respLen > 0) {
                    urlState.requiresBoundedRanges = true
                    urlState.boundedChunkBytes = respLen.coerceIn(FIRST_CHUNK_BYTES.toLong(), 8L * 1024L * 1024L)
                }
                val outLength = when {
                    status == 206 && totalLength > 0 && expectedRequestedLen > 0 -> expectedRequestedLen
                    status == 200 && totalLength <= 0 && respLen >= 0 -> respLen
                    (probedBoundedOnOpen || urlState.requiresBoundedRanges || unexpectedBounded206) && expectedRequestedLen > 0 -> expectedRequestedLen
                    rawEndClamped && expectedRequestedLen > 0 -> expectedRequestedLen
                    respLen >= 0 -> respLen
                    expectedRequestedLen > 0 -> expectedRequestedLen
                    else -> -1L
                }

                if (status == 200 && rawRangeHeader == null && !acceptRanges) {
                    urlState.rangeUnsupported = true
                }

                writeResponseHeaders(
                    output = output,
                    status = outStatus,
                    contentType = ct,
                    start = reqStart,
                    endInclusive = computedEnd,
                    totalLength = totalLength,
                    contentLength = outLength,
                    acceptRanges = acceptRanges,
                    rawContentRange = if (outStatus == 206 && !probedBoundedOnOpen && !unexpectedBounded206 && !urlState.requiresBoundedRanges && !rawEndClamped) crHeader else null
                )
                headersSent = true
                touchClientWrite()

                if (method == "HEAD" || body == null || status >= 400) {
                    return
                }

                val streamEnd = if (outLength > 0) (reqStart + outLength - 1) else computedEnd
                val hostKeyUrl = resolveRequestTarget(entry, urlState).first
                val skipSingleProbe =
                    !isLikelyHlsUrl(initUrl) &&
                        !isUnsuitable(urlState) &&
                        isKnownSlowHost(hostKeyUrl) &&
                        acceptRanges &&
                        totalLength > 0 &&
                        isMediaStreamSuitableForParallel(ct, totalLength) &&
                        streamEnd >= reqStart &&
                        (streamEnd - reqStart + 1) >= MIN_PARALLEL_BYTES &&
                        hostLimitFor(hostKeyUrl).get() > 1

                val upgradePos = if (skipSingleProbe) {
                    try { call.cancel() } catch (_: Throwable) {}
                    try { res.close() } catch (_: Throwable) {}
                    reqStart
                } else {
                    streamSingleWithReadAhead(
                        socket = socket,
                        output = output,
                        entry = entry,
                        initialCall = call,
                        initialResponse = res,
                        startPos = reqStart,
                        computedEnd = streamEnd,
                        totalLength = totalLength,
                        contentType = ct,
                        acceptRanges = acceptRanges,
                        urlState = urlState,
                        cancelled = cancelled,
                        onClientWrite = touchClientWrite
                    )
                }
                if (upgradePos != null && !cancelled.get() && !socket.isClosed && streamEnd >= upgradePos) {
                    executeParallelWithBufferedFallback(
                        socket = socket,
                        output = output,
                        entry = entry,
                        upgradePos = upgradePos,
                        streamEnd = streamEnd,
                        totalLength = totalLength,
                        contentType = ct,
                        acceptRanges = acceptRanges,
                        urlState = urlState,
                        cancelled = cancelled,
                        touchClientWrite = touchClientWrite
                    )
                    return
                }
                output.flush()
            }
        } catch (ioe: IOException) {
            cancelled.set(true)
            try { call?.cancel() } catch (_: Throwable) {}
            if (!headersSent && !socket.isClosed) {
                try { writeSimpleError(output, 502, "Bad Gateway") } catch (_: Throwable) {}
            }
        }
    }

    private fun executeParallelWithBufferedFallback(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        upgradePos: Long,
        streamEnd: Long,
        totalLength: Long,
        contentType: String,
        acceptRanges: Boolean,
        urlState: UrlProbeState,
        cancelled: AtomicBoolean,
        touchClientWrite: () -> Unit
    ) {
        val parallelCancel = AtomicBoolean(false)
        val parallelCursor = AtomicLong(upgradePos)
        val socketWriteFailed = AtomicBoolean(false)
        try {
            streamParallelChunks(
                socket = socket,
                output = output,
                entry = entry,
                startPos = upgradePos,
                endInclusive = streamEnd,
                urlState = urlState,
                cancelled = parallelCancel,
                parentCancelled = cancelled,
                deliveredPos = parallelCursor,
                socketWriteFailed = socketWriteFailed,
                onBeforeFirstWrite = {
                    urlState.parallel = true
                    touchClientWrite()
                    output.flush()
                },
                onClientWrite = touchClientWrite
            )
            return
        } catch (t: Throwable) {
            if (socketWriteFailed.get() || cancelled.get() || socket.isClosed || socket.isOutputShutdown) {
                if (!socket.isClosed && !cancelled.get()) {
                    markUnsuitable(urlState)
                }
                if (t is IOException) throw t
                throw IOException("Parallel upgrade stream failed", t)
            }
            // Recover seamlessly via buffered read-ahead from the last byte delivered to VLC.
            markUnsuitable(urlState)
            val resumePos = parallelCursor.get()
            if (resumePos <= streamEnd) {
                streamSingleWithReadAhead(
                    socket = socket,
                    output = output,
                    entry = entry,
                    initialCall = null,
                    initialResponse = null,
                    startPos = resumePos,
                    computedEnd = streamEnd,
                    totalLength = totalLength,
                    contentType = contentType,
                    acceptRanges = acceptRanges,
                    urlState = urlState,
                    cancelled = cancelled,
                    onClientWrite = touchClientWrite
                )
            }
        }
    }

    /**
     * Decouples upstream network reads from libVLC's loopback socket writes using a
     * 32 MB byte-bounded read-ahead queue (`READ_AHEAD_MAX_BYTES`), ensuring OkHttp
     * 8-16 KB TLS record reads accumulate full buffer headroom against mobile jitter.
     */
    private fun streamSingleWithReadAhead(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        initialCall: Call? = null,
        initialResponse: okhttp3.Response? = null,
        startPos: Long,
        computedEnd: Long,
        totalLength: Long,
        contentType: String,
        acceptRanges: Boolean,
        urlState: UrlProbeState,
        cancelled: AtomicBoolean,
        onClientWrite: (() -> Unit)? = null
    ): Long? {
        val queue = LinkedBlockingQueue<ReadAheadItem>()
        val queuedBytes = AtomicLong(0L)
        val queueLock = ReentrantLock()
        val spaceAvailable = queueLock.newCondition()
        val producerCancelled = AtomicBoolean(false)
        val activeCallRef = java.util.concurrent.atomic.AtomicReference<Call?>(initialCall)

        fun isStopped(): Boolean =
            producerCancelled.get() || cancelled.get() || socket.isClosed || socket.isOutputShutdown

        fun signalSpace() {
            queueLock.lock()
            try {
                spaceAvailable.signalAll()
            } finally {
                queueLock.unlock()
            }
        }

        fun enqueueItem(item: ReadAheadItem): Boolean {
            if (item !is ReadAheadItem.Data) {
                queue.add(item)
                return true
            }
            while (!isStopped()) {
                if (queuedBytes.get() < READ_AHEAD_MAX_BYTES) {
                    queuedBytes.addAndGet(item.bytes.size.toLong())
                    queue.add(item)
                    return true
                }
                queueLock.lock()
                try {
                    if (queuedBytes.get() >= READ_AHEAD_MAX_BYTES && !isStopped()) {
                        spaceAvailable.await(50, TimeUnit.MILLISECONDS)
                    }
                } catch (_: InterruptedException) {
                    return false
                } finally {
                    queueLock.unlock()
                }
            }
            return false
        }

        val producerFuture = connectionExecutor.submit {
            var activeResp: okhttp3.Response? = initialResponse
            var producerPos = startPos
            var measuredBytes = 0L
            var activeReadNanos = 0L
            var reconnects = 0
            var terminalSent = false
            val buffer = ByteArray(IO_BUFFER_BYTES)

            try {
                while (!isStopped() && (computedEnd < 0 || producerPos <= computedEnd)) {
                    val resp = activeResp
                    if (resp == null) {
                        val boundedCap = minOf(MAX_CHUNK_BYTES.toLong(), urlState.boundedChunkBytes)
                        val rangeSpec = if (urlState.requiresBoundedRanges && computedEnd >= producerPos) {
                            val chunkEnd = minOf(computedEnd, producerPos + boundedCap - 1)
                            "bytes=$producerPos-$chunkEnd"
                        } else if (computedEnd >= producerPos) {
                            "bytes=$producerPos-$computedEnd"
                        } else {
                            "bytes=$producerPos-"
                        }
                        val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
                        val req = buildUpstreamRequest(targetUrl, targetHeaders, "GET", rangeSpec)
                        val nextCall = mediaHttpClient.newCall(req)
                        activeCallRef.set(nextCall)
                        var nextResp = nextCall.execute()
                        if ((nextResp.code == 401 || nextResp.code == 403 || nextResp.code == 404 || nextResp.code == 410) && targetUrl != entry.url) {
                            nextResp.close()
                            urlState.resolvedUrl = null
                            val fallbackReq = buildUpstreamRequest(entry.url, entry.headers, "GET", rangeSpec)
                            val fallbackCall = mediaHttpClient.newCall(fallbackReq)
                            activeCallRef.set(fallbackCall)
                            nextResp = fallbackCall.execute()
                        }
                        if (nextResp.code != 206 && !(producerPos == 0L && nextResp.code == 200)) {
                            val code = nextResp.code
                            nextResp.close()
                            throw IOException("Upstream reconnect failed with status $code")
                        }
                        rememberResolvedUrl(entry, urlState, nextResp)
                        activeResp = nextResp
                        continue
                    }

                    val bodyStream = resp.body?.byteStream()
                    if (bodyStream == null) {
                        resp.close()
                        activeResp = null
                        if (reconnects >= MAX_UPSTREAM_RECONNECTS || computedEnd < producerPos || (!urlState.requiresBoundedRanges && (!acceptRanges || totalLength <= 0))) {
                            if (computedEnd >= producerPos && totalLength > 0) {
                                throw IOException("Empty body while streaming range ($producerPos/$computedEnd)")
                            }
                            break
                        }
                        reconnects += 1
                        continue
                    }

                    var shouldReconnect = false
                    var boundedChunkContinue = false
                    var pendingError: IOException? = null
                    try {
                        while (!isStopped() && (computedEnd < 0 || producerPos <= computedEnd)) {
                            val maxRead = if (computedEnd >= 0) {
                                minOf(buffer.size.toLong(), computedEnd - producerPos + 1).toInt()
                            } else {
                                buffer.size
                            }
                            if (maxRead <= 0) break

                            // Measure strictly upstream network read() latency (excluding queue backpressure).
                            val readStartNs = System.nanoTime()
                            val read = bodyStream.read(buffer, 0, maxRead)
                            val readElapsedNs = System.nanoTime() - readStartNs
                            if (read < 0) {
                                if (urlState.requiresBoundedRanges && computedEnd >= producerPos) {
                                    boundedChunkContinue = true
                                } else if (
                                    acceptRanges &&
                                    totalLength > 0 &&
                                    computedEnd >= producerPos
                                ) {
                                    if (reconnects < MAX_UPSTREAM_RECONNECTS) {
                                        shouldReconnect = true
                                    } else {
                                        pendingError = IOException("Upstream truncated early at $producerPos of $computedEnd")
                                    }
                                }
                                break
                            }
                            if (read == 0) continue

                            val copy = buffer.copyOf(read)
                            if (!enqueueItem(ReadAheadItem.Data(copy))) {
                                return@submit
                            }
                            producerPos += read
                            reconnects = 0

                            if (queuedBytes.get() <= READ_AHEAD_LOW_WATER_BYTES) {
                                measuredBytes += read
                                activeReadNanos += readElapsedNs
                            } else {
                                measuredBytes = 0L
                                activeReadNanos = 0L
                            }

                            val hostKeyUrl = resolveRequestTarget(entry, urlState).first
                            val canUpgradeNow =
                                !isUnsuitable(urlState) &&
                                    acceptRanges &&
                                    totalLength > 0 &&
                                    isMediaStreamSuitableForParallel(contentType, totalLength) &&
                                    computedEnd >= producerPos &&
                                    (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES &&
                                    hostLimitFor(hostKeyUrl).get() > 1

                            val sampleReady =
                                (measuredBytes >= MEASURE_MIN_BYTES && activeReadNanos >= MEASURE_MIN_NANOS) ||
                                    activeReadNanos >= FORCE_SAMPLE_NANOS
                            if (canUpgradeNow && sampleReady) {
                                val bytesPerSec = (measuredBytes * 1_000_000_000L) / maxOf(1L, activeReadNanos)
                                val bufferedNow = queuedBytes.get()
                                val shouldUpgrade =
                                    (bytesPerSec < SLOW_BYTES_PER_SECOND && bufferedNow <= READ_AHEAD_LOW_WATER_BYTES) ||
                                        (bytesPerSec < SEVERELY_STARVED_BYTES_PER_SECOND && bufferedNow <= READ_AHEAD_STARVED_BYTES)
                                if (shouldUpgrade && (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES) {
                                    markSlowHost(hostKeyUrl)
                                    try { activeCallRef.get()?.cancel() } catch (_: Throwable) {}
                                    terminalSent = enqueueItem(ReadAheadItem.UpgradeParallel(producerPos))
                                    return@submit
                                }
                                measuredBytes = 0L
                                activeReadNanos = 0L
                            }
                        }
                    } catch (ioe: IOException) {
                        if (!isStopped() && acceptRanges && totalLength > 0 && computedEnd >= producerPos && reconnects < MAX_UPSTREAM_RECONNECTS) {
                            shouldReconnect = true
                        } else {
                            pendingError = ioe
                        }
                    } finally {
                        try { resp.close() } catch (_: Throwable) {}
                        activeResp = null
                    }

                    if (pendingError != null) {
                        throw pendingError
                    }
                    if (boundedChunkContinue && !isStopped()) {
                        continue
                    }
                    if (shouldReconnect && !isStopped()) {
                        if (!urlState.requiresBoundedRanges) {
                            reconnects += 1
                            // Resume immediately on first drop since Range: bytes=$producerPos- picks up seamlessly;
                            // apply tiny pacing only if consecutive reconnects repeat back-to-back.
                            if (reconnects > 1) {
                                try { Thread.sleep(minOf(200L, 50L * reconnects)) } catch (_: InterruptedException) { break }
                            }
                        }
                        continue
                    }
                    break
                }
                if (!isStopped() && !terminalSent) {
                    terminalSent = enqueueItem(ReadAheadItem.Eof)
                }
            } catch (t: Throwable) {
                if (!isStopped() && !terminalSent) {
                    val ioErr = (t as? IOException) ?: IOException("Upstream producer failed: ${t.message}", t)
                    terminalSent = enqueueItem(ReadAheadItem.Error(ioErr))
                }
            } finally {
                if (isStopped()) {
                    try { activeCallRef.get()?.cancel() } catch (_: Throwable) {}
                }
                try { activeResp?.close() } catch (_: Throwable) {}
                if (!terminalSent && !isStopped()) {
                    enqueueItem(ReadAheadItem.Eof)
                }
            }
        }

        val flushTracker = BufferedFlushTracker(onClientWrite)
        try {
            while (!cancelled.get() && !socket.isClosed && !socket.isOutputShutdown) {
                val item = queue.poll(250, TimeUnit.MILLISECONDS)
                if (item == null) {
                    if (producerFuture.isDone && queue.isEmpty()) break
                    continue
                }
                when (item) {
                    is ReadAheadItem.Data -> {
                        val remainingQueued = queuedBytes.addAndGet(-item.bytes.size.toLong())
                        if (remainingQueued < READ_AHEAD_MAX_BYTES) {
                            signalSpace()
                        }
                        flushTracker.writeAndMaybeFlush(output, item.bytes, item.bytes.size)
                    }
                    is ReadAheadItem.UpgradeParallel -> {
                        output.flush()
                        return item.nextPos
                    }
                    is ReadAheadItem.Error -> {
                        throw item.error
                    }
                    is ReadAheadItem.Eof -> {
                        output.flush()
                        return null
                    }
                }
            }
            return null
        } finally {
            producerCancelled.set(true)
            try { activeCallRef.get()?.cancel() } catch (_: Throwable) {}
            producerFuture.cancel(true)
            queue.clear()
            queuedBytes.set(0L)
            signalSpace()
        }
    }

    private fun writeResponseHeaders(
        output: OutputStream,
        status: Int,
        contentType: String,
        start: Long,
        endInclusive: Long,
        totalLength: Long,
        contentLength: Long,
        acceptRanges: Boolean = true,
        rawContentRange: String? = null
    ) {
        val statusText = when (status) {
            200 -> "OK"
            206 -> "Partial Content"
            403 -> "Forbidden"
            404 -> "Not Found"
            416 -> "Range Not Satisfiable"
            else -> "Error"
        }
        val sb = StringBuilder(256)
        sb.append("HTTP/1.1 ").append(status).append(' ').append(statusText).append("\r\n")
        sb.append("Content-Type: ").append(contentType).append("\r\n")
        if (acceptRanges) {
            sb.append("Accept-Ranges: bytes\r\n")
        } else {
            sb.append("Accept-Ranges: none\r\n")
        }
        if (status == 206) {
            if (!rawContentRange.isNullOrBlank()) {
                sb.append("Content-Range: ").append(rawContentRange).append("\r\n")
            } else if (endInclusive >= start) {
                val totalPart = if (totalLength > 0) totalLength.toString() else "*"
                sb.append("Content-Range: bytes ").append(start).append('-').append(endInclusive)
                    .append('/').append(totalPart).append("\r\n")
            }
        }
        if (contentLength >= 0) {
            sb.append("Content-Length: ").append(contentLength).append("\r\n")
        }
        sb.append("Connection: close\r\n\r\n")
        output.write(sb.toString().toByteArray(Charsets.US_ASCII))
        output.flush()
    }

    private fun writeRangeNotSatisfiable(output: OutputStream, totalLength: Long) {
        val totalPart = if (totalLength > 0) totalLength.toString() else "*"
        val hdr = "HTTP/1.1 416 Range Not Satisfiable\r\n" +
            "Accept-Ranges: none\r\n" +
            "Content-Range: bytes */$totalPart\r\n" +
            "Content-Length: 0\r\n" +
            "Connection: close\r\n\r\n"
        output.write(hdr.toByteArray(Charsets.US_ASCII))
        output.flush()
    }

    private fun hostLimitFor(url: String): AtomicInteger {
        val host = url.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: "unknown"
        val atom = hostLimits.getOrPut(host) { AtomicInteger(MAX_CONNECTIONS) }
        val cur = atom.get()
        if (cur < MAX_CONNECTIONS) {
            val droppedAt = hostLimitDroppedAt[host] ?: 0L
            if (droppedAt > 0L && (System.nanoTime() - droppedAt) >= HOST_LIMIT_RECOVERY_NANOS) {
                if (atom.compareAndSet(cur, minOf(MAX_CONNECTIONS, cur + 1))) {
                    hostLimitDroppedAt[host] = System.nanoTime()
                }
            }
        }
        return atom
    }

    private fun isKnownSlowHost(url: String): Boolean {
        val host = url.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: return false
        val markedAt = slowParallelHosts[host] ?: return false
        if ((System.nanoTime() - markedAt) >= SLOW_HOST_TTL_NANOS) {
            slowParallelHosts.remove(host)
            return false
        }
        return true
    }

    private fun markSlowHost(url: String) {
        val host = url.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: return
        if (slowParallelHosts.size >= MAX_SLOW_HOSTS) {
            slowParallelHosts.clear()
        }
        slowParallelHosts[host] = System.nanoTime()
    }

    private fun disableParallelForHost(url: String, urlState: UrlProbeState) {
        val host = url.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: "unknown"
        val atom = hostLimits.getOrPut(host) { AtomicInteger(MAX_CONNECTIONS) }
        atom.set(1)
        hostLimitDroppedAt[host] = System.nanoTime()
        slowParallelHosts.remove(host)
        markUnsuitable(urlState)
    }

    private fun streamParallelChunks(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        startPos: Long,
        endInclusive: Long,
        urlState: UrlProbeState,
        cancelled: AtomicBoolean,
        parentCancelled: AtomicBoolean? = null,
        deliveredPos: AtomicLong? = null,
        socketWriteFailed: AtomicBoolean? = null,
        onBeforeFirstWrite: (() -> Unit)? = null,
        onClientWrite: (() -> Unit)? = null
    ) {
        if (startPos > endInclusive) return
        deliveredPos?.set(startPos)
        val inFlightCalls = ConcurrentHashMap.newKeySet<Call>()
        val futures = ArrayDeque<Future<ByteArray>>()
        var nextChunkStart = startPos
        val effectiveMaxChunk = if (urlState.requiresBoundedRanges) {
            minOf(MAX_PARALLEL_CHUNK_BYTES.toLong(), urlState.boundedChunkBytes).toInt().coerceAtLeast(1)
        } else {
            MAX_PARALLEL_CHUNK_BYTES
        }
        var chunkSize = minOf(FIRST_CHUNK_BYTES, effectiveMaxChunk)

        fun isAborted(): Boolean =
            cancelled.get() || (parentCancelled?.get() == true) || socket.isClosed || socket.isOutputShutdown

        fun submitNextChunk() {
            if (isAborted() || nextChunkStart > endInclusive) return
            val cStart = nextChunkStart
            val cEnd = minOf(endInclusive, cStart + chunkSize - 1)
            nextChunkStart = cEnd + 1
            chunkSize = minOf(effectiveMaxChunk, chunkSize * 2)

            val fut = workerExecutor.submit(Callable {
                fetchChunkBytes(entry, cStart, cEnd, cancelled, parentCancelled, inFlightCalls, urlState)
            })
            futures.addLast(fut)
        }

        try {
            // Start conservatively (up to 2 workers) so rapid seeks never flood upstream CDNs
            // with concurrent Range bursts before the first chunk succeeds.
            val hostKeyUrl = resolveRequestTarget(entry, urlState).first
            val initialConcurrency = maxOf(1, minOf(2, hostLimitFor(hostKeyUrl).get()))
            for (i in 0 until initialConcurrency) {
                submitNextChunk()
            }
            var firstWriteDone = false
            while (futures.isNotEmpty() && !isAborted()) {
                val fut = futures.removeFirst()
                // Top up sliding window before blocking on fut.get/output.write, keeping total in-flight <= limit
                val limit = maxOf(1, hostLimitFor(resolveRequestTarget(entry, urlState).first).get())
                val maxQueued = if (firstWriteDone) maxOf(0, limit - 1) else maxOf(0, minOf(2, limit) - 1)
                while (futures.size < maxQueued && nextChunkStart <= endInclusive) {
                    submitNextChunk()
                }
                var bytes: ByteArray? = null
                while (!isAborted()) {
                    try {
                        bytes = fut.get(250, TimeUnit.MILLISECONDS)
                        break
                    } catch (_: TimeoutException) {
                        // Poll cancellation every 250ms so superseded seeks cancel promptly.
                    }
                }
                if (bytes == null || isAborted()) break
                try {
                    if (!firstWriteDone) {
                        firstWriteDone = true
                        onBeforeFirstWrite?.invoke()
                    }
                    output.write(bytes)
                    onClientWrite?.invoke()
                    output.flush()
                    deliveredPos?.addAndGet(bytes.size.toLong())
                    while (futures.size < limit && nextChunkStart <= endInclusive) {
                        submitNextChunk()
                    }
                } catch (writeErr: IOException) {
                    socketWriteFailed?.set(true)
                    throw writeErr
                }
            }
            try {
                output.flush()
            } catch (writeErr: IOException) {
                socketWriteFailed?.set(true)
                throw writeErr
            }
        } catch (t: Throwable) {
            cancelled.set(true)
            throw t
        } finally {
            cancelled.set(true)
            inFlightCalls.forEach { try { it.cancel() } catch (_: Throwable) {} }
            futures.forEach { try { it.cancel(true) } catch (_: Throwable) {} }
        }
    }

    private fun fetchChunkBytes(
        entry: StreamEntry,
        start: Long,
        end: Long,
        cancelled: AtomicBoolean,
        parentCancelled: AtomicBoolean?,
        inFlightCalls: MutableSet<Call>,
        urlState: UrlProbeState
    ): ByteArray {
        val expectedLen = (end - start + 1).toInt()
        var lastErr: IOException? = null
        fun isReqCancelled(): Boolean = cancelled.get() || (parentCancelled?.get() == true)
        for (attempt in 1..MAX_CHUNK_ATTEMPTS) {
            if (isReqCancelled()) throw IOException("Proxy request cancelled")
            val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
            val req = buildUpstreamRequest(targetUrl, targetHeaders, "GET", "bytes=$start-$end")
            val call = parallelHttpClient.newCall(req)
            inFlightCalls.add(call)
            try {
                call.execute().use { res ->
                    if ((res.code == 401 || res.code == 403 || res.code == 404 || res.code == 410) && targetUrl != entry.url) {
                        urlState.resolvedUrl = null
                        throw IOException("Resolved CDN URL rejected (${res.code}), retrying origin")
                    }
                    if (res.code == 429 || res.code == 503 || res.code == 403) {
                        disableParallelForHost(targetUrl, urlState)
                        throw ParallelFallbackException("Upstream rejected parallel chunk (${res.code})")
                    }
                    if (res.code != 206) {
                        if (res.code == 200) {
                            markUnsuitable(urlState)
                        }
                        throw IOException("Unexpected range status ${res.code}")
                    }
                    rememberResolvedUrl(entry, urlState, res)
                    val body = res.body ?: throw IOException("Empty chunk body")
                    val bytes = body.bytes()
                    if (bytes.size < expectedLen) {
                        throw IOException("Truncated chunk: received ${bytes.size} of $expectedLen bytes")
                    }
                    if (bytes.size > expectedLen) {
                        return bytes.copyOfRange(0, expectedLen)
                    }
                    return bytes
                }
            } catch (pfe: ParallelFallbackException) {
                throw pfe
            } catch (e: IOException) {
                lastErr = e
                if (isReqCancelled()) throw e
                if (attempt < MAX_CHUNK_ATTEMPTS) {
                    try { Thread.sleep(250L * attempt) } catch (_: InterruptedException) { throw e }
                }
            } finally {
                inFlightCalls.remove(call)
            }
        }
        throw lastErr ?: IOException("Chunk download failed")
    }
}

class LocalStreamProxyPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        listOf(LocalStreamProxyModule(reactContext))

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}
