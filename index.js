const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const express = require('express');
const app = express();

app.get('/', (req, res) => res.send('Bot esta online!'));
app.listen(process.env.PORT || 3000, () => console.log('Servidor ligado'));

const client = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  }
});

client.on('qr', (qr) => {
  console.log('ESCANEAR QR:');
  qrcode.generate(qr, { small: true });
});

client.on('ready', () => console.log('Bot pronto!'));

client.on('message', async (msg) => {
  const texto = msg.body.toLowerCase();
  if (texto === 'oi' || texto === 'ola' || texto === 'olá') {
    msg.reply('Olá! Eu sou o Bot do WhatsApp 🤖 Como posso ajudar?');
  }
  if (texto === 'menu') {
    msg.reply('Menu:\n1 - Digite OI para falar comigo\n2 - Digite MENU para ver isso\n3 - Digite AJUDA');
  }
  if (texto === 'ajuda') {
    msg.reply('Estou aqui para ajudar! Digite MENU para ver as opções.');
  }
});

client.initialize();
