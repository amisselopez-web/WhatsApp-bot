const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const express = require('express');
const fs = require('fs');
const pino = require('pino');
const app = express();
app.get('/', (req, res) => res.send('Bot v1.4.1 online!'));
app.listen(3000, () => console.log('Servidor na porta 3000'));
let config = { dono: '258858867544', numeroBot: '258846830323', grupoDeComandos: '120363423924362724' };
if (fs.existsSync('config.json')) config = JSON.parse(fs.readFileSync('config.json'));
let comandos = [];
if (fs.existsSync('comandos.json')) comandos = JSON.parse(fs.readFileSync('comandos.json'));
function normalizar(n){ n=String(n||'').replace(/[^0-9]/g,''); if(n.startsWith('84')||n.startsWith('85')||n.startsWith('86')||n.startsWith('87')) n='258'+n; return n; }
async function iniciar(){
  const { state, saveCreds } = await useMultiFileAuthState('sessao');
  const sock = makeWASocket({ auth: state, logger: pino({level:'silent'}), printQRInTerminal: false });
  sock.ev.on('creds.update', saveCreds);
  if(!state.creds.registered){
    setTimeout(async ()=>{
      try{
        const codigo = await sock.requestPairingCode(config.numeroBot);
        console.log('CODIGO DE EMPARELHAMENTO: '+codigo);
        console.log('Vai no WhatsApp > Aparelhos conectados > Conectar com numero > escreve esse codigo');
      }catch(e){ console.log('Erro pairing: '+e.message); }
    }, 3000);
  }
  sock.ev.on('connection.update', (u)=>{
    const { connection, lastDisconnect } = u;
    if(connection==='close'){ const r = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut; console.log('Desconectado...'); if(r) iniciar(); }
    if(connection==='open') console.log('Bot pronto! Dono: '+config.dono);
  });
  sock.ev.on('messages.upsert', async ({messages})=>{
    const m = messages[0]; if(!m.message || m.key.fromMe) return;
    const jid = m.key.remoteJid;
    const texto = (m.message.conversation || m.message.extendedTextMessage?.text || '').trim();
    if(!texto.startsWith('.')) return;
    const partes = texto.slice(1).split(' ');
    const cmd = partes[0].toLowerCase();
    const remetente = normalizar(m.key.participant || jid);
    const reagir = async (e)=>{ try{ await sock.sendMessage(jid,{react:{text:e,key:m.key}});}catch(e){} };
    if(cmd==='menu'){
      let menu = '🤖 *MENU - Bot v1.4.1*\n\n';
      comandos.forEach((c,i)=>{ menu += `${i+1}. .${c.nome} - ${c.descricao}\n`; });
      menu += `\n🤖 Bot v1.4.1 | Dono atual: ${config.dono} | Total comandos: ${comandos.length}`;
      await sock.sendMessage(jid,{text:menu}); await reagir('✅'); return;
    }
    if(cmd==='me'){
      await sock.sendMessage(jid,{text:`🤖 📌 *Teus Dados*\n- Número: ${remetente}\n- ID: ${jid.replace('@g.us','')}\n⚙️ Versão: 1.4.1\n👑 Dono atual: ${config.dono}`});
      await reagir('✅'); return;
    }
  });
}
iniciar();
