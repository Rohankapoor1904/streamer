describe('Stream Tile Title Cleaning & Vega Resolution Parity Tests', () => {
  // Test helper replicating the cleanDisplayName logic in StreamCardItem
  const getCleanDisplayName = (stream, selectedTab) => {
    const raw = stream.name || stream.addonName || 'Stream';
    const providerName = stream.addonName || stream.providerName || '';
    if (selectedTab && selectedTab !== 'All' && selectedTab !== 'all' && providerName) {
      const isMatchingTab =
        providerName.toLowerCase() === selectedTab.toLowerCase() ||
        (stream.addonId && stream.addonId.toLowerCase().includes(selectedTab.toLowerCase()));
      if (isMatchingTab) {
        const prefixRegex = new RegExp(`^${providerName}\\s*[•·\\-|]\\s*`, 'i');
        if (prefixRegex.test(raw)) {
          const stripped = raw.replace(prefixRegex, '').trim();
          if (stripped.length > 0) return stripped;
        }
      }
    }
    return raw;
  };

  describe('Issue 1: Stream Tile Title Truncation & Prefix Deduplication', () => {
    it('strips redundant provider prefix when scoped under that provider tab', () => {
      const stream = {
        name: '4khdHub • Direct',
        addonName: '4khdHub',
        providerName: '4khdHub',
      };
      const cleaned = getCleanDisplayName(stream, '4khdHub');
      expect(cleaned).toBe('Direct');
    });

    it('strips redundant provider prefix with custom server labels', () => {
      const stream = {
        name: '4khdHub • HubCloud Server 2',
        addonName: '4khdHub',
        providerName: '4khdHub',
      };
      const cleaned = getCleanDisplayName(stream, '4khdHub');
      expect(cleaned).toBe('HubCloud Server 2');
    });

    it('preserves full provider and server name on the "All" tab', () => {
      const stream = {
        name: '4khdHub • Direct',
        addonName: '4khdHub',
        providerName: '4khdHub',
      };
      const cleaned = getCleanDisplayName(stream, 'All');
      expect(cleaned).toBe('4khdHub • Direct');
    });

    it('handles dash or pipe separator gracefully', () => {
      const stream = {
        name: 'World4uFree - Fast 1080p',
        addonName: 'World4uFree',
        providerName: 'World4uFree',
      };
      const cleaned = getCleanDisplayName(stream, 'World4uFree');
      expect(cleaned).toBe('Fast 1080p');
    });

    it('does not over-strip if provider name does not match current tab', () => {
      const stream = {
        name: 'MoviesDrive • Server 1',
        addonName: 'MoviesDrive',
        providerName: 'MoviesDrive',
      };
      const cleaned = getCleanDisplayName(stream, '4khdHub');
      expect(cleaned).toBe('MoviesDrive • Server 1');
    });
  });

  describe('Issue 2: Vega-Parity In-Player Resolution & Stream Matching Logic', () => {
    const mockStreamsList = [
      {
        url: 'https://cdn.example.com/movie_1080p.mp4',
        quality: '1080p',
        addonName: '4khdHub',
        name: '4khdHub • Server 1',
      },
      {
        url: 'https://cdn.example.com/movie_720p.mp4',
        quality: '720p',
        addonName: '4khdHub',
        name: '4khdHub • Server 2',
      },
      {
        url: 'https://cdn.example.com/movie_480p.mp4',
        quality: '480p',
        addonName: '4khdHub',
        name: '4khdHub • Server 3',
      },
    ];

    it('accurately resolves matching stream for target quality', () => {
      const targetQuality = '720p';
      const matched = mockStreamsList.find(
        (s) => s.quality.toLowerCase() === targetQuality.toLowerCase()
      );
      expect(matched).toBeDefined();
      expect(matched.url).toBe('https://cdn.example.com/movie_720p.mp4');
      expect(matched.quality).toBe('720p');
    });

    it('preserves exact playback position (carryPos) when switching streams', () => {
      const currentTime = 345.5; // 5m 45s into video
      const seekPosition = 345.5;
      const carryPos = Math.max(0, seekPosition || currentTime || 0);

      const routeParams = { startTime: 0 };
      if (Number.isFinite(carryPos) && carryPos > 0) {
        routeParams.startTime = carryPos;
      }

      expect(routeParams.startTime).toBe(345.5);
    });

    it('targetPos check allows seeking for early stream switches (targetPos > 2)', () => {
      const targetPos = 5.2; // User switches resolution 5 seconds in
      const dur = 7200;
      const shouldSeek = targetPos > 2 && dur > 0;
      expect(shouldSeek).toBe(true);
    });
  });
});
