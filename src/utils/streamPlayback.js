/**
 * Shared playback/gateway URL helpers.
 *
 * These were previously duplicated (and subtly divergent) in
 * `PlayerScreen/playerHelpers`, `StreamListScreen` and `InlineStreamList`.
 * The canonical gateway implementations live in `playerHelpers` and are
 * unit-tested (`wifiLoopbackAndTimeoutResilience.test.js`); this module
 * re-exports them so every entry point resolves gateway URLs identically.
 */
import {
    GATEWAY_HOST_KEY,
    EMBEDDED_GATEWAY_HOST,
    LOCAL_GATEWAY_HOST_PATTERN,
    parseGatewayTarget,
    buildGatewayTorrentUrl,
    normalizeGatewayHost,
    resolvePlayableUrl,
} from '../screens/player/playerHelpers';

export {
    GATEWAY_HOST_KEY,
    EMBEDDED_GATEWAY_HOST,
    parseGatewayTarget,
    buildGatewayTorrentUrl,
    normalizeGatewayHost,
    resolvePlayableUrl,
};

export const EMBEDDED_GATEWAY_TARGET = EMBEDDED_GATEWAY_HOST;
export const LOOPBACK_HOST_PATTERN = LOCAL_GATEWAY_HOST_PATTERN;

export const rewriteLoopbackUrl = (rawUrl, replacementHost) => {
    if (!rawUrl || !replacementHost) return rawUrl;
    try {
        const parsed = new URL(rawUrl);
        if (!LOOPBACK_HOST_PATTERN.test(parsed.hostname)) return rawUrl;
        parsed.hostname = replacementHost;
        return parsed.toString();
    } catch (_) { return rawUrl; }
};

/**
 * Extracts short technical badges (10-Bit, HEVC, HDR, DV, Atmos, …) from a
 * stream title. Shared so Home (InlineStreamList) and the full StreamList
 * screen never disagree on the badges they render.
 */
export const extractStreamSpecs = (title) => {
    if (!title || typeof title !== 'string') return [];
    const specs = [];
    const upper = title.toUpperCase();
    if (upper.includes('10BIT') || upper.includes('10-BIT')) specs.push('10-Bit');
    if (upper.includes('HEVC') || upper.includes('X265') || upper.includes('H.265') || upper.includes('H265')) specs.push('HEVC');
    if (upper.includes('HDR10+') || upper.includes('HDR10') || upper.includes('HDR')) specs.push('HDR');
    if (upper.includes('DOLBY VISION') || upper.includes('DV') || upper.includes('DOVI')) specs.push('DV');
    if (upper.includes('ATMOS')) specs.push('Atmos');
    else if (upper.includes('DDP5.1') || upper.includes('DDP 5.1') || upper.includes('DD5.1') || upper.includes('DD 5.1') || upper.includes('5.1')) specs.push('5.1 Audio');
    if (upper.includes('DUAL AUDIO') || upper.includes('DUAL-AUDIO')) specs.push('Dual Audio');
    else if (upper.includes('MULTI AUDIO') || upper.includes('MULTI-AUDIO')) specs.push('Multi Audio');
    return specs;
};

export const checkGatewayReachable = async (host, port) => {
    let timer = null;
    try {
        const formattedHost = typeof host === 'string' && host.includes(':') && !host.startsWith('[')
            ? `[${host}]`
            : host;
        const controller = new AbortController();
        timer = setTimeout(() => controller.abort(), 2500);
        const resp = await fetch(`http://${formattedHost}:${port}/api/health`, { signal: controller.signal });
        return Boolean(resp && resp.ok);
    } catch {
        return false;
    } finally {
        if (timer) clearTimeout(timer);
    }
};
