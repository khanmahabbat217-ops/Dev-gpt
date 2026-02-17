const socket = io();

const form = document.getElementById('sessionForm');
const sessionIdEl = document.getElementById('sessionId');
const statusEl = document.getElementById('status');
const pairingCodeEl = document.getElementById('pairingCode');
const qrImageEl = document.getElementById('qrImage');
const logOutput = document.getElementById('logOutput');

let activeSessionId = null;

function log(message) {
  const stamp = new Date().toLocaleTimeString();
  logOutput.textContent = `[${stamp}] ${message}\n${logOutput.textContent}`;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const pairType = document.querySelector('input[name="pairType"]:checked').value;
  const phoneNumber = document.getElementById('phoneNumber').value.trim();

  statusEl.textContent = 'Starting...';
  pairingCodeEl.textContent = '-';
  qrImageEl.hidden = true;

  try {
    const response = await fetch('/api/start-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phoneNumber,
        usePairingCode: pairType === 'code'
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Failed to start session');
    }

    activeSessionId = data.sessionId;
    sessionIdEl.textContent = data.sessionId;
    socket.emit('join-session', { sessionId: data.sessionId });
    log(`Session started: ${data.sessionId}`);

    if (data.note) {
      log(data.note);
    }
  } catch (error) {
    statusEl.textContent = 'Error';
    log(`Error: ${error.message}`);
  }
});

socket.on('session-event', (event) => {
  if (!activeSessionId || event.sessionId !== activeSessionId) {
    return;
  }

  if (event.type === 'status') {
    statusEl.textContent = event.value;
    log(event.value);
  }

  if (event.type === 'qr') {
    qrImageEl.src = event.value;
    qrImageEl.hidden = false;
    log('QR generated. Scan it with WhatsApp.');
  }

  if (event.type === 'pairing-code') {
    pairingCodeEl.textContent = event.value;
    log(`Pairing code generated: ${event.value}`);
  }
});
