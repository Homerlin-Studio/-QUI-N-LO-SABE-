// Servidor simulado para las pruebas: Facturantia (emitir + área de clientes con PDF), Stripe y VIES. Nada real.
const http=require('http');let mode='ok',calls=[],sessions={},issued={};const H='http://172.18.0.1:9911';
http.createServer((q,r)=>{let b='';q.on('data',c=>b+=c);q.on('end',()=>{
 const u=new URL(q.url,'http://x');
 if(u.pathname==='/mode'){mode=u.searchParams.get('m');calls=[];r.end('ok');return;}
 if(u.pathname==='/reset'){issued={};sessions={};calls=[];mode='ok';r.end('ok');return;}
 if(u.pathname==='/calls'){r.end(JSON.stringify(calls));return;}
 if(u.pathname==='/stripe-set'){const s=JSON.parse(b);sessions[s.id]=s;r.end('ok');return;}
 if(u.pathname.startsWith('/v1/checkout/sessions/')){const s=sessions[u.pathname.split('/').pop()];r.writeHead(s?200:404,{'content-type':'application/json'});r.end(JSON.stringify(s||{error:{}}));return;}
 if(u.pathname==='/consultas'){calls.push({consulta:u.searchParams.get('external_id')});const e=u.searchParams.get('external_id'),f=issued[e];if(!f){r.writeHead(404,{'content-type':'application/json'});r.end(JSON.stringify({error:'No se ha encontrado ninguna factura emitida con esos datos en esta empresa.'}));return;}r.writeHead(200,{'content-type':'application/json'});r.end(JSON.stringify({factura:{external_id:e,numero_factura:f,estado_aeat:'CORRECTA',enlace_qr:'https://aeat/qr?'+e,enlaces_descarga:{pdf:H+'/API/descargas.php?enlace=E'+e}}}));return;}
 if(u.pathname==='/API/descargas.php'){calls.push({descarga:u.searchParams.get('enlace')});r.writeHead(200,{'content-type':'application/pdf'});r.end('%PDF-1.4 directo');return;}
 if(u.pathname==='/resend'){const m=JSON.parse(b);calls.push({mail:{to:m.to[0],subject:m.subject,html:m.html}});r.writeHead(200,{'content-type':'application/json'});r.end('{"id":"x"}');return;}
 // VIES: GET /vies/ms/{CC}/vat/{num}
 const v=u.pathname.match(/^\/vies\/ms\/(\w+)\/vat\/(\w+)$/);
 if(v){calls.push({vies:{countryCode:v[1],vatNumber:v[2]}});if(v[2]==='CAIDO'){r.writeHead(200,{'content-type':'application/json'});r.end(JSON.stringify({isValid:false,userError:'MS_UNAVAILABLE'}));return;}r.writeHead(200,{'content-type':'application/json'});r.end(JSON.stringify({isValid:/^1/.test(v[2]),userError:'VALID'}));return;}
 // Área de clientes: enlace predictivo → redirección con PHPSESSID → receptor (get_factura_cliente, get_factura_cliente_pdf)
 if(u.pathname==='/ver_afc_api.php'){calls.push({pdfLink:Object.fromEntries(u.searchParams)});r.writeHead(302,{location:'/factura_cliente.php','set-cookie':'PHPSESSID=s3cr3t; path=/'});r.end();return;}
 if(u.pathname==='/factura_cliente.php'){r.writeHead(200,{'content-type':'text/html'});r.end('<html>');return;}
 if(u.pathname==='/factura_cliente/factura_cliente_receptor.php'){
  if(!/PHPSESSID=s3cr3t/.test(q.headers.cookie||'')){r.writeHead(200,{'content-type':'application/json'});r.end('{"mensaje_error":"sesión caducada"}');return;}
  const f=new URLSearchParams(b);
  if(f.get('a')==='get_factura_cliente'){r.writeHead(200,{'content-type':'application/json'});r.end(JSON.stringify({factura_cliente:{id:7}}));return;}
  if(f.get('a')==='get_factura_cliente_pdf'&&JSON.parse(f.get('d')).factura.id===7){r.writeHead(200,{'content-type':'application/pdf','content-disposition':'attachment; filename="T2026-1.pdf"'});r.end('%PDF-1.4 simulado');return;}
  r.writeHead(500,{'x-error-message':'no'});r.end();return;}
 if(u.pathname==='/fact'){
  const ext=(b.match(/<external_id>([^<]*)</)||[])[1];calls.push({ext,serie:(b.match(/<serie_factura>([^<]*)</)||[])[1],h:q.headers['x-empresa-ejercicio'],base:(b.match(/<total_importe_bruto>([^<]*)</)||[])[1],total:(b.match(/<total_a_pagar>([^<]*)</)||[])[1],xml:b});
  const num=(/<tipo_factura>R1/.test(b)?'R2026/':'T2026/')+String(calls.length).padStart(6,'0');
  if(mode==='lost'){issued[ext]=num;setTimeout(()=>{try{r.end('{}')}catch(e){}},8000);return;}
  if(mode==='timeout'){setTimeout(()=>{try{r.end('{}')}catch(e){}},8000);return;}
  if(mode==='500'){r.writeHead(500);r.end('boom');return;}
  r.writeHead(200,{'content-type':'application/json'});
  if(mode==='error'){r.end(JSON.stringify({estado_envio_facturantia:'INCORRECTO',mensaje_error:'NIF no válido (simulado)'}));return;}
  if(mode==='dup'||issued[ext]){r.end(JSON.stringify({estado_envio_facturantia:'INCORRECTO',mensaje_error:'Duplicate entry: external_id',...(issued[ext]?{facturas_existentes:{[ext]:issued[ext]}}:{})}));return;}
  const rej=mode==='rechazada';
  setTimeout(()=>r.end(JSON.stringify({estado_envio_facturantia:'CORRECTO',numeros_facturas:{[ext]:(issued[ext]=num)},enlaces_qr:{[ext]:'https://aeat/qr?'+ext},enlaces_descarga:{[ext]:{pdf:H+'/API/descargas.php?enlace=E'+ext}},
    verifactu_total_facturas_enviadas:1,verifactu_total_facturas_rechazadas:rej?1:0,verifactu_total_facturas_correctas:rej?0:1})),300);return;}
 r.writeHead(404);r.end();});}).listen(9911,'0.0.0.0');
