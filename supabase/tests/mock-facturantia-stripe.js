const http=require('http');let mode='ok',calls=[],sessions={};
http.createServer((q,r)=>{let b='';q.on('data',c=>b+=c);q.on('end',()=>{
 const u=new URL(q.url,'http://x');
 if(u.pathname==='/mode'){mode=u.searchParams.get('m');calls=[];r.end('ok');return;}
 if(u.pathname==='/calls'){r.end(JSON.stringify(calls));return;}
 if(u.pathname==='/stripe-set'){const s=JSON.parse(b);sessions[s.id]=s;r.end('ok');return;}
 if(u.pathname.startsWith('/v1/checkout/sessions/')){const s=sessions[u.pathname.split('/').pop()];r.writeHead(s?200:404,{'content-type':'application/json'});r.end(JSON.stringify(s||{error:{}}));return;}
 if(u.pathname==='/vies'){const d=JSON.parse(b||'{}');calls.push({vies:d});if(d.vatNumber==='CAIDO'){r.writeHead(503);r.end('down');return;}r.writeHead(200,{'content-type':'application/json'});r.end(JSON.stringify({valid:/^1/.test(d.vatNumber),name:'Empresa Test'}));return;}
 if(u.pathname==='/pdf'){r.writeHead(302,{location:'/pdf2','set-cookie':'PHPSESSID=s3cr3t; path=/'});r.end();return;}
 if(u.pathname==='/pdf2'){if(!/PHPSESSID=s3cr3t/.test(q.headers.cookie||'')){r.writeHead(200,{'content-type':'text/html'});r.end('login');return;}r.writeHead(200,{'content-type':'application/pdf'});r.end('%PDF-1.4 simulado');return;}
 if(u.pathname==='/fact'){
  const ext=(b.match(/<external_id>([^<]*)</)||[])[1];calls.push({ext,serie:(b.match(/<serie_factura>([^<]*)</)||[])[1],h:q.headers['x-empresa-ejercicio'],base:(b.match(/<total_importe_bruto>([^<]*)</)||[])[1],total:(b.match(/<total_a_pagar>([^<]*)</)||[])[1],xml:b});
  if(mode==='timeout'){setTimeout(()=>{try{r.end('{}')}catch(e){}},8000);return;}
  if(mode==='500'){r.writeHead(500);r.end('boom');return;}
  r.writeHead(200,{'content-type':'application/json'});
  if(mode==='error'){r.end(JSON.stringify({estado_envio_facturantia:'INCORRECTO',mensaje_error:'NIF no válido (simulado)'}));return;}
  setTimeout(()=>r.end(JSON.stringify({estado_envio_facturantia:'CORRECTO',numeros_facturas:{[ext]:'T2026/'+String(calls.length).padStart(6,'0')},enlaces_qr:{[ext]:'https://aeat/qr?'+ext}})),300);return;}
 r.writeHead(404);r.end();});}).listen(9911,'0.0.0.0');
