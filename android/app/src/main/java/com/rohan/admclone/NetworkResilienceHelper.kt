package com.rohan.admclone

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import com.bumptech.glide.Glide
import com.bumptech.glide.integration.okhttp3.OkHttpUrlLoader
import com.bumptech.glide.load.model.GlideUrl
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import com.facebook.react.modules.network.ReactCookieJarContainer
import expo.modules.image.okhttp.GlideUrlWrapper
import expo.modules.image.okhttp.GlideUrlWrapperLoader
import okhttp3.Cache
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.Dispatcher
import okhttp3.Dns
import okhttp3.EventListener
import okhttp3.OkHttpClient
import okhttp3.Protocol
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.Socket
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * Shared 5G/Wi-Fi network resilience utilities for React Native Networking,
 * Glide/expo-image, LocalStreamProxyModule, and ProviderHttpModule.
 *
 * Key design invariants for OkHttp 4.9.x on Android 5G & dual-stack Wi-Fi:
 *  1. OkHttp 4.9 does NOT support RFC 8305 Happy Eyeballs (`fastFallback`), so it
 *     connects addresses sequentially. Putting IPv6 first unconditionally on 5G
 *     carriers causes 8-15s stalls or Path-MTU blackholes on dual-stack CDNs
 *     that work cleanly over IPv4 / 464XLAT (`allLinkAddresses`). We therefore
 *     prefer IPv4 first whenever any non-loopback IPv4 route exists (native OR
 *     464XLAT), flip to IPv6 first on pure IPv6-only networks (zero IPv4 routes),
 *     AND adapt per-host via `EventListener.connectFailed` feedback.
 *  2. Never attach duplicate OkHttp `Cache` objects to the same `http-cache`
 *     directory across multiple clients (causes `DiskLruCache` lock contention).
 *  3. Never configure aggressive HTTP/2 `pingInterval` on large media/download
 *     clients, where saturated cellular queues delay PONG frames and cause
 *     false-positive connection teardowns.
 *  4. Only evict `ConnectionPool` and DNS cache when the active `Network`
 *     handle or its interface IP addresses actually change — NOT on routine 5G
 *     `onLinkPropertiesChanged` RDNSS/metric updates.
 */
object NetworkResilienceHelper {

    private const val DNS_CACHE_TTL_NANOS = 45_000_000_000L
    private const val FAMILY_OVERRIDE_TTL_NANOS = 600_000_000_000L
    private const val HAPPY_EYEBALLS_V6_HEADSTART_MS = 150L
    private const val HAPPY_EYEBALLS_CONNECT_TIMEOUT_MS = 1200
    private const val MAX_DNS_CACHE_ENTRIES = 256
    private const val MAX_FAMILY_OVERRIDES = 256

    private val happyEyeballsExecutor = Executors.newCachedThreadPool { r ->
        Thread(r, "AdmHappyEyeballs").apply { isDaemon = true }
    }
    private val inFlightWarmHosts = ConcurrentHashMap.newKeySet<String>()

    private enum class PreferredFamily {
        IPV4_FIRST,
        IPV6_FIRST
    }

    private data class DnsCacheEntry(
        val addresses: List<InetAddress>,
        val resolvedAtNs: Long
    )

    private data class FamilyOverrideEntry(
        val family: PreferredFamily,
        val updatedAtNs: Long
    )

    private val sharedDnsCache = ConcurrentHashMap<String, DnsCacheEntry>()
    private val hostFamilyOverrides = ConcurrentHashMap<String, FamilyOverrideEntry>()
    private val sharedPools = LinkedHashSet<ConnectionPool>()
    private val networkCallbackRegistered = AtomicBoolean(false)

    class NetworkChangeFilter(initialNetwork: Network? = null, initialLp: LinkProperties? = null) {
        private val lock = Any()
        private var activeHandle: Long = initialNetwork?.networkHandle ?: -1L
        private var activeIpSignature: String = buildIpSignature(initialLp)

        fun shouldEvictOnAvailable(network: Network, cm: ConnectivityManager?): Boolean {
            val handle = network.networkHandle
            val sig = buildIpSignature(try { cm?.getLinkProperties(network) } catch (_: Throwable) { null })
            synchronized(lock) {
                val prev = activeHandle
                val prevSig = activeIpSignature
                activeHandle = handle
                if (sig.isNotEmpty()) activeIpSignature = sig
                if (prev < 0L) return false
                return prev != handle || (sig.isNotEmpty() && prevSig.isNotEmpty() && sig != prevSig)
            }
        }

        fun shouldEvictOnLost(network: Network): Boolean {
            val handle = network.networkHandle
            synchronized(lock) {
                if (activeHandle >= 0L && activeHandle != handle) return false
                activeHandle = -1L
                activeIpSignature = ""
                return true
            }
        }

        fun shouldEvictOnLinkPropertiesChanged(network: Network, lp: LinkProperties): Boolean {
            val handle = network.networkHandle
            val newSig = buildIpSignature(lp)
            if (newSig.isEmpty()) return false
            synchronized(lock) {
                if (activeHandle >= 0L && activeHandle != handle) return false
                val prevSig = activeIpSignature
                activeHandle = handle
                activeIpSignature = newSig
                return prevSig.isNotEmpty() && prevSig != newSig
            }
        }
    }

    @Volatile private var glideConfigured = false
    @Volatile private var imageClientInstance: OkHttpClient? = null
    @Volatile private var rnClientInstance: OkHttpClient? = null
    @Volatile private var rnSharedCache: Cache? = null

    fun isClatIpv4Address(addr: Inet4Address): Boolean {
        val raw = addr.address
        if (raw.size != 4) return false
        val b0 = raw[0].toInt() and 0xFF
        val b1 = raw[1].toInt() and 0xFF
        val b2 = raw[2].toInt() and 0xFF
        val b3 = raw[3].toInt() and 0xFF
        // RFC 7335 IPv4 Service Continuity Prefix (192.0.0.0/29) used by Android 464XLAT
        return b0 == 192 && b1 == 0 && b2 == 0 && (b3 and 0xF8) == 0
    }

    private fun extractInterfaceIps(lp: LinkProperties): List<InetAddress> {
        val out = ArrayList<InetAddress>(lp.linkAddresses.size + 4)
        for (la in lp.linkAddresses) {
            la.address?.let { out.add(it) }
        }
        return out
    }

    private fun hasIpv4RouteEntry(lp: LinkProperties): Boolean {
        for (route in lp.routes) {
            val destAddr = route.destination.address
            val gw = route.gateway
            if (destAddr is Inet4Address && !destAddr.isLoopbackAddress) return true
            if (gw is Inet4Address && !gw.isLoopbackAddress && !gw.isAnyLocalAddress) return true
        }
        return false
    }

    fun buildIpSignature(lp: LinkProperties?): String {
        if (lp == null) return ""
        return extractInterfaceIps(lp)
            .asSequence()
            .filter { !it.isLoopbackAddress && !it.isLinkLocalAddress }
            .mapNotNull { it.hostAddress }
            .sorted()
            .joinToString(",")
    }

    fun createNetworkChangeFilter(cm: ConnectivityManager? = null): NetworkChangeFilter {
        return try {
            val active = cm?.activeNetwork
            val lp = if (active != null) cm.getLinkProperties(active) else null
            NetworkChangeFilter(active, lp)
        } catch (_: Throwable) {
            NetworkChangeFilter()
        }
    }

    /**
     * Returns true when the active network exposes any usable IPv4 address or route
     * (native IPv4 OR Android 464XLAT route). Only pure IPv6-only networks with zero
     * IPv4 addresses/routes return false so DNS flips to IPv6 first.
     */
    fun hasNativeIpv4Route(context: Context): Boolean {
        return try {
            val cm = context.applicationContext
                .getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
            val net = cm.activeNetwork ?: return true
            val lp = cm.getLinkProperties(net) ?: return true

            var hasAnyIpv4 = hasIpv4RouteEntry(lp)
            var hasGlobalIpv6 = false
            for (addr in extractInterfaceIps(lp)) {
                if (addr is Inet4Address && !addr.isLoopbackAddress && !addr.isLinkLocalAddress) {
                    hasAnyIpv4 = true
                } else if (addr is Inet6Address && !addr.isLoopbackAddress && !addr.isLinkLocalAddress) {
                    hasGlobalIpv6 = true
                }
            }
            if (hasAnyIpv4) return true
            !hasGlobalIpv6
        } catch (_: Throwable) {
            true
        }
    }

    fun isWifiTransportActive(context: Context): Boolean {
        return try {
            val cm = context.applicationContext
                .getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
            val net = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(net) ?: return false
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
        } catch (_: Throwable) {
            false
        }
    }

    fun isClatActiveOnCellular(context: Context): Boolean {
        return try {
            val cm = context.applicationContext
                .getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
            val net = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(net) ?: return false
            if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return false
            val lp = cm.getLinkProperties(net) ?: return false
            extractInterfaceIps(lp).any { it is Inet4Address && isClatIpv4Address(it) }
        } catch (_: Throwable) {
            false
        }
    }

    /**
     * Port-exact RFC 8305 Happy Eyeballs TCP race for OkHttp 4.9.x dual-stack hosts:
     * tries IPv6 with a 150ms head-start (avoiding 464XLAT NAT64 when carrier IPv6
     * is healthy) and concurrently races IPv4 if IPv6 hasn't connected in 150ms,
     * caching the empirically fastest family per host for 10 minutes.
     */
    fun warmHostFamily(hostname: String?, port: Int) {
        val key = hostname?.lowercase(Locale.US)?.takeIf { it.isNotBlank() } ?: return
        if (port !in 1..65535) return
        val existing = hostFamilyOverrides[key]
        if (existing != null && (System.nanoTime() - existing.updatedAtNs) < FAMILY_OVERRIDE_TTL_NANOS) {
            return
        }
        if (!inFlightWarmHosts.add(key)) return
        try {
            val addrs = try {
                Dns.SYSTEM.lookup(hostname)
            } catch (_: Throwable) {
                return
            }
            val v6 = addrs.firstOrNull { it is Inet6Address } ?: return
            val v4 = addrs.firstOrNull { it is Inet4Address } ?: return

            val winner = AtomicReference<PreferredFamily?>(null)
            val v6Done = CountDownLatch(1)
            val overallDone = CountDownLatch(1)

            fun tryProbe(addr: InetAddress, family: PreferredFamily) {
                val sock = Socket()
                try {
                    sock.connect(InetSocketAddress(addr, port), HAPPY_EYEBALLS_CONNECT_TIMEOUT_MS)
                    if (winner.compareAndSet(null, family)) {
                        overallDone.countDown()
                    }
                } catch (_: Throwable) {
                } finally {
                    try { sock.close() } catch (_: Throwable) {}
                    if (family == PreferredFamily.IPV6_FIRST) {
                        v6Done.countDown()
                    }
                }
            }

            val v6Fut = happyEyeballsExecutor.submit { tryProbe(v6, PreferredFamily.IPV6_FIRST) }
            // Wait up to 150ms for IPv6 SYN-ACK (or immediate failure) before launching IPv4
            v6Done.await(HAPPY_EYEBALLS_V6_HEADSTART_MS, TimeUnit.MILLISECONDS)
            val v4Fut = if (winner.get() == null) {
                happyEyeballsExecutor.submit { tryProbe(v4, PreferredFamily.IPV4_FIRST) }
            } else {
                null
            }

            if (winner.get() == null) {
                overallDone.await(HAPPY_EYEBALLS_CONNECT_TIMEOUT_MS.toLong(), TimeUnit.MILLISECONDS)
            }
            v6Fut.cancel(true)
            v4Fut?.cancel(true)

            val chosen = winner.get() ?: return
            if (hostFamilyOverrides.size >= MAX_FAMILY_OVERRIDES) {
                hostFamilyOverrides.clear()
            }
            hostFamilyOverrides[key] = FamilyOverrideEntry(chosen, System.nanoTime())
            sharedDnsCache.remove(key)
        } catch (_: Throwable) {
        } finally {
            inFlightWarmHosts.remove(key)
        }
    }

    fun recordConnectFailed(hostname: String?, failedAddr: InetAddress?) {
        val host = hostname?.lowercase(Locale.US)?.takeIf { it.isNotBlank() } ?: return
        val addr = failedAddr ?: return
        val nowNs = System.nanoTime()
        val nextPref = if (addr is Inet4Address) {
            PreferredFamily.IPV6_FIRST
        } else {
            PreferredFamily.IPV4_FIRST
        }
        if (hostFamilyOverrides.size >= MAX_FAMILY_OVERRIDES) {
            hostFamilyOverrides.clear()
        }
        hostFamilyOverrides[host] = FamilyOverrideEntry(nextPref, nowNs)
        sharedDnsCache.remove(host)
    }

    fun orderAddressesForNetwork(
        context: Context,
        raw: List<InetAddress>,
        hostname: String? = null
    ): List<InetAddress> {
        if (raw.size <= 1) return raw
        val v4 = ArrayList<InetAddress>(raw.size)
        val v6 = ArrayList<InetAddress>(raw.size)
        for (addr in raw) {
            if (addr is Inet4Address) v4.add(addr) else v6.add(addr)
        }
        if (v4.isEmpty() || v6.isEmpty()) return raw

        val key = hostname?.lowercase(Locale.US)
        val override = key?.let { hostFamilyOverrides[it] }
        if (override != null) {
            if ((System.nanoTime() - override.updatedAtNs) < FAMILY_OVERRIDE_TTL_NANOS) {
                return if (override.family == PreferredFamily.IPV6_FIRST) v6 + v4 else v4 + v6
            }
            hostFamilyOverrides.remove(key)
        }

        return if (hasNativeIpv4Route(context)) v4 + v6 else v6 + v4
    }

    fun createEventListenerFactory(onConnectFailureHost: ((String) -> Unit)? = null): EventListener.Factory {
        return EventListener.Factory {
            object : EventListener() {
                override fun connectFailed(
                    call: Call,
                    inetSocketAddress: InetSocketAddress,
                    proxy: Proxy,
                    protocol: Protocol?,
                    ioe: IOException
                ) {
                    val host = call.request().url.host
                    recordConnectFailed(host, inetSocketAddress.address)
                    onConnectFailureHost?.invoke(host.lowercase(Locale.US))
                }
            }
        }
    }

    private fun registerPoolForEviction(context: Context, pool: ConnectionPool) {
        synchronized(sharedPools) {
            sharedPools.add(pool)
        }
        if (networkCallbackRegistered.compareAndSet(false, true)) {
            try {
                val cm = context.applicationContext
                    .getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                if (cm == null) {
                    networkCallbackRegistered.set(false)
                    return
                }
                val changeFilter = createNetworkChangeFilter(cm)

                cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                    override fun onAvailable(network: Network) {
                        if (changeFilter.shouldEvictOnAvailable(network, cm)) {
                            evictAll()
                        }
                    }

                    override fun onLost(network: Network) {
                        if (changeFilter.shouldEvictOnLost(network)) {
                            evictAll()
                        }
                    }

                    override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
                        if (changeFilter.shouldEvictOnLinkPropertiesChanged(network, linkProperties)) {
                            evictAll()
                        }
                    }
                })
            } catch (_: Throwable) {
                networkCallbackRegistered.set(false)
            }
        }
    }

    private fun evictAll() {
        sharedDnsCache.clear()
        hostFamilyOverrides.clear()
        val poolsCopy = synchronized(sharedPools) { sharedPools.toList() }
        for (pool in poolsCopy) {
            try {
                pool.evictAll()
            } catch (_: Throwable) {
            }
        }
    }

    fun createDns(context: Context): Dns = object : Dns {
        override fun lookup(hostname: String): List<InetAddress> {
            val key = hostname.lowercase(Locale.US)
            val nowNs = System.nanoTime()
            val cached = sharedDnsCache[key]
            if (cached != null && (nowNs - cached.resolvedAtNs) < DNS_CACHE_TTL_NANOS) {
                return cached.addresses
            }
            val ordered = orderAddressesForNetwork(context, Dns.SYSTEM.lookup(hostname), key)
            if (sharedDnsCache.size >= MAX_DNS_CACHE_ENTRIES) {
                sharedDnsCache.clear()
            }
            sharedDnsCache[key] = DnsCacheEntry(ordered, nowNs)
            return ordered
        }
    }

    private fun getOrCreateSharedRnClient(context: Context): OkHttpClient {
        rnClientInstance?.let { return it }
        synchronized(this) {
            rnClientInstance?.let { return it }
            val appContext = context.applicationContext
            val pool = ConnectionPool(16, 45, TimeUnit.SECONDS)
            registerPoolForEviction(appContext, pool)
            val cache = rnSharedCache ?: Cache(File(appContext.cacheDir, "http-cache"), 10L * 1024L * 1024L).also {
                rnSharedCache = it
            }
            val client = OkHttpClient.Builder()
                .dispatcher(Dispatcher().apply {
                    maxRequests = 64
                    maxRequestsPerHost = 16
                })
                .connectionPool(pool)
                .dns(createDns(appContext))
                .eventListenerFactory(createEventListenerFactory())
                .connectTimeout(12, TimeUnit.SECONDS)
                .readTimeout(30, TimeUnit.SECONDS)
                .writeTimeout(30, TimeUnit.SECONDS)
                .retryOnConnectionFailure(true)
                .cookieJar(ReactCookieJarContainer())
                .cache(cache)
                .build()
            rnClientInstance = client
            return client
        }
    }

    fun installReactNativeHttpFactory(context: Context) {
        val appContext = context.applicationContext
        OkHttpClientProvider.setOkHttpClientFactory(OkHttpClientFactory {
            getOrCreateSharedRnClient(appContext)
        })
    }

    private fun getSharedImageClient(context: Context): OkHttpClient {
        imageClientInstance?.let { return it }
        synchronized(this) {
            imageClientInstance?.let { return it }
            val appContext = context.applicationContext
            val pool = ConnectionPool(16, 45, TimeUnit.SECONDS)
            registerPoolForEviction(appContext, pool)
            val created = OkHttpClient.Builder()
                .dispatcher(Dispatcher().apply {
                    maxRequests = 64
                    maxRequestsPerHost = 16
                })
                .connectionPool(pool)
                .dns(createDns(appContext))
                .eventListenerFactory(createEventListenerFactory())
                .connectTimeout(10, TimeUnit.SECONDS)
                .readTimeout(25, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                .retryOnConnectionFailure(true)
                .build()
            imageClientInstance = created
            return created
        }
    }

    fun installGlideHttpClient(context: Context) {
        if (glideConfigured) return
        try {
            val appContext = context.applicationContext
            val client = getSharedImageClient(appContext)
            val registry = Glide.get(appContext).registry
            registry.replace(
                GlideUrl::class.java,
                InputStream::class.java,
                OkHttpUrlLoader.Factory(client)
            )
            registry.replace(
                GlideUrlWrapper::class.java,
                InputStream::class.java,
                GlideUrlWrapperLoader.Factory(client)
            )
            glideConfigured = true
        } catch (_: Throwable) {
        }
    }
}
