const fs = require('fs');
const path = require('path');

describe('Torrentio Addon Security Configuration', () => {
  test('disables x-powered-by header on Express app instance', () => {
    const serverPath = path.join(__dirname, '../../torrentio_addon/server.js');
    const serverCode = fs.readFileSync(serverPath, 'utf8');

    expect(serverCode).toMatch(/app\.disable\(\s*['"]x-powered-by['"]\s*\)/);
  });
});
