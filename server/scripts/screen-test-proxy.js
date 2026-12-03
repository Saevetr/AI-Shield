"use strict";
const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
require('dotenv').config({quiet:true});
const app = express();
app.disable('x-powered-by');
app.use(express.json({limit:'16kb'}));
const session = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.aishield-screen-session.json'), 'utf8'));
let remaining = 30, busy = false, last = 0;
app.get('/health', (_,res)=>res.json({success:true,service:'screen-detection-test'}));
app.post('/api/check/analyze-screen', async (req,res)=>{
 res.set('Cache-Control','no-store');
 const a=Buffer.from(req.get('Authorization')||''), b=Buffer.from('Bearer '+session.token);
 if (!/^[a-f0-9]{64}$/.test(session.token)||a.length!==b.length||!crypto.timingSafeEqual(a,b)||Date.now()>session.expires) return res.status(401).json({success:false});
 const text=req.body?.text;
 if(typeof text!=='string'||text.length<2||text.length>1500) return res.status(400).json({success:false});
 if(busy||remaining<=0||Date.now()-last<10000) return res.status(429).json({success:false});
 const token=process.env.SCREEN_DETECTION_TOKEN||'';
 if(!/^[a-f0-9]{64}$/i.test(token)) return res.status(503).json({success:false});
 busy=true; remaining--; last=Date.now();
 try {
 const r=await fetch('http://127.0.0.1:3000/api/check/analyze-screen',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({text}),signal:AbortSignal.timeout(40000)});
 console.log('Screen analysis HTTP',r.status,'remaining',remaining);
 return res.status(r.status).json(await r.json());
 }catch{ return res.status(502).json({success:false}); }finally{busy=false;}
});
app.use((_,res)=>res.status(404).json({success:false}));
app.listen(3002,'127.0.0.1',()=>console.log('Screen Test Proxy: http://127.0.0.1:3002'));
