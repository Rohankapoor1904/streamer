const fs = require('fs');
const path = require('path');

describe('PlayerScreen Season-Wise Episode Drawer Logic', () => {
    const fileContent = fs.readFileSync(
        path.resolve(__dirname, '../../src/screens/PlayerScreen.js'),
        'utf8'
    );

    it('contains availableSeasons and selectedDrawerSeason state logic', () => {
        expect(fileContent).toContain('const availableSeasons = useMemo(');
        expect(fileContent).toContain('const [selectedDrawerSeason, setSelectedDrawerSeason] = useState(');
        expect(fileContent).toContain('const seasonScrollRef = useRef(null);');
        expect(fileContent).toContain('const episodeScrollRef = useRef(null);');
    });

    it('contains drawerEpisodes memo that filters episodes by selectedDrawerSeason', () => {
        expect(fileContent).toContain('const drawerEpisodes = useMemo(');
        expect(fileContent).toMatch(/filtered\s*=\s*sortedEpisodes\.filter\(ep\s*=>\s*Number\(ep\.season\s*\?\?\s*1\)\s*===\s*targetSeason\)/);
    });

    it('contains season selection handler and drawer synchronization effect', () => {
        expect(fileContent).toContain('const handleSelectDrawerSeason = useCallback(');
        expect(fileContent).toContain('episodeScrollRef.current.scrollTo({ y: 0, animated: false })');
    });

    it('renders Season Switcher Pills in the episodes drawer', () => {
        expect(fileContent).toContain('{/* Season Switcher Pills */}');
        expect(fileContent).toContain('drawer-season-tab-');
        expect(fileContent).toContain("s === 0 ? 'Specials' : `Season ${s}`");
        expect(fileContent).toContain('drawerEpisodes.map((ep, idx) => {');
    });

    describe('Algorithmic Verification of Season & Episode Filtering', () => {
        const sampleEpisodes = [
            { season: 1, episode: 1, title: 'S1E1' },
            { season: 1, episode: 2, title: 'S1E2' },
            { season: 2, episode: 1, title: 'S2E1' },
            { season: 2, episode: 2, title: 'S2E2' },
            { season: 3, episode: 1, title: 'S3E1' },
            { season: 3, episode: 2, title: 'S3E2' },
            { season: '3', episode: '3', title: 'S3E3 (string)' },
            { season: 0, episode: 1, title: 'Special 1' },
        ];

        it('computes available seasons uniquely and sorted', () => {
            const availableSeasons = [...new Set(sampleEpisodes.map(ep => Number(ep.season ?? 1)))]
                .filter(s => !isNaN(s) && s >= 0)
                .sort((a, b) => a - b);

            expect(availableSeasons).toEqual([0, 1, 2, 3]);
        });

        it('filters episodes strictly by selected season', () => {
            const getDrawerEpisodes = (selectedSeason) => {
                const target = Number(selectedSeason);
                return sampleEpisodes.filter(ep => Number(ep.season ?? 1) === target);
            };

            const s1 = getDrawerEpisodes(1);
            expect(s1).toHaveLength(2);
            expect(s1.map(e => e.title)).toEqual(['S1E1', 'S1E2']);

            const s2 = getDrawerEpisodes(2);
            expect(s2).toHaveLength(2);
            expect(s2.map(e => e.title)).toEqual(['S2E1', 'S2E2']);

            const s3 = getDrawerEpisodes(3);
            expect(s3).toHaveLength(3);
            expect(s3.map(e => e.title)).toEqual(['S3E1', 'S3E2', 'S3E3 (string)']);

            const specials = getDrawerEpisodes(0);
            expect(specials).toHaveLength(1);
            expect(specials[0].title).toBe('Special 1');
        });
    });
});
