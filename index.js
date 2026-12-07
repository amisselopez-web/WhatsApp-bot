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
let detector = ler('detector.json', {});
let welcome = ler('welcome.json', {});
let silencio = ler('silencio.json', {});
let ultimoCodigo = '';
function normalizar(n){ n=String(n||'').replace(/[^0-9]/g,''); if(n.startsWith('84')||n.startsWith('85')||n.startsWith('86')||n.startsWith('87')) n='258'+n; return n; }
function semAcento(s){ return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(); }
function temPlano(gid){ if(!rentals[gid]) return false; return new Date(rentals[gid].vence).getTime() > Date.now(); }
function diasRestantes(gid){ if(!rentals[gid]) return 0; return Math.ceil((new Date(rentals[gid].vence).getTime() - Date.now())/86400000); }
function recarregar(){ config = ler('config.json', config); comandosLista = ler('comandos.json', comandosLista); rentals = ler('rentals.json', rentals); protecao = ler('protecao.json', protecao); detector = ler('detector.json', detector); welcome = ler('welcome.json', welcome); silencio = ler('silencio.json', silencio); }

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

    sock.ev.on('group-participants.update', async (u)=>{
      try{
        recarregar();
        const gid = u.id;
        let nomeGrupo = gid; try{ const meta = await sock.groupMetadata(gid); nomeGrupo = meta.subject; }catch(e){}
        for(const p of u.participants){
          if(u.action==='add'){
            if(p.includes(sock.user.id.split(':')[0])){
              console.log('Bot entrou: '+nomeGrupo);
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
        }
      }catch(e){ console.log('Erro welcome: '+e.message); }
    });

    sock.ev.on('messages.upsert', async ({messages})=>{
      const m = messages[0]; if(!m.message || m.key.fromMe) return;
      recarregar();
      const jid = m.key.remoteJid;
      const isGrupo = jid.endsWith('@g.us');
      const textoBruto = (m.message.conversation || m.message.extendedTextMessage?.text || m.message.imageMessage?.caption || '').trim();
      const remetenteJid = m.key.participant || jid;
      const remetente = normalizar(remetenteJid.split('@')[0]);
      const isDono = remetente === config.dono;
      const isCmdComandos = jid === config.grupoDeComandos+'@g.us';
      const isSilencio = silencio[jid] === true;
      const reagir = async (e)=>{ try{ await sock.sendMessage(jid,{react:{text:e,key:m.key}});}catch(e){} };
      const responder = async (txt, mentions=[])=>{
        if(isSilencio && !textoBruto.toLowerCase().startsWith('.silencio') && !textoBruto.toLowerCase().startsWith('.desilenciar') && !textoBruto.toLowerCase().startsWith('.sair')){ await reagir('✅'); return true; }
        try{ await sock.sendMessage(jid,{text:txt, mentions}); }catch(e){}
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

      // PROTEÇÃO AUTOMÁTICA
      if(isGrupo && temPlano(jid) && !isDono && !textoBruto.startsWith('.')){
        const prot = protecao[jid] || {};
        const isAdminUser = await eAdm();
        if(!isAdminUser){
          const temFoto = !!m.message.imageMessage;
          const txtLow = semAcento(textoBruto);
          if(prot.antifoto && temFoto){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await responder('❌ Fotos não permitidas neste grupo.'); return; }
          if(prot.antilink && (textoBruto.includes('http')||textoBruto.includes('https')||textoBruto.includes('www.')||textoBruto.includes('chat.whatsapp.com'))){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} if(await botEAdm()){ try{ await sock.groupParticipantsUpdate(jid,[remetenteJid],'remove'); await responder('🚫 @'+remetente+' removido por enviar link.', [remetenteJid]); }catch(e){} } return; }
          if(prot.antiforeign && !remetente.startsWith('258')){ if(await botEAdm()){ try{ await sock.groupParticipantsUpdate(jid,[remetenteJid],'remove'); await responder('🚫 @'+remetente+' removido - só Moçambique.', [remetenteJid]); }catch(e){} } return; }
          if(prot.antiburlador && (txtLow.includes('vou duplicar')||txtLow.includes('duplicar dinheiro')||txtLow.includes('investimento x2'))){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await responder('⚠️ @'+remetente+' aviso: mensagem de burla apagada.', [remetenteJid]); return; }
          if(prot.antifurtivo && (m.message.viewOnceMessage || m.message.viewOnceMessageV2)){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await responder('❌ Mensagem furtiva não permitida.'); return; }
        }
      }

      // DETECTOR
      if(isGrupo && detector[jid] && temPlano(jid) && !textoBruto.startsWith('.')){
        const txtLow = semAcento(textoBruto);
        const temPagamento = txtLow.includes('m-pesa')||txtLow.includes('e-mola')||txtLow.includes('mkesh')||txtLow.includes('recebeste')||txtLow.includes('mzn');
        const temFoto = !!m.message.imageMessage;
        if(temPagamento || temFoto){
          const hora = new Date().toLocaleTimeString('pt-MZ');
          await responder('💰 *Pagamento Detectado!*\nDe: @'+remetente+'\nHora: '+hora+'\nPara confirmar venda, manda: .venda @pessoa valor', [remetenteJid]);
        }
        return;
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

      const comandosLivres = ['me','sair','compra','menu','silencio','desilenciar','grupodecomandos','entra','dono','qr','codigo'];
      if(isGrupo && !temPlano(jid) && !comandosLivres.includes(cmd)){
        await responder('❌ Este grupo está sem plano. Manda .compra.'); await reagir('❌'); return;
      }

      if(cmd==='silencio'){
        const adm = await eAdm(); if(!adm){ await reagir('❌'); return; }
        const a = argsTexto.toLowerCase();
        if(a.includes('on')){ silencio[jid]=true; salvar('silencio.json',silencio); await reagir('✅'); return; }
        if(a.includes('off')){ silencio[jid]=false; salvar('silencio.json',silencio); await reagir('✅'); await sock.sendMessage(jid,{text:'🔊 *Silêncio desligado! Voltei a responder.*'}); return; }
        await responder('🤫 Silêncio atual: '+(isSilencio?'ON':'OFF')+'\nUsa: .silencio on / .silencio off'); await reagir('✅'); return;
      }
      if(cmd==='desilenciar'){ silencio[jid]=false; salvar('silencio.json',silencio); await reagir('✅'); await sock.sendMessage(jid,{text:'🔊 *Silêncio desligado!*'}); return; }

      if(cmd==='menu'){
        if(isGrupo && !temPlano(jid)){ await responder('🤖 *MENU - Bot v1.4.1*\n\n.me - Teus dados\n.sair - Sair do grupo\n.compra - Como comprar plano\n.menu - Ver menu'); await reagir('✅'); return; }
        let menu = '🤖 *MENU - Bot v1.4.1*\n\n';
        const cats = {};
        comandosLista.forEach(c=>{ if(!cats[c.categoria]) cats[c.categoria]=[]; cats[c.categoria].push(c); });
        for(const cat of Object.keys(cats)){ menu += '*'+cat+'*\n'; cats[cat].forEach(c=>{ menu += '.'+c.nome+' - '+c.descricao+'\n'; }); menu += '\n'; }
        menu += '🤖 Bot v1.4.1 | Dono atual: '+config.dono+' | Total comandos: '+comandosLista.length;
        const f = await responder(menu); if(!f) await reagir('✅'); return;
      }
      if(cmd==='me'){
        let grupoNome = 'PV'; if(isGrupo){ try{ const meta = await sock.groupMetadata(jid); grupoNome = meta.subject; }catch(e){} }
        await responder('🤖 📌 *Teus Dados*\n- Número: '+remetente+'\n🏷️ *Grupo*\n- Nome: '+grupoNome+'\n- ID: '+jid.replace('@g.us','')+'\n- Grupo de Comandos: '+(isCmdComandos?'SIM':'NÃO')+'\n⚙️ Versão: 1.4.1\n👑 Dono atual: '+config.dono); await reagir('✅'); return;
      }
      if(cmd==='dono'){
        if(!argsTexto){ await responder('👑 *Dono atual:* '+config.dono); await reagir('✅'); return; }
        if(!isCmdComandos){ await responder('❌ Este comando só funciona no Grupo de Comandos.'); await reagir('❌'); return; }
        if(!isDono){ await responder('❌ Só o dono atual pode trocar o dono'); await reagir('❌'); return; }
        const novo = normalizar(args[0]); if(!novo || novo.length<9){ await responder('❌ Número inválido. Usa .dono 2588xxxxxxx'); await reagir('❌'); return; }
        const antigo = config.dono; config.dono=novo; salvar('config.json',config);
        await responder('✅ *Dono alterado!*\nAntigo: '+antigo+'\nNovo: '+novo); await reagir('✅'); return;
      }
      if(cmd==='grupos'){
        if(!isDono){ await responder('❌ Só dono'); await reagir('❌'); return; }
        const grupos = await sock.groupFetchAllParticipating();
        let t='📋 *Meus Grupos:*\n'; Object.values(grupos).forEach((g,i)=>{ t+= (i+1)+'. '+g.subject+'\n'; });
        await responder(t); await reagir('✅'); return;
      }
      if(cmd==='grupodecomandos'){
        if(!isGrupo){ await responder('❌ Só em grupo.'); await reagir('❌'); return; }
        if(!isDono){ await responder('❌ Só o dono'); await reagir('❌'); return; }
        config.grupoDeComandos = jid.replace('@g.us',''); salvar('config.json',config);
        await responder('✅ *Grupo de Comandos ativado!*\nID: '+config.grupoDeComandos); await reagir('✅'); return;
      }
      if(cmd==='sair'){
        if(!isDono){ await responder('❌ Só o dono'); await reagir('❌'); return; }
        if(argsTexto && !isGrupo){ const gid = normalizar(argsTexto)+'@g.us'; try{ await sock.groupLeave(gid); await responder('✅ *Saí do grupo!*'); }catch(e){ await responder('❌ Grupo não encontrado'); } return; }
        if(isGrupo){ await reagir('✅'); await sock.sendMessage(jid,{text:'👋 *A sair do grupo...*'}); await sock.groupLeave(jid); return; }
        return;
      }
      if(cmd==='entra'){
        if(!isDono){ await responder('❌ Só o dono'); await reagir('❌'); return; }
        const link = argsTexto.trim(); if(!link){ await responder('Usa: .entra link-do-grupo'); await reagir('❌'); return; }
        try{ let codigo = link; if(link.includes('chat.whatsapp.com/')) codigo = link.split('chat.whatsapp.com/')[1].split(' ')[0]; const gid = await sock.groupAcceptInvite(codigo); await responder('✅ *Entrei!* ID: '+gid.replace('@g.us','')); await reagir('✅'); }catch(e){ await responder('❌ Link inválido'); await reagir('❌'); }
        return;
      }
      if(cmd==='alugar'){
        if(!isCmdComandos){ await responder('❌ Só no Grupo de Comandos.'); await reagir('❌'); return; }
        if(!isDono){ await responder('❌ Só o dono'); await reagir('❌'); return; }
        const pa = argsTexto.split(','); const gidRaw = normalizar(pa[0]); const gid = gidRaw+'@g.us';
        let nomeGrupo = gidRaw; try{ const meta=await sock.groupMetadata(gid); nomeGrupo=meta.subject; }catch(e){}
        if(pa.length===3){ const ajuste = parseInt(pa[2]); if(!rentals[gid]) rentals[gid]={vence: new Date().toISOString()}; const atual = new Date(rentals[gid].vence); atual.setDate(atual.getDate()+ajuste); rentals[gid]={vence: atual.toISOString(), nome: nomeGrupo}; salvar('rentals.json',rentals); await responder('✅ *Aluguel corrigido!*\nNome: '+nomeGrupo+'\nDias restantes: '+diasRestantes(gid)); await reagir('✅'); return; }
        const dias = parseInt(pa[1]); if(!dias){ await responder('Usa: .alugar ID,30'); await reagir('❌'); return; }
        const vence = new Date(); vence.setDate(vence.getDate()+dias); rentals[gid]={vence: vence.toISOString(), nome: nomeGrupo}; salvar('rentals.json',rentals);
        await responder('✅ *Grupo alugado!*\nNome: '+nomeGrupo+'\nDias: '+dias+'\nVence em: '+vence.toLocaleDateString('pt-MZ')); await reagir('✅'); return;
      }
      if(cmd==='aluguelinfo'){
        if(!isCmdComandos){ await responder('❌ Só no Grupo de Comandos.'); await reagir('❌'); return; }
        if(!isDono){ await responder('❌ Só o dono'); await reagir('❌'); return; }
        const gruposBot = await sock.groupFetchAllParticipating();
        const ativos = Object.keys(rentals).filter(g=>diasRestantes(g)>0);
        let t='🤖 📊 *Resumo*\n- Total: *'+Object.keys(gruposBot).length+'*\n- Ativos: *'+ativos.length+'*\n';
        ativos.forEach((g,i)=>{ t+= (i+1)+'. '+(gruposBot[g]?.subject||g)+' Dias: '+diasRestantes(g)+'\n'; });
        await responder(t); await reagir('✅'); return;
      }

      // NOVO PARTE 3
      if(cmd==='ban'){
        if(!isGrupo){ await responder('❌ Só em grupo!'); await reagir('❌'); return; }
        const adm = await eAdm(); if(!adm){ await responder('❌ Só ADM pode usar .ban'); await reagir('❌'); return; }
        if(!alvoNum){ await responder('Usa: .ban @pessoa'); await reagir('❌'); return; }
        if(alvoNum===config.dono){ await responder('❌ Não podes banir o dono!'); await reagir('❌'); return; }
        try{ const meta=await sock.groupMetadata(jid); const pAlvo=meta.participants.find(x=>normalizar(x.id)===alvoNum); if(pAlvo?.admin){ await responder('❌ Não podes banir outro ADM!'); await reagir('❌'); return; } await sock.groupParticipantsUpdate(jid,[alvoJid],'remove'); await responder('🚫 *Banido!*\nPessoa: @'+alvoNum+'\nPor: @'+remetente, [alvoJid, remetenteJid]); await reagir('✅'); }catch(e){ await responder('❌ Não consegui banir. O bot é ADM?'); await reagir('❌'); }
        return;
      }
      if(cmd==='add'){
        if(!isGrupo){ await responder('❌ Só em grupo!'); await reagir('❌'); return; }
        const adm = await eAdm(); if(!adm){ await responder('❌ Só ADM'); await reagir('❌'); return; }
        const nums = argsTexto.split(',').map(n=>normalizar(n)).filter(Boolean);
        if(!nums.length){ await responder('Usa: .add 84xxxxxxx'); await reagir('❌'); return; }
        for(const n of nums){ try{ await sock.groupParticipantsUpdate(jid,[n+'@s.whatsapp.net'],'add'); await responder('✅ Adicionado: '+n); await reagir('✅'); }catch(e){ await responder('❌ Não consegui adicionar '+n+', a pessoa tem que entrar pelo link.'); } }
        return;
      }
      if(cmd==='promover'){
        if(!isGrupo){ await responder('❌ Só em grupo!'); await reagir('❌'); return; }
        const adm = await eAdm(); if(!adm){ await responder('❌ Só ADM'); await reagir('❌'); return; }
        if(!alvoJid){ await responder('Usa: .promover @pessoa'); await reagir('❌'); return; }
        try{ await sock.groupParticipantsUpdate(jid,[alvoJid],'promote'); await responder('✅ *Promovido!* @'+alvoNum, [alvoJid]); await reagir('✅'); }catch(e){ await responder('❌ Não consegui promover. O bot é ADM?'); }
        return;
      }
      if(cmd==='grupo'){
        if(!isGrupo){ await responder('❌ Só em grupo!'); await reagir('❌'); return; }
        const adm = await eAdm(); if(!adm){ await responder('❌ Só ADM'); await reagir('❌'); return; }
        const acao = args[0]?.toLowerCase();
        try{ if(acao==='f'){ await sock.groupSettingUpdate(jid,'announcement'); await responder('🔒 *Grupo fechado!*'); } else if(acao==='a'){ await sock.groupSettingUpdate(jid,'not_announcement'); await responder('✅ *Grupo aberto!*'); } else { await responder('Usa: .grupo a ou .grupo f'); await reagir('❌'); return; } await reagir('✅'); }catch(e){ await responder('❌ Não consegui. O bot é ADM?'); }
        return;
      }
      if(cmd==='limpar'){
        const adm = await eAdm(); if(!adm){ await responder('❌ Só ADM'); await reagir('❌'); return; }
        await sock.sendMessage(jid,{text:'\n'.repeat(30)+'🧹 *Chat limpo!*'}); await reagir('✅'); return;
      }
      const protecoesLista = ['antiburlador','antiforeign','antifoto','antifurtivo','antilink','antispam','antitag','antivideo'];
      if(protecoesLista.includes(cmd)){
        const adm = await eAdm(); if(!adm){ await responder('❌ Só ADM'); await reagir('❌'); return; }
        if(!protecao[jid]) protecao[jid]={};
        const a = argsTexto.toLowerCase();
        if(a.includes('on')){ protecao[jid][cmd]=true; salvar('protecao.json',protecao); await responder('✅ '+cmd+' ligado!'); await reagir('✅'); return; }
        if(a.includes('off')){ protecao[jid][cmd]=false; salvar('protecao.json',protecao); await responder('✅ '+cmd+' desligado!'); await reagir('✅'); return; }
        await responder(cmd+' atual: '+(protecao[jid][cmd]?'ON':'OFF')); await reagir('✅'); return;
      }
      if(cmd==='detector'){
        const adm = await eAdm(); if(!adm){ await responder('❌ Só ADM'); await reagir('❌'); return; }
        const a = argsTexto.toLowerCase();
        if(a.includes('on')){ detector[jid]=true; salvar('detector.json',detector); await responder('✅ Detector ligado!'); await reagir('✅'); return; }
        if(a.includes('off')){ detector[jid]=false; salvar('detector.json',detector); await responder('✅ Detector desligado!'); await reagir('✅'); return; }
        await responder('Detector: '+(detector[jid]?'ON':'OFF')); await reagir('✅'); return;
      }
      if(cmd==='welcome'){
        const adm = await eAdm(); if(!adm){ await responder('❌ Só ADM'); await reagir('❌');
