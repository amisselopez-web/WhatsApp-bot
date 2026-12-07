const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const express = require('express');
const fs = require('fs');
const pino = require('pino');
const app = express();
const PORT = process.env.PORT || 3000;
app.get('/', (req,res)=>res.send('Bot v1.4.1 online!'));
app.listen(PORT, ()=>console.log('Servidor na porta '+PORT));
function ler(a,p){ try{ if(fs.existsSync(a)) return JSON.parse(fs.readFileSync(a)); }catch(e){} return p; }
function salvar(a,d){ fs.writeFileSync(a, JSON.stringify(d,null,2)); }
let config = ler('config.json', {dono:'258858867544', numeroBot:'258846830323', grupoDeComandos:'120363423924362724'});
let comandosLista = ler('comandos.json', []);
let rentals = ler('rentals.json', {});
let ultimoCodigo = '';
function normalizar(n){ n=String(n||'').replace(/[^0-9]/g,''); if(n.startsWith('84')||n.startsWith('85')||n.startsWith('86')||n.startsWith('87')) n='258'+n; return n; }
function temPlano(gid){ if(!rentals[gid]) return false; return new Date(rentals[gid].vence).getTime() > Date.now(); }
function diasRestantes(gid){ if(!rentals[gid]) return 0; return Math.ceil((new Date(rentals[gid].vence).getTime() - Date.now())/86400000); }
async function iniciar(){
  try{
    const { state, saveCreds } = await useMultiFileAuthState('sessao');
    const sock = makeWASocket({ auth: state, logger: pino({level:'silent'}), printQRInTerminal: false });
    sock.ev.on('creds.update', saveCreds);
    if(!state.creds.registered){
      setTimeout(async ()=>{ try{ ultimoCodigo = await sock.requestPairingCode(config.numeroBot); console.log('CODIGO: '+ultimoCodigo); }catch(e){ console.log('Erro pairing: '+e.message); } }, 3000);
    }
    sock.ev.on('connection.update', (u)=>{
      const { connection, lastDisconnect } = u;
      if(connection==='close'){ const r = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut; console.log('Desconectado'); if(r) iniciar(); }
      if(connection==='open') console.log('Bot pronto! Dono: '+config.dono);
    });
    sock.ev.on('messages.upsert', async ({messages})=>{
      const m = messages[0]; if(!m.message || m.key.fromMe) return;
      const jid = m.key.remoteJid;
      const isGrupo = jid.endsWith('@g.us');
      const texto = (m.message.conversation || m.message.extendedTextMessage?.text || '').trim();
      if(!texto.startsWith('.')) return;
      const partes = texto.slice(1).split(' ');
      const cmd = partes[0].toLowerCase();
      const argsTexto = partes.slice(1).join(' ');
      const args = partes.slice(1);
      const remetente = normalizar((m.key.participant || jid).split('@')[0]);
      const isDono = remetente === config.dono;
      const isCmdComandos = jid === config.grupoDeComandos+'@g.us';
      const citadoJid = m.message.extendedTextMessage?.contextInfo?.participant;
      const citadoNum = citadoJid ? normalizar(citadoJid) : null;
      const mencionado = m.message.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
      const mencionadoNum = mencionado ? normalizar(mencionado) : null;
      const alvoNum = mencionadoNum || citadoNum || normalizar(args[0]||'');
      const alvoJid = mencionado || citadoJid || (alvoNum ? alvoNum+'@s.whatsapp.net' : null);
      const reagir = async (e)=>{ try{ await sock.sendMessage(jid,{react:{text:e,key:m.key}});}catch(e){} };
      const eAdm = async ()=>{
        if(!isGrupo) return false;
        try{ const meta = await sock.groupMetadata(jid); const p = meta.participants.find(x=>x.id===remetenteJid || normalizar(x.id)===remetente); return p?.admin==='admin' || p?.admin==='superadmin' || isDono; }catch(e){ return isDono; }
      };
      const remetenteJid = m.key.participant || jid;
      if(cmd==='menu'){
        let menu = '🤖 *MENU - Bot v1.4.1*\n\n';
        comandosLista.forEach(c=>{ menu += '.'+c.nome+' - '+c.descricao+'\n'; });
        menu += '\nDono: '+config.dono+' | Total: '+comandosLista.length;
        await sock.sendMessage(jid,{text:menu}); await reagir('✅'); return;
      }
      if(cmd==='me'){ await sock.sendMessage(jid,{text:'📌 Número: '+remetente+'\nDono: '+config.dono}); await reagir('✅'); return; }
      if(cmd==='dono'){
        if(!argsTexto){ await sock.sendMessage(jid,{text:'👑 Dono: '+config.dono}); await reagir('✅'); return; }
        if(!isCmdComandos || !isDono){ await sock.sendMessage(jid,{text:'❌ Só dono no Grupo de Comandos'}); await reagir('❌'); return; }
        const novo = normalizar(args[0]); config.dono=novo; salvar('config.json',config);
        await sock.sendMessage(jid,{text:'✅ Dono novo: '+novo}); await reagir('✅'); return;
      }
      if(cmd==='grupos'){
        if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono'}); return; }
        const grupos = await sock.groupFetchAllParticipating();
        let t='📋 *Meus Grupos:*\n'; Object.values(grupos).forEach((g,i)=>{ t+= (i+1)+'. '+g.subject+'\n'; });
        await sock.sendMessage(jid,{text:t}); await reagir('✅'); return;
      }
      if(cmd==='grupodecomandos'){
        if(!isGrupo || !isDono){ await sock.sendMessage(jid,{text:'❌ Só dono em grupo'}); return; }
        config.grupoDeComandos = jid.replace('@g.us',''); salvar('config.json',config);
        await sock.sendMessage(jid,{text:'✅ Grupo de Comandos ativado!'}); await reagir('✅'); return;
      }
      if(cmd==='sair'){
        if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono'}); return; }
        if(isGrupo){ await sock.sendMessage(jid,{text:'👋 A sair...'}); await sock.groupLeave(jid); return; }
        return;
      }
      if(cmd==='entra'){
        if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono'}); return; }
        try{ let codigo = argsTexto; if(argsTexto.includes('chat.whatsapp.com/')) codigo = argsTexto.split('chat.whatsapp.com/')[1].split(' ')[0]; const gid = await sock.groupAcceptInvite(codigo); await sock.sendMessage(jid,{text:'✅ Entrei! ID: '+gid.replace('@g.us','')}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Link inválido'}); }
        return;
      }
      if(cmd==='alugar'){
        if(!isCmdComandos || !isDono){ await sock.sendMessage(jid,{text:'❌ Só dono no Grupo de Comandos'}); return; }
        const pa = argsTexto.split(','); const gidRaw = normalizar(pa[0]); const gid = gidRaw+'@g.us';
        let nomeGrupo = gidRaw; try{ const meta=await sock.groupMetadata(gid); nomeGrupo=meta.subject; }catch(e){}
        const dias = parseInt(pa[1]); if(!dias){ await sock.sendMessage(jid,{text:'Usa: .alugar ID,30'}); return; }
        const vence = new Date(); vence.setDate(vence.getDate()+dias); rentals[gid]={vence: vence.toISOString(), nome: nomeGrupo}; salvar('rentals.json',rentals);
        await sock.sendMessage(jid,{text:'✅ Grupo alugado! '+nomeGrupo+' Dias: '+dias}); await reagir('✅'); return;
      }
      if(cmd==='aluguelinfo'){
        if(!isCmdComandos || !isDono){ await sock.sendMessage(jid,{text:'❌ Só dono no Grupo de Comandos'}); return; }
        const gruposBot = await sock.groupFetchAllParticipating();
        const ativos = Object.keys(rentals).filter(g=>diasRestantes(g)>0);
        let t='📊 Total: '+Object.keys(gruposBot).length+' Ativos: '+ativos.length+'\n';
        ativos.forEach((g,i)=>{ t+= (i+1)+'. '+(gruposBot[g]?.subject||g)+' Dias: '+diasRestantes(g)+'\n'; });
        await sock.sendMessage(jid,{text:t}); await reagir('✅'); return;
      }
      if(cmd==='ban'){
        if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; }
        const adm = await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; }
        if(!alvoNum){ await sock.sendMessage(jid,{text:'Usa: .ban @pessoa'}); return; }
        if(alvoNum===config.dono){ await sock.sendMessage(jid,{text:'❌ Não podes banir o dono!'}); return; }
        try{ await sock.groupParticipantsUpdate(jid,[alvoJid],'remove'); await sock.sendMessage(jid,{text:'🚫 Banido! @'+alvoNum, mentions:[alvoJid]}); await reagir('✅'); }catch(e){ await sock.sendMessage(jid,{text:'❌ Não consegui banir. O bot é ADM?'}); }
        return;
      }
      if(cmd==='add'){
        if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; }
        const adm = await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; }
        const n = normalizar(args[0]); if(!n){ await sock.sendMessage(jid,{text:'Usa: .add 84xxxxxxx'}); return; }
        try{ await sock.groupParticipantsUpdate(jid,[n+'@s.whatsapp.net'],'add'); await sock.sendMessage(jid,{text:'✅ Adicionado: '+n}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Não consegui adicionar, a pessoa tem que entrar pelo link.'}); }
        return;
      }
      if(cmd==='promover'){
        if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; }
        const adm = await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; }
        if(!alvoJid){ await sock.sendMessage(jid,{text:'Usa: .promover @pessoa'}); return; }
        try{ await sock.groupParticipantsUpdate(jid,[alvoJid],'promote'); await sock.sendMessage(jid,{text:'✅ Promovido! @'+alvoNum, mentions:[alvoJid]}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Não consegui promover. O bot é ADM?'}); }
        return;
      }
      if(cmd==='grupo'){
        if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; }
        const adm = await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; }
        const acao = args[0]?.toLowerCase();
        try{ if(acao==='f'){ await sock.groupSettingUpdate(jid,'announcement'); await sock.sendMessage(jid,{text:'🔒 Grupo fechado!'}); } else if(acao==='a'){ await sock.groupSettingUpdate(jid,'not_announcement'); await sock.sendMessage(jid,{text:'✅ Grupo aberto!'}); } else { await sock.sendMessage(jid,{text:'Usa: .grupo a ou .grupo f'}); } }catch(e){ await sock.sendMessage(jid,{text:'❌ Não consegui. O bot é ADM?'}); }
        return;
      }
      if(cmd==='limpar'){
        const adm = await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; }
        await sock.sendMessage(jid,{text:'\n'.repeat(30)+'🧹 Chat limpo!'}); await reagir('✅'); return;
      }
    });
  }catch(e){ console.log('Erro fatal: '+e.message); }
}
iniciar();
               
