const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const express = require('express');
const fs = require('fs');
const pino = require('pino');
const QRCode = require('qrcode');
const app = express();
const PORT = process.env.PORT || 3000;
let ultimoQR = '';
let conectado = false;
app.get('/', (req,res)=>res.send('Bot v1.6.3 QR ONLY online! QR: <a href="/qr">/qr</a> | Reset: <a href="/reset">/reset</a> | Status: '+(conectado?'CONECTADO ✅':'A ESPERA DE QR')));
app.get('/qr', (req,res)=>{
  if(conectado) return res.send('<h1>CONECTADO ✅ Ja nao precisa QR</h1>');
  if(!ultimoQR) return res.send('<h1>Sem QR ainda...</h1><p>Espera 10 segundos e faz refresh. Se continuar vazio, clica <a href="/reset">Reset</a> e faz Deploy de novo.</p>');
  res.send('<h1>Aponta a camera do WhatsApp do bot aqui:</h1><img src="'+ultimoQR+'" style="width:320px;border:2px solid black;padding:10px"><br><br><p>WhatsApp do bot > Aparelhos conectados > Conectar aparelho</p><p>QR muda a cada 20s, se expirar clica atualizar</p><br><a href="/qr">Atualizar QR</a>');
});
app.get('/reset', (req,res)=>{ try{ fs.rmSync('sessao',{recursive:true, force:true}); }catch(e){} ultimoQR=''; conectado=false; res.send('Sessao apagada! Faz Manual Deploy agora no Render para gerar QR novo'); });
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
let compras = ler('compras.json', {});
function normalizar(n){ n=String(n||'').split(':')[0].split('@')[0].replace(/[^0-9]/g,''); if(n.length>12 && n.startsWith('258')){ } else if(n.startsWith('84')||n.startsWith('85')||n.startsWith('86')||n.startsWith('87')) n='258'+n; return n; }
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
async function registrarCompra(jid, sock, alvoNum, alvoJid, textoValor, tipoGrupo, reagir){
  if(!compras[jid].users) compras[jid].users={};
  if(!compras[jid].ordem) compras[jid].ordem=[];
  const hojeStr = hoje();
  const info = extrairValor(textoValor, tipoGrupo);
  if(!info) return null;
  const jaExistia = !!compras[jid].users[alvoNum];
  if(!jaExistia) compras[jid].ordem.push(alvoNum);
  if(!compras[jid].users[alvoNum]) compras[jid].users[alvoNum]={total:0, qtd:0, ultimoDia:'', hojeQtd:0, nome:alvoNum};
  let u = compras[jid].users[alvoNum];
  let primeiraHoje = false;
  if(u.ultimoDia !== hojeStr){ u.ultimoDia = hojeStr; u.hojeQtd = 0; primeiraHoje = true; }
  u.hojeQtd += 1; u.qtd += 1; u.total += info.valor; u.nome = alvoNum;
  salvar('compras.json', compras);
  let maior = 0;
  Object.values(compras[jid].users).forEach((d)=>{ if(d.total > maior) maior=d.total; });
  let numeroComprador = compras[jid].ordem.indexOf(alvoNum)+1;
  let fraseDia = primeiraHoje ? '\nVocê está fazendo a sua *primeira compra do dia*!' : '\nEsta é a sua *'+u.hojeQtd+'ª compra de hoje*!';
  let msg = '✅ Obrigado @'+alvoNum+' por comprar *'+info.valor+' '+info.tipo+'*!'+fraseDia+'\n\nVocê é o comprador nº *'+numeroComprador+'* do grupo (tipo '+info.tipo+'), com total acumulado de *'+u.total+' '+info.tipo+'*!\nO maior comprador do grupo acumulou *'+maior+' '+info.tipo+'*.';
  await sock.sendMessage(jid,{text:msg, mentions:[alvoJid]});
  if(reagir) await reagir('✅');
  return true;
}
async function iniciar(){
try{
const { state, saveCreds } = await useMultiFileAuthState('sessao');
const sock = makeWASocket({ auth: state, logger: pino({level:'silent'}), printQRInTerminal: true });
sock.ev.on('creds.update', saveCreds);
sock.ev.on('connection.update', async (u)=>{ const { connection, lastDisconnect, qr } = u;
  if(qr){ try{ ultimoQR = await QRCode.toDataURL(qr); console.log('QR novo gerado! Abre /qr para ver'); }catch(e){} }
  if(connection==='close'){ conectado=false; const code = lastDisconnect?.error?.output?.statusCode; console.log('Desconectado codigo: '+code); if(code === DisconnectReason.loggedOut){ try{ fs.rmSync('sessao',{recursive:true, force:true}); }catch(e){} ultimoQR=''; setTimeout(()=>iniciar(), 3000); return; } if(code !== DisconnectReason.loggedOut){ setTimeout(()=>iniciar(), 3000); } }
  if(connection==='open'){ console.log('Bot pronto! Dono: '+config.dono); conectado=true; ultimoQR=''; } });
sock.ev.on('group-participants.update', async (u)=>{ try{ const gid=u.id; if(!temPlano(gid)) return; if(u.action==='add'){ for(const p of u.participants){ if(p.includes(sock.user.id.split(':')[0])) continue; if(welcome[gid]?.on){ let t=(welcome[gid].texto||'👋 Bem-vindo {nome}!').replaceAll('{nome}','@'+normalizar(p)); await sock.sendMessage(gid,{text:t, mentions:[p]}); } } } }catch(e){} });
sock.ev.on('messages.upsert', async ({messages})=>{
const m = messages[0]; if(!m.message || m.key.fromMe) return;
const jid = m.key.remoteJid; const isGrupo = jid.endsWith('@g.us');
const texto = (m.message.conversation || m.message.extendedTextMessage?.text || m.message.imageMessage?.caption || m.message.documentMessage?.caption || m.message.videoMessage?.caption || '').trim();
const remetenteJid = m.key.participantPn || m.key.participant || jid; const remetente = normalizar(remetenteJid);
const isDono = remetente === config.dono || remetente.endsWith(config.dono.slice(-9)) || config.dono.endsWith(remetente.slice(-9)); const isCmdComandos = jid === config.grupoDeComandos+'@g.us';
const reagir = async (e)=>{ try{ await sock.sendMessage(jid,{react:{text:e,key:m.key}});}catch(e){} };
const eAdm = async ()=>{ if(!isGrupo) return false; try{ const meta = await sock.groupMetadata(jid); const p = meta.participants.find(x=>normalizar(x.id)===remetente || normalizar(x.pn)===remetente); return p?.admin==='admin' || p?.admin==='superadmin' || isDono; }catch(e){ return isDono; } };
if(isGrupo && !temPlano(jid) && !isCmdComandos && !texto.startsWith('.')) return;
if(isGrupo && protecao[jid] && !texto.startsWith('.')){ const adm = await eAdm(); if(!adm){ const temFoto = !!m.message.imageMessage; if(protecao[jid].antilink && (texto.includes('http')||texto.includes('chat.whatsapp.com')||texto.includes('www.'))){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await sock.sendMessage(jid,{text:'🚫 Link apagado! @'+remetente, mentions:[remetenteJid]}); return; } if(protecao[jid].antifoto && temFoto){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await sock.sendMessage(jid,{text:'❌ Fotos não permitidas!'}); return; } } }
if(isGrupo && nanos[jid]?.on && !texto.startsWith('.')){ const achou = nanos[jid].lista.find(n=>{ const t = texto.toLowerCase(); const g = n.gatilho.toLowerCase(); if(n.tipo==='exato') return t===g; if(n.tipo==='inicio') return t.startsWith(g); if(n.tipo==='fim') return t.endsWith(g); return false; }); if(achou){ let r = achou.resposta.replace(/@user/g, '@'+remetente); await sock.sendMessage(jid,{text:r, mentions:[remetenteJid]}); return; } }
if(isGrupo && detector[jid] && !texto.startsWith('.')){ const low = texto.toLowerCase(); const temMidia = !!m.message.imageMessage || !!m.message.documentMessage || !!m.message.videoMessage || !!m.message.viewOnceMessage || !!m.message.viewOnceMessageV2; const ePagamento = temMidia || low.includes('m-pesa')||low.includes('e-mola')||low.includes('mkesh')||low.includes('mzn')||low.includes('comprovativo')||low.includes('paguei')||low.includes('confirmado')||low.includes('confirma')||low.includes('transa')||low.includes('transfer')||low.includes('recebe')||low.includes('pagamento recebido')||low.includes('novo saldo')||low.includes('id da')||low.includes('vodacom')||low.includes('movitel')||low.includes('saldo')||low.includes('mt ')||low.includes('meticais'); if(ePagamento){ await sock.sendMessage(jid,{text:'💰 *Pagamento Detectado!* De: @'+remetente+'\nMensagem: '+texto.slice(0,120)+'\nPara confirmar: responde a msg dele com .compra 512mb', mentions:[remetenteJid]}); } return; }
if(!texto.startsWith('.')) return;
const partes = texto.slice(1).split(' '); const cmd = partes[0].toLowerCase(); const argsTexto = partes.slice(1).join(' '); const args = partes.slice(1);
if(isGrupo && !isCmdComandos && !temPlano(jid)){ if(!['me','id','dono','grupodecomandos'].includes(cmd)){ await sock.sendMessage(jid,{text:'❌ Sem plano ativo!\nPara alugar fala com o dono: '+config.dono+'\n\nNeste grupo só funciona: .me .id .dono'}); return; } }
// --- QUEM É O ALVO? PRIORIDADE: RESPOSTA > MARCAÇÃO > QUEM MANDOU ---
const ctx = m.message.extendedTextMessage?.contextInfo || m.message.imageMessage?.contextInfo || m.message.videoMessage?.contextInfo || {};
const citadoJid = ctx.participant; const citadoNum = citadoJid ? normalizar(citadoJid) : null;
const mencionado = ctx.mentionedJid?.[0]; const mencionadoNum = mencionado ? normalizar(mencionado) : null;
// Se respondeu a mensagem de alguem, o alvo é essa pessoa. Se não respondeu, é quem mandou o comando.
const alvoNumReply = citadoNum || mencionadoNum || normalizar(args[0]||'');
const alvoJidReply = citadoJid || mencionado || (alvoNumReply ? alvoNumReply+'@s.whatsapp.net' : null);
const alvoNum = alvoNumReply; const alvoJid = alvoJidReply;

// ===== SISTEMA DE COMPRAS - SÓ RESPONDER =====
if(cmd==='compras'){
  if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; }
  const adm = await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; }
  if(!compras[jid]) compras[jid]={on:false, tipo:'SALDO', users:{}, ordem:[]};
  const a = argsTexto.toLowerCase();
  if(a.includes('on')){
    let tipo = extrairTipo(argsTexto) || compras[jid].tipo || 'SALDO';
    compras[jid].on=true; compras[jid].tipo=tipo; salvar('compras.json',compras);
    await sock.sendMessage(jid,{text:'✅ Sistema de compras *LIGADO!*\n📦 Tipo: *'+tipo+'*\n\nComo usar: Responde a mensagem da pessoa com .compra 512'+tipo.toLowerCase()+'\nEx: responde "quero 512mb" com .compra 512mb'}); return;
  }
  if(a.includes('off')){ compras[jid].on=false; salvar('compras.json',compras); await sock.sendMessage(jid,{text:'✅ Sistema de compras *DESLIGADO!*'}); return; }
  await sock.sendMessage(jid,{text:'🛒 Compras: '+(compras[jid].on?'ON ✅':'OFF ❌')+'\nTipo atual: *'+(compras[jid].tipo||'SALDO')+'*\n\nUsa:\n.compras on {MB}\n.compras on {SALDO}\n.compras on {GB}\n.compras off'}); return;
}
// .compra 512mb -> Se respondeu a alguem, anota para ELA. Se não respondeu, anota para quem mandou.
if(cmd==='compra'){
  if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; }
  if(!compras[jid]?.on){ await sock.sendMessage(jid,{text:'❌ Sistema de compras está OFF!\nADM liga com: .compras on {MB}'}); return; }
  if(!argsTexto){ await sock.sendMessage(jid,{text:'Usa: Responde a mensagem da pessoa com .compra 512mb\nOu sozinho: .compra 512mb'}); return; }
  // Se respondeu, alvo = citado. Se não respondeu, alvo = quem mandou
  let finalNum = citadoNum || remetente;
  let finalJid = citadoJid || remetenteJid;
  let ok = await registrarCompra(jid, sock, finalNum, finalJid, argsTexto, compras[jid].tipo, reagir);
  if(!ok) await sock.sendMessage(jid,{text:'Usa: Responde a mensagem com .compra 512mb'}); return;
}
// .venda 512mb -> mesma coisa, mas só ADM, respondendo
if(cmd==='venda'){
  if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; }
  if(!compras[jid]?.on){ await sock.sendMessage(jid,{text:'❌ Sistema de compras está OFF!'}); return; }
  const adm = await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM pode usar .venda'}); return; }
  if(!argsTexto){ await sock.sendMessage(jid,{text:'Usa: Responde a mensagem da pessoa com .venda 512mb'}); return; }
  let finalNum = citadoNum || mencionadoNum || remetente;
  let finalJid = citadoJid || mencionado || remetenteJid;
  // tira @ se houver no texto
  let valorTexto = argsTexto.replace(/@\S+/,'').trim();
  if(!valorTexto && args[1]) valorTexto = args[1];
  let ok = await registrarCompra(jid, sock, finalNum, finalJid, valorTexto, compras[jid].tipo, reagir);
  if(!ok) await sock.sendMessage(jid,{text:'Usa: Responde a mensagem com .venda 512mb'}); return;
}
if(cmd==='ranking' || cmd==='top' || cmd==='topcompradores'){
  if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; }
  if(!compras[jid]?.on){ await sock.sendMessage(jid,{text:'❌ Compras OFF'}); return; }
  let lista = Object.entries(compras[jid].users||{}).sort((a,b)=>b[1].total-a[1].total).slice(0,10);
  if(lista.length===0){ await sock.sendMessage(jid,{text:'Nenhuma compra ainda!'}); return; }
  let t='🏆 *TOP COMPRADORES - '+compras[jid].tipo+'*\n\n';
  lista.forEach(([num,d],i)=>{ t+=(i+1)+'. @'+num+' - *'+d.total+' '+compras[jid].tipo+'* ('+d.qtd+' compras)\n'; });
  await sock.sendMessage(jid,{text:t, mentions: lista.map(([n])=> n+'@s.whatsapp.net')}); return;
}
if(cmd==='meusaldo' || cmd==='saldo' || cmd==='minhascompras'){
  if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; }
  let u = compras[jid]?.users?.[remetente];
  if(!u){ await sock.sendMessage(jid,{text:'Tu ainda não compraste nada neste grupo!'}); return; }
  await sock.sendMessage(jid,{text:'🛒 *Teu Saldo*\nTipo: '+compras[jid].tipo+'\nTotal acumulado: *'+u.total+' '+compras[jid].tipo+'*\nTotal de compras: '+u.qtd+'\nHoje: '+u.hojeQtd}); return;
}
if(cmd==='zerarcompras'){
  if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; }
  const adm = await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; }
  let tipoAtual = compras[jid]?.tipo || 'SALDO';
  compras[jid]={on:true, tipo:tipoAtual, users:{}, ordem:[]}; salvar('compras.json',compras);
  await sock.sendMessage(jid,{text:'🧹 Compras zeradas! Ranking limpo! Tipo mantido: '+tipoAtual}); return;
}
// ===== FIM COMPRAS =====

if(cmd==='bot'){ if(!isGrupo){ await sock.sendMessage(jid,{text:'🤖 Bot v1.6.3\nDono: '+config.dono+'\nUsa em grupo para ver dias!'}); return; } const dias=diasRestantes(jid); const ativo=temPlano(jid); let t='🤖 *STATUS DO BOT*\n'; try{ const meta=await sock.groupMetadata(jid); t+='Grupo: '+meta.subject+'\n'; }catch(e){} t+='ID: '+jid.replace('@g.us','')+'\n'; if(ativo){ t+='✅ Aluguel ATIVO\n📅 Dias restantes: '+dias+' dias\n'; if(rentals[jid]) t+='Vence: '+new Date(rentals[jid].vence).toLocaleDateString('pt-MZ'); } else { t+='❌ Sem aluguel ativo\nFala com o dono para alugar!'; } await sock.sendMessage(jid,{text:t}); await reagir('✅'); return; }
if(cmd==='id'){ if(!isGrupo){ await sock.sendMessage(jid,{text:'Teu ID: '+remetente+'\nTeu JID: '+remetenteJid}); return; } await sock.sendMessage(jid,{text:'🆔 *ID deste grupo:*\n'+jid.replace('@g.us','')+'\n\nCopia esse número para usar no .alugar'}); return; }
if(cmd==='menu'){ let menu='🤖 *MENU - Bot v1.6.3*\n\n.bot - ver dias restantes\n.id - ver ID do grupo\n.compras on {MB} - ligar compras\n.compra 512mb - responde msg da pessoa para anotar\n.venda 512mb - ADM responde msg para anotar\n.ranking - top compradores\n.meusaldo - teu total\n'; comandosLista.forEach(c=>{ menu+='.'+c.nome+' - '+c.descricao+'\n'; }); menu+='\nDono: '+config.dono+' | Total: '+comandosLista.length; await sock.sendMessage(jid,{text:menu}); await reagir('✅'); return; }
if(cmd==='me'){ await sock.sendMessage(jid,{text:'📌 Número: '+remetente+'\nDono: '+config.dono+'\nTu és dono? '+(isDono?'SIM ✅':'NÃO ❌')}); await reagir('✅'); return; }
if(cmd==='dono'){ if(!argsTexto){ await sock.sendMessage(jid,{text:'👑 Dono: '+config.dono}); return; } if(!isCmdComandos||!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono no Grupo de Comandos'}); return; } const novo=normalizar(args[0]); config.dono=novo; salvar('config.json',config); await sock.sendMessage(jid,{text:'✅ Dono novo: '+novo}); return; }
if(cmd==='grupos'){ if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono'}); return; } const grupos=await sock.groupFetchAllParticipating(); let t='📋 *Meus Grupos:*\n'; Object.values(grupos).forEach((g,i)=>{ t+=(i+1)+'. '+g.subject+'\nID: '+g.id.replace('@g.us','')+'\n'; }); await sock.sendMessage(jid,{text:t}); return; }
if(cmd==='grupodecomandos'){ if(!isGrupo||!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono em grupo'}); return; } config.grupoDeComandos=jid.replace('@g.us',''); salvar('config.json',config); await sock.sendMessage(jid,{text:'✅ Grupo de Comandos ativado! ID: '+config.grupoDeComandos}); return; }
if(cmd==='sair'){ if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono'}); return; } if(isGrupo){ await sock.sendMessage(jid,{text:'👋 A sair...'}); await sock.groupLeave(jid); } return; }
if(cmd==='entra'){ if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono'}); return; } try{ let codigo=argsTexto; if(argsTexto.includes('chat.whatsapp.com/')) codigo=argsTexto.split('chat.whatsapp.com/')[1].split(' ')[0]; const gid=await sock.groupAcceptInvite(codigo); await sock.sendMessage(jid,{text:'✅ Entrei! ID: '+gid.replace('@g.us','')}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Link inválido'}); } return; }
if(cmd==='alugar'){ if(!isCmdComandos||!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono no Grupo de Comandos'}); return; } const pa=argsTexto.split(','); const gidRaw=normalizar(pa[0]); const gid=gidRaw+'@g.us'; let nomeGrupo=gidRaw; try{ const meta=await sock.groupMetadata(gid); nomeGrupo=meta.subject; }catch(e){} const dias=parseInt(pa[1]); if(!dias){ await sock.sendMessage(jid,{text:'Usa: .alugar ID,30'}); return; } const vence=new Date(); vence.setDate(vence.getDate()+dias); rentals[gid]={vence:vence.toISOString(), nome:nomeGrupo}; salvar('rentals.json',rentals); await sock.sendMessage(jid,{text:'✅ Grupo alugado! '+nomeGrupo+' Dias: '+dias}); return; }
if(cmd==='aluguelinfo'){ if(!isCmdComandos||!isDono){ await sock.sendMessage(jid,{text:'❌ Só dono no Grupo de Comandos'}); return; } const gruposBot=await sock.groupFetchAllParticipating(); const ativos=Object.keys(rentals).filter(g=>diasRestantes(g)>0); let t='📊 Total: '+Object.keys(gruposBot).length+' Ativos: '+ativos.length+'\n'; ativos.forEach((g,i)=>{ t+=(i+1)+'. '+(gruposBot[g]?.subject||g)+' Dias: '+diasRestantes(g)+'\n'; }); await sock.sendMessage(jid,{text:t}); return; }
if(cmd==='ban'){ if(!isGrupo){ await sock.sendMessage(jid,{text:'❌ Só em grupo!'}); return; } const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'❌ Só ADM'}); return; } if(!alvoNum){ await sock.sendMessage(jid,{text:'Usa: Responde a msg da pessoa com .ban'}); return; } if(alvoNum===config.dono){ await sock.sendMessage(jid,{text:'❌ Não podes banir o dono!'}); return; } try{ await sock.groupParticipantsUpdate(jid,[alvoJid],'remove'); await sock.sendMessage(jid,{text:'🚫 Banido! @'+alvoNum, mentions:[alvoJid]}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Não consegui banir. O bot é ADM
