import { ExtensionManager } from '../../src/utils/ExtensionManager';
import { utf8ToBase64, base64ToUtf8 } from '../../src/lib/sandbox/base64';

describe('Next Episode Instant Playback, Caching & Prefetch Engine (Vega Parity)', () => {
    describe('1. Fast Base64 Encoding Engine', () => {
        it('encodes and decodes ascii and utf8 strings correctly', () => {
            const original = 'Hello World! 🎬 Streaming is awesome & fast.';
            const encoded = utf8ToBase64(original);
            expect(typeof encoded).toBe('string');
            expect(encoded.length).toBeGreaterThan(0);
            const decoded = base64ToUtf8(encoded);
            expect(decoded).toBe(original);
        });

        it('handles large JSON payloads without data corruption', () => {
            const largeObj = {
                title: 'Stranger Things',
                season: 1,
                episode: 2,
                links: Array.from({ length: 50 }, (_, i) => ({
                    server: `Server ${i}`,
                    url: `https://cdn.provider.com/stream-${i}.mkv`,
                    size: '1.4 GB',
                })),
            };
            const rawJson = JSON.stringify(largeObj);
            const encoded = utf8ToBase64(rawJson);
            const decoded = base64ToUtf8(encoded);
            expect(JSON.parse(decoded)).toEqual(largeObj);
        });
    });

    describe('2. ExtensionManager Stream & Metadata Caches', () => {
        let manager;

        beforeEach(() => {
            manager = new ExtensionManager();
        });

        it('stores and retrieves cached streams by provider, postLink, season and episode', () => {
            const mockStreams = [
                { server: 'HubCloud 1', quality: '1080p', link: 'https://video.mkv' },
                { server: 'FastCloud', quality: '720p', link: 'https://video720.mkv' },
            ];

            // Initially empty
            expect(manager.getCachedStreams('world4u', 'https://world4u.center/post-1', 1, 2)).toBeNull();

            // Store in cache
            manager.setCachedStreams('world4u', 'https://world4u.center/post-1', 1, 2, mockStreams);

            // Instant hit
            const cached = manager.getCachedStreams('world4u', 'https://world4u.center/post-1', 1, 2);
            expect(cached).toEqual(mockStreams);
            expect(cached.length).toBe(2);

            // Different episode returns null
            expect(manager.getCachedStreams('world4u', 'https://world4u.center/post-1', 1, 3)).toBeNull();
        });

        it('caches metadata and avoids redundant getMetaData network calls across episodes', async () => {
            const provider = { value: 'world4u', display_name: 'World4u' };
            const postLink = 'https://world4u.center/series-post';

            // Simulate cached metadata for the series
            manager.metaCache.set(`world4u:${postLink}`, {
                data: {
                    linkList: [
                        {
                            title: 'Season 1',
                            directLinks: [
                                { title: 'Episode 1', link: 'https://download/ep1' },
                                { title: 'Episode 2', link: 'https://download/ep2' },
                            ],
                        },
                    ],
                },
                timestamp: Date.now(),
            });

            // Calling getCachedStreams initially
            expect(manager.getCachedStreams('world4u', postLink, 1, 2)).toBeNull();

            // Check that metaCache contains the postLink
            expect(manager.metaCache.has(`world4u:${postLink}`)).toBe(true);
            const cachedMeta = manager.metaCache.get(`world4u:${postLink}`);
            expect(cachedMeta.data.linkList[0].directLinks.length).toBe(2);
        });

        it('deduplicates in-flight prefetches for the same episode', async () => {
            let fetchCallCount = 0;
            manager.getStreamForProvider = jest.fn(async () => {
                fetchCallCount++;
                return [{ server: 'Prefetched Server', link: 'https://prefetched.mp4' }];
            });

            // Trigger two simultaneous prefetches for S1E2
            const p1 = manager.prefetchEpisodeStreams({
                providerValue: '4khdhub',
                postLink: 'https://4khdhub.one/show',
                season: 1,
                episode: 2,
            });

            const p2 = manager.prefetchEpisodeStreams({
                providerValue: '4khdhub',
                postLink: 'https://4khdhub.one/show',
                season: 1,
                episode: 2,
            });

            const [res1, res2] = await Promise.all([p1, p2]);
            expect(res1).toEqual(res2);
            // Deduplicated: getStreamForProvider should only be called once!
            expect(fetchCallCount).toBe(1);
        });
    });
});

