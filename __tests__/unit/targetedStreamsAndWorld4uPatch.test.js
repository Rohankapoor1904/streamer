/**
 * Regression and unit tests for targeted stream resolution and world4u provider stream patching.
 */
jest.mock('../../src/utils/ProviderManager', () => ({
  providerManager: {
    getSearchPosts: jest.fn(),
    getMetaData: jest.fn(),
    getStream: jest.fn(),
    getEpisodes: jest.fn(),
  },
}));

jest.mock('axios', () => ({
  get: jest.fn(() => Promise.resolve({ data: '' })),
  post: jest.fn(() => Promise.resolve({ data: '' })),
}));

import { extensionManager } from '../../src/utils/ExtensionManager';
import { providerManager } from '../../src/utils/ProviderManager';

describe('world4u provider stream module patcher', () => {
  test('patches real minified upstream world4u stream code correctly', () => {
    const minifiedUpstreamSnippet = 'const fastilinksHtml=yield fastilinksRes2.text(),$$$=cheerio.load(fastilinksHtml),fastilinksLink=$$$(\'a:contains("mediafire")\').attr("href")||$$$(\'a:contains("photolinx")\').attr("href");console.log("fastilinksLink",fastilinksLink),url=fastilinksLink||url}if(console.log("world4uGetStream",type,url),url.includes("photolinx")){console.log("photolinx",url);const photolinxBaseUrl=url.split("/").slice(0,3).join("/");console.log("photolinxBaseUrl",photolinxBaseUrl);const photolinxRes=yield fetch("https://photolinx.space/download/SzbPKzt6YMO",{headers:{accept:"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7","accept-language":"en-US,en;q=0.9,en-IN;q=0.8","cache-control":"no-cache",pragma:"no-cache",priority:"u=0, i","sec-ch-ua":\'"Not;A=Brand";v="99", "Microsoft Edge";v="139", "Chromium";v="139"\',"sec-ch-ua-mobile":"?0","sec-ch-ua-platform":\'"Windows"\',"sec-fetch-dest":"document","sec-fetch-mode":"navigate","sec-fetch-site":"none","sec-fetch-user":"?1","upgrade-insecure-requests":"1",cookie:"PHPSESSID=f2211def7938d7228daaa37ffeabcfe0; ext_name=ojplmecpdpgccookcobabopnaifgidhf"},body:null,method:"GET"}),photolinxData=yield photolinxRes.text(),$$$=cheerio.load(photolinxData),body={type:"DOWNLOAD_GENERATE",payload:{access_token:$$$("#generate_url").attr("data-token"),uid:$$$("#generate_url").attr("data-uid")}};console.log("photolinxData",JSON.stringify(body));const photolinxRes2=yield fetch(`${photolinxBaseUrl}/action`,{headers:{accept:"application/json, text/plain, */*","accept-language":"en-US,en;q=0.9,en-IN;q=0.8","cache-control":"no-cache","content-type":"application/json; charset=UTF-8",pragma:"no-cache",priority:"u=1, i","sec-ch-ua":\'"Not;A=Brand";v="99", "Microsoft Edge";v="139", "Chromium";v="139"\',"sec-ch-ua-mobile":"?0","sec-ch-ua-platform":\'"Windows"\',"sec-fetch-dest":"empty","sec-fetch-mode":"cors","sec-fetch-site":"same-origin","x-requested-with":"xmlhttprequest",cookie:"PHPSESSID=f2211def7938d7228daaa37ffeabcfe0; ext_name=ojplmecpdpgccookcobabopnaifgidhf",Referer:url},body:JSON.stringify(body),method:"POST"}),photolinxData2=yield photolinxRes2.json();';

    const patched = extensionManager._patchProviderStreamModule('world4u', minifiedUpstreamSnippet);

    // Fastilinks prefers photolinx
    expect(patched).toContain('fastilinksLink=$$$(\'a:contains("photolinx")\').attr("href")||$$$(\'a:contains("mediafire")\').attr("href")');
    // First fetch uses url instead of hardcoded SzbPKzt6YMO
    expect(patched).toContain('const photolinxRes=yield fetch(url,');
    expect(patched).not.toContain('https://photolinx.space/download/SzbPKzt6YMO');
    // First fetch has dummy cookie removed (no photolinxRes TDZ error)
    expect(patched).toContain('upgrade-insecure-requests":"1"},body:null,method:"GET"');
    // Second fetch forwards set-cookie / x-set-cookie from photolinxRes
    expect(patched).toContain('cookie:((photolinxRes&&photolinxRes.headers&&(photolinxRes.headers.get("x-set-cookie")||photolinxRes.headers.get("set-cookie")))||""),Referer:url');
  });

  test('repairs corrupted cached code from earlier broken patch', () => {
    const corruptedCode = 'const photolinxRes=yield fetch(url,{headers:{accept:"...",cookie:(photolinxRes&&photolinxRes.headers&&photolinxRes.headers.get("set-cookie"))||""},body:null,method:"GET"})';
    const repaired = extensionManager._patchProviderStreamModule('world4u', corruptedCode);
    expect(repaired).toContain('accept:"..."},body:null,method:"GET"');
    expect(repaired).not.toContain('cookie:(photolinxRes');
  });

  test('leaves other provider stream modules untouched', () => {
    const rawOtherCode = 'var someModule = true;';
    const result = extensionManager._patchProviderStreamModule('vega', rawOtherCode);
    expect(result).toBe(rawOtherCode);
  });
});

describe('getStreamForProvider altPostLinks fallback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    extensionManager.cachedModules.clear();
  });

  test('falls back to altPostLinks if primary post link yields no streams', async () => {
    providerManager.getMetaData.mockImplementation((params) => {
      const link = params?.link;
      if (link === 'https://example.com/primary') {
        return Promise.resolve({ linkList: [] });
      }
      if (link === 'https://example.com/alt1') {
        return Promise.resolve({
          linkList: [{ title: '1080p', link: 'https://example.com/stream-1080p' }],
        });
      }
      return Promise.resolve({ linkList: [] });
    });

    providerManager.getStream.mockImplementation((params) => {
      if (params?.link === 'https://example.com/stream-1080p') {
        return Promise.resolve([{ link: 'https://cdn.example/video.mp4', quality: '1080p' }]);
      }
      return Promise.resolve([]);
    });

    const streams = await extensionManager.getStreamForProvider(
      'world4u',
      'https://example.com/primary',
      { name: 'Resident Evil' },
      'movie',
      null,
      null,
      null,
      null,
      ['https://example.com/alt1']
    );

    expect(providerManager.getMetaData).toHaveBeenCalledWith(expect.objectContaining({ link: 'https://example.com/primary' }));
    expect(providerManager.getMetaData).toHaveBeenCalledWith(expect.objectContaining({ link: 'https://example.com/alt1' }));
    expect(streams.length).toBeGreaterThan(0);
    expect(streams[0].quality).toBe('1080p');
  });
});
