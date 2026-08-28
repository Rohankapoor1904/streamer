const nodejsMobile = require('nodejs-mobile-react-native');
const {
  isGatewayReady,
  markGatewayReady,
  resetGatewayReady,
  verifyAndRestartPolling,
} = require('../../src/utils/GatewayReady');

describe('GatewayReady Self-Healing', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetGatewayReady();
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  afterEach(() => {
    resetGatewayReady();
    jest.useRealTimers();
    delete global.fetch;
  });

  test('verifyAndRestartPolling keeps ready state when health check is ok', async () => {
    markGatewayReady();
    expect(isGatewayReady()).toBe(true);

    global.fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ok: true }),
    });

    await verifyAndRestartPolling();

    expect(isGatewayReady()).toBe(true);
    expect(nodejsMobile.channel.send).not.toHaveBeenCalled();
  });

  test('verifyAndRestartPolling marks as offline and triggers gatewayStart when health check fails', async () => {
    markGatewayReady();
    expect(isGatewayReady()).toBe(true);

    // Mock fetch error (e.g. gateway crashed)
    global.fetch.mockRejectedValue(new Error('Connection refused'));

    await verifyAndRestartPolling();

    expect(isGatewayReady()).toBe(false);
    expect(nodejsMobile.channel.send).toHaveBeenCalledTimes(1);
    expect(nodejsMobile.channel.send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'gatewayStart' })
    );
  });
});
