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
let pareamentoOn = false;
let guaritoGid = '';
app.get('/', (req,res)=>res.send('Bot v3 WhatsApp-bot online! Codigo: <a href="/codigo">/codigo</a> | Status: '+(conectado?'CONECTADO':'A ESPERA')));
app.get('/codigo', (req,res)=>{
  if(conectado) return res.send('<h1>CONECTADO</h1>');
  if(!ultimoCodigo) return res.send('<h1>A gerar codigo... faz refresh em 10s</h1><br><a href="/codigo">Atualizar</a>');
  res.send('<h1 style="font-size:50px;letter-spacing:10px">'+ultimoCodigo+'</h1><p>WhatsApp > Aparelhos conectados > Conectar com numero</p><br><a href="/codigo">Atualizar</a>');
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
let bloqueados = ler('bloqueados.json', {});
let precos = ler('precos.json', {texto:'TABELA DE PRECOS\n512MB - 50MT\n1GB - 90MT\n2GB - 170MT\nFala com ADM para comprar!'});
let regras = ler('regras.json', {});
let horarios = ler('horarios.json', {});

// ===== VELOCIDADE - CACHE =====
let cacheAdm = {};
let cacheMeta = {};
let cachePlano = {};
function temPlano(gid){ if(cachePlano[gid] && Date.now()-cachePlano[gid].t<30000) return cachePlano[gid].v; let v=false; if(rentals[gid]) v=new Date(rentals[gid].vence).getTime()>Date.now(); cachePlano[gid]={v,t:Date.now()}; return v; }
function diasRestantes(gid){ if(!rentals[gid]) return 0; return Math.ceil((new Date(rentals[gid].vence).getTime()-Date.now())/86400000); }
function normalizar(n){ n=String(n||'').split(':')[0].split('@')[0].replace(/[^0-9]/g,''); if(n.startsWith('84')||n.startsWith('85')||n.startsWith('86')||n.startsWith('87')) n='258'+n; return n; }
function hoje(){ return new Date().toISOString().slice(0,10); }
function extrairTipo(txt){ let m=txt.match(/\{([^}]+)\}/); if(m) return m[1].trim().toUpperCase(); let m2=txt.match(/\b(MB|GB|SALDO|MT|MZN)\b/i); if(m2){ let t=m2[1].toUpperCase(); if(t==='MT'||t==='MZN') return 'SALDO'; return t; } return null; }
function extrairValor(txt, tipoPadrao){ let m=txt.match(/(\d+(?:[.,]\d+)?)/); if(!m) return null; let valor=parseFloat(m[1].replace(',','.')); let tipoExplicito=txt.match(/(\d+(?:[.,]\d+)?)\s*(MB|GB|SALDO|MT|MZN)/i); let tipo=tipoPadrao||'SALDO'; if(tipoExplicito){ tipo=tipoExplicito[2].toUpperCase(); if(tipo==='MT'||tipo==='MZN') tipo='SALDO'; } return {valor,tipo}; }
function extrairDestino(texto){ let m=texto.match(/(84|85|86|87)\d{7}/); if(!m) return null; return '258'+m[0]; }
function detectarOperadora(texto, low){ if(low.includes('mkesh')||low.includes('m-kesh')) return 'Mkesh'; if(low.includes('e-mola')||low.includes('emola')||low.includes('id da transacao')||/PP\d+\./.test(texto)||low.includes('transferiste')) return 'e-Mola'; return 'M-Pesa'; }
function extrairChave(texto){ let m1=texto.match(/ID da transacao\s*([A-Z0-9\.\-]+)/i); if(m1) return m1[1].toUpperCase(); let m2=texto.match(/(?:Confirmado|Chave|ID|Ref|Transacao)[:\s]*([A-Z0-9]{6,20})/i); if(m2) return m2[1].toUpperCase(); let m3=texto.match(/\b(PP\d+[\.\-A-Z0-9]+)\b/); if(m3) return m3[1].toUpperCase(); let m4=texto.match(/\b([A-Z0-9]{8,15})\b/); if(m4) return m4[1].toUpperCase(); return 'N/A'; }

async function registrarCompra(jid, sock, alvoNum, alvoJid, textoValor, tipoGrupo, reagir, nomePessoa){
  if(!compras[jid].users) compras[jid].users={};
  if(!compras[jid].ordem) compras[jid].ordem=[];
  const info=extrairValor(textoValor, tipoGrupo); if(!info) return null;
  if(!compras[jid].users[alvoNum]){ compras[jid].ordem.push(alvoNum); compras[jid].users[alvoNum]={total:0,qtd:0,ultimoDia:'',hojeQtd:0,ultimaCompra:0,nome:nomePessoa||alvoNum}; }
  let u=compras[jid].users[alvoNum]; if(nomePessoa) u.nome=nomePessoa;
  let agora=Date.now(); let diasSem=0; if(u.ultimaCompra) diasSem=Math.floor((agora-u.ultimaCompra)/86400000);
  let primeiraHoje=false; if(u.ultimoDia!==hoje()){ u.ultimoDia=hoje(); u.hojeQtd=0; primeiraHoje=true; }
  u.hojeQtd+=1; u.qtd+=1; u.total+=info.valor; u.ultimaCompra=agora;
  salvar('compras.json', compras);
  let ordenados=Object.entries(compras[jid].users).sort((a,b)=>b[1].total-a[1].total);
  let pos=ordenados.findIndex(([n])=>n===alvoNum)+1; let maior=ordenados.length?ordenados[0][1].total:0;
  let totalMostrar=u.total, maiorMostrar=maior, unidade=info.tipo; if(info.tipo==='MB'){ totalMostrar=(u.total/1024).toFixed(2); maiorMostrar=(maior/1024).toFixed(2); unidade='GB'; }
  let mostrarNome=u.nome&&u.nome!==alvoNum?u.nome+' ('+alvoNum+')':alvoNum;
  let msg='Obrigado @'+alvoNum+' por comprar *'+info.valor+' '+info.tipo+'*!\n👤 '+mostrarNome;
  if(primeiraHoje) msg+='\nPrimeira compra do dia!';
  if(diasSem>=1) msg+='\nHá '+diasSem+' dias que não compravas. Bem-vindo de volta!';
  msg+='\n\nÉs o comprador nº '+pos+', total: '+totalMostrar+unidade+'.\nMaior: '+maiorMostrar+unidade+'.';
  await sock.sendMessage(jid,{text:msg, mentions:[alvoJid]});
  if(reagir) await reagir('✅'); return true;
}

async function iniciar(){
try{
const { state, saveCreds } = await useMultiFileAuthState('sessao');
const sock = makeWASocket({ auth: state, logger: pino({level:'silent'}), printQRInTerminal:false, browser: Browsers.macOS('Safari'), syncFullHistory:false });
sock.ev.on('creds.update', saveCreds);
if(!state.creds.registered && !tentouCodigo && pareamentoOn){
  tentouCodigo=true;
  setTimeout(async ()=>{ try{ const codigo=await sock.requestPairingCode(normalizar(config.numeroBot)); ultimoCodigo=codigo; console.log('CODIGO: '+codigo); }catch(e){ console.log('Erro codigo: '+e.message); tentouCodigo=false; } }, 8000);
}
sock.ev.on('connection.update', async (u)=>{ const { connection, lastDisconnect }=u;
  if(connection==='close'){ conectado=false; const code=lastDisconnect?.error?.output?.statusCode; console.log('Fechou: '+code);
    if(code===DisconnectReason.loggedOut){ try{ fs.rmSync('sessao',{recursive:true,force:true}); }catch(e){} ultimoCodigo=''; tentouCodigo=false; aReiniciar=false; setTimeout(()=>iniciar(),5000); return; }
    if(code===405){ ultimoCodigo=''; tentouCodigo=false; if(!aReiniciar){ aReiniciar=true; setTimeout(()=>{ aReiniciar=false; iniciar(); },30000); } return; }
    if(!aReiniciar){ aReiniciar=true; ultimoCodigo=''; tentouCodigo=false; setTimeout(()=>{ aReiniciar=false; iniciar(); },15000); } return; }
  if(connection==='open'){ console.log('Bot pronto!'); conectado=true; ultimoCodigo=''; aReiniciar=false; } });

setInterval(async ()=>{
  try{
    let h=new Date().getHours();
    for(let gid in horarios){
      let cfg=horarios[gid]; if(!cfg.on) continue;
      if(h===cfg.fecha && cfg.estado!=='fechado'){ await sock.groupSettingUpdate(gid,'announcement'); cfg.estado='fechado'; }
      if(h===cfg.abre && cfg.estado!=='aberto'){ await sock.groupSettingUpdate(gid,'not_announcement'); cfg.estado='aberto'; }
    }
    salvar('horarios.json', horarios);
  }catch(e){}
}, 60000);

sock.ev.on('group-participants.update', async (u)=>{ try{ const gid=u.id; if(!temPlano(gid)) return; if(u.action==='add'){ let nomeGrupo=cacheMeta[gid]?.subject||'este grupo'; if(!cacheMeta[gid]){ try{ cacheMeta[gid]=await sock.groupMetadata(gid); nomeGrupo=cacheMeta[gid].subject; }catch(e){} } for(const p of u.participants){ if(p.includes(sock.user.id.split(':')[0])) continue; if(welcome[gid]?.on){ let t=(welcome[gid].texto||'Bem-vindo {nome}!').replaceAll('{nome}','@'+normalizar(p)).replaceAll('{@user}','@'+normalizar(p)).replaceAll('@user','@'+normalizar(p)).replaceAll('{numero}',normalizar(p)).replaceAll('{grupo}',nomeGrupo); let foto=''; try{ foto=await sock.profilePictureUrl(p,'image'); }catch(e){} if(foto) await sock.sendMessage(gid,{image:{url:foto},caption:t,mentions:[p]}); else await sock.sendMessage(gid,{text:t,mentions:[p]}); } } } }catch(e){} });

sock.ev.on('messages.upsert', async ({messages})=>{
const m=messages[0]; if(!m.message||m.key.fromMe) return;
const jid=m.key.remoteJid; const isGrupo=jid.endsWith('@g.us');
const texto=(m.message.conversation||m.message.extendedTextMessage?.text||m.message.imageMessage?.caption||m.message.documentMessage?.caption||m.message.videoMessage?.caption||'').trim();
const remetenteJid=m.key.participantPn||m.key.participant||jid;
const remetente=normalizar(m.key.participantPn||m.key.participant);
const remetenteLID=normalizar(m.key.participant);
const nomePessoa=m.pushName||remetente;
const isDono=remetente===config.dono||remetenteLID===config.donoLID||remetente===config.donoLID||remetenteLID===config.dono||remetente.endsWith(config.dono.slice(-9))||config.dono.endsWith(remetente.slice(-9));
const isCmdComandos=jid===config.grupoDeComandos+'@g.us';
const reagir=async(e)=>{ try{ await sock.sendMessage(jid,{react:{text:e,key:m.key}}); }catch(e){} };
if(bloqueados[remetente] && !isDono) return;
const eAdm=async()=>{ if(!isGrupo) return false; if(isDono) return true; let agora=Date.now(); if(cacheAdm[jid]&&agora-cacheAdm[jid].t<60000) return cacheAdm[jid].admins.includes(remetente)||cacheAdm[jid].admins.includes(remetenteLID); try{ const meta=await sock.groupMetadata(jid); cacheMeta[jid]=meta; let admins=meta.participants.filter(p=>p.admin).map(p=>normalizar(p.id)+'|'+normalizar(p.pn)).join(','); cacheAdm[jid]={t:agora,admins}; return admins.includes(remetente)||admins.includes(remetenteLID); }catch(e){ return false; } };
if(isGrupo&&!temPlano(jid)&&!isCmdComandos&&!texto.startsWith('.')) return;
if(isGrupo&&protecao[jid]&&!texto.startsWith('.')){ const adm=await eAdm(); if(!adm){ const temFoto=!!m.message.imageMessage; if(protecao[jid].antilink&&(texto.includes('http')||texto.includes('chat.whatsapp.com')||texto.includes('www.'))){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await sock.sendMessage(jid,{text:'Link apagado! @'+remetente,mentions:[remetenteJid]}); return; } if(protecao[jid].antifoto&&temFoto){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await sock.sendMessage(jid,{text:'Fotos não permitidas!'}); return; } } }
if(isGrupo&&nanos[jid]?.on&&!texto.startsWith('.')){ const achou=nanos[jid].lista.find(n=>{ const t=texto.toLowerCase(); const g=n.gatilho.toLowerCase(); if(n.tipo==='exato') return t===g; if(n.tipo==='inicio') return t.startsWith(g); if(n.tipo==='fim') return t.endsWith(g); return false; }); if(achou){ let r=achou.resposta.replace(/@user/g,'@'+remetente); await sock.sendMessage(jid,{text:r,mentions:[remetenteJid]}); return; } }
if(isGrupo&&detector[jid]&&!texto.startsWith('.')){
  const low=texto.toLowerCase(); const temMidia=!!m.message.imageMessage||!!m.message.documentMessage||!!m.message.videoMessage;
  const ePagamento=temMidia||low.includes('m-pesa')||low.includes('mpesa')||low.includes('e-mola')||low.includes('emola')||low.includes('mkesh')||low.includes('confirmado')||low.includes('transferiste')||low.includes('comprovativo')||low.includes('id da transacao');
  if(ePagamento){
    let tipoPag=detectarOperadora(texto,low); let chave=extrairChave(texto); let valorM=texto.match(/(\d+(?:[.,]\d+)?)\s*(?:MT|MZN|Meticais)/i); let valor=valorM?valorM[1]+' MT':'N/A'; let destinoNum=extrairDestino(texto); let destino=destinoNum?destinoNum:'Não identificado'; let hora=new Date().toLocaleTimeString('pt-MZ',{hour:'2-digit',minute:'2-digit'});
    if(chave!=='N/A'&&usados[chave]){ let primeiro=usados[chave]; await sock.sendMessage(jid,{text:'❌ *Comprovativo já utilizado!*\n🔑 Chave: '+chave+'.\n👤 Primeiro uso: @'+primeiro.user+'\n👥 Grupo: '+primeiro.grupo+'\n🕒 hoje às '+primeiro.hora, mentions:[primeiro.userJid]}); if(reagir) await reagir('❌'); return; }
    if(chave!=='N/A'){ usados[chave]={user:remetente,userJid:remetenteJid,grupo:jid.replace('@g.us',''),grupoJid:jid,hora:hora,data:hoje(),valor:valor,destino:destino}; salvar('comprovativos.json',usados); }
    await sock.sendMessage(jid,{text:'🧾 *Comprovativo detectado* ('+tipoPag+')\n🔑 Chave: '+chave+'\n🏦 Destino: '+destino+'\n💵 Valor: '+valor+'\n🕒 Hoje às '+hora});
    if(guaritoGid){ try{ await sock.sendMessage(guaritoGid,{text:'🧾 *Cópia Guarito* - '+tipoPag+'\nGrupo: '+jid.replace('@g.us','')+'\nDe: @'+remetente+'\nChave: '+chave+'\nValor: '+valor+'\nDestino: '+destino, mentions:[remetenteJid]}); }catch(e){} }
  } return;
}
if(!texto.startsWith('.')) return;
const partes=texto.slice(1).split(' '); const cmd=partes[0].toLowerCase(); const argsTexto=partes.slice(1).join(' '); const args=partes.slice(1);
if(isGrupo&&!isCmdComandos&&!temPlano(jid)){ if(!['me','id','dono','grupodecomandos'].includes(cmd)){ await sock.sendMessage(jid,{text:'Sem plano ativo! Fala com o dono: '+config.dono}); return; } }
const ctx=m.message.extendedTextMessage?.contextInfo||m.message.imageMessage?.contextInfo||m.message.videoMessage?.contextInfo||{};
const citadoJid=ctx.participantPn||ctx.participant; const citadoNum=citadoJid?normalizar(citadoJid):null;
const mencionado=ctx.mentionedJid?.[0]; const mencionadoNum=mencionado?normalizar(mencionado):null;
const alvoNum=citadoNum||mencionadoNum||normalizar(args[0]||'');
const alvoJid=citadoJid||mencionado||(alvoNum?alvoNum+'@s.whatsapp.net':null);
  // ===== COMPRAS - JA GUARDADO, NAO PRECISA ATIVAR DE NOVO =====
if(cmd==='compras'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'So ADM'}); return; } if(!compras[jid]) compras[jid]={on:false,tipo:'SALDO',users:{},ordem:[]}; const a=argsTexto.toLowerCase(); if(a.includes('on')){ let tipo=extrairTipo(argsTexto)||compras[jid].tipo||'SALDO'; compras[jid].on=true; compras[jid].tipo=tipo; salvar('compras.json',compras); await sock.sendMessage(jid,{text:'Compras LIGADO! Tipo: '+tipo+' - Fica guardado, mesmo se bot cair!'}); return; } if(a.includes('off')){ compras[jid].on=false; salvar('compras.json',compras); await sock.sendMessage(jid,{text:'Compras DESLIGADO!'}); return; } await sock.sendMessage(jid,{text:'Compras: '+(compras[jid].on?'ON':'OFF')+' Tipo: '+compras[jid].tipo}); return; }
if(cmd==='compra'){ if(!isGrupo) return; if(!compras[jid]?.on){ await sock.sendMessage(jid,{text:'Compras OFF! ADM liga com: .compras on {MB}'}); return; } if(!argsTexto){ await sock.sendMessage(jid,{text:'Usa: .compra 512mb'}); return; } let ok=await registrarCompra(jid,sock,citadoNum||remetente,citadoJid||remetenteJid,argsTexto,compras[jid].tipo,reagir,nomePessoa); if(!ok) await sock.sendMessage(jid,{text:'Usa: .compra 512mb'}); return; }
if(cmd==='venda'){ if(!isGrupo) return; if(!compras[jid]?.on) return; const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'So ADM'}); return; } let ok=await registrarCompra(jid,sock,citadoNum||mencionadoNum||remetente,citadoJid||mencionado||remetenteJid,argsTexto.replace(/@\S+/,'').trim(),compras[jid].tipo,reagir,nomePessoa); if(!ok) await sock.sendMessage(jid,{text:'Usa: .venda 512mb'}); return; }
if(cmd==='ranking'||cmd==='top'){ if(!isGrupo) return; let lista=Object.entries(compras[jid]?.users||{}).sort((a,b)=>b[1].total-a[1].total).slice(0,10); if(lista.length===0){ await sock.sendMessage(jid,{text:'Nenhuma compra ainda!'}); return; } let t='TOP COMPRADORES - '+compras[jid].tipo+'\n\n'; lista.forEach(([num,d],i)=>{ t+=(i+1)+'. @'+num+' - '+d.total+' '+compras[jid].tipo+' ('+d.qtd+' compras)\n'; }); await sock.sendMessage(jid,{text:t,mentions:lista.map(([n])=>n+'@s.whatsapp.net')}); return; }
if(cmd==='meusaldo'||cmd==='saldo'||cmd==='p'){ if(!isGrupo) return; let u=compras[jid]?.users?.[remetente]; if(!u){ await sock.sendMessage(jid,{text:'Ainda não compraste nada!'}); return; } let ordenados=Object.entries(compras[jid].users).sort((a,b)=>b[1].total-a[1].total); let pos=ordenados.findIndex(([n])=>n===remetente)+1; await sock.sendMessage(jid,{text:'Teu Saldo: '+u.total+' '+compras[jid].tipo+' | Compras: '+u.qtd+' | Hoje: '+u.hojeQtd+' | Posição: '+pos+'º'}); return; }
if(cmd==='pp'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; let u=compras[jid]?.users?.[alvoNum]; if(!u){ await sock.sendMessage(jid,{text:'Esse cliente ainda não comprou!'}); return; } await sock.sendMessage(jid,{text:'Cliente @'+alvoNum+'\nSaldo: '+u.total+' '+compras[jid].tipo+'\nCompras: '+u.qtd+'\nHoje: '+u.hojeQtd, mentions:[alvoJid]}); return; }
if(cmd==='hoje'){ if(!isGrupo) return; let lista=Object.entries(compras[jid]?.users||{}).filter(([n,d])=>d.ultimoDia===hoje()); let total=lista.reduce((s,[n,d])=>s+d.hojeQtd,0); let t='VENDAS DE HOJE - '+hoje()+'\nTotal compras hoje: '+total+'\n\n'; lista.forEach(([n,d])=>{ t+='@'+n+' - '+d.hojeQtd+' compras\n'; }); await sock.sendMessage(jid,{text:t||'Nenhuma venda hoje!',mentions:lista.map(([n])=>n+'@s.whatsapp.net')}); return; }
if(cmd==='picos'){ if(!isGrupo) return; let lista=Object.entries(compras[jid]?.users||{}).sort((a,b)=>b[1].total-a[1].total); let t='📊 PICOS\nMaior comprador: '+(lista[0]? '@'+lista[0][0]+' - '+lista[0][1].total : 'Nenhum')+'\nMenor: '+(lista[lista.length-1]? '@'+lista[lista.length-1][0] : 'Nenhum')+'\nTotal clientes: '+lista.length; await sock.sendMessage(jid,{text:t,mentions:lista.length? [lista[0][0]+'@s.whatsapp.net'] : []}); return; }
if(cmd==='zerarcompras'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; let tipoAtual=compras[jid]?.tipo||'SALDO'; compras[jid]={on:true,tipo:tipoAtual,users:{},ordem:[]}; salvar('compras.json',compras); await sock.sendMessage(jid,{text:'Compras zeradas!'}); return; }
if(cmd==='zerarcomprovativos'){ if(!isDono) return; usados={}; salvar('comprovativos.json',usados); await sock.sendMessage(jid,{text:'Comprovativos zerados!'}); return; }

// ===== NOVOS - PRECO / REGRAS / AVISO / BACKUP / BLOQUEAR =====
if(cmd==='preco'||cmd==='preços'||cmd==='precos'){ await sock.sendMessage(jid,{text:precos.texto}); return; }
if(cmd==='precoset'){ if(!isDono) return; precos.texto=argsTexto; salvar('precos.json',precos); await sock.sendMessage(jid,{text:'Preços atualizados! Fica guardado!'}); return; }
if(cmd==='regras'){ if(argsTexto.toLowerCase().startsWith('set')){ const adm=await eAdm(); if(!adm) return; regras[jid]=argsTexto.slice(3).trim(); salvar('regras.json',regras); await sock.sendMessage(jid,{text:'Regras guardadas!'}); return; } await sock.sendMessage(jid,{text:regras[jid]||'Sem regras definidas. ADM usa: .regras set ...'}); return; }
if(cmd==='aviso'){ if(!isDono||!isCmdComandos) return; let grupos=Object.keys(rentals).filter(g=>temPlano(g)); for(let g of grupos){ try{ await sock.sendMessage(g,{text:'📢 AVISO DO DONO:\n\n'+argsTexto}); }catch(e){} } await sock.sendMessage(jid,{text:'Aviso enviado para '+grupos.length+' grupos!'}); return; }
if(cmd==='backup'){ if(!isDono) return; let t='BACKUP COMPRAS\n'; for(let g in compras){ let tot=Object.values(compras[g].users||{}).reduce((s,u)=>s+u.total,0); t+=g.replace('@g.us','')+' - Total: '+tot+'\n'; } await sock.sendMessage(jid,{text:t}); return; }
if(cmd==='bloquear'){ if(!isDono) return; if(!alvoNum) return; bloqueados[alvoNum]=true; salvar('bloqueados.json',bloqueados); await sock.sendMessage(jid,{text:'Bloqueado: '+alvoNum}); return; }
if(cmd==='desbloquear'){ if(!isDono) return; delete bloqueados[alvoNum]; salvar('bloqueados.json',bloqueados); await sock.sendMessage(jid,{text:'Desbloqueado: '+alvoNum}); return; }
if(cmd==='horario'){ const adm=await eAdm(); if(!adm) return; if(argsTexto.includes('on')){ let m=argsTexto.match(/(\d+)\s*-\s*(\d+)/); horarios[jid]={on:true,fecha:parseInt(m[1]),abre:parseInt(m[2]),estado:'aberto'}; salvar('horarios.json',horarios); await sock.sendMessage(jid,{text:'Horário ligado! Fecha às '+m[1]+'h, abre às '+m[2]+'h - Fica guardado!'}); return; } if(argsTexto.includes('off')){ horarios[jid]={on:false}; salvar('horarios.json',horarios); await sock.sendMessage(jid,{text:'Horário desligado!'}); return; } await sock.sendMessage(jid,{text:'Usa: .horario on 22-7  (fecha 22h abre 7h)'}); return; }

// ===== INFO / DONO =====
if(cmd==='bot'){ if(!isGrupo){ await sock.sendMessage(jid,{text:'Bot v3 WhatsApp-bot Dono: '+config.dono}); return; } const dias=diasRestantes(jid); const ativo=temPlano(jid); let t='STATUS DO BOT\nID: '+jid.replace('@g.us','')+'\n'; if(ativo){ t+='Aluguel ATIVO | Dias: '+dias; if(rentals[jid]) t+='\nVence: '+new Date(rentals[jid].vence).toLocaleDateString('pt-MZ'); } else { t+='Sem aluguel ativo'; } await sock.sendMessage(jid,{text:t}); return; }
if(cmd==='id'){ if(!isGrupo){ await sock.sendMessage(jid,{text:'Teu ID: '+remetente}); return; } await sock.sendMessage(jid,{text:'ID do grupo: '+jid.replace('@g.us','')}); return; }
if(cmd==='menu'){ let menu='*MENU - Bot v3 WhatsApp-bot*\n\n*INFO*\n.bot .id .me .menu\n\n*COMPRAS*\n.compras on {MB} / off\n.compra 512mb / 512mt\n.venda 512mb\n.ranking / .top\n.meusaldo / .saldo / .p\n.pp (ADM ve cliente)\n.picos .hoje\n.zerarcompras\n\n*VENDAS*\n.preco .regras .aviso (dono)\n\n*DETECTOR*\n.detector on / off\n.zerarcomprovativos\n\n*NANO - FICA GUARDADO*\n.nanoativar on/off\n.nanoadd {gatilho}, {resposta}\n.limparnanos\n\n*WELCOME - FICA GUARDADO*\n.welcome on/off/set/ver\n\n*ADM*\n.ban .add .promover\n.grupo a/f .limpar\n.antilink .antifoto .apagar\n.horario on 22-7\n.bloquear / .desbloquear\n\n*DONO*\n.grupos .grupodecomandos .dono\n.entra .sair .alugar .aluguelinfo\n.qr .code .pareamento .guarito .botadm .backup\n'; comandosLista.forEach(c=>{ menu+='.'+c.nome+' - '+c.descricao+'\n'; }); await sock.sendMessage(jid,{text:menu}); return; }
if(cmd==='me'){ await sock.sendMessage(jid,{text:'Numero: '+remetente+'\nNome: '+nomePessoa+'\nDono: '+config.dono+'\nEs dono? '+(isDono?'SIM':'NAO')}); return; }
if(cmd==='dono'){ if(!argsTexto){ await sock.sendMessage(jid,{text:'Dono: '+config.dono}); return; } if(!isCmdComandos||!isDono) return; const novo=normalizar(args[0]); config.dono=novo; salvar('config.json',config); await sock.sendMessage(jid,{text:'Dono novo: '+novo}); return; }
if(cmd==='grupos'){ if(!isDono) return; const grupos=await sock.groupFetchAllParticipating(); let t='Meus Grupos:\n'; Object.values(grupos).forEach((g,i)=>{ t+=(i+1)+'. '+g.subject+'\nID: '+g.id.replace('@g.us','')+'\n'; }); await sock.sendMessage(jid,{text:t}); return; }
if(cmd==='grupodecomandos'){ if(!isGrupo||!isDono) return; config.grupoDeComandos=jid.replace('@g.us',''); salvar('config.json',config); await sock.sendMessage(jid,{text:'Grupo de Comandos ativado!'}); return; }
if(cmd==='sair'){ if(!isDono) return; if(isGrupo){ await sock.sendMessage(jid,{text:'A sair...'}); await sock.groupLeave(jid); } return; }
if(cmd==='entra'){ if(!isDono){ await sock.sendMessage(jid,{text:'So dono pode usar .entra'}); return; } try{ let link=argsTexto.trim(); let codigo=link; if(link.includes('chat.whatsapp.com/')) codigo=link.split('chat.whatsapp.com/')[1]; codigo=codigo.split('?')[0].split('/')[0].split(' ')[0].trim(); const gid=await sock.groupAcceptInvite(codigo); await sock.sendMessage(jid,{text:'Entrei! ID: '+gid.replace('@g.us','')}); }catch(e){ await sock.sendMessage(jid,{text:'Link invalido ou bot ja esta no grupo / link expirou.'}); } return; }
if(cmd==='alugar'){ if(!isCmdComandos||!isDono) return; const pa=argsTexto.split(','); const gidRaw=normalizar(pa[0]); const gid=gidRaw+'@g.us'; let nomeGrupo=gidRaw; try{ const meta=await sock.groupMetadata(gid); nomeGrupo=meta.subject; }catch(e){} const dias=parseInt(pa[1]); if(!dias){ await sock.sendMessage(jid,{text:'Usa: .alugar ID,30'}); return; } const vence=new Date(); vence.setDate(vence.getDate()+dias); rentals[gid]={vence:vence.toISOString(),nome:nomeGrupo}; cachePlano={}; salvar('rentals.json',rentals); await sock.sendMessage(jid,{text:'Grupo alugado! '+nomeGrupo+' Dias: '+dias}); return; }
if(cmd==='aluguelinfo'){ if(!isCmdComandos||!isDono) return; const gruposBot=await sock.groupFetchAllParticipating(); const ativos=Object.keys(rentals).filter(g=>diasRestantes(g)>0); let t='Total: '+Object.keys(gruposBot).length+' Ativos: '+ativos.length+'\n'; ativos.forEach((g,i)=>{ t+=(i+1)+'. '+(gruposBot[g]?.subject||g)+' Dias: '+diasRestantes(g)+'\n'; }); await sock.sendMessage(jid,{text:t}); return; }

// ===== PAREAMENTO / GUARITO / BOTADM =====
if(cmd==='qr'){ if(!isDono) return; await sock.sendMessage(jid,{text:'Vai no site do Render > abre /codigo para ver o codigo!'}); return; }
if(cmd==='code'){ if(!isDono) return; if(!ultimoCodigo){ await sock.sendMessage(jid,{text:'Ainda sem codigo. Liga .pareamento on e espera!'}); return; } await sock.sendMessage(jid,{text:'Codigo: *'+ultimoCodigo+'*\nWhatsApp > Aparelhos conectados > Conectar com numero'}); return; }
if(cmd==='pareamento'){ if(!isDono) return; if(argsTexto.includes('on')){ pareamentoOn=true; tentouCodigo=false; await sock.sendMessage(jid,{text:'Pareamento LIGADO! Faz reset e deploy de novo para gerar codigo.'}); return; } if(argsTexto.includes('off')){ pareamentoOn=false; await sock.sendMessage(jid,{text:'Pareamento DESLIGADO!'}); return; } await sock.sendMessage(jid,{text:'Pareamento: '+(pareamentoOn?'ON':'OFF')}); return; }
if(cmd==='guarito'){ if(!isDono) return; guaritoGid=jid; try{ await sock.groupSettingUpdate(jid,'announcement'); }catch(e){} await sock.sendMessage(jid,{text:'Guarito ativado! Grupo fechado. Comprovativos vao vir aqui.'}); return; }
if(cmd==='botadm'){ if(!isGrupo) return; const adm=await eAdm(); let botEAdm=false; try{ let meta=cacheMeta[jid]||await sock.groupMetadata(jid); let me=meta.participants.find(p=>normalizar(p.id)===normalizar(sock.user.id)); botEAdm=!!me?.admin; }catch(e){} await sock.sendMessage(jid,{text:'Bot é ADM? '+(botEAdm?'SIM ✅':'NÃO ❌')+'\nTu és ADM? '+(adm?'SIM':'NÃO')}); return; }

// ===== ADM - TUDO GUARDADO =====
if(cmd==='ban'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; if(!alvoNum){ await sock.sendMessage(jid,{text:'Responde a msg com .ban'}); return; } if(alvoNum===config.dono) return; try{ await sock.groupParticipantsUpdate(jid,[alvoJid],'remove'); await sock.sendMessage(jid,{text:'Banido! @'+alvoNum,mentions:[alvoJid]}); }catch(e){ await sock.sendMessage(jid,{text:'Não consegui banir. Bot é ADM?'}); } return; }
if(cmd==='add'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; const n=normalizar(args[0]); if(!n){ await sock.sendMessage(jid,{text:'Usa: .add 84xxxxxxx'}); return; } try{ await sock.groupParticipantsUpdate(jid,[n+'@s.whatsapp.net'],'add'); await sock.sendMessage(jid,{text:'Adicionado: '+n}); }catch(e){ await sock.sendMessage(jid,{text:'Não consegui adicionar.'}); } return; }
if(cmd==='promover'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; if(!alvoJid) return; try{ await sock.groupParticipantsUpdate(jid,[alvoJid],'promote'); await sock.sendMessage(jid,{text:'Promovido! @'+alvoNum,mentions:[alvoJid]}); }catch(e){ await sock.sendMessage(jid,{text:'Não consegui promover.'}); } return; }
if(cmd==='apagar'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; try{ let keyMsg=ctx.stanzaId? {remoteJid:jid,fromMe:false,id:ctx.stanzaId,participant:citadoJid} : m.key; await sock.sendMessage(jid,{delete:keyMsg}); }catch(e){ await sock.sendMessage(jid,{text:'Não consegui apagar.'}); } return; }
if(cmd==='grupo'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; const acao=args[0]?.toLowerCase(); try{ if(acao==='f'){ await sock.groupSettingUpdate(jid,'announcement'); await sock.sendMessage(jid,{text:'Grupo fechado!'}); } else if(acao==='a'){ await sock.groupSettingUpdate(jid,'not_announcement'); await sock.sendMessage(jid,{text:'Grupo aberto!'}); } else { await sock.sendMessage(jid,{text:'Usa: .grupo a ou .grupo f'}); } }catch(e){ await sock.sendMessage(jid,{text:'Não consegui.'}); } return; }
if(cmd==='limpar'){ const adm=await eAdm(); if(!adm) return; await sock.sendMessage(jid,{text:'\n'.repeat(30)+'Chat limpo!'}); return; }
if(cmd==='antilink'||cmd==='antifoto'){ const adm=await eAdm(); if(!adm) return; if(!protecao[jid]) protecao[jid]={}; const a=argsTexto.toLowerCase(); if(a.includes('on')){ protecao[jid][cmd]=true; salvar('protecao.json',protecao); await sock.sendMessage(jid,{text:cmd+' ligado! Fica guardado!'}); return; } if(a.includes('off')){ protecao[jid][cmd]=false; salvar('protecao.json',protecao); await sock.sendMessage(jid,{text:cmd+' desligado!'}); return; } await sock.sendMessage(jid,{text:cmd+' atual: '+(protecao[jid][cmd]?'ON':'OFF')}); return; }
if(cmd==='welcome'){ const adm=await eAdm(); if(!adm) return; if(!welcome[jid]) welcome[jid]={on:false,texto:'Bem-vindo {nome}!'}; const a=argsTexto.toLowerCase(); if(a.startsWith('on')){ welcome[jid].on=true; salvar('welcome.json',welcome); await sock.sendMessage(jid,{text:'Welcome ligado! Fica guardado, mesmo se bot cair!'}); return; } if(a.startsWith('off')){ welcome[jid].on=false; salvar('welcome.json',welcome); await sock.sendMessage(jid,{text:'Welcome desligado!'}); return; } if(a.startsWith('set')){ welcome[jid].texto=argsTexto.slice(3).trim(); salvar('welcome.json',welcome); await sock.sendMessage(jid,{text:'Texto guardado!'}); return; } if(a.startsWith('ver')){ await sock.sendMessage(jid,{text:'Welcome: '+(welcome[jid].on?'ON':'OFF')+'\nTexto: '+welcome[jid].texto}); return; } await sock.sendMessage(jid,{text:'Usa: .welcome on / off / set texto / ver'}); return; }
if(cmd==='detector'){ const adm=await eAdm(); if(!adm) return; const a=argsTexto.toLowerCase(); if(a.includes('on')){ detector[jid]=true; salvar('detector.json',detector); await sock.sendMessage(jid,{text:'Detector ligado! Fica guardado!'}); return; } if(a.includes('off')){ detector[jid]=false; salvar('detector.json',detector); await sock.sendMessage(jid,{text:'Detector desligado!'}); return; } await sock.sendMessage(jid,{text:'Detector: '+(detector[jid]?'ON':'OFF')}); return; }
if(cmd==='nanoativar'){ const adm=await eAdm(); if(!adm) return; if(!nanos[jid]) nanos[jid]={on:false,lista:[]}; if(argsTexto.includes('on')){ nanos[jid].on=true; salvar('nanos.json',nanos); await sock.sendMessage(jid,{text:'Nano ligado! Fica guardado, mesmo se bot cair!'}); return; } if(argsTexto.includes('off')){ nanos[jid].on=false; salvar('nanos.json',nanos); await sock.sendMessage(jid,{text:'Nano desligado!'}); return; } await sock.sendMessage(jid,{text:'Nano: '+(nanos[jid].on?'ON':'OFF')}); return; }
if(cmd==='nanoadd'){ const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'So ADM'}); return; } if(!nanos[jid]) nanos[jid]={on:true,lista:[]}; const mt=argsTexto.match(/[\{\(](.*?)[\}\)]\s*,\s*[\{\(](.*)[\}\)]/s); if(!mt){ await sock.sendMessage(jid,{text:'Usa: .nanoadd {gatilho}, {resposta}'}); return; } let gatilho=mt[1].trim(); let resposta=mt[2].trim(); let tipo='exato'; if(gatilho.startsWith('*')){ tipo='inicio'; gatilho=gatilho.slice(1).trim(); } else if(gatilho.endsWith('*')){ tipo='fim'; gatilho=gatilho.slice(0,-1).trim(); } let existe=nanos[jid].lista.findIndex(n=>n.gatilho.toLowerCase()===gatilho.toLowerCase()); if(existe!==-1){ nanos[jid].lista[existe]={tipo,gatilho,resposta}; } else { nanos[jid].lista.push({tipo,gatilho,resposta}); } salvar('nanos.json',nanos); await sock.sendMessage(jid,{text:'🤖 Nano criado e guardado:\nGatilho: *'+gatilho+'*\nResposta: *'+resposta+'*'}); return; }
if(cmd==='limparnanos'){ const adm=await eAdm(); if(!adm) return; nanos[jid]={on:true,lista:[]}; salvar('nanos.json',nanos); await sock.sendMessage(jid,{text:'Nanos apagados!'}); return; }
if(cmd==='status'){ await sock.sendMessage(jid,{text:'✅ Bot vivo!\nNano: '+(nanos[jid]?.on?'ON':'OFF')+' | Nanos: '+(nanos[jid]?.lista?.length||0)+'\nWelcome: '+(welcome[jid]?.on?'ON':'OFF')+'\nDetector: '+(detector[jid]?'ON':'OFF')+'\nCompras: '+(compras[jid]?.on?'ON':'OFF')+'\nAntilink: '+(protecao[jid]?.antilink?'ON':'OFF')+' | Antifoto: '+(protecao[jid]?.antifoto?'ON':'OFF')}); return; }
});
}catch(e){ console.log('Erro fatal: '+e.message); }
}
iniciar();
