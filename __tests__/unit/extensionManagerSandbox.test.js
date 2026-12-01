import { extensionManager } from '../../src/utils/ExtensionManager';

describe('ExtensionManager sandbox isolation & dead-code removal', () => {
  test('removed unsafe in-process evaluateModule helper in favor of ProviderManager + WebView sandbox', () => {
    expect(extensionManager.evaluateModule).toBeUndefined();
  });

  test('should correctly parse sizes and qualities from provider post titles', () => {
    const title1 = 'Inception (2010) 1080p BluRay x264 {Hindi-English} [2.8GB]';
    const parsed = extensionManager.parseTitleDetails(title1);
    expect(parsed.quality).toBe('1080p');
    expect(parsed.size).toBe('2.8 GB');
  });
});
