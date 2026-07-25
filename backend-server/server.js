const http = require('http');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const PORT = 5000;

function findSubtitleFile(videoId) {
  const subtitlesDir = path.join(__dirname, 'subtitles');
  if (!fs.existsSync(subtitlesDir)) return null;

  const files = fs.readdirSync(subtitlesDir);
  const matchedFile = files.find(file => file.startsWith(`${videoId}.`));
  if (matchedFile) {
    return path.join(subtitlesDir, matchedFile);
  }
  return null;
}

async function queryDeepSeek(subtitleFilePath, subtitleContent, textPrompt) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  const modelName = process.env.DEEPSEEK_MODEL || 'deepseek-v4-flash';
  const prompt = textPrompt && textPrompt.trim() !== ''
    ? textPrompt
    : (process.env.DEEPSEEK_PROMPT || "Please summarize the key points from these video subtitles.");

  console.log(`[Backend Server] Making API request to DeepSeek (${modelName}) for subtitle file: ${subtitleFilePath}`);

  if (!apiKey) {
    console.warn(`[Backend Server] DEEPSEEK_API_KEY environment variable is not set.`);
    return {
      requested: true,
      success: false,
      error: "DEEPSEEK_API_KEY environment variable is missing",
      promptUsed: prompt,
      subtitleFile: path.basename(subtitleFilePath),
      note: "Please set the DEEPSEEK_API_KEY environment variable to execute live DeepSeek API requests."
    };
  }

  try {
    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: modelName,
        messages: [
          {
            role: 'user',
            content: `${prompt}\n\n--- Subtitles (${path.basename(subtitleFilePath)}) ---\n${subtitleContent}`
          }
        ]
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`[Backend Server] DeepSeek API error (${response.status}): ${errorText}`);
      return {
        requested: true,
        success: false,
        status: response.status,
        error: errorText,
        promptUsed: prompt,
        subtitleFile: path.basename(subtitleFilePath)
      };
    }

    const data = await response.json();
    console.log(`[Backend Server] DeepSeek API request succeeded.`);
    return {
      requested: true,
      success: true,
      promptUsed: prompt,
      subtitleFile: path.basename(subtitleFilePath),
      response: data,
      aiSummary: data.choices?.[0]?.message?.content || null
    };
  } catch (error) {
    console.error(`[Backend Server] Error requesting DeepSeek API: ${error.message}`);
    return {
      requested: true,
      success: false,
      error: error.message,
      promptUsed: prompt,
      subtitleFile: path.basename(subtitleFilePath)
    };
  }
}

function downloadSubtitles(videoUrl) {
  return new Promise((resolve) => {
    const subtitlesDir = path.join(__dirname, 'subtitles');
    if (!fs.existsSync(subtitlesDir)) {
      fs.mkdirSync(subtitlesDir, { recursive: true });
    }

    const outputTemplate = path.join(subtitlesDir, '%(id)s.%(ext)s');
    const args = [
      '--write-subs',
      '--write-auto-subs',
      '--skip-download',
      '--no-update',
      '-o',
      outputTemplate,
      videoUrl
    ];

    console.log(`[Backend Server] Executing yt-dlp for URL: ${videoUrl}`);

    execFile('yt-dlp', args, (error, stdout, stderr) => {
      if (error) {
        console.error(`[Backend Server] Error downloading subtitles: ${error.message}`);
        resolve({
          downloaded: false,
          error: error.message
        });
      } else {
        console.log(`[Backend Server] Subtitles downloaded successfully for ${videoUrl}`);
        resolve({
          downloaded: true,
          output: stdout.trim()
        });
      }
    });
  });
}

async function processYouTubeInput(inputString, textPrompt) {
  const trimmed = inputString ? inputString.trim() : '';
  const ytRegex = /^(?:https?:\/\/)?(?:www\.|music\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/|shorts\/)|youtu\.be\/)([\w-]{11})/;
  const match = trimmed.match(ytRegex);

  if (match) {
    const videoId = match[1];
    const videoUrl = trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `https://${trimmed}`;

    const subtitleResult = await downloadSubtitles(videoUrl);

    let deepseekResult = null;
    let subtitleFilePath = null;

    if (subtitleResult.downloaded) {
      subtitleFilePath = findSubtitleFile(videoId);
      if (subtitleFilePath && fs.existsSync(subtitleFilePath)) {
        try {
          const subtitleContent = fs.readFileSync(subtitleFilePath, 'utf8');
          console.log(`[Backend Server] Subtitle downloaded successfully. Reading subtitle file: ${subtitleFilePath}`);
          deepseekResult = await queryDeepSeek(subtitleFilePath, subtitleContent, textPrompt);
        } catch (err) {
          console.error(`[Backend Server] Error reading downloaded subtitle file: ${err.message}`);
          deepseekResult = {
            requested: false,
            success: false,
            error: `Error reading subtitle file: ${err.message}`
          };
        }
      } else {
        console.warn(`[Backend Server] Subtitle downloaded flag was true, but file was not found for videoId: ${videoId}`);
        deepseekResult = {
          requested: false,
          success: false,
          error: `Subtitle file for video ID ${videoId} was not found in subtitles directory.`
        };
      }
    }

    return {
      isValid: true,
      data: {
        success: true,
        message: subtitleResult.downloaded
          ? 'Valid YouTube Video URL. Subtitles downloaded and API request sent to DeepSeek.'
          : 'Valid YouTube Video URL, but failed to download subtitles.',
        input: trimmed,
        videoId: videoId,
        embedUrl: `https://www.youtube.com/embed/${videoId}`,
        subtitles: {
          ...subtitleResult,
          filePath: subtitleFilePath
        },
        deepseek: deepseekResult,
        timestamp: new Date().toISOString()
      }
    };
  } else {
    return {
      isValid: false,
      data: {
        success: false,
        error: 'Invalid YouTube Video URL. Input must be a valid YouTube video link.',
        input: trimmed,
        timestamp: new Date().toISOString()
      }
    };
  }
}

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

      req.on('end', async () => {
        let inputString = '';
        let textPrompt = '';
        try {
          const parsed = JSON.parse(body);
          inputString = parsed.input ?? parsed.data ?? parsed.url ?? parsed.videoUrl ?? '';
          textPrompt = parsed.prompt ?? parsed.textPrompt ?? parsed.customPrompt ?? '';
        } catch (e) {
          inputString = body;
        }

        console.log(`[Backend Server] Processing POST request with input: "${inputString}"`);

        const result = await processYouTubeInput(inputString, textPrompt);
        const statusCode = result.isValid ? 200 : 400;

        res.writeHead(statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result.data));
      });
    } else if (req.method === 'GET') {
      const inputString = reqUrl.searchParams.get('input') || reqUrl.searchParams.get('url') || '';
      const textPrompt = reqUrl.searchParams.get('prompt') || reqUrl.searchParams.get('textPrompt') || '';
      console.log(`[Backend Server] Processing GET request with input: "${inputString}"`);

      processYouTubeInput(inputString, textPrompt).then(result => {
        const statusCode = result.isValid ? 200 : 400;
        res.writeHead(statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result.data));
      });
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


