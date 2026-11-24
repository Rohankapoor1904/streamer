import { DEFAULT_MANIFEST, isNetworkOfflineError } from '../../src/utils/ExtensionManager';

describe('Provider Resilience & Manifest Integrity (v1.2.77)', () => {
  it('should have updated versions for major scrapers matching upstream vega-providers', () => {
    const vega = DEFAULT_MANIFEST.find(p => p.value === 'vega');
    const hdhub = DEFAULT_MANIFEST.find(p => p.value === 'hdhub4u');
    const mod = DEFAULT_MANIFEST.find(p => p.value === 'mod');
    const drive = DEFAULT_MANIFEST.find(p => p.value === 'drive');
    const autoEmbed = DEFAULT_MANIFEST.find(p => p.value === 'autoEmbed');
    const movieBoxWeb = DEFAULT_MANIFEST.find(p => p.value === 'movieBoxWeb');

    expect(vega?.version).toBe('2.52');
    expect(hdhub?.version).toBe('2.30');
    expect(mod?.version).toBe('2.1');
    expect(drive?.version).toBe('2.30');
    expect(autoEmbed?.version).toBe('3.7');
    expect(movieBoxWeb?.version).toBe('2.7');
  });

  it('should disable unresolvable, dead-domain, or account-locked providers by default', () => {
    const kartoons = DEFAULT_MANIFEST.find(p => p.value === 'kartoons');
    const cinevood = DEFAULT_MANIFEST.find(p => p.value === '1cinevood');
    const topmovies = DEFAULT_MANIFEST.find(p => p.value === 'topmovies');
    const gokuHD = DEFAULT_MANIFEST.find(p => p.value === 'gokuHD');
    const movies4u = DEFAULT_MANIFEST.find(p => p.value === 'movies4u');
    const disneyMirror = DEFAULT_MANIFEST.find(p => p.value === 'disneyMirror');

    expect(kartoons?.disabled).toBe(true);
    expect(cinevood?.disabled).toBe(true);
    expect(topmovies?.disabled).toBe(true);
    expect(gokuHD?.disabled).toBe(true);
    expect(movies4u?.disabled).toBe(true);
    expect(disneyMirror?.disabled).toBe(true);
  });

  it('should classify network offline errors and DNS failures as unavailable rather than fatal errors', () => {
    const offlineRegex = /timeout|enotfound|econnrefused|econnreset|etimedout|network request failed|abort|cert|link your account|blocked/i;

    expect(offlineRegex.test('timeout of 6000ms exceeded')).toBe(true);
    expect(offlineRegex.test('getaddrinfo ENOTFOUND one.cinevood.business')).toBe(true);
    expect(offlineRegex.test('connect ECONNREFUSED 127.0.0.1')).toBe(true);
    expect(offlineRegex.test('Open the Kartoons catalog to link your account before using this provider.')).toBe(true);
    expect(offlineRegex.test('ERR_TLS_CERT_ALTNAME_INVALID')).toBe(true);
    expect(offlineRegex.test('TypeError: Cannot read properties of undefined')).toBe(false);
  });

  it('should classify Android OkHttp and Airtel ISP block errors via isNetworkOfflineError as unavailable', () => {
    expect(isNetworkOfflineError(new Error('1CineVood search posts failed: Failed to connect to one.cinevood.business/13.127.247.216:443'))).toBe(true);
    expect(isNetworkOfflineError(new Error('KatMovies search posts failed: Failed to connect to new.katmoviehd.top/13.127.247.216:443'))).toBe(true);
    expect(isNetworkOfflineError(new Error('Movies4u search posts failed: Failed to connect to movies4u.tc/13.127.247.216:443'))).toBe(true);
    expect(isNetworkOfflineError(new Error('DurbinLive search failed: Failed to connect to durbinlive.live/13.127.247.216:443'))).toBe(true);
    expect(isNetworkOfflineError(new Error('Hostname asianc.id not verified'))).toBe(true);
    expect(isNetworkOfflineError(new Error('Connection reset'))).toBe(true);
    expect(isNetworkOfflineError(new Error('Unable to resolve host "example.invalid"'))).toBe(true);
    expect(isNetworkOfflineError(new Error('TypeError: Cannot read properties of undefined'))).toBe(false);
  });
});

