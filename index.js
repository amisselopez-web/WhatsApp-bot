const express = require('express');
const app = express();
const PORT = process.env.PORT || 3000;
app.get('/', (req,res)=>res.send('Bot v1.4.1 online!'));
app.listen(PORT, ()=>console.log('Servidor na porta '+PORT));
console.log('Teste ok - sem Baileys');
