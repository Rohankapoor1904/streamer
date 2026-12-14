package com.rohan.admclone

import android.content.Context
import android.net.wifi.WifiManager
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
import java.net.Inet4Address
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
        private const val SLOW_BYTES_PER_SECOND = 1_800_000L
        private const val MEASURE_MIN_NANOS = 2_000_000_000L
        private const val MEASURE_MIN_BYTES = 512L * 1024L
        private const val MIN_PARALLEL_BYTES = 12L * 1024L * 1024L
        private const val FIRST_CHUNK_BYTES = 512 * 1024
        private const val MAX_CHUNK_BYTES = 2 * 1024 * 1024
        private const val IO_BUFFER_BYTES = 128 * 1024
        private const val OUTPUT_BUFFER_BYTES = 64 * 1024
        private const val FLUSH_SMALL_READ_BYTES = 16 * 1024
        private const val READ_AHEAD_MAX_CHUNKS = 128
        private const val MAX_UPSTREAM_RECONNECTS = 5
        private const val MAX_CHUNK_ATTEMPTS = 4
        private const val MAX_NON_RANGE_SKIP_BYTES = 48L * 1024L * 1024L
        private const val HOST_LIMIT_RECOVERY_NANOS = 60_000_000_000L
        private const val UNSUITABLE_EXPIRY_NANOS = 60_000_000_000L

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
        @Volatile var rangeUnsupported: Boolean = false
        @Volatile var totalLength: Long = -1L
        @Volatile var contentType: String = "video/mp4"
    }

    private sealed class ReadAheadItem {
        class Data(val bytes: ByteArray) : ReadAheadItem()
        class UpgradeParallel(val nextPos: Long) : ReadAheadItem()
        class Error(val error: IOException) : ReadAheadItem()
        object Eof : ReadAheadItem()
    }

    private class BufferedFlushTracker {
        private var firstWriteFlushed = false
        private var unflushedBytes = 0

        fun writeAndMaybeFlush(output: OutputStream, buffer: ByteArray, length: Int) {
            output.write(buffer, 0, length)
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
    private val activeLargeStreams = ConcurrentHashMap<String, AtomicBoolean>()
    private val hostLimits = ConcurrentHashMap<String, AtomicInteger>()
    private val hostLimitDroppedAt = ConcurrentHashMap<String, Long>()
    private val wifiLockGuard = Any()
    @Volatile private var highPerfWifiLock: WifiManager.WifiLock? = null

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

    // Prefer IPv4 first on Wi-Fi networks where IPv6 routes are throttled/stalled,
    // keeping IPv6 addresses immediately behind as fallback.
    private val ipv4PreferredDns = object : Dns {
        override fun lookup(hostname: String): List<InetAddress> {
            val all = Dns.SYSTEM.lookup(hostname)
            if (all.size <= 1) return all
            val v4 = ArrayList<InetAddress>(all.size)
            val v6 = ArrayList<InetAddress>(all.size)
            for (addr in all) {
                if (addr is Inet4Address) v4.add(addr) else v6.add(addr)
            }
            if (v4.isEmpty() || v6.isEmpty()) return all
            return v4 + v6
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

    private val httpClient: OkHttpClient by lazy {
        OkHttpClientProvider.getOkHttpClient().newBuilder()
            .dispatcher(buildProxyDispatcher())
            .connectionPool(ConnectionPool(24, 5, TimeUnit.MINUTES))
            .dns(ipv4PreferredDns)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(45, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .pingInterval(20, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .retryOnConnectionFailure(true)
            .build()
    }

    // Force HTTP/1.1 on parallel Range workers so each worker uses its own TCP socket
    // instead of multiplexing all Range chunks down one congested HTTP/2 socket.
    private val parallelHttpClient: OkHttpClient by lazy {
        httpClient.newBuilder()
            .protocols(listOf(Protocol.HTTP_1_1))
            .build()
    }

    private fun acquireHighPerfWifiLock() {
        synchronized(wifiLockGuard) {
            try {
                if (highPerfWifiLock == null) {
                    val wm = reactApplicationContext.applicationContext
                        .getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
                    @Suppress("DEPRECATION")
                    val lock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "AdmStreamProxyWifiLock")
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

    override fun getName(): String = "LocalStreamProxyModule"

    override fun invalidate() {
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
            activeLargeStreams.remove(key)?.set(true)
            var removedEntry: StreamEntry? = null
            val isEmptyAfter = synchronized(streams) {
                removedEntry = streams.remove(key)
                streams.isEmpty()
            }
            removedEntry?.let { removeUrlStateIfUnused(it.url) }
            if (isEmptyAfter) {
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
        activeLargeStreams.values.forEach { it.set(true) }
        activeLargeStreams.clear()
        synchronized(streams) {
            streams.clear()
        }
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

    private fun handleClientSocket(socket: Socket) {
        try {
            socket.use { sock ->
                val input = BufferedInputStream(sock.getInputStream(), 8192)
                val output = BufferedOutputStream(sock.getOutputStream(), OUTPUT_BUFFER_BYTES)

                val requestLine = readHttpLine(input) ?: return
                val parts = requestLine.split(' ')
                if (parts.size < 2) return
                val method = parts[0].uppercase(Locale.US)
                val rawPath = parts[1].substringBefore('?')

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
            val prev = activeLargeStreams.put(entry.id, cancelled)
            if (prev != null && prev !== cancelled) {
                prev.set(true)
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
                cancelled = cancelled
            )
        } finally {
            if (isLargeStreamRequest) {
                activeLargeStreams.remove(entry.id, cancelled)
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
        cancelled: AtomicBoolean
    ) {
        // If a previous open already detected slow single-socket throttling on this URL,
        // start large range requests in parallel right away.
        val limit = hostLimitFor(entry.url).get()
        val unsuitableNow = isUnsuitable(urlState)
        if (
            method == "GET" &&
            urlState.totalLength > 0 &&
            (urlState.requiresBoundedRanges || (!unsuitableNow && urlState.parallel && limit > 1))
        ) {
            val clampedEnd = minOf(reqEnd ?: (urlState.totalLength - 1), urlState.totalLength - 1)
            val endInclusive = clampedEnd
            if (reqStart >= urlState.totalLength || reqStart > endInclusive) {
                writeRangeNotSatisfiable(output, urlState.totalLength)
                return
            }
            val remaining = endInclusive - reqStart + 1
            val outStatus = if (rawRangeHeader != null) 206 else 200
            if (!unsuitableNow && urlState.parallel && limit > 1 && remaining >= MIN_PARALLEL_BYTES) {
                writeResponseHeaders(
                    output = output,
                    status = outStatus,
                    contentType = urlState.contentType,
                    start = reqStart,
                    endInclusive = endInclusive,
                    totalLength = urlState.totalLength,
                    contentLength = remaining
                )
                var wroteParallel = false
                try {
                    streamParallelChunks(
                        socket = socket,
                        output = output,
                        entry = entry,
                        startPos = reqStart,
                        endInclusive = endInclusive,
                        urlState = urlState,
                        cancelled = cancelled,
                        onBeforeFirstWrite = { wroteParallel = true }
                    )
                    return
                } catch (t: Throwable) {
                    if (cancelled.get() || socket.isClosed || wroteParallel) {
                        if (!socket.isClosed && !cancelled.get()) {
                            markUnsuitable(urlState)
                        }
                        if (t is IOException) throw t
                        throw IOException("Parallel stream failed", t)
                    }
                    // First parallel chunk failed before any bytes were sent — fall back to single-socket Range.
                    markUnsuitable(urlState)
                    streamSingleRangeFallback(socket, output, entry, reqStart, endInclusive, cancelled)
                    return
                }
            }
            if (urlState.requiresBoundedRanges) {
                writeResponseHeaders(
                    output = output,
                    status = outStatus,
                    contentType = urlState.contentType,
                    start = reqStart,
                    endInclusive = endInclusive,
                    totalLength = urlState.totalLength,
                    contentLength = remaining
                )
                streamBoundedChunks(
                    socket = socket,
                    output = output,
                    entry = entry,
                    startPos = reqStart,
                    endInclusive = endInclusive,
                    cancelled = cancelled
                )
                return
            }
        }

        // Initial request: ask for the requested range (or full stream from 0- if none)
        val effectiveRange = rawRangeHeader ?: if (method == "GET") "bytes=0-" else null
        var call: Call? = null
        var headersSent = false
        try {
            val req = buildUpstreamRequest(entry.url, entry.headers, method, effectiveRange)
            call = httpClient.newCall(req)
            var response = call.execute()
            var probedBoundedOnOpen = false

            // Vega RangeFallback parity: if open-ended bytes=0- is rejected with 403, probe
            // bounded Range first so seeks stay range-capable; only drop Range if bounded fails too.
            if (response.code == 403 && effectiveRange == "bytes=0-") {
                response.close()
                val boundedReq = buildUpstreamRequest(
                    entry.url,
                    entry.headers,
                    method,
                    "bytes=0-${MAX_CHUNK_BYTES - 1}"
                )
                call = httpClient.newCall(boundedReq)
                response = call.execute()
                if (response.code == 206) {
                    probedBoundedOnOpen = true
                } else if (response.code == 403) {
                    response.close()
                    val fallbackReq = buildUpstreamRequest(entry.url, entry.headers, method, null)
                    call = httpClient.newCall(fallbackReq)
                    response = call.execute()
                }
            } else if (response.code == 403 && effectiveRange == null) {
                response.close()
                val fallbackReq = buildUpstreamRequest(entry.url, entry.headers, method, "bytes=0-${MAX_CHUNK_BYTES - 1}")
                call = httpClient.newCall(fallbackReq)
                response = call.execute()
                if (response.code == 206) {
                    probedBoundedOnOpen = true
                }
            }

            response.use { res ->
                val status = res.code
                val ct = res.header("Content-Type") ?: "video/mp4"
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
                val outLength = when {
                    (probedBoundedOnOpen || urlState.requiresBoundedRanges) && totalLength > reqStart && computedEnd >= reqStart -> (computedEnd - reqStart + 1)
                    rawEndClamped && computedEnd >= reqStart -> (computedEnd - reqStart + 1)
                    respLen >= 0 -> respLen
                    computedEnd >= reqStart -> (computedEnd - reqStart + 1)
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
                    rawContentRange = if (outStatus == 206 && !probedBoundedOnOpen && !urlState.requiresBoundedRanges && !rawEndClamped) crHeader else null
                )
                headersSent = true

                if (method == "HEAD" || body == null || status >= 400) {
                    return
                }

                val upgradePos = streamSingleWithReadAhead(
                    socket = socket,
                    output = output,
                    entry = entry,
                    initialCall = call,
                    initialResponse = res,
                    startPos = reqStart,
                    computedEnd = computedEnd,
                    totalLength = totalLength,
                    contentType = ct,
                    acceptRanges = acceptRanges,
                    urlState = urlState,
                    cancelled = cancelled
                )
                if (upgradePos != null && !cancelled.get() && !socket.isClosed && computedEnd >= upgradePos) {
                    var wroteParallel = false
                    val parallelCancel = AtomicBoolean(false)
                    try {
                        streamParallelChunks(
                            socket = socket,
                            output = output,
                            entry = entry,
                            startPos = upgradePos,
                            endInclusive = computedEnd,
                            urlState = urlState,
                            cancelled = parallelCancel,
                            parentCancelled = cancelled,
                            onBeforeFirstWrite = {
                                wroteParallel = true
                                urlState.parallel = true
                                output.flush()
                            }
                        )
                        return
                    } catch (t: Throwable) {
                        if (wroteParallel || cancelled.get() || socket.isClosed) {
                            if (!socket.isClosed && !cancelled.get()) {
                                markUnsuitable(urlState)
                            }
                            if (t is IOException) throw t
                            throw IOException("Parallel upgrade stream failed", t)
                        }
                        // Parallel upgrade failed before sending any bytes: continue seamlessly
                        // from upgradePos on a fresh single-socket Range request without dropping VLC.
                        markUnsuitable(urlState)
                        streamSingleRangeFallback(socket, output, entry, upgradePos, computedEnd, cancelled)
                        return
                    }
                }
                if (urlState.requiresBoundedRanges && computedEnd >= reqStart && !cancelled.get() && !socket.isClosed) {
                    // Initial bounded probe ended at MAX_CHUNK_BYTES; remaining bytes streamed cleanly if needed.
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

    /**
     * Decouples upstream network reads from libVLC's loopback socket writes using a bounded
     * 16 MB read-ahead queue (`READ_AHEAD_MAX_CHUNKS * 128 KB`).
     *
     * Benefits:
     *  1. Upstream keeps downloading smoothly when VLC pauses reads briefly (buffer full or pause).
     *  2. Throughput measurement tracks true upstream `stream.read()` speed instead of VLC
     *     playback backpressure, preventing false-positive parallel downgrades.
     *  3. Mid-stream upstream EOF/socket drops transparently reconnect via `Range: bytes=pos-end`
     *     without tearing down VLC's loopback TCP socket.
     *
     * Returns the byte offset to upgrade to parallel streaming at, or `null` when complete.
     */
    private fun streamSingleWithReadAhead(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        initialCall: Call?,
        initialResponse: okhttp3.Response,
        startPos: Long,
        computedEnd: Long,
        totalLength: Long,
        contentType: String,
        acceptRanges: Boolean,
        urlState: UrlProbeState,
        cancelled: AtomicBoolean
    ): Long? {
        val queue = LinkedBlockingQueue<ReadAheadItem>(READ_AHEAD_MAX_CHUNKS)
        val producerCancelled = AtomicBoolean(false)
        val activeCallRef = java.util.concurrent.atomic.AtomicReference<Call?>(initialCall)

        fun isStopped(): Boolean =
            producerCancelled.get() || cancelled.get() || socket.isClosed || socket.isOutputShutdown

        fun enqueueItem(item: ReadAheadItem): Boolean {
            while (!isStopped()) {
                if (queue.offer(item, 200, TimeUnit.MILLISECONDS)) {
                    return true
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
                while (!isStopped()) {
                    val resp = activeResp
                    if (resp == null) {
                        val rangeSpec = if (urlState.requiresBoundedRanges && computedEnd >= producerPos) {
                            val chunkEnd = minOf(computedEnd, producerPos + MAX_CHUNK_BYTES - 1)
                            "bytes=$producerPos-$chunkEnd"
                        } else if (computedEnd >= producerPos) {
                            "bytes=$producerPos-$computedEnd"
                        } else {
                            "bytes=$producerPos-"
                        }
                        val req = buildUpstreamRequest(entry.url, entry.headers, "GET", rangeSpec)
                        val nextCall = httpClient.newCall(req)
                        activeCallRef.set(nextCall)
                        val nextResp = nextCall.execute()
                        if (nextResp.code != 206 && !(producerPos == 0L && nextResp.code == 200)) {
                            val code = nextResp.code
                            nextResp.close()
                            throw IOException("Upstream reconnect failed with status $code")
                        }
                        activeResp = nextResp
                        continue
                    }

                    val bodyStream = resp.body?.byteStream()
                    if (bodyStream == null) {
                        resp.close()
                        activeResp = null
                        if (!acceptRanges || totalLength <= 0 || computedEnd < producerPos || reconnects >= MAX_UPSTREAM_RECONNECTS) {
                            break
                        }
                        reconnects += 1
                        continue
                    }

                    var shouldReconnect = false
                    var pendingError: IOException? = null
                    try {
                        while (!isStopped()) {
                            val readStartNs = System.nanoTime()
                            val read = bodyStream.read(buffer)
                            val readElapsedNs = System.nanoTime() - readStartNs
                            if (read < 0) {
                                // Check whether upstream closed early before reaching computedEnd
                                if (urlState.requiresBoundedRanges && computedEnd >= producerPos) {
                                    shouldReconnect = true
                                } else if (
                                    acceptRanges &&
                                    totalLength > 0 &&
                                    computedEnd >= producerPos &&
                                    reconnects < MAX_UPSTREAM_RECONNECTS
                                ) {
                                    shouldReconnect = true
                                }
                                break
                            }
                            if (read == 0) continue

                            val copy = buffer.copyOf(read)
                            if (!enqueueItem(ReadAheadItem.Data(copy))) {
                                return@submit
                            }
                            producerPos += read
                            measuredBytes += read
                            activeReadNanos += readElapsedNs
                            reconnects = 0

                            val canUpgradeNow =
                                !isUnsuitable(urlState) &&
                                    !urlState.requiresBoundedRanges &&
                                    acceptRanges &&
                                    totalLength > 0 &&
                                    isMediaStreamSuitableForParallel(contentType, totalLength) &&
                                    (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES &&
                                    hostLimitFor(entry.url).get() > 1

                            if (canUpgradeNow && measuredBytes >= MEASURE_MIN_BYTES && activeReadNanos >= MEASURE_MIN_NANOS) {
                                val bytesPerSec = (measuredBytes * 1_000_000_000L) / maxOf(1L, activeReadNanos)
                                if (bytesPerSec < SLOW_BYTES_PER_SECOND && (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES) {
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
                    if (shouldReconnect && !isStopped()) {
                        if (!urlState.requiresBoundedRanges) {
                            reconnects += 1
                            try { Thread.sleep(250L * reconnects) } catch (_: InterruptedException) { break }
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
                try { activeResp?.close() } catch (_: Throwable) {}
                if (!terminalSent && !isStopped()) {
                    enqueueItem(ReadAheadItem.Eof)
                }
            }
        }

        val flushTracker = BufferedFlushTracker()
        try {
            while (!cancelled.get() && !socket.isClosed && !socket.isOutputShutdown) {
                val item = queue.poll(250, TimeUnit.MILLISECONDS)
                if (item == null) {
                    if (producerFuture.isDone && queue.isEmpty()) break
                    continue
                }
                when (item) {
                    is ReadAheadItem.Data -> {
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

    private fun streamBoundedChunks(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        startPos: Long,
        endInclusive: Long,
        cancelled: AtomicBoolean
    ) {
        var cursor = startPos
        val buffer = ByteArray(IO_BUFFER_BYTES)
        val flushTracker = BufferedFlushTracker()
        while (cursor <= endInclusive && !cancelled.get() && !socket.isClosed) {
            val chunkEnd = minOf(endInclusive, cursor + MAX_CHUNK_BYTES - 1)
            val req = buildUpstreamRequest(entry.url, entry.headers, "GET", "bytes=$cursor-$chunkEnd")
            val call = httpClient.newCall(req)
            try {
                call.execute().use { res ->
                    if (res.code != 206) {
                        throw IOException("Bounded range chunk failed with status ${res.code}")
                    }
                    val stream = res.body?.byteStream() ?: throw IOException("Empty bounded chunk body")
                    var remainingInChunk = chunkEnd - cursor + 1
                    while (remainingInChunk > 0 && !cancelled.get() && !socket.isClosed) {
                        val toRead = minOf(remainingInChunk, buffer.size.toLong()).toInt()
                        val read = stream.read(buffer, 0, toRead)
                        if (read < 0) break
                        if (read == 0) continue
                        flushTracker.writeAndMaybeFlush(output, buffer, read)
                        cursor += read
                        remainingInChunk -= read
                    }
                    if (remainingInChunk > 0) {
                        throw IOException("Bounded chunk truncated early")
                    }
                }
            } catch (e: IOException) {
                cancelled.set(true)
                try { call.cancel() } catch (_: Throwable) {}
                throw e
            }
        }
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

    private fun lowerHostLimit(url: String): Int {
        val host = url.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: "unknown"
        val atom = hostLimitFor(url)
        hostLimitDroppedAt[host] = System.nanoTime()
        while (true) {
            val cur = atom.get()
            if (cur <= 1) return 1
            val next = maxOf(1, cur / 2)
            if (atom.compareAndSet(cur, next)) return next
        }
    }

    private fun streamSingleRangeFallback(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        startPos: Long,
        endInclusive: Long,
        cancelled: AtomicBoolean
    ) {
        var cursor = startPos
        var reconnects = 0
        val buffer = ByteArray(IO_BUFFER_BYTES)
        val flushTracker = BufferedFlushTracker()
        while (!cancelled.get() && !socket.isClosed) {
            val rangeSpec = if (endInclusive >= cursor) "bytes=$cursor-$endInclusive" else "bytes=$cursor-"
            val req = buildUpstreamRequest(entry.url, entry.headers, "GET", rangeSpec)
            val call = httpClient.newCall(req)
            try {
                call.execute().use { res ->
                    if (res.code != 206 && !(cursor == 0L && res.code == 200)) {
                        throw IOException("Fallback range failed with status ${res.code}")
                    }
                    val stream = res.body?.byteStream() ?: throw IOException("Empty fallback body")
                    while (!cancelled.get() && !socket.isClosed) {
                        val read = stream.read(buffer)
                        if (read < 0) break
                        if (read == 0) continue
                        flushTracker.writeAndMaybeFlush(output, buffer, read)
                        cursor += read
                        reconnects = 0
                    }
                }
                if (endInclusive < 0 || cursor > endInclusive || cancelled.get() || socket.isClosed) {
                    output.flush()
                    return
                }
                if (reconnects >= MAX_UPSTREAM_RECONNECTS) {
                    throw IOException("Fallback range truncated at $cursor of $endInclusive")
                }
                reconnects += 1
                try { Thread.sleep(250L * reconnects) } catch (_: InterruptedException) { return }
            } catch (e: IOException) {
                try { call.cancel() } catch (_: Throwable) {}
                if (cancelled.get() || socket.isClosed || reconnects >= MAX_UPSTREAM_RECONNECTS || endInclusive < cursor) {
                    cancelled.set(true)
                    throw e
                }
                reconnects += 1
                try { Thread.sleep(250L * reconnects) } catch (_: InterruptedException) { return }
            }
        }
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
        onBeforeFirstWrite: (() -> Unit)? = null
    ) {
        if (startPos > endInclusive) return
        val inFlightCalls = ConcurrentHashMap.newKeySet<Call>()
        val futures = ArrayDeque<Future<ByteArray>>()
        var nextChunkStart = startPos
        var chunkSize = FIRST_CHUNK_BYTES

        fun isAborted(): Boolean =
            cancelled.get() || (parentCancelled?.get() == true) || socket.isClosed || socket.isOutputShutdown

        fun submitNextChunk() {
            if (isAborted() || nextChunkStart > endInclusive) return
            val cStart = nextChunkStart
            val cEnd = minOf(endInclusive, cStart + chunkSize - 1)
            nextChunkStart = cEnd + 1
            chunkSize = minOf(MAX_CHUNK_BYTES, chunkSize * 2)

            val fut = workerExecutor.submit(Callable {
                fetchChunkBytes(entry, cStart, cEnd, cancelled, parentCancelled, inFlightCalls, urlState)
            })
            futures.addLast(fut)
        }

        try {
            // Start conservatively (up to 2 workers) so rapid seeks never flood upstream CDNs
            // with concurrent Range bursts before the first chunk succeeds.
            val initialConcurrency = maxOf(1, minOf(2, hostLimitFor(entry.url).get()))
            for (i in 0 until initialConcurrency) {
                submitNextChunk()
            }
            var firstWriteDone = false
            while (futures.isNotEmpty() && !isAborted()) {
                val fut = futures.removeFirst()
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
                if (!firstWriteDone) {
                    firstWriteDone = true
                    onBeforeFirstWrite?.invoke()
                }
                output.write(bytes)
                output.flush()
                // Keep sliding window topped up only while host hasn't been throttled to 1
                val limit = maxOf(1, hostLimitFor(entry.url).get())
                while (futures.size < limit && nextChunkStart <= endInclusive) {
                    submitNextChunk()
                }
            }
            output.flush()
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
            val req = buildUpstreamRequest(entry.url, entry.headers, "GET", "bytes=$start-$end")
            val call = parallelHttpClient.newCall(req)
            inFlightCalls.add(call)
            try {
                call.execute().use { res ->
                    if (res.code == 429 || res.code == 503) {
                        lowerHostLimit(entry.url)
                        Thread.sleep(300L * attempt)
                        throw IOException("Upstream rate limited (${res.code})")
                    }
                    if (res.code != 206) {
                        if (res.code == 200) {
                            markUnsuitable(urlState)
                        }
                        throw IOException("Unexpected range status ${res.code}")
                    }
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
