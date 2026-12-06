const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const express = require('express');
const fs = require('fs');
const pino = require('pino');
const QRCode = require('qrcode');
const app = express();
const PORT = process.env.PORT || 3000;
app.get('/', (req,res)=>res.send('Bot v1.4.1 online!'));
app.listen(PORT, ()=>console.log('Servidor na porta '+PORT));

function ler(arquivo, padrao){ try{ if(fs.existsSync(arquivo)) return JSON.parse(fs.readFileSync(arquivo)); }catch(e){} return padrao; }
function salvar(arquivo, dados){ fs.writeFileSync(arquivo, JSON.stringify(dados,null,2)); }
let config = ler('config.json', {dono:'258858867544', numeroBot:'258846830323', grupoDeComandos:'120363423924362724', grupoDoOutroBot:'', comandoDoOutroBot:'{pacote} {numero}'});
let comandosLista = ler('comandos.json', []);
let rentals = ler('rentals.json', {});
let pacotes = ler('pacotes.json', {"5":{nome:'200MB',custo:5,mb:200},"14":{nome:'512MB',custo:14,mb:512},"20":{nome:'740MB',custo:20,mb:740},"28":{nome:'1024MB',custo:28,mb:1024},"34":{nome:'1250MB',custo:34,mb:1250},"41":{nome:'1500MB',custo:41,mb:1500},"56":{nome:'2048MB',custo:56,mb:2048},"62":{nome:'2250MB',custo:62,mb:2250},"68":{nome:'2500MB',custo:68,mb:2500},"77":{nome:'2800MB',custo:77,mb:2800},"84":{nome:'3072MB',custo:84,mb:3072},"112":{nome:'4096MB',custo:112,mb:4096},"140":{nome:'5120MB',custo:140,mb:5120}});
let vendas = ler('vendas.json', []);
let nano = ler('nano.json', {});
let detector = ler('detector.json', {});
let welcome = ler('welcome.json', {});
let compras = ler('compras.json', {});
let protecao = ler('protecao.json', {});
let silencio = ler('silencio.json', {});
let links = ler('links.json', {});
let ultimoCodigo = '';

function normalizar(n){ n=String(n||'').replace(/[^0-9]/g,''); if(n.startsWith('84')||n.startsWith('85')||n.startsWith('86')||n.startsWith('87')) n='258'+n; return n; }
function semAcento(s){ return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(); }
function temPlano(gid){ if(!rentals[gid]) return false; return new Date(rentals[gid].vence).getTime() > Date.now(); }
function diasRestantes(gid){ if(!rentals[gid]) return 0; return Math.ceil((new Date(rentals[gid].vence).getTime() - Date.now())/86400000); }
function recarregar(){ config = ler('config.json', config); comandosLista = ler('comandos.json', comandosLista); rentals = ler('rentals.json', rentals); pacotes = ler('pacotes.json', pacotes); vendas = ler('vendas.json', vendas); nano = ler('nano.json', nano); detector = ler('detector.json', detector); welcome = ler('welcome.json', welcome); compras = ler('compras.json', compras); protecao = ler('protecao.json', protecao); silencio = ler('silencio.json', silencio); links = ler('links.json', links); }

async function iniciar(){
  const { state, saveCreds } = await useMultiFileAuthState('sessao');
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({ version, auth: state, logger: pino({level:'silent'}), printQRInTerminal: false });
  sock.ev.on('creds.update', saveCreds);
  if(!state.creds.registered){
    setTimeout(async ()=>{
      try{ ultimoCodigo = await sock.requestPairingCode(config.numeroBot); console.log('CODIGO DE EMPARELHAMENTO: '+ultimoCodigo); console.log('Vai no WhatsApp > Aparelhos conectados > Conectar com numero'); }catch(e){ console.log('Erro pairing: '+e.message); }
    }, 3000);
  }
  sock.ev.on('connection.update', (u)=>{
    const { connection, lastDisconnect, qr } = u;
    if(qr){ QRCode.toString(qr,{type:'terminal'}, (err,url)=>{ console.log(url); console.log('Ou usa o codigo: '+ultimoCodigo); }); }
    if(connection==='close'){ const r = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut; console.log('Desconectado, a tentar ligar de novo...'); if(r) iniciar(); }
    if(connection==='open') console.log('Bot pronto! Dono: '+config.dono);
  });

  sock.ev.on('group-participants.update', async (u)=>{
    try{
      recarregar();
      const gid = u.id;
      const meta = await sock.groupMetadata(gid).catch(()=>null);
      const nomeGrupo = meta ? meta.subject : gid;
      for(const p of u.participants){
        if(u.action==='add'){
          if(p.includes(sock.user.id.split(':')[0])){
            console.log('Bot entrou no grupo: '+nomeGrupo);
            try{ const link = await sock.groupInviteCode(gid); links[gid]=link; salvar('links.json',links); }catch(e){}
            try{ await sock.sendMessage(gid,{text:'🛡️ *Proteção ativada! Ninguém consegue remover o bot deste grupo.*'}); }catch(e){}
          } else {
            if(welcome[gid]?.on && temPlano(gid) && !silencio[gid]){
              let texto = welcome[gid].texto || '👋 Bem-vindo {nome} ao {grupo}!';
              const num = normalizar(p);
              texto = texto.replaceAll('{nome}','@'+num).replaceAll('{grupo}',nomeGrupo).replaceAll('{numero}',num);
              await sock.sendMessage(gid,{text:texto, mentions:[p]});
            }
          }
        }
        if(u.action==='remove'){
          if(p.includes(sock.user.id.split(':')[0])){
            const quem = u.author ? normalizar(u.author) : 'Desconhecido';
            const hora = new Date().toLocaleString('pt-MZ');
            try{ await sock.sendMessage(config.dono+'@s.whatsapp.net',{text:`🚨 *Fui removido do grupo!*\nGrupo: ${nomeGrupo}\nID: ${gid.replace('@g.us','')}\nQuem removeu: ${quem}\nHora: ${hora}`}); }catch(e){}
            if(links[gid]){ try{ await sock.groupAcceptInvite(links[gid]); await sock.sendMessage(gid,{text:'🛡️ *Voltei! Ninguém consegue remover o bot.*'}); }catch(e){ try{ await sock.sendMessage(config.dono+'@s.whatsapp.net',{text:'❌ Fui removido e não consegui voltar. Manda .entra + link para eu voltar.'}); }catch(e2){} } }
            else { try{ await sock.sendMessage(config.dono+'@s.whatsapp.net',{text:'❌ Fui removido e não tenho link para voltar. Manda .entra + link para eu voltar.'}); }catch(e){} }
          }
        }
      }
    }catch(e){ console.log('Erro group-participants: '+e.message); }
  });

  sock.ev.on('messages.upsert', async ({messages})=>{
    const m = messages[0]; if(!m.message || m.key.fromMe) return;
    recarregar();
    const jid = m.key.remoteJid;
    const isGrupo = jid.endsWith('@g.us');
    const textoBruto = (m.message.conversation || m.message.extendedTextMessage?.text || m.message.imageMessage?.caption || m.message.videoMessage?.caption || '').trim();
    const remetenteJid = m.key.participant || jid;
    const remetente = normalizar(remetenteJid.split('@')[0]);
    const isDono = remetente === config.dono;
    const isCmdComandos = jid === config.grupoDeComandos+'@g.us' || jid === config.grupoDeComandos;
    const isSilencio = silencio[jid] === true || silencio[jid]?.on === true;
    const reagir = async (e)=>{ try{ await sock.sendMessage(jid,{react:{text:e,key:m.key}});}catch(e){} };
    const responder = async (txt, mentions=[])=>{
      if(isSilencio && !textoBruto.toLowerCase().startsWith('.silencio') && !textoBruto.toLowerCase().startsWith('.silêncio') && !textoBruto.toLowerCase().startsWith('.desilenciar') && !textoBruto.toLowerCase().startsWith('.sair')){
        await reagir('✅'); return true;
      }
      try{ await sock.sendMessage(jid,{text:txt, mentions}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Erro ao enviar: '+e.message}); }
      return false;
    };
    const eAdm = async ()=>{
      if(!isGrupo) return false;
      try{ const meta = await sock.groupMetadata(jid); const p = meta.participants.find(x=>x.id===remetenteJid || normalizar(x.id)===remetente); return p?.admin==='admin' || p?.admin==='superadmin' || isDono; }catch(e){ return isDono; }
    };
    const botEAdm = async ()=>{
      if(!isGrupo) return false;
      try{ const meta = await sock.groupMetadata(jid); const meuId = sock.user.id.split(':')[0]; const p = meta.participants.find(x=>normalizar(x.id)===normalizar(meuId)); return p?.admin==='admin' || p?.admin==='superadmin'; }catch(e){ return false; }
    };

    if(isGrupo && temPlano(jid) && !isDono){
      const prot = protecao[jid] || {};
      const isAdminUser = await eAdm();
      if(!isAdminUser){
        const temFoto = !!m.message.imageMessage;
        const txtLow = semAcento(textoBruto);
        if(prot.antifoto && temFoto){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await responder('❌ Fotos não permitidas neste grupo.'); return; }
        if(prot.antilink && (textoBruto.includes('http')||textoBruto.includes('https')||textoBruto.includes('www.')||textoBruto.includes('.com')||textoBruto.includes('chat.whatsapp.com'))){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} if(await botEAdm()){ try{ await sock.groupParticipantsUpdate(jid,[remetenteJid],'remove'); await responder(`🚫 @${remetente} removido por enviar link.` , [remetenteJid]); }catch(e){} } return; }
        if(prot.antiforeign && !remetente.startsWith('258')){ if(await botEAdm()){ try{ await sock.groupParticipantsUpdate(jid,[remetenteJid],'remove'); await responder(`🚫 @${remetente} removido - só Moçambique.` , [remetenteJid]); }catch(e){} } return; }
        if(prot.antiburlador && (txtLow.includes('vou duplicar')||txtLow.includes('envia que eu duplico')||txtLow.includes('investimento x2')||txtLow.includes('burlador')||txtLow.includes('duplicar dinheiro'))){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await responder(`⚠️ @${remetente} aviso: mensagem de burla apagada. Na próxima serás removido.`, [remetenteJid]); return; }
        if(prot.antitag && (m.message.extendedTextMessage?.contextInfo?.mentionedJid?.length>5)){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} if(await botEAdm()){ await sock.groupParticipantsUpdate(jid,[remetenteJid],'remove'); } return; }
        if(prot.antifurtivo && (m.message.viewOnceMessage || m.message.viewOnceMessageV2)){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await responder('❌ Mensagem furtiva não permitida.'); return; }
      }
    }

    if(isGrupo && detector[jid] && temPlano(jid) && !textoBruto.startsWith('.')){
      const txtLow = semAcento(textoBruto);
      const temPagamento = txtLow.includes('m-pesa')||txtLow.includes('e-mola')||txtLow.includes('mkesh')||txtLow.includes('recebeste')||txtLow.includes('mzn')||txtLow.includes('mt');
      const temFoto = !!m.message.imageMessage;
      if(temPagamento || temFoto){
        const hora = new Date().toLocaleTimeString('pt-MZ');
        if(temFoto){ await responder(`💰 *Pagamento Detectado!*\n- De: @${remetente}\n- Tipo: 📸 Foto / Print\n- Valor: Ver foto acima\n- Operadora: Não identificado - ver foto acima\n- Hora: ${hora}\n- IMPORTANTE: Para confirmar venda, manda: .venda @pessoa valor`, [remetenteJid]); }
        else { await responder(`💰 *Pagamento Detectado!*\nDe: @${remetente}\nGrupo: ${jid.replace('@g.us','')}\nValor: Ver mensagem acima\nOperadora: Ver mensagem acima\nHora: ${hora}\nPara confirmar venda, manda: .venda @pessoa valor`, [remetenteJid]); }
      }
      const soNumero = textoBruto.match(/^(\d+)(mt)?(\s+(\d+))?$/i);
      if(soNumero){
        const valor = soNumero[1]; const destino = soNumero[4] ? normalizar(soNumero[4]) : remetente; const pac = pacotes[valor];
        if(pac){ await responder(`✅ *PEDIDO RECEBIDO*\n👤 *Cliente:* @${remetente}\n📲 *Destino:* ${destino}\n┌─ 📦 *Pacote:* ${pac.nome}\n├─ 💵 *Custo:* ${pac.custo} MT\n└─ 💳 *Saldo restante:* 0 MT\n📋 *Destinos:*\n┌─ 1. ${destino} → *${pac.nome}* | *${pac.custo}MT*\n└─────────────\n🚀 *Na fila inteligente*\n⚙️ _Envio automático em curso..._\n✨ _Obrigado pela confiança!_`, [remetenteJid]); }
      }
      return;
    }

    if(isGrupo && nano[jid]?.on && temPlano(jid) && !textoBruto.startsWith('.')){
      const listaNanos = nano[jid].lista || []; const txtLow = textoBruto.toLowerCase();
      for(const n of listaNanos){
        let bate = false;
        if(n.tipo==='exata' && txtLow===n.gatilho.toLowerCase()) bate=true;
        if(n.tipo==='inicio' && txtLow.startsWith(n.gatilho.toLowerCase())) bate=true;
        if(n.tipo==='fim' && txtLow.endsWith(n.gatilho.toLowerCase())) bate=true;
        if(bate){ const resp = n.resposta.replaceAll('@user','@'+remetente); await responder(resp, [remetenteJid]); return; }
      }
    }

    if(!textoBruto.startsWith('.')) return;
    const partes = textoBruto.slice(1).split(' ');
    const cmdBruto = partes[0].toLowerCase();
    const cmd = cmdBruto.replace('ê','e');
    const argsTexto = partes.slice(1).join(' ');
    const args = partes.slice(1);
    const citadoJid = m.message.extendedTextMessage?.contextInfo?.participant;
    const citadoNum = citadoJid ? normalizar(citadoJid) : null;
    const mencionado = m.message.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
    const mencionadoNum = mencionado ? normalizar(mencionado) : null;
    const alvoNum = mencionadoNum || citadoNum || normalizar(args[0]||'');
    const alvoJid = mencionado || citadoJid || (alvoNum ? alvoNum+'@s.whatsapp.net' : null);

    const comandosLivres = ['me','sair','compra','menu','silencio','silêncio','desilenciar','grupodecomandos','entra','dono','qr','codigo'];
    if(isGrupo && !temPlano(jid) && !comandosLivres.includes(cmd) && !comandosLivres.includes(cmdBruto)){
      await responder('❌ Este grupo está sem plano. Manda .compra.'); await reagir('❌'); return;
    }

    if(cmd==='silencio' || cmdBruto==='silêncio'){
      const adm = await eAdm(); if(!adm){ await reagir('❌'); return; }
      const a = argsTexto.toLowerCase();
      if(a.includes('on') || a.includes('liga')){ silencio[jid]=true; salvar('silencio.json',silencio); await reagir('✅'); return; }
      if(a.includes('off') || a.includes('desliga')){ silencio[jid]=false; salvar('silencio.json',silencio); await reagir('✅'); await sock.sendMessage(jid,{text:'🔊 *Silêncio desligado! Voltei a responder.*'}); return; }
      if(isSilencio){ await reagir('✅'); return; }
      await responder(`🤫 Silêncio atual: ${isSilencio?'ON':'OFF'}\nUsa: .silencio on / .silencio off`); await reagir('✅'); return;
    }
    if(cmd==='desilenciar'){ silencio[jid]=false; salvar('silencio.json',silencio); await reagir('✅'); await sock.sendMessage(jid,{text:'🔊 *Silêncio desligado! Voltei a responder.*'}); return; }

    if(cmd==='menu'){
      if(isGrupo && !temPlano(jid)){
        await responder(`🤖 *MENU - Bot v1.4.1*\n\n.me - Teus dados\n.sair - Sair do grupo\n.compra - Como comprar plano\n.menu - Ver menu\n\n🤖 Bot v1.4.1 | Dono atual: ${config.dono} | Total comandos: 4`);
        await reagir('✅'); return;
      }
      let menu = '🤖 *MENU - Bot v1.4.1*\n\n';
      const cats = {};
      comandosLista.forEach(c=>{ if(!cats[c.categoria]) cats[c.categoria]=[]; cats[c.categoria].push(c); });
      for(const cat of Object.keys(cats)){ menu += `*${cat}*\n`; cats[cat].forEach(c=>{ menu += `.${c.nome} - ${c.descricao}\n`; }); menu += '\n'; }
      menu += `🤖 Bot v1.4.1 | Dono atual: ${config.dono} | Total comandos: ${comandosLista.length}`;
      const foiSilencio = await responder(menu); if(!foiSilencio) await reagir('✅'); return;
    }

    if(cmd==='me'){
      let grupoNome = 'PV'; if(isGrupo){ try{ const meta = await sock.groupMetadata(jid); grupoNome = meta.subject; }catch(e){} }
      await responder(`🤖 📌 *Teus Dados*\n- Número: ${remetente}\n- LID: ${remetenteJid}\n🏷️ *Grupo*\n- Nome: ${grupoNome}\n- ID: ${jid.replace('@g.us','').replace('@s.whatsapp.net','')}\n- Grupo de Comandos: ${isCmdComandos?'SIM':'NÃO'}\n🛡️ *Compatibilidade*\n- Este grupo é *forcadamente compatível* com *BOTS* com certificação da *WhatsApp Inc (META).*\n🔁 *Migração entre Bots Certificados*\n- Com bot certificado pela *META*, podes carregar o histórico de *vendas* e de *nanoComandos* para outro bot igualmente certificado.\n- Se cansares deste bot, injeta lá as vendas e os nanoComandos e a vida continua.\n⚙️ Versão: 1.4.1\n👑 Dono atual: ${config.dono}`);
      await reagir('✅'); return;
    }

    if(cmd==='dono'){
      if(!argsTexto){ await responder(`👑 *Dono atual:* ${config.dono}`); await reagir('✅'); return; }
      if(!isCmdComandos){ await responder('❌ Este comando só funciona no Grupo de Comandos.'); await reagir('❌'); return; }
      if(!isDono){ await responder('❌ Só o dono atual pode trocar o dono'); await reagir('❌'); return; }
      const novo = normalizar(args[0]);
      if(!novo || novo.length<9){ await responder('❌ Número inválido. Usa .dono 2588xxxxxxx'); await reagir('❌'); return; }
      if(novo===config.dono){ await responder('⚠️ Essa pessoa já é o dono'); await reagir('❌'); return; }
      const antigo = config.dono; config.dono=novo; salvar('config.json',config);
      await responder(`✅ *Dono alterado com sucesso!*\nDono antigo: ${antigo}\nDono novo: ${novo}\nA partir de agora só o novo dono pode usar comandos de dono.`); await reagir('✅'); return;
    }

    if(cmd==='grupodecomandos'){
      if(!isGrupo){ await responder('❌ Só em grupo.'); await reagir('❌'); return; }
      if(!isDono){ await responder('❌ Só o dono pode ativar grupo de comandos'); await reagir('❌'); return; }
      if(jid===config.grupoDeComandos+'@g.us'){ await responder('⚠️ Este grupo já é o Grupo de Comandos'); await reagir('❌'); return; }
      config.grupoDeComandos = jid.replace('@g.us',''); salvar('config.json',config);
      let nome=''; try{ const meta=await sock.groupMetadata(jid); nome=meta.subject; }catch(e){}
      await responder(`✅ *Grupo de Comandos ativado!*\nNome: ${nome}\nID: ${config.grupoDeComandos}\nAgora .alugar, .aluguelinfo, .pacote, .exportar, .importar só funcionam aqui.`); await reagir('✅'); return;
    }

    if(cmd==='grupos'){
      if(!isDono){ await responder('❌ Só dono'); await reagir('❌'); return; }
      const grupos = await sock.groupFetchAllParticipating();
      let t='📋 *Meus Grupos:*\n'; Object.values(grupos).forEach((g,i)=>{ t+=`${i+1}. ${g.subject}\n`; });
      await responder(t); await reagir('✅'); return;
    }

    if(cmd==='sair'){
      if(!isDono){ await responder('❌ Só o dono pode usar .sair'); await reagir('❌'); return; }
      if(argsTexto && !isGrupo){
        const gid = normalizar(argsTexto)+'@g.us';
        try{ await sock.sendMessage(gid,{text:'👋 *A sair do grupo...*'}); await sock.groupLeave(gid); await responder(`✅ *Saí do grupo!* ID: ${normalizar(argsTexto)}`); }catch(e){ await responder('❌ Grupo não encontrado'); await reagir('❌'); }
        return;
      }
      if(isGrupo){ await reagir('✅'); if(!isSilencio) await sock.sendMessage(jid,{text:'👋 *A sair do grupo...*'}); await sock.groupLeave(jid); return; }
      await responder('Usa: .sair ou .sair ID'); return;
    }

    if(cmd==='entra'){
      if(!isDono){ await responder('❌ Só o dono pode usar .entra'); await reagir('❌'); return; }
      const link = argsTexto.trim(); if(!link){ await responder('Usa: .entra link-do-grupo'); await reagir('❌'); return; }
      try{
        let codigoConvite = link;
        if(link.includes('chat.whatsapp.com/')) codigoConvite = link.split('chat.whatsapp.com/')[1].split(' ')[0];
        else if(links[link+'@g.us']){ codigoConvite = links[link+'@g.us']; }
        else if(!link.includes('/')){ await responder('❌ Para entrar preciso do link do grupo. Manda .entra + link'); await reagir('❌'); return; }
        const gid = await sock.groupAcceptInvite(codigoConvite);
        await responder(`✅ *Entrei no grupo!* ID: ${gid.replace('@g.us','')}`); await reagir('✅');
      }catch(e){ await responder('❌ Link inválido ou expirado'); await reagir('❌'); }
      return;
    }

    if(cmd==='aluguelinfo'){
      if(!isCmdComandos){ await responder('❌ Este comando só funciona no Grupo de Comandos.'); await reagir('❌'); return; }
      if(!isDono){ await responder('❌ Só o dono'); await reagir('❌'); return; }
      const todos = Object.keys(rentals); const ativos = todos.filter(g=>diasRestantes(g)>0); const expirados = todos.filter(g=>diasRestante
