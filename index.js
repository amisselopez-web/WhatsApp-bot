const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers } = require('@whiskeysockets/baileys');
const express = require('express');
const fs = require('fs');
const pino = require('pino');
const app = express();
const PORT = process.env.PORT || 3000;
let ultimoCodigo = '';
let conectado = false;
let tentouCodigo = false;
let aReiniciar = false;
app.get('/', (req,res)=>res.send('Bot v2.3 online! Codigo: <a href="/codigo">/codigo</a> | Status: '+(conectado?'CONECTADO':'A ESPERA')));
app.get('/codigo', (req,res)=>{
  if(conectado) return res.send('<h1>CONECTADO</h1>');
  if(!ultimoCodigo) return res.send('<h1>A gerar codigo... faz refresh em 10s</h1><br><a href="/codigo">Atualizar</a>');
  res.send('<h1 style="font-size:50px;letter-spacing:10px">'+ultimoCodigo+'</h1><p>WhatsApp do bot > Aparelhos conectados > Conectar com numero > cola o codigo</p><br><a href="/codigo">Atualizar</a>');
});
app.get('/reset', (req,res)=>{ try{ fs.rmSync('sessao',{recursive:true, force:true}); }catch(e){} ultimoCodigo=''; conectado=false; tentouCodigo=false; aReiniciar=false; res.send('Sessao apagada! Faz Deploy de novo'); });
app.listen(PORT, ()=>console.log('Porta '+PORT));
function ler(a,p){ try{ if(fs.existsSync(a)) return JSON.parse(fs.readFileSync(a)); }catch(e){} return p; }
function salvar(a,d){ fs.writeFileSync(a, JSON.stringify(d,null,2)); }
let config = ler('config.json', {dono:'258858867544', donoLID:'25885964491894798', numeroBot:'258846830323', grupoDeComandos:'120363423924362724'});
let comandosLista = ler('comandos.json', []);
let rentals = ler('rentals.json', {});
let protecao = ler('protecao.json', {});
let welcome = ler('welcome.json', {});
let detector = ler('detector.json', {});
let nanos = ler('nanos.json', {});
let compras = ler('compras.json', {});
let usados = ler('comprovativos.json', {});
function normalizar(n){
  n=String(n||'').split(':')[0].split('@')[0].replace(/[^0-9]/g,'');
  if(!n) return '';
  if(n.startsWith('252') && n.length >= 14) return '';
  if(n.startsWith('84')||n.startsWith('85')||n.startsWith('86')||n.startsWith('87')) n='258'+n;
  return n;
}
function pegarNumero(jidPn, jidLid){
  let n = normalizar(jidPn);
  if(n) return n;
  let l = String(jidLid||'').split('@')[0].replace(/[^0-9]/g,'');
  if(l && !l.startsWith('252')) return l;
  return '';
}
function temPlano(gid){ if(!rentals[gid]) return false; return new Date(rentals[gid].vence).getTime() > Date.now(); }
function diasRestantes(gid){ if(!rentals[gid]) return 0; return Math.ceil((new Date(rentals[gid].vence).getTime() - Date.now())/86400000); }
function hoje(){ return new Date().toISOString().slice(0,10); }
function extrairTipo(txt){
  let m = txt.match(/\{([^}]+)\}/);
  if(m) return m[1].trim().toUpperCase();
  let m2 = txt.match(/\b(MB|GB|SALDO|MT|MZN)\b/i);
  if(m2){ let t=m2[1].toUpperCase(); if(t==='MT'||t==='MZN') return 'SALDO'; return t; }
  return null;
}
function extrairValor(txt, tipoPadrao){
  let m = txt.match(/(\d+(?:[.,]\d+)?)/);
  if(!m) return null;
  let valor = parseFloat(m[1].replace(',','.'));
  let tipoExplicito = txt.match(/(\d+(?:[.,]\d+)?)\s*(MB|GB|SALDO|MT|MZN)/i);
  let tipo = tipoPadrao || 'SALDO';
  if(tipoExplicito){ tipo = tipoExplicito[2].toUpperCase(); if(tipo==='MT'||tipo==='MZN') tipo='SALDO'; }
  return {valor, tipo};
}
function extrairDestino(texto){
  let m = texto.match(/(84|85|86|87)\d{7}/);
  if(!m) return null;
  return '258' + m[0];
}
function detectarOperadora(texto, low){
  if(low.includes('mkesh')||low.includes('m-kesh')) return 'Mkesh';
  if(low.includes('e-mola')||low.includes('emola')||low.includes('id da transacao')||/PP\d+\./.test(texto)||(low.includes('transferiste')&&low.includes('para conta'))) return 'e-Mola';
  return 'M-Pesa';
}
function extrairChave(texto){
  let m1 = texto.match(/ID da transacao\s*([A-Z0-9\.\-]+)/i);
  if(m1) return m1[1].toUpperCase();
  let m2 = texto.match(/(?:Confirmado|Chave|ID|Ref|Transacao)[:\s]*([A-Z0-9]{6,20})/i);
  if(m2) return m2[1].toUpperCase();
  let m3 = texto.match(/\b(PP\d+[\.\-A-Z0-9]+)\b/);
  if(m3) return m3[1].toUpperCase();
  let m4 = texto.match(/\b([A-Z0-9]{8,15})\b/);
  if(m4) return m4[1].toUpperCase();
  return 'N/A';
}
async function registrarCompra(jid, sock, alvoNum, alvoJid, textoValor, tipoGrupo, reagir, nomePessoa){
  if(!alvoNum || alvoNum.startsWith('252')) return null;
  if(!compras[jid].users) compras[jid].users={};
  if(!compras[jid].ordem) compras[jid].ordem=[];
  const info = extrairValor(textoValor, tipoGrupo);
  if(!info) return null;
  if(!compras[jid].users[alvoNum]){ compras[jid].ordem.push(alvoNum); compras[jid].users[alvoNum]={total:0,qtd:0,ultimoDia:'',hojeQtd:0, ultimaCompra:0, nome: nomePessoa||alvoNum}; }
  let u = compras[jid].users[alvoNum];
  if(nomePessoa && nomePessoa !== alvoNum) u.nome = nomePessoa;
  let agora = Date.now();
  let diasSemComprar = 0;
  if(u.ultimaCompra) diasSemComprar = Math.floor((agora - u.ultimaCompra) / 86400000);
  let primeiraHoje = false;
  if(u.ultimoDia !== hoje()){ u.ultimoDia = hoje(); u.hojeQtd = 0; primeiraHoje = true; }
  u.hojeQtd += 1; u.qtd += 1; u.total += info.valor;
  u.ultimaCompra = agora;
  salvar('compras.json', compras);
  let ordenados = Object.entries(compras[jid].users).sort((a,b)=>b[1].total - a[1].total);
  let numeroComprador = ordenados.findIndex(([n])=> n===alvoNum)+1;
  let maior = ordenados.length ? ordenados[0][1].total : 0;
  let totalMostrar = u.total, maiorMostrar = maior, unidade = info.tipo;
  if(info.tipo==='MB'){ totalMostrar = (u.total/1024).toFixed(2); maiorMostrar = (maior/1024).toFixed(2); unidade='GB'; }
  let mostrarNome = u.nome && !u.nome.startsWith('252') ? u.nome : alvoNum;
  let msg = 'Obrigado @'+alvoNum+' por comprar *'+info.valor+' '+info.tipo+'*!\n👤 '+mostrarNome;
  if(primeiraHoje) msg += '\nVocê está fazendo a sua primeira compra do dia!';
  if(diasSemComprar >= 1) msg += '\nHá '+diasSemComprar+' dias que você não comprava. Bom tê-lo(a) de volta!';
  msg += '\n\nVocê é o comprador nº '+numeroComprador+' do grupo, com um total acumulado de '+totalMostrar+unidade+'.';
  msg += '\nO maior comprador já acumulou '+maiorMostrar+unidade+'.';
  msg += '\nRumo ao topo para desbloquear bônus!';
  await sock.sendMessage(jid,{text:msg, mentions:[alvoJid]});
  if(reagir) await reagir('✅');
  return true;
  }
async function iniciar(){
try{
const { state, saveCreds } = await useMultiFileAuthState('sessao');
const sock = makeWASocket({ auth: state, logger: pino({level:'silent'}), printQRInTerminal: false, browser: Browsers.macOS('Safari'), syncFullHistory: false });
sock.ev.on('creds.update', saveCreds);
if(!state.creds.registered && !tentouCodigo){
  tentouCodigo = true;
  setTimeout(async ()=>{
    try{
      const codigo = await sock.requestPairingCode(normalizar(config.numeroBot));
      ultimoCodigo = codigo;
      console.log('CODIGO: '+codigo);
    }catch(e){ console.log('Erro codigo: '+e.message); tentouCodigo=false; }
  }, 8000);
}
sock.ev.on('connection.update', async (u)=>{ const { connection, lastDisconnect } = u;
  if(connection==='close'){
    conectado=false;
    const code = lastDisconnect?.error?.output?.statusCode;
    console.log('Fechou, codigo erro: '+code);
    if(code === DisconnectReason.loggedOut){
      try{ fs.rmSync('sessao',{recursive:true, force:true}); }catch(e){}
      ultimoCodigo=''; tentouCodigo=false; aReiniciar=false;
      setTimeout(()=>iniciar(), 5000); return;
    }
    if(code === 405){
      console.log('ERRO 405: Numero recusado. A tentar em 30s...');
      ultimoCodigo=''; tentouCodigo=false;
      if(!aReiniciar){ aReiniciar=true; setTimeout(()=>{ aReiniciar=false; iniciar(); }, 30000); }
      return;
    }
    if(!aReiniciar){
      aReiniciar=true;
      ultimoCodigo=''; tentouCodigo=false;
      setTimeout(()=>{ aReiniciar=false; iniciar(); }, 15000);
    }
    return;
  }
  if(connection==='open'){ console.log('Bot pronto!'); conectado=true; ultimoCodigo=''; aReiniciar=false; } });
sock.ev.on('group-participants.update', async (u)=>{ try{ const gid=u.id; for(const p of u.participants){ if(p.includes(sock.user.id.split(':')[0])){ try{ await sock.groupParticipantsUpdate(gid,[p],'promote'); }catch(e){} continue; } if(!temPlano(gid)) continue; if(u.action==='add'){ if(welcome[gid]?.on){ let nomeGrupo='este grupo'; try{ let mg=await sock.groupMetadata(gid); nomeGrupo=mg.subject; }catch(e){} let pn = u.participantsPn ? u.participantsPn[0] : p; let numLimpo = pegarNumero(pn, p); let t=(welcome[gid].texto||'Bem-vindo {nome}!').replaceAll('{nome}','@'+numLimpo).replaceAll('{@user}','@'+numLimpo).replaceAll('@user','@'+numLimpo).replaceAll('{numero}', numLimpo).replaceAll('{grupo}', nomeGrupo); await sock.sendMessage(gid,{text:t, mentions:[p]}); } } } }catch(e){} });
sock.ev.on('messages.upsert', async ({messages})=>{
const m = messages[0]; if(!m.message || m.key.fromMe) return;
const jid = m.key.remoteJid; const isGrupo = jid.endsWith('@g.us');
const texto = (m.message.conversation || m.message.extendedTextMessage?.text || m.message.imageMessage?.caption || m.message.documentMessage?.caption || m.message.videoMessage?.caption || '').trim();
const remetenteJid = m.key.participantPn || m.key.participant || jid;
const remetente = pegarNumero(m.key.participantPn, m.key.participant);
const remetenteLID = normalizar(m.key.participant);
const nomePessoa = m.pushName || remetente;
const isDono = remetente === config.dono || remetenteLID === config.donoLID || remetente === config.donoLID || remetenteLID === config.dono || (remetente && remetente.endsWith(config.dono.slice(-9))) || config.dono.endsWith(remetente.slice(-9));
const isCmdComandos = jid === config.grupoDeComandos+'@g.us';
const reagir = async (e)=>{ try{ await sock.sendMessage(jid,{react:{text:e,key:m.key}});}catch(e){} };
const eAdm = async ()=>{ if(!isGrupo) return false; try{ const meta = await sock.groupMetadata(jid); const p = meta.participants.find(x=>pegarNumero(x.pn, x.id)===remetente || normalizar(x.id)===remetenteLID); return p?.admin==='admin' || p?.admin==='superadmin' || isDono; }catch(e){ return isDono; } };
if(isGrupo && !temPlano(jid) && !isCmdComandos && !texto.startsWith('.')) return;
if(isGrupo && protecao[jid] && !texto.startsWith('.')){ const adm = await eAdm(); if(!adm){ const temFoto = !!m.message.imageMessage; if(protecao[jid].antilink && (texto.includes('http')||texto.includes('chat.whatsapp.com')||texto.includes('www.'))){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await sock.sendMessage(jid,{text:'Link apagado! @'+remetente, mentions:[remetenteJid]}); return; } if(protecao[jid].antifoto && temFoto){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await sock.sendMessage(jid,{text:'Fotos nao permitidas!'}); return; } } }
if(isGrupo && nanos[jid]?.on && !texto.startsWith('.')){ const achou = nanos[jid].lista.find(n=>{ const t = texto.toLowerCase(); const g = n.gatilho.toLowerCase(); if(n.tipo==='exato') return t===g; if(n.tipo==='inicio') return t.startsWith(g); if(n.tipo==='fim') return t.endsWith(g); return false; }); if(achou){ let r = achou.resposta.replace(/@user/g, '@'+remetente); await sock.sendMessage(jid,{text:r, mentions:[remetenteJid]}); return; } }
if(isGrupo && detector[jid] && !texto.startsWith('.')){
  const low = texto.toLowerCase();
  const temMidia = !!m.message.imageMessage || !!m.message.documentMessage || !!m.message.videoMessage;
  const ePagamento = temMidia || low.includes('m-pesa')||low.includes('mpesa')||low.includes('e-mola')||low.includes('emola')||low.includes('mkesh')||low.includes('confirmado')||low.includes('transferiste')||low.includes('comprovativo')||low.includes('id da transacao');
  if(ePagamento){
    let tipoPag = detectarOperadora(texto, low);
    let chave = extrairChave(texto);
    let valorM = texto.match(/(\d+(?:[.,]\d+)?)\s*(?:MT|MZN|Meticais)/i);
    let valor = valorM ? valorM[1]+' MT' : 'N/A';
    let destinoNum = extrairDestino(texto);
    let destino = destinoNum ? destinoNum : 'Não identificado';
    let hora = new Date().toLocaleTimeString('pt-MZ',{hour:'2-digit',minute:'2-digit'});
    if(chave !== 'N/A' && usados[chave]){
      let primeiro = usados[chave];
      let msgDuplicado = '❌ *Comprovativo já utilizado!*\n🔑 Chave: '+chave+'.\n👤 Primeiro uso: @'+primeiro.user+'\n👥 Grupo: '+primeiro.grupo+'\n🕒 hoje às '+primeiro.hora;
      await sock.sendMessage(jid,{text:msgDuplicado, mentions:[primeiro.userJid]});
      if(reagir) await reagir('❌');
      return;
    }
    if(chave !== 'N/A'){
      usados[chave] = { user: remetente, userJid: remetenteJid, grupo: jid.replace('@g.us',''), grupoJid: jid, hora: hora, data: hoje(), valor: valor, destino: destino };
      salvar('comprovativos.json', usados);
    }
    let msgDet = '🧾 *Comprovativo detectado* ('+tipoPag+')\n🔑 Chave: '+chave+'\n🏦 Destino validado: '+destino+'\n💵 Valor: '+valor+'\n🕒 Hoje às '+hora;
    await sock.sendMessage(jid,{text:msgDet});
  }
  return;
}
if(!texto.startsWith('.')) return;
const partes = texto.slice(1).split(' '); const cmd = partes[0].toLowerCase(); const argsTexto = partes.slice(1).join(' '); const args = partes.slice(1);
if(isGrupo && !isCmdComandos && !temPlano(jid)){ if(!['me','id','dono','grupodecomandos'].includes(cmd)){ await sock.sendMessage(jid,{text:'Sem plano ativo! Fala com o dono: '+config.dono}); return; } }
const ctx = m.message.extendedTextMessage?.contextInfo || m.message.imageMessage?.contextInfo || m.message.videoMessage?.contextInfo || {};
const citadoJid = ctx.participantPn || ctx.participant; const citadoNum = citadoJid ? pegarNumero(ctx.participantPn, ctx.participant) : null;
const mencionado = ctx.mentionedJid?.[0]; const mencionadoNum = mencionado ? pegarNumero(mencionado, mencionado) : null;
const alvoNum = citadoNum || mencionadoNum || normalizar(args[0]||'');
const alvoJid = citadoJid || mencionado || (alvoNum ? alvoNum+'@s.whatsapp.net' : null);
if(cmd==='compras'){ if(!isGrupo) return; const adm = await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'So ADM'}); return; } if(!compras[jid]) compras[jid]={on:false, tipo:'SALDO', users:{}, ordem:[]}; const a = argsTexto.toLowerCase(); if(a.includes('on')){ let tipo = extrairTipo(argsTexto) || compras[jid].tipo || 'SALDO'; compras[jid].on=true; compras[jid].tipo=tipo; salvar('compras.json',compras); await sock.sendMessage(jid,{text:'Compras LIGADO! Tipo: '+tipo}); return; } if(a.includes('off')){ compras[jid].on=false; salvar('compras.json',compras); await sock.sendMessage(jid,{text:'Compras DESLIGADO!'}); return; } await sock.sendMessage(jid,{text:'Compras: '+(compras[jid].on?'ON':'OFF')+' Tipo: '+compras[jid].tipo}); return; }
if(cmd==='compra'){ if(!isGrupo) return; if(!compras[jid]?.on){ await sock.sendMessage(jid,{text:'Compras OFF! ADM liga com: .compras on {MB}'}); return; } if(!argsTexto){ await sock.sendMessage(jid,{text:'Usa: Responde a msg com .compra 512mb'}); return; } let ok = await registrarCompra(jid, sock, citadoNum || remetente, citadoJid || remetenteJid, argsTexto, compras[jid].tipo, reagir, nomePessoa); if(!ok) await sock.sendMessage(jid,{text:'Usa: .compra 512mb'}); return; }
if(cmd==='venda'){ if(!isGrupo) return; if(!compras[jid]?.on) return; const adm = await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'So ADM'}); return; } let ok = await registrarCompra(jid, sock, citadoNum || mencionadoNum || remetente, citadoJid || mencionado || remetenteJid, argsTexto.replace(/@\S+/,'').trim(), compras[jid].tipo, reagir, nomePessoa); if(!ok) await sock.sendMessage(jid,{text:'Usa: .venda 512mb'}); return; }
if(cmd==='ranking' || cmd==='top'){ if(!isGrupo) return; let lista = Object.entries(compras[jid]?.users||{}).sort((a,b)=>b[1].total-a[1].total).slice(0,10); if(lista.length===0){ await sock.sendMessage(jid,{text:'Nenhuma compra ainda!'}); return; } let t='TOP COMPRADORES - '+compras[jid].tipo+'\n\n'; lista.forEach(([num,d],i)=>{ t+=(i+1)+'. @'+num+' - '+d.total+' '+compras[jid].tipo+' ('+d.qtd+' compras)\n'; }); await sock.sendMessage(jid,{text:t, mentions: lista.map(([n])=> n+'@s.whatsapp.net')}); return; }
if(cmd==='meusaldo' || cmd==='saldo'){ if(!isGrupo) return; let u = compras[jid]?.users?.[remetente]; if(!u){ await sock.sendMessage(jid,{text:'Ainda nao compraste nada!'}); return; } await sock.sendMessage(jid,{text:'Teu Saldo: '+u.total+' '+compras[jid].tipo+' | Compras: '+u.qtd+' | Hoje: '+u.hojeQtd}); return; }
if(cmd==='zerarcompras'){ if(!isGrupo) return; const adm = await eAdm(); if(!adm) return; let tipoAtual = compras[jid]?.tipo || 'SALDO'; compras[jid]={on:true, tipo:tipoAtual, users:{}, ordem:[]}; salvar('compras.json',compras); await sock.sendMessage(jid,{text:'Compras zeradas!'}); return; }
if(cmd==='zerarcomprovativos'){ if(!isDono) return; usados={}; salvar('comprovativos.json', usados); await sock.sendMessage(jid,{text:'Comprovativos zerados! Todas as chaves podem ser usadas de novo.'}); return; }
if(cmd==='bot'){ if(!isGrupo){ await sock.sendMessage(jid,{text:'Bot v2.3 Dono: '+config.dono}); return; } const dias=diasRestantes(jid); const ativo=temPlano(jid); let t='STATUS DO BOT\nID: '+jid.replace('@g.us','')+'\n'; if(ativo){ t+='Aluguel ATIVO | Dias: '+dias; if(rentals[jid]) t+='\nVence: '+new Date(rentals[jid].vence).toLocaleDateString('pt-MZ'); } else { t+='Sem aluguel ativo'; } await sock.sendMessage(jid,{text:t}); return; }
if(cmd==='id'){ if(!isGrupo){ await sock.sendMessage(jid,{text:'Teu ID: '+remetente}); return; } await sock.sendMessage(jid,{text:'ID do grupo: '+jid.replace('@g.us','')}); return; }
if(cmd==='menu'){ let menu='MENU - Bot v2.3\n\n.bot\n.id\n.compras on {MB}\n.compra 512mb\n.ranking\n.meusaldo\n.detector on\n.nanoativar on\n.nanoadd {gatilho}, {resposta}\n.entra link\n.entraadm link\n.apagar\n'; comandosLista.forEach(c=>{ menu+='.'+c.nome+' - '+c.descricao+'\n'; }); await sock.sendMessage(jid,{text:menu}); return; }
if(cmd==='me'){ await sock.sendMessage(jid,{text:'Numero: '+remetente+'\nNome: '+nomePessoa+'\nDono: '+config.dono+'\nEs dono? '+(isDono?'SIM':'NAO')}); return; }
if(cmd==='dono'){ if(!argsTexto){ await sock.sendMessage(jid,{text:'Dono: '+config.dono}); return; } if(!isCmdComandos||!isDono) return; const novo=normalizar(args[0]); config.dono=novo; salvar('config.json',config); await sock.sendMessage(jid,{text:'Dono novo: '+novo}); return; }
if(cmd==='grupos'){ if(!isDono) return; const grupos=await sock.groupFetchAllParticipating(); let t='Meus Grupos:\n'; Object.values(grupos).forEach((g,i)=>{ t+=(i+1)+'. '+g.subject+'\nID: '+g.id.replace('@g.us','')+'\n'; }); await sock.sendMessage(jid,{text:t}); return; }
if(cmd==='grupodecomandos'){ if(!isGrupo||!isDono) return; config.grupoDeComandos=jid.replace('@g.us',''); salvar('config.json',config); await sock.sendMessage(jid,{text:'Grupo de Comandos ativado!'}); return; }
if(cmd==='sair'){ if(!isDono) return; if(isGrupo){ await sock.sendMessage(jid,{text:'A sair...'}); await sock.groupLeave(jid); } return; }
if(cmd==='entra'){ if(!isDono){ await sock.sendMessage(jid,{text:'So dono pode usar .entra'}); return; } try{ let link = argsTexto.trim(); let codigo = link; if(link.includes('chat.whatsapp.com/')){ codigo = link.split('chat.whatsapp.com/')[1]; } codigo = codigo.split('?')[0].split('/')[0].split(' ')[0].trim(); const gid=await sock.groupAcceptInvite(codigo); await sock.sendMessage(jid,{text:'Entrei! ID: '+gid.replace('@g.us','')+'\nAgora manda no grupo: .entraadm'}); }catch(e){ await sock.sendMessage(jid,{text:'Link invalido ou bot ja esta no grupo / link expirou.'}); } return; }
if(cmd==='entraadm'){ if(!isDono){ await sock.sendMessage(jid,{text:'So dono pode usar .entraadm'}); return; } try{ let gidAlvo = jid; if(argsTexto && argsTexto.includes('chat.whatsapp.com/')){ let codigo = argsTexto.split('chat.whatsapp.com/')[1].split('?')[0].split('/')[0].split(' ')[0].trim(); gidAlvo = await sock.groupAcceptInvite(codigo); await sock.sendMessage(jid,{text:'Entrei! Agora a tentar ser ADM...'}); await new Promise(r=>setTimeout(r,3000)); } else { await sock.sendMessage(jid,{text:'A tentar ser ADM...'}); } const botJid = sock.user.id.split(':')[0] + '@s.whatsapp.net'; try{ await sock.groupParticipantsUpdate(gidAlvo,[botJid],'promote'); }catch(e){} const meta = await sock.groupMetadata(gidAlvo); const me = meta.participants.find(x=> pegarNumero(x.pn, x.id)===pegarNumero(sock.user.id, sock.user.id)); if(me?.admin==='admin' || me?.admin==='superadmin'){ await sock.sendMessage(gidAlvo,{text:'✅ Bot conseguiu ser ADM!'}); } else { await sock.sendMessage(gidAlvo,{text:'❌ Entrei mas não consegui ser ADM sozinho.\nUm ADM tem que promover manual: Info do grupo > Bot > Promover a administrador'}); } }catch(e){ await sock.sendMessage(jid,{text:'Link invalido ou bot ja esta no grupo.'}); } return; }
if(cmd==='botadm'){ if(!isGrupo) return; try{ const botJid = sock.user.id.split(':')[0] + '@s.whatsapp.net'; try{ await sock.groupParticipantsUpdate(jid,[botJid],'promote'); }catch(e){} const meta = await sock.groupMetadata(jid); const me = meta.participants.find(x=> pegarNumero(x.pn, x.id)===pegarNumero(sock.user.id, sock.user.id)); if(me?.admin==='admin' || me?.admin==='superadmin'){ await sock.sendMessage(jid,{text:'✅ Bot É ADM!'}); } else { await sock.sendMessage(jid,{text:'❌ Bot NÃO é ADM! Manda .entraadm ou pede a um ADM para promover.'}); } }catch(e){ await sock.sendMessage(jid,{text:'Não consegui ver.'}); } return; }
if(cmd==='apagar'){ if(!isGrupo) return; const adm = await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'So ADM pode usar .apagar'}); return; } if(!ctx.stanzaId){ await sock.sendMessage(jid,{text:'Responde à mensagem que queres apagar com .apagar'}); return; } try{ let chaveApagar = { remoteJid: jid, fromMe: false, id: ctx.stanzaId, participant: citadoJid }; await sock.sendMessage(jid,{delete: chaveApagar}); try{ await sock.sendMessage(jid,{delete: m.key}); }catch(e){} }catch(e){ await sock.sendMessage(jid,{text:'Não consegui apagar. O bot é ADM? A mensagem é muito antiga?'}); } return; }
if(cmd==='alugar'){ if(!isCmdComandos||!isDono) return; const pa=argsTexto.split(','); const gidRaw=normalizar(pa[0]); const gid=gidRaw+'@g.us'; let nomeGrupo=gidRaw; try{ const meta=await sock.groupMetadata(gid); nomeGrupo=meta.subject; }catch(e){} const dias=parseInt(pa[1]); if(!dias){ await sock.sendMessage(jid,{text:'Usa: .alugar ID,30'}); return; } const vence=new Date(); vence.setDate(vence.getDate()+dias); rentals[gid]={vence:vence.toISOString(), nome:nomeGrupo}; salvar('rentals.json',rentals); await sock.sendMessage(jid,{text:'Grupo alugado! '+nomeGrupo+' Dias: '+dias}); return; }
if(cmd==='aluguelinfo'){ if(!isCmdComandos||!isDono) return; const gruposBot=await sock.groupFetchAllParticipating(); const ativos=Object.keys(rentals).filter(g=>diasRestantes(g)>0); let t='Total: '+Object.keys(gruposBot).length+' Ativos: '+ativos.length+'\n'; ativos.forEach((g,i)=>{ t+=(i+1)+'. '+(gruposBot[g]?.subject||g)+' Dias: '+diasRestantes(g)+'\n'; }); await sock.sendMessage(jid,{text:t}); return; }
if(cmd==='ban'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; if(!alvoNum){ await sock.sendMessage(jid,{text:'Responde a msg com .ban'}); return; } if(alvoNum===config.dono) return; try{ await sock.groupParticipantsUpdate(jid,[alvoJid],'remove'); await sock.sendMessage(jid,{text:'Banido! @'+alvoNum, mentions:[alvoJid]}); }catch(e){ await sock.sendMessage(jid,{text:'Nao consegui banir. Bot e ADM?'}); } return; }
if(cmd==='add'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; const n=normalizar(args[0]); if(!n){ await sock.sendMessage(jid,{text:'Usa: .add 84xxxxxxx'}); return; } try{ await sock.groupParticipantsUpdate(jid,[n+'@s.whatsapp.net'],'add'); await sock.sendMessage(jid,{text:'Adicionado: '+n}); }catch(e){ await sock.sendMessage(jid,{text:'Nao consegui adicionar.'}); } return; }
if(cmd==='promover'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; if(!alvoJid) return; try{ await sock.groupParticipantsUpdate(jid,[alvoJid],'promote'); await sock.sendMessage(jid,{text:'Promovido! @'+alvoNum, mentions:[alvoJid]}); }catch(e){ await sock.sendMessage(jid,{text:'Nao consegui promover.'}); } return; }
if(cmd==='grupo'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; const acao=args[0]?.toLowerCase(); try{ if(acao==='f'){ await sock.groupSettingUpdate(jid,'announcement'); await sock.sendMessage(jid,{text:'Grupo fechado!'}); } else if(acao==='a'){ await sock.groupSettingUpdate(jid,'not_announcement'); await sock.sendMessage(jid,{text:'Grupo aberto!'}); } else { await sock.sendMessage(jid,{text:'Usa: .grupo a ou .grupo f'}); } }catch(e){ await sock.sendMessage(jid,{text:'Nao consegui.'}); } return; }
if(cmd==='limpar'){ const adm=await eAdm(); if(!adm) return; await sock.sendMessage(jid,{text:'\n'.repeat(30)+'Chat limpo!'}); return; }
if(cmd==='antilink'||cmd==='antifoto'){ const adm=await eAdm(); if(!adm) return; if(!protecao[jid]) protecao[jid]={}; const a=argsTexto.toLowerCase(); if(a.includes('on')){ protecao[jid][cmd]=true; salvar('protecao.json',protecao); await sock.sendMessage(jid,{text:cmd+' ligado!'}); return; } if(a.includes('off')){ protecao[jid][cmd]=false; salvar('protecao.json',protecao); await sock.sendMessage(jid,{text:cmd+' desligado!'}); return; } await sock.sendMessage(jid,{text:cmd+' atual: '+(protecao[jid][cmd]?'ON':'OFF')}); return; }
if(cmd==='welcome'){ const adm=await eAdm(); if(!adm) return; if(!welcome[jid]) welcome[jid]={on:false, texto:'Bem-vindo {nome}!'}; const a=argsTexto.toLowerCase(); if(a.startsWith('on')){ welcome[jid].on=true; salvar('welcome.json',welcome); await sock.sendMessage(jid,{text:'Welcome ligado!'}); return; } if(a.startsWith('off')){ welcome[jid].on=false; salvar('welcome.json',welcome); await sock.sendMessage(jid,{text:'Welcome desligado!'}); return; } if(a.startsWith('set')){ welcome[jid].texto=argsTexto.slice(3).trim(); salvar('welcome.json',welcome); await sock.sendMessage(jid,{text:'Texto guardado! Agora manda .welcome on'}); return; } if(a.startsWith('ver')){ await sock.sendMessage(jid,{text:'Welcome: '+(welcome[jid].on?'ON':'OFF')+'\nTexto: '+welcome[jid].texto}); return; } await sock.sendMessage(jid,{text:'Usa: .welcome on / off / set texto / ver'}); return; }
if(cmd==='detector'){ const adm=await eAdm(); if(!adm) return; const a=argsTexto.toLowerCa
