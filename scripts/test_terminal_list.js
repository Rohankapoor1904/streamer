const axios = require('axios');
const cheerio = require('cheerio');

async function checkVega() {
  const q = 'The Terminal List';
  const urls = [
    { name: 'vega', url: 'https://vegamovies.lease/?s=' + encodeURIComponent(q) },
    { name: 'drive', url: 'https://new1.moviesdrive.cyou/search.php?q=' + encodeURIComponent(q) },
    { name: 'hdhub4u', url: 'https://new12.hdhub4u.cl/?s=' + encodeURIComponent(q) },
    { name: 'mod', url: 'https://moviesmod.tw/?s=' + encodeURIComponent(q) },
    { name: 'world4u', url: 'https://world4ufree.gay/?s=' + encodeURIComponent(q) },
    { name: 'zeefliz', url: 'https://zeefliz1.lol/?s=' + encodeURIComponent(q) },
    { name: 'kmmovies', url: 'https://kmmovies.autos/?s=' + encodeURIComponent(q) }
  ];

  for (const u of urls) {
    try {
      const res = await axios.get(u.url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        },
        timeout: 10000
      });
      const $ = cheerio.load(res.data);
      console.log('=== ' + u.name + ' ===');
      $('article, .post, .item, .entry-title, h2, h3, a').each((i, el) => {
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        if (text.toLowerCase().includes('terminal list') && text.length > 10 && text.length < 150) {
          console.log('  Found: ' + text);
        }
      });
    } catch (e) {
      console.log('=== ' + u.name + ' === ERROR: ' + e.message);
    }
  }
}
checkVega();

