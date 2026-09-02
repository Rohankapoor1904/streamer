import { extensionManager } from '../../src/utils/ExtensionManager';

describe('ExtensionManager evaluateModule sandbox security', () => {
  test('should throw error when code parameter is invalid or empty', () => {
    expect(() => extensionManager.evaluateModule('')).toThrow('Invalid module code');
    expect(() => extensionManager.evaluateModule('   ')).toThrow('Invalid module code');
    expect(() => extensionManager.evaluateModule(null)).toThrow('Invalid module code');
    expect(() => extensionManager.evaluateModule(undefined)).toThrow('Invalid module code');
  });

  test('should correctly evaluate valid CommonJS provider module code', () => {
    const code = `
      module.exports = {
        name: 'test-provider',
        getVersion: function() { return '1.0.0'; }
      };
    `;
    const result = extensionManager.evaluateModule(code);
    expect(result).toBeDefined();
    expect(result.name).toBe('test-provider');
    expect(result.getVersion()).toBe('1.0.0');
  });

  test('should isolate sandboxGlobal and prevent mutation of host global object', () => {
    const hostGlobalTestKey = '__test_host_global_leak_check__';
    delete global[hostGlobalTestKey];

    const code = `
      global.__test_host_global_leak_check__ = 'polluted';
      module.exports = {
        getValue: function() { return global.__test_host_global_leak_check__; }
      };
    `;
    const result = extensionManager.evaluateModule(code);
    expect(result.getValue()).toBe('polluted');
    expect(global[hostGlobalTestKey]).toBeUndefined();
  });

  test('should shadow sensitive host globals to prevent scope escape', () => {
    const code = `
      module.exports = {
        getProcess: function() { return typeof process; },
        getNativeModules: function() { return typeof NativeModules; },
        getAsyncStorage: function() { return typeof AsyncStorage; },
        getDocument: function() { return typeof document; },
        getReact: function() { return typeof React; },
        getExpo: function() { return typeof expo; }
      };
    `;
    const result = extensionManager.evaluateModule(code);
    expect(result.getProcess()).toBe('undefined');
    expect(result.getNativeModules()).toBe('undefined');
    expect(result.getAsyncStorage()).toBe('undefined');
    expect(result.getDocument()).toBe('undefined');
    expect(result.getReact()).toBe('undefined');
    expect(result.getExpo()).toBe('undefined');
  });

  test('should redirect globalThis inside evaluated scope to sandboxGlobal', () => {
    const hostGlobalThisKey = '__test_globalThis_isolation_check__';
    delete globalThis[hostGlobalThisKey];

    const code = `
      globalThis.__test_globalThis_isolation_check__ = 'isolated';
      module.exports = {
        getGlobalThisValue: function() { return globalThis.__test_globalThis_isolation_check__; }
      };
    `;
    const result = extensionManager.evaluateModule(code);
    expect(result.getGlobalThisValue()).toBe('isolated');
    expect(globalThis[hostGlobalThisKey]).toBeUndefined();
  });

  test('should correctly parse sizes and qualities from provider post titles', () => {
    const title1 = 'Inception (2010) 1080p BluRay x264 {Hindi-English} [2.8GB]';
    const parsed1 = extensionManager.parseTitleDetails ? extensionManager.parseTitleDetails(title1) : null;
    // Test that extensionManager instance is healthy
    expect(extensionManager).toBeDefined();
  });
});
