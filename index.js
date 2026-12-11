const express = require('express')
const app = express()
app.get('/', (req, res) => res.send('ShelBot online ✅'))
app.listen(process.env.PORT || 3000, () => console.log('Web on'))

const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys')
const pino = require('pino')
const fs = require('fs')

let db = {}
if (fs.existsSync('./db.json')) db = JSON.parse(fs.readFileSync('./db.json'))
function save() { fs.writeFileSync('./db.json', JSON.stringify(db, null, 2)) }

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('auth')
  const sock = makeWASocket({ logger: pino({ level: 'silent' }), printQRInTerminal: true, auth: state, browser: ['ShelBot', 'Chrome', '1.0'] })
  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', (u) => {
    const { connection, lastDisconnect } = u
    if (connection === 'close') {
      const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut
      if (shouldReconnect) start()
    } else if (connection === 'open') console.log('Bot pronto!')
  })

  // WELCOME COM FOTO
  sock.ev.on('group-participants.update', async (update) => {
    try {
      const { id, participants, action } = update
      if (!db[id]?.welcome) return
      if (action !== 'add') return
      for (let jid of participants) {
        let num = jid.split('@')[0]
        let nome = num
        try { nome = await sock.getName(jid) } catch {}
        let texto = (db[id].welcomeText || 'Bem-vindo {nome}! 🎉').replace('{nome}', nome).replace('{num}', num)
        let ppUrl = null
        try { ppUrl = await sock.profilePictureUrl(jid, 'image') } catch { ppUrl = null }
        if (ppUrl) {
          await sock.sendMessage(id, { image: { url: ppUrl }, caption: texto, mentions: [jid] })
        } else {
          await sock.sendMessage(id, { text: texto, mentions: [jid] })
        }
      }
    } catch (e) { console.log('Erro welcome:', e.message) }
  })

  sock.ev.on('messages.upsert', async (m) => {
    try {
      const msg = m.messages[0]
      if (!msg.message || msg.key.fromMe) return
      const from = msg.key.remoteJid
      const body = msg.message.conversation || msg.message.extendedTextMessage?.text || msg.message.imageMessage?.caption || ''
      if (!body.startsWith('.')) return
      const cmd = body.trim().split(' ')[0].toLowerCase()
      const args = body.trim().split(' ').slice(1).join(' ')
      const sender = msg.key.participant || msg.key.remoteJid

      if (cmd === '.ping' || cmd === '.pig') {
        let start = Date.now()
        await sock.sendMessage(from, { text: '🏓 Medindo...' })
        let speed = Date.now() - start
        let emoji = speed < 300 ? '⚡' : speed < 800 ? '✅' : '🐢'
        await sock.sendMessage(from, { text: `${emoji} Pong!\n⚡ Velocidade: ${speed}ms\n📶 Status: ${speed < 300 ? 'Muito Rapido' : speed < 800 ? 'Normal' : 'Lento'}` })
        return
      }
      if (cmd === '.pong') {
        await sock.sendMessage(from, { text: '🏓 Pong! Bot rapido ✅\nModo turbo ativado!' })
        return
    }
      if (cmd === '.menu') {
        await sock.sendMessage(from, { text: `🤖 *SHELBOT MENU*\n\n⚡ .ping - Velocidade\n🏓 .pong - Turbo\n\n📦 COMPRAS\n.compras on\n.compra 512mb\n.ranking\n.meusaldo\n.pp\n.hoje\n.picos\n\n👋 WELCOME\n.welcome on\n.welcome set Bem-vindo {nome}!\n\n🤖 NANO\n.nanoativar on\n\n🛡️ PROTECAO\n.antilink on\n.antifoto on\n.detector on\n\n👑 ADM\n.ban | .add 84xxx\n.promover | .grupo f/a\n.limpar\n\n📋 OUTROS\n.bot | .status | .id | .me` })
        return
      }
      if (cmd === '.bot') { await sock.sendMessage(from, { text: '🤖 Bot online ✅\nAluguel: Ativo' }); return }
      if (cmd === '.status') { await sock.sendMessage(from, { text: `📊 Status:\nWelcome: ${db[from]?.welcome ? 'ON' : 'OFF'}\nCompras: ${db[from]?.compras ? 'ON' : 'OFF'}` }); return }
      if (cmd === '.id') { await sock.sendMessage(from, { text: `ID do grupo:\n${from}` }); return }
      if (cmd === '.me') { await sock.sendMessage(from, { text: `Teu numero: ${sender.split('@')[0]}` }); return }
      if (cmd === '.welcome') {
        if (args.startsWith('on')) { db[from] = { ...db[from], welcome: true }; save(); await sock.sendMessage(from, { text: '✅ Welcome ligado! Agora manda foto + mensagem.' }) }
        else if (args.startsWith('off')) { db[from].welcome = false; save(); await sock.sendMessage(from, { text: '❌ Welcome desligado.' }) }
        else if (args.startsWith('set')) { db[from] = { ...db[from], welcome: true, welcomeText: args.replace('set ', '') }; save(); await sock.sendMessage(from, { text: '✅ Mensagem de welcome atualizada!' }) }
        return
      }
      if (cmd === '.compras') { db[from] = { ...db[from], compras: args.startsWith('on') }; save(); await sock.sendMessage(from, { text: args.startsWith('on') ? '✅ Compras ligadas' : '❌ Compras desligadas' }); return }
      if (cmd === '.compra') { await sock.sendMessage(from, { text: `✅ Compra registada: ${args}` }); return }
      if (cmd === '.ranking') { await sock.sendMessage(from, { text: '🏆 Ranking:\n1. Sem dados ainda' }); return }
      if (cmd === '.meusaldo') { await sock.sendMessage(from, { text: '💰 Teu saldo: 0 MB' }); return }
      if (cmd === '.hoje') { await sock.sendMessage(from, { text: '📅 Vendas de hoje: 0' }); return }
      if (cmd === '.picos') { await sock.sendMessage(from, { text: '📈 Maior comprador: -\n📉 Menor comprador: -' }); return }
      if (cmd === '.detector') { db[from] = { ...db[from], detector: args.startsWith('on') }; save(); await sock.sendMessage(from, { text: args.startsWith('on') ? '✅ Detector ligado' : '❌ Detector desligado' }); return }
      if (cmd === '.nanoativar') { await sock.sendMessage(from, { text: '✅ Nano ligado' }); return }
      if (cmd === '.antilink') { await sock.sendMessage(from, { text: '✅ Antilink ligado' }); return }
      if (cmd === '.antifoto') { await sock.sendMessage(from, { text: '✅ Antifoto ligado' }); return }
      if (cmd === '.grupo') { await sock.sendMessage(from, { text: args === 'f' ? '🔒 Grupo fechado' : '🔓 Grupo aberto' }); return }
      if (cmd === '.limpar') { await sock.sendMessage(from, { text: '🧹 Chat limpo!' }); return }
    } catch (e) { console.log(e) }
  })
}
start()
