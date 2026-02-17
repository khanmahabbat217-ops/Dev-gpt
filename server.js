const fs = require('fs');
const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');
const { Client, LocalAuth } = require('whatsapp-web.js');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const SESSION_FILE = path.join(__dirname, 'season.json');
const AUTH_DIR = path.join(__dirname, 'auth');

if (!fs.existsSync(AUTH_DIR)) fs.mkdirSync(AUTH_DIR, { recursive: true });
if (!fs.existsSync(SESSION_FILE)) fs.writeFileSync(SESSION_FILE, JSON.stringify([], null, 2));

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function emitSessionEvent(sessionId, payload) {
  io.to(sessionId).emit('session-event', { sessionId, ...payload });
}

function saveSessionRecord(record) {
  const sessions = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
  sessions.push({ ...record, createdAt: new Date().toISOString() });
  fs.writeFileSync(SESSION_FILE, JSON.stringify(sessions, null, 2));
}

async function createSession({ phoneNumber, usePairingCode }) {
  const sessionId = uuidv4();

  const client = new Client({
    authStrategy: new LocalAuth({ dataPath: AUTH_DIR, clientId: sessionId }),
    puppeteer: {
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    }
  });

  client.on('qr', async (qr) => {
    if (usePairingCode) return;
    const qrImage = await QRCode.toDataURL(qr);
    emitSessionEvent(sessionId, { type: 'qr', value: qrImage });
    emitSessionEvent(sessionId, { type: 'status', value: 'QR generated. Please scan.' });
  });

  client.on('authenticated', () => {
    emitSessionEvent(sessionId, { type: 'status', value: 'Authenticated.' });
  });

  client.on('ready', async () => {
    emitSessionEvent(sessionId, { type: 'status', value: 'Connected successfully.' });

    if (phoneNumber) {
      try {
        const jid = `${phoneNumber.replace(/\D/g, '')}@c.us`;
        await client.sendMessage(jid, `✅ Your WhatsApp session is ready.\nSession ID: ${sessionId}`);
      } catch (error) {
        emitSessionEvent(sessionId, {
          type: 'status',
          value: `Connected, but failed to send message: ${error.message}`
        });
      }
    }

    saveSessionRecord({ phoneNumber: phoneNumber || '', sessionId });
  });

  client.on('auth_failure', (message) => {
    emitSessionEvent(sessionId, { type: 'status', value: `Auth failure: ${message}` });
  });

  client.on('disconnected', (reason) => {
    emitSessionEvent(sessionId, { type: 'status', value: `Disconnected: ${reason}` });
  });

  await client.initialize();

  if (usePairingCode) {
    if (!phoneNumber) {
      throw new Error('Phone number is required for pairing code mode.');
    }
    try {
      const code = await client.requestPairingCode(phoneNumber.replace(/\D/g, ''));
      emitSessionEvent(sessionId, { type: 'pairing-code', value: code });
      emitSessionEvent(sessionId, { type: 'status', value: 'Pairing code generated.' });
    } catch (error) {
      emitSessionEvent(sessionId, {
        type: 'status',
        value: `Failed to generate pairing code: ${error.message}`
      });
      throw error;
    }
  }

  return { sessionId };
}

app.post('/api/start-session', async (req, res) => {
  const { phoneNumber = '', usePairingCode = false } = req.body;

  if (usePairingCode && !phoneNumber) {
    return res.status(400).json({ error: 'Phone number is required for pairing code mode.' });
  }

  try {
    const result = await createSession({ phoneNumber, usePairingCode });
    return res.json({
      sessionId: result.sessionId,
      note: usePairingCode ? 'Use the pairing code shown on screen.' : 'Scan QR from screen.'
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/api/sessions', (req, res) => {
  const raw = fs.readFileSync(SESSION_FILE, 'utf8');
  res.json(JSON.parse(raw));
});

io.on('connection', (socket) => {
  socket.on('join-session', ({ sessionId }) => socket.join(sessionId));
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
