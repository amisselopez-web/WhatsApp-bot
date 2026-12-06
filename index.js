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
      setTimeout(async ()=>{
        try{ ultimoCodigo = await sock.requestPairingCode(config.numeroBot); console.log('CODIGO: '+ultimoCodigo); }catch(e){ console.log('Erro pairing: '+e.message); }
      }, 3000);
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
      const reagir = async (e)=>{ try{ await sock.sendMessage(jid,{react:{text:e,key:m.key}});}catch(e){} };

      if(cmd==='menu'){
        let menu = '🤖 *MENU - Bot v1.4.1*\n\n';
        comandosLista.forEach(c=>{ menu += '.'+c.nome+' - '+c.descricao+'\n'; });
        menu += '\n🤖 Bot v1.4.1 | Dono atual: '+config.dono+' | Total comandos: '+comandosLista.length;
        await sock.sendMessage(jid,{text:menu}); await reagir('✅'); return;
      }
      if(cmd==='me'){
        await sock.sendMessage(jid,{text:'🤖 📌 *Teus Dados*\n- Número: '+remetente+'\n⚙️ Versão: 1.4.1\n👑 Dono atual: '+config.dono}); await reagir('✅'); return;
      }
      if(cmd==='dono'){
        if(!argsTexto){ await sock.sendMessage(jid,{text:'👑 *Dono atual:* '+config.dono}); await reagir('✅'); return; }
        if(!isCmdComandos){ await sock.sendMessage(jid,{text:'❌ Este comando só funciona no Grupo de Comandos.'}); await reagir('❌'); return; }
        if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só o dono atual pode trocar o dono'}); await reagir('❌'); return; }
        const novo = normalizar(args[0]);
        if(!novo || novo.length<9){ await sock.sendMessage(jid,{text:'❌ Número inválido. Usa .dono 2588xxxxxxx'}); await reagir('❌'); return; }
        const antigo = config.dono; config.dono=novo; salvar('config.json',config);
        await sock.sendMessage(jid,{text:'✅ *Dono alterado com sucesso!*\nDono antigo: '+antigo+'\nDono novo: '+novo}); await reagir('✅'); return;
      }
      if(cmd==='grupos'){
        if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono'}); await reagir('❌'); return; }
        const grupos = await sock.groupFetchAllParticipating();
        let t='📋 *Meus Grupos:*\n'; Object.values(grupos).forEach((g,i)=>{ t+= (i+1)+'. '+g.subject+'\n'; });
        await sock.sendMessage(jid,{text:t}); await reagir('✅'); return;
      }
      if(cmd==='grupodecomandos'){
        if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo.'}); await reagir('❌'); return; }
        if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só o dono pode ativar grupo de comandos'}); await reagir('❌'); return; }
        if(jid===config.grupoDeComandos+'@g.us'){ await sock.sendMessage(jid,{text:'⚠️ Este grupo já é o Grupo de Comandos'}); await reagir('❌'); return; }
        config.grupoDeComandos = jid.replace('@g.us',''); salvar('config.json',config);
        await sock.sendMessage(jid,{text:'✅ *Grupo de Comandos ativado!*\nID: '+config.grupoDeComandos}); await reagir('✅'); return;
      }
      if(cmd==='sair'){
        if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só o dono pode usar .sair'}); await reagir('❌'); return; }
        if(argsTexto && !isGrupo){
          const gid = normalizar(argsTexto)+'@g.us';
          try{ await sock.groupLeave(gid); await sock.sendMessage(jid,{text:'✅ *Saí do grupo!* ID: '+normalizar(argsTexto)}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Grupo não encontrado'}); await reagir('❌'); }
          return;
        }
        if(isGrupo){ await reagir('✅'); await sock.sendMessage(jid,{text:'👋 *A sair do grupo...*'}); await sock.groupLeave(jid); return; }
        return;
      }
      if(cmd==='entra'){
        if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só o dono'}); await reagir('❌'); return; }
        const link = argsTexto.trim(); if(!link){ await sock.sendMessage(jid,{text:'Usa: .entra link-do-grupo'}); await reagir('❌'); return; }
        try{
          let codigo = link;
          if(link.includes('chat.whatsapp.com/')) codigo = link.split('chat.whatsapp.com/')[1].split(' ')[0];
          const gid = await sock.groupAcceptInvite(codigo);
          await sock.sendMessage(jid,{text:'✅ *Entrei no grupo!* ID: '+gid.replace('@g.us','')}); await reagir('✅');
        }catch(e){ await sock.sendMessage(jid,{text:'❌ Link inválido ou expirado'}); await reagir('❌'); }
        return;
      }
      if(cmd==='alugar'){
        if(!isCmdComandos){ await sock.sendMessage(jid,{text:'❌ Este comando só funciona no Grupo de Comandos.'}); await reagir('❌'); return; }
        if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só o dono'}); await reagir('❌'); return; }
        const pa = argsTexto.split(','); const gidRaw = normalizar(pa[0]); const gid = gidRaw+'@g.us';
        let nomeGrupo = gidRaw; try{ const meta=await sock.groupMetadata(gid); nomeGrupo=meta.subject; }catch(e){}
        if(pa.length===3){
          const ajuste = parseInt(pa[2]); if(!rentals[gid]) rentals[gid]={vence: new Date().toISOString()};
          const atual = new Date(rentals[gid].vence); atual.setDate(atual.getDate()+ajuste);
          rentals[gid]={vence: atual.toISOString(), nome: nomeGrupo}; salvar('rentals.json',rentals);
          await sock.sendMessage(jid,{text:'✅ *Aluguel corrigido!*\nNome: '+nomeGrupo+'\nID: '+gidRaw+'\nDias restantes agora: '+diasRestantes(gid)}); await reagir('✅'); return;
        }
        const dias = parseInt(pa[1]); if(!dias){ await sock.sendMessage(jid,{text:'Usa: .alugar ID,30'}); await reagir('❌'); return; }
        const vence = new Date(); vence.setDate(vence.getDate()+dias); rentals[gid]={vence: vence.toISOString(), nome: nomeGrupo}; salvar('rentals.json',rentals);
        await sock.sendMessage(jid,{text:'✅ *Grupo alugado!*\nNome: '+nomeGrupo+'\nID: '+gidRaw+'\nDias: '+dias+'\nVence em: '+vence.toLocaleDateString('pt-MZ')}); await reagir('✅'); return;
      }
      if(cmd==='aluguelinfo'){
        if(!isCmdComandos){ await sock.sendMessage(jid,{text:'❌ Este comando só funciona no Grupo de Comandos.'}); await reagir('❌'); return; }
        if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só o dono'}); await reagir('❌'); return; }
        const gruposBot = await sock.groupFetchAllParticipating();
        const ativos = Object.keys(rentals).filter(g=>diasRestantes(g)>0);
        let t='🤖 📊 *Resumo dos Grupos do Bot*\n- Total: *'+Object.keys(gruposBot).length+'*\n- Ativos: *'+ativos.length+'*\n';
        ativos.forEach((g,i)=>{ t+= (i+1)+'. '+(gruposBot[g]?.subject||g)+' ID: '+g.replace('@g.us','')+' Dias: '+diasRestantes(g)+'\n'; });
        await sock.sendMessage(jid,{text:t}); await reagir('✅'); return;
      }
    });
  }catch(e){ console.log('Erro fatal: '+e.message); console.log(e.stack); }
}
iniciar();
