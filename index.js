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
let protecao = ler('protecao.json', {});
let welcome = ler('welcome.json', {});
let detector = ler('detector.json', {});
let nanos = ler('nanos.json', {});
let ultimoCodigo = '';
function normalizar(n){ n=String(n||'').replace(/[^0-9]/g,''); if(n.startsWith('84')||n.startsWith('85')||n.startsWith('86')||n.startsWith('87')) n='258'+n; return n; }
function temPlano(gid){ if(!rentals[gid]) return false; return new Date(rentals[gid].vence).getTime() > Date.now(); }
function diasRestantes(gid){ if(!rentals[gid]) return 0; return Math.ceil((new Date(rentals[gid].vence).getTime() - Date.now())/86400000); }
async function iniciar(){
  try{
    const { state, saveCreds } = await useMultiFileAuthState('sessao');
    const sock = makeWASocket({ auth: state, logger: pino({level:'silent'}), printQRInTerminal: false });
    sock.ev.on('creds.update', saveCreds);
    if(!state.creds.registered){ setTimeout(async ()=>{ try{ ultimoCodigo = await sock.requestPairingCode(config.numeroBot); console.log('CODIGO: '+ultimoCodigo); }catch(e){ console.log('Erro pairing: '+e.message); } }, 3000); }
    sock.ev.on('connection.update', (u)=>{ const { connection, lastDisconnect } = u; if(connection==='close'){ const r = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut; console.log('Desconectado'); if(r) iniciar(); } if(connection==='open') console.log('Bot pronto! Dono: '+config.dono); });
    sock.ev.on('group-participants.update', async (u)=>{
      try{ const gid=u.id; if(u.action==='add'){ for(const p of u.participants){ if(p.includes(sock.user.id.split(':')[0])) continue; if(welcome[gid]?.on){ let t=(welcome[gid].texto||'👋 Bem-vindo {nome}!').replaceAll('{nome}','@'+normalizar(p)); await sock.sendMessage(gid,{text:t, mentions:[p]}); } } } }catch(e){}
    });
    sock.ev.on('messages.upsert', async ({messages})=>{
      const m = messages[0]; if(!m.message || m.key.fromMe) return;
      const jid = m.key.remoteJid; const isGrupo = jid.endsWith('@g.us');
      const texto = (m.message.conversation || m.message.extendedTextMessage?.text || m.message.imageMessage?.caption || '').trim();
      const remetenteJid = m.key.participant || jid; const remetente = normalizar(remetenteJid.split('@')[0]);
      const isDono = remetente === config.dono; const isCmdComandos = jid === config.grupoDeComandos+'@g.us';
      const reagir = async (e)=>{ try{ await sock.sendMessage(jid,{react:{text:e,key:m.key}});}catch(e){} };
      const eAdm = async ()=>{ if(!isGrupo) return false; try{ const meta = await sock.groupMetadata(jid); const p = meta.participants.find(x=>normalizar(x.id)===remetente); return p?.admin==='admin' || p?.admin==='superadmin' || isDono; }catch(e){ return isDono; } };
      if(isGrupo && protecao[jid] && !texto.startsWith('.')){
        const adm = await eAdm();
        if(!adm){
          const temFoto = !!m.message.imageMessage;
          if(protecao[jid].antilink && (texto.includes('http')||texto.includes('chat.whatsapp.com')||texto.includes('www.'))){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await sock.sendMessage(jid,{text:'🚫 Link apagado! @'+remetente, mentions:[remetenteJid]}); return; }
          if(protecao[jid].antifoto && temFoto){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await sock.sendMessage(jid,{text:'❌ Fotos não permitidas!'}); return; }
        }
      }
      if(isGrupo && nanos[jid]?.on && !texto.startsWith('.')){
        const achou = nanos[jid].lista.find(n=>{
          const t = texto.toLowerCase(); const g = n.gatilho.toLowerCase();
          if(n.tipo==='exato') return t===g;
          if(n.tipo==='inicio') return t.startsWith(g);
          if(n.tipo==='fim') return t.endsWith(g);
          return false;
        });
        if(achou){
          let r = achou.resposta.replace(/@user/g, '@'+remetente);
          await sock.sendMessage(jid,{text:r, mentions:[remetenteJid]});
          return;
        }
      }
      if(isGrupo && detector[jid] && !texto.startsWith('.')){
        const low = texto.toLowerCase();
        if(low.includes('m-pesa')||low.includes('e-mola')||low.includes('mkesh')||low.includes('mzn')||!!m.message.imageMessage){ await sock.sendMessage(jid,{text:'💰 *Pagamento Detectado!* De: @'+remetente+'\nPara confirmar: .venda @pessoa valor', mentions:[remetenteJid]}); }
        return;
      }
      if(!texto.startsWith('.')) return;
      const partes = texto.slice(1).split(' '); const cmd = partes[0].toLowerCase(); const argsTexto = partes.slice(1).join(' '); const args = partes.slice(1);
      const citadoJid = m.message.extendedTextMessage?.contextInfo?.participant; const citadoNum = citadoJid ? normalizar(citadoJid) : null;
      const mencionado = m.message.extendedTextMessage?.contextInfo?.mentionedJid?.[0]; const mencionadoNum = mencionado ? normalizar(mencionado) : null;
      const alvoNum = mencionadoNum || citadoNum || normalizar(args[0]||''); const alvoJid = mencionado || citadoJid || (alvoNum ? alvoNum+'@s.whatsapp.net' : null);
      if(cmd==='menu'){ let menu='🤖 *MENU - Bot v1.4.1*\n\n'; comandosLista.forEach(c=>{ menu+='.'+c.nome+' - '+c.descricao+'\n'; }); menu+='\nDono: '+config.dono+' | Total: '+comandosLista.length; await sock.sendMessage(jid,{text:menu}); await reagir('✅'); return; }
      if(cmd==='me'){ await sock.sendMessage(jid,{text:'📌 Número: '+remetente+'\nDono: '+config.dono}); await reagir('✅'); return; }
      if(cmd==='dono'){ if(!argsTexto){ await sock.sendMessage(jid,{text:'👑 Dono: '+config.dono}); return; } if(!isCmdComandos||!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono no Grupo de Comandos'}); return; } const novo=normalizar(args[0]); config.dono=novo; salvar('config.json',config); await sock.sendMessage(jid,{text:'✅ Dono novo: '+novo}); return; }
      if(cmd==='grupos'){ if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono'}); return; } const grupos=await sock.groupFetchAllParticipating(); let t='📋 *Meus Grupos:*\n'; Object.values(grupos).forEach((g,i)=>{ t+=(i+1)+'. '+g.subject+'\n'; }); await sock.sendMessage(jid,{text:t}); return; }
      if(cmd==='grupodecomandos'){ if(!isGrupo||!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono em grupo'}); return; } config.grupoDeComandos=jid.replace('@g.us',''); salvar('config.json',config); await sock.sendMessage(jid,{text:'✅ Grupo de Comandos ativado!'}); return; }
      if(cmd==='sair'){ if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono'}); return; } if(isGrupo){ await sock.sendMessage(jid,{text:'👋 A sair...'}); await sock.groupLeave(jid); } return; }
      if(cmd==='entra'){ if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono'}); return; } try{ let codigo=argsTexto; if(argsTexto.includes('chat.whatsapp.com/')) codigo=argsTexto.split('chat.whatsapp.com/')[1].split(' ')[0]; const gid=await sock.groupAcceptInvite(codigo); await sock.sendMessage(jid,{text:'✅ Entrei! ID: '+gid.replace('@g.us','')}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Link inválido'}); } return; }
      if(cmd==='alugar'){ if(!isCmdComandos||!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono no Grupo de Comandos'}); return; } const pa=argsTexto.split(','); const gidRaw=normalizar(pa[0]); const gid=gidRaw+'@g.us'; let nomeGrupo=gidRaw; try{ const meta=await sock.groupMetadata(gid); nomeGrupo=meta.subject; }catch(e){} const dias=parseInt(pa[1]); if(!dias){ await sock.sendMessage(jid,{text:'Usa: .alugar ID,30'}); return; } const vence=new Date(); vence.setDate(vence.getDate()+dias); rentals[gid]={vence:vence.toISOString(), nome:nomeGrupo}; salvar('rentals.json',rentals); await sock.sendMessage(jid,{text:'✅ Grupo alugado! '+nomeGrupo+' Dias: '+dias}); return; }
      if(cmd==='aluguelinfo'){ if(!isCmdComandos||!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono no Grupo de Comandos'}); return; } const gruposBot=await sock.groupFetchAllParticipating(); const ativos=Object.keys(rentals).filter(g=>diasRestantes(g)>0); let t='📊 Total: '+Object.keys(gruposBot).length+' Ativos: '+ativos.length+'\n'; ativos.forEach((g,i)=>{ t+=(i+1)+'. '+(gruposBot[g]?.subject||g)+' Dias: '+diasRestantes(g)+'\n'; }); await sock.sendMessage(jid,{text:t}); return; }
      if(cmd==='ban'){ if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; } const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } if(!alvoNum){ await sock.sendMessage(jid,{text:'Usa: .ban @pessoa'}); return; } if(alvoNum===config.dono){ await sock.sendMessage(jid,{text:'❌ Não podes banir o dono!'}); return; } try{ await sock.groupParticipantsUpdate(jid,[alvoJid],'remove'); await sock.sendMessage(jid,{text:'🚫 Banido! @'+alvoNum, mentions:[alvoJid]}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Não consegui banir. O bot é ADM?'}); } return; }
      if(cmd==='add'){ if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; } const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } const n=normalizar(args[0]); if(!n){ await sock.sendMessage(jid,{text:'Usa: .add 84xxxxxxx'}); return; } try{ await sock.groupParticipantsUpdate(jid,[n+'@s.whatsapp.net'],'add'); await sock.sendMessage(jid,{text:'✅ Adicionado: '+n}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Não consegui adicionar, a pessoa tem que entrar pelo link.'}); } return; }
      if(cmd==='promover'){ if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; } const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } if(!alvoJid){ await sock.sendMessage(jid,{text:'Usa: .promover @pessoa'}); return; } try{ await sock.groupParticipantsUpdate(jid,[alvoJid],'promote'); await sock.sendMessage(jid,{text:'✅ Promovido! @'+alvoNum, mentions:[alvoJid]}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Não consegui promover. O bot é ADM?'}); } return; }
      if(cmd==='grupo'){ if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; } const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } const acao=args[0]?.toLowerCase(); try{ if(acao==='f'){ await sock.groupSettingUpdate(jid,'announcement'); await sock.sendMessage(jid,{text:'🔒 Grupo fechado!'}); } else if(acao==='a'){ await sock.groupSettingUpdate(jid,'not_announcement'); await sock.sendMessage(jid,{text:'✅ Grupo aberto!'}); } else { await sock.sendMessage(jid,{text:'Usa: .grupo a ou .grupo f'}); } }catch(e){ await sock.sendMessage(jid,{text:'❌ Não consegui. O bot é ADM?'}); } return; }
      if(cmd==='limpar'){ const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } await sock.sendMessage(jid,{text:'\n'.repeat(30)+'🧹 Chat limpo!'}); return; }
      if(cmd==='antilink'||cmd==='antifoto'){ const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } if(!protecao[jid]) protecao[jid]={}; const a=argsTexto.toLowerCase(); if(a.includes('on')){ protecao[jid][cmd]=true; salvar('protecao.json',protecao); await sock.sendMessage(jid,{text:'✅ '+cmd+' ligado!'}); return; } if(a.includes('off')){ protecao[jid][cmd]=false; salvar('protecao.json',protecao); await sock.sendMessage(jid,{text:'✅ '+cmd+' desligado!'}); return; } await sock.sendMessage(jid,{text:cmd+' atual: '+(protecao[jid][cmd]?'ON':'OFF')}); return; }
      if(cmd==='welcome'){ const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } if(!welcome[jid]) welcome[jid]={on:false, texto:'👋 Bem-vindo {nome} ao grupo!'}; const a=argsTexto.toLowerCase(); if(a.startsWith('on')){ welcome[jid].on=true; salvar('welcome.json',welcome); await sock.sendMessage(jid,{text:'✅ Welcome ligado!'}); return; } if(a.startsWith('off')){ welcome[jid].on=false; salvar('welcome.json',welcome); await sock.sendMessage(jid,{text:'✅ Welcome desligado!'}); return; } if(a.startsWith('set')){ welcome[jid].texto=argsTexto.slice(3).trim(); salvar('welcome.json',welcome); await sock.sendMessage(jid,{text:'✅ Texto guardado!'}); return; } await sock.sendMessage(jid,{text:'Usa: .welcome on / off / set texto'}); return; }
      if(cmd==='detector'){ const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } const a=argsTexto.toLowerCase(); if(a.includes('on')){ detector[jid]=true; salvar('detector.json',detector); await sock.sendMessage(jid,{text:'✅ Detector ligado!'}); return; } if(a.includes('off')){ detector[jid]=false; salvar('detector.json',detector); await sock.sendMessage(jid,{text:'✅ Detector desligado!'}); return; } await sock.sendMessage(jid,{text:'Detector: '+(detector[jid]?'ON':'OFF')}); return; }
      if(cmd==='nanoativar'){ const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } if(!nanos[jid]) nanos[jid]={on:false,lista:[]}; if(argsTexto.includes('on')){ nanos[jid].on=true; salvar('nanos.json',nanos); await sock.sendMessage(jid,{text:'✅ NanoComandos ligados!'}); return; } if(argsTexto.includes('off')){ nanos[jid].on=false; salvar('nanos.json',nanos); await sock.sendMessage(jid,{text:'✅ NanoComandos desligados!'}); return; } await sock.sendMessage(jid,{text:'Nano: '+(nanos[jid].on?'ON':'OFF')}); return; }
      if(cmd==='nanoadd'){ const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } if(!nanos[jid]) nanos[jid]={on:true,lista:[]}; const mt=argsTexto.match(/\((.*?)\)\s*,\s*\{(.*?)\}/); if(!mt){ await sock.sendMessage(jid,{text:'Usa: .nanoadd (pombo), {oi @user}'}); return; } let gatilho=mt[1].trim(); let resposta=mt[2].trim(); let tipo='exato'; if(gatilho.startsWith('*')){ tipo='inicio'; gatilho=gatilho.slice(1); } else if(gatilho.endsWith('*')){ tipo='fim'; gatilho=gatilho.slice(0,-1); } nanos[jid].lista.push({tipo,gatilho,resposta}); salvar('nanos.json',nanos); await sock.sendMessage(jid,{text:'✅ Nano criado! Tipo: '+tipo+' | Gatilho: '+gatilho}); return; }
      if(cmd==='limparnanos'){ const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } nanos[jid]={on:true,lista:[]}; salvar('nanos.json',nanos); await sock.sendMessage(jid,{text:'🧼 Todos nanos apagados!'}); return; }
    });
  }catch(e){ console.log('Erro fatal: '+e.message); }
}
iniciar();
