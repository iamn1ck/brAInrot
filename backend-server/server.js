const http = require('http');

const PORT = 5000;

const server = http.createServer((req, res) => {
  // CORS Headers to allow requests from static server origin
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  // Handle Preflight OPTIONS request
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (reqUrl.pathname === '/process') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => {
        body += chunk.toString();
      });

      req.on('end', () => {
        let inputString = '';
        try {
          const parsed = JSON.parse(body);
          inputString = parsed.input ?? parsed.data ?? '';
        } catch (e) {
          inputString = body;
        }

        console.log(`[Backend Server] Processing POST request with input: "${inputString}"`);

        const responseData = {
          success: true,
          input: inputString,
          processed: inputString.toUpperCase(),
          reversed: inputString.split('').reverse().join(''),
          length: inputString.length,
          timestamp: new Date().toISOString()
        };

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(responseData));
      });
    } else if (req.method === 'GET') {
      const inputString = reqUrl.searchParams.get('input') || '';
      console.log(`[Backend Server] Processing GET request with input: "${inputString}"`);

      const responseData = {
        success: true,
        input: inputString,
        processed: inputString.toUpperCase(),
        reversed: inputString.split('').reverse().join(''),
        length: inputString.length,
        timestamp: new Date().toISOString()
      };

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(responseData));
    } else {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    }
  } else {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Endpoint Not Found' }));
  }
});

server.listen(PORT, () => {
  console.log(`⚙️ Backend Node.js Server running at http://localhost:${PORT}`);
});
