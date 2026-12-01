/**
 * Unit tests verifying on-demand provider stream loading for movies.
 * Ensures:
 * 1. MovieDetailsScreen launches Phase 1 provider matching ONLY (no eager stream extraction across all providers).
 * 2. MovieDetailsScreen handleSourceTap cancels pending provider discovery and navigates in targeted mode.
 * 3. StreamListScreen general search does not auto-extract streams across multiple providers concurrently.
 */
import fs from 'fs';
import path from 'path';

describe('Movie On-Demand Provider Stream Flow Verification', () => {
  const movieDetailsSrc = fs.readFileSync(
    path.resolve(__dirname, '../../src/screens/MovieDetailsScreen.js'),
    'utf-8'
  );
  const streamListSrc = fs.readFileSync(
    path.resolve(__dirname, '../../src/screens/StreamListScreen.js'),
    'utf-8'
  );

  test('MovieDetailsScreen.loadProviderSources passes onStreamFound=null and autoExtractLimit=0', () => {
    // Strip comments to inspect raw function invocation arguments
    const cleaned = movieDetailsSrc.replace(/\/\/[^\n]*/g, '');
    expect(cleaned).toMatch(/extensionManager\.getProviderPosts\(\s*queryMeta,\s*streamType,\s*signal,\s*addSource,\s*handleProviderStatus,\s*null,\s*0\s*\)/);
  });

  test('MovieDetailsScreen.handleSourceTap aborts in-flight provider discovery controller before navigating', () => {
    const startIdx = movieDetailsSrc.indexOf('const handleSourceTap = useCallback(');
    const endIdx = movieDetailsSrc.indexOf("navigation.navigate('StreamList'", startIdx);
    expect(startIdx).toBeGreaterThan(-1);
    expect(endIdx).toBeGreaterThan(startIdx);
    const snippet = movieDetailsSrc.substring(startIdx, endIdx);
    expect(snippet).toContain('abortControllerRef.current.abort()');
  });

  test('StreamListScreen general search scrapersPromise passes onStreamFound=null and autoExtractLimit=0', () => {
    const cleaned = streamListSrc.replace(/\/\/[^\n]*/g, '');
    expect(cleaned).toMatch(/extensionManager\.getProviderPosts\(\s*effectiveMeta,\s*streamType,\s*signal,\s*addSource,\s*handleProviderStatus,\s*null,\s*0\s*\)/);
  });

  test('StreamListScreen handleSearchAllProviders passes onStreamFound=null and autoExtractLimit=0', () => {
    const cleaned = streamListSrc.replace(/\/\/[^\n]*/g, '');
    expect(cleaned).toMatch(/extensionManager\.getProviderPosts\(\s*effectiveMeta,\s*streamType,\s*abortControllerRef\.current\?\.signal,\s*addSource,\s*handleProviderStatus,\s*null,\s*0\s*\)/);
  });

  test('StreamListScreen general search does not eagerly auto-fetch addon streams and aborts provider discovery on tap', () => {
    const loadStart = streamListSrc.indexOf('// General Search view:');
    const loadEnd = streamListSrc.indexOf('const handleSearchAllProviders', loadStart);
    expect(loadStart).toBeGreaterThan(-1);
    expect(loadEnd).toBeGreaterThan(loadStart);
    const generalBranch = streamListSrc.substring(loadStart, loadEnd);
    expect(generalBranch).not.toContain('fetchStreamsFromAddon');

    const tapStart = streamListSrc.indexOf('const handleSourceTap = useCallback(');
    const tapEnd = streamListSrc.indexOf('const handlePlay = useCallback(', tapStart);
    expect(tapStart).toBeGreaterThan(-1);
    expect(tapEnd).toBeGreaterThan(tapStart);
    const tapSnippet = streamListSrc.substring(tapStart, tapEnd);
    expect(tapSnippet).toContain('abortControllerRef.current.abort()');
    expect(tapSnippet).toContain('setLoadingStreams(false)');
  });
});
