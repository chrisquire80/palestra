/* Palestra — original local instructional drawings. No external models,
   media, network or training data. The drawings are schematic, not a medical assessment. */
(function(root,factory){
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.PalestraExerciseGuide=api;
})(typeof window!=='undefined'?window:null,function(){
  'use strict';
  function norm(s){return String(s||'').trim().toLowerCase().replace(/\s+/g,' ');}
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  // Pose coordinate tuples: shoulder centre, hip centre, near elbow/hand,
  // far elbow/hand, near knee/ankle, far knee/ankle. Original screen-space rigs.
  var seated=[ [140,80],[137,151],[118,108],[168,99],[128,101],[165,91],[190,160],[181,214],[182,152],[170,205] ];
  var frontSeat=[ [180,78],[180,151],[126,110],[83,101],[234,110],[277,101],[151,169],[149,215],[209,169],[211,215] ];
  var stand=[ [180,78],[180,150],[151,122],[151,161],[209,122],[209,161],[164,186],[160,222],[196,186],[200,222] ];
  function pose(base,updates){return base.map(function(p,i){return updates[i]||p;});}
  function entry(id, aliases, equipment, primary, secondary, variant, steps, avoid, machine, orientation, frames, phaseLabels){
    return {id:id,aliases:aliases,equipment:equipment,primary:primary,secondary:secondary,variant:variant,steps:steps,avoid:avoid,machine:machine,orientation:orientation,frames:frames,phaseLabels:phaseLabels||['Posizione iniziale','Fase attiva']};
  }
  var guides=[
    entry('chest-press',['Chest Press (Converging)','Chest Press','Chest press convergente'],'Macchina convergente',['petto'],['tricipiti','spalle'],'Pressa orizzontale da seduto',
      ['Regola il sedile per avere le impugnature all’altezza del petto.','Appoggia schiena e piedi, spingi le maniglie in avanti con controllo.','Ritorna lentamente nella tua ampiezza confortevole.'],['Non sollevare la schiena dallo schienale.','Evita di bloccare bruscamente i gomiti.'],'press','side',
      [seated,pose(seated,{2:[186,91],3:[231,87],4:[178,83],5:[221,80]})],['Maniglie vicine','Spinta in avanti']),
    entry('pec-fly',['Pectoral Fly','Pec Deck','Butterfly macchina'],'Macchina fly',['petto'],['spalle'],'Fly da seduto con maniglie',
      ['Regola sedile e maniglie; parti con le braccia aperte in una posizione comoda.','Avvicina le maniglie mantenendo una lieve flessione dei gomiti.','Riapri lentamente, senza forzare l’allungamento.'],['Non piegare e distendere i gomiti come in una pressa.','Evita di portare le braccia troppo indietro.'],'fly','front',
      [pose(frontSeat,{2:[119,89],3:[83,94],4:[241,89],5:[277,94]}),pose(frontSeat,{2:[145,94],3:[170,91],4:[215,94],5:[190,91]})],['Apertura controllata','Chiusura davanti al petto']),
    entry('incline-press',['Incline Press','Chest press inclinata','Incline Chest Press'],'Macchina inclinata',['petto'],['spalle','tricipiti'],'Esempio su macchina inclinata',
      ['Appoggia la schiena sullo schienale inclinato e fissa i piedi.','Spingi le maniglie lungo la traiettoria della macchina.','Rientra con controllo, senza uscire dalla posizione.'],['Non inarcare eccessivamente la schiena.','Non forzare la corsa delle spalle.'],'incline','side',
      [pose(seated,{0:[128,83],1:[150,151],2:[109,105],3:[160,94],4:[119,97],5:[154,86],6:[199,162],7:[189,214],8:[191,154],9:[180,205]}),pose(seated,{0:[128,83],1:[150,151],2:[161,57],3:[203,34],4:[151,52],5:[193,28],6:[199,162],7:[189,214],8:[191,154],9:[180,205]})],['Partenza','Spinta diagonale']),
    entry('curl-dumbbell',['Curl alternato manubri (per manubrio)','Curl manubri alternato','Curl alternato manubri'],'Manubri',['bicipiti'],['avambracci'],'Curl alternato in piedi',
      ['Stai stabile con un manubrio in ciascuna mano.','Fletti un gomito alla volta mantenendolo vicino al busto.','Abbassa il manubrio con controllo e alterna il braccio.'],['Non oscillare con il busto.','Non lanciare il peso con la spalla.'],'dumbbell','front',
      [stand,pose(stand,{2:[151,122],3:[154,82]}),stand,pose(stand,{4:[209,122],5:[206,82]})],['Braccia distese','Curl alternato']),
    entry('curl-cable',['Curl cavo basso','Curl ai cavi bassi','Curl cavi bassi'],'Cavo basso',['bicipiti'],['avambracci'],'Curl bilaterale al cavo',
      ['Fissa la carrucola in basso e afferra l’impugnatura.','Mantieni i gomiti vicino al busto e flettili senza dondolare.','Ritorna lentamente con il cavo sempre sotto controllo.'],['Evita lo slancio del busto.','Non spostare i gomiti in avanti per alzare il carico.'],'cable-low','side',
      [pose(stand,{0:[156,78],1:[156,150],2:[151,121],3:[176,158],4:[158,116],5:[183,151],6:[153,186],7:[150,222],8:[167,186],9:[171,222]}),pose(stand,{0:[156,78],1:[156,150],2:[151,121],3:[185,86],4:[158,116],5:[192,80],6:[153,186],7:[150,222],8:[167,186],9:[171,222]})],['Impugnatura bassa','Fletti i gomiti']),
    entry('lat-pulldown',['Lat pulldown','Lat machine','Lat Machine presa larga'],'Macchina pulldown',['dorso'],['bicipiti','spalle'],'Trazione verticale al petto',
      ['Siediti e regola il cuscinetto che trattiene le cosce.','Abbassa le spalle e porta la barra verso la parte alta del petto.','Lascia risalire lentamente la barra senza perdere il controllo.'],['Non tirare dietro la nuca.','Evita di oscillare all’indietro.'],'lat','front',
      [pose(frontSeat,{2:[139,44],3:[112,20],4:[221,44],5:[248,20]}),pose(frontSeat,{2:[121,108],3:[124,73],4:[239,108],5:[236,73]})],['Barra alta','Verso il petto']),
    entry('seated-row',['Seated row (low row)','Seated row','Low row','Pulley basso'],'Macchina/cavo basso',['dorso'],['bicipiti','spalle'],'Rematore da seduto',
      ['Appoggia i piedi e mantieni il busto stabile.','Porta le maniglie verso il busto guidando il gesto con i gomiti.','Allunga le braccia lentamente senza arrotondare la schiena.'],['Non tirare con uno slancio della zona lombare.','Evita di alzare le spalle.'],'low-row','side',
      [pose(seated,{0:[145,79],1:[137,151],2:[188,109],3:[231,116],4:[180,101],5:[223,108],6:[194,160],7:[226,198],8:[185,152],9:[217,189]}),pose(seated,{0:[145,79],1:[137,151],2:[119,115],3:[164,114],4:[116,106],5:[158,106],6:[194,160],7:[226,198],8:[185,152],9:[217,189]})],['Braccia avanti','Gomiti indietro']),
    entry('pushdown-v',['Push down (attacco a V)','Pushdown attacco a V','Push down attacco a V'],'Cavo alto, attacco a V',['tricipiti'],['avambracci'],'Estensione al cavo in piedi',
      ['Afferra l’attacco a V con gomiti vicino ai fianchi.','Spingi verso il basso estendendo i gomiti, busto stabile.','Ritorna lentamente finché i gomiti tornano alla posizione iniziale.'],['Non usare il peso del corpo per spingere.','Non allargare i gomiti.'],'cable-high','side',
      [pose(stand,{0:[155,78],1:[155,150],2:[153,121],3:[195,103],4:[160,115],5:[202,97],6:[151,186],7:[149,222],8:[166,186],9:[169,222]}),pose(stand,{0:[155,78],1:[155,150],2:[153,121],3:[164,162],4:[160,115],5:[171,156],6:[151,186],7:[149,222],8:[166,186],9:[169,222]})],['Gomiti flessi','Estensione verso il basso']),
    entry('high-row',['High row','High row macchina','Rematore macchina alto'],'Macchina high row',['dorso'],['bicipiti','spalle'],'Trazione diagonale (modello indicativo)',
      ['Regola sedile e appoggio del torace secondo la macchina.','Porta le maniglie in basso e indietro avvicinando i gomiti al busto.','Accompagna la risalita lungo la traiettoria guidata.'],['Non sollevare le spalle e non strappare il carico.','Mantieni il busto stabile.'],'high-row','side',
      [pose(seated,{0:[146,82],1:[137,151],2:[177,59],3:[213,34],4:[167,54],5:[203,29]}),pose(seated,{0:[146,82],1:[137,151],2:[126,112],3:[168,91],4:[119,105],5:[160,84]})],['Maniglie alte','Trazione diagonale']),
    entry('french-press',['French press (a 2 mani)','French press a 2 mani','French press manubrio a due mani'],'Un manubrio, due mani',['tricipiti'],[],'Esempio sopra la testa da seduto',
      ['Siediti stabile e sostieni il manubrio con due mani sopra la testa.','Fletti i gomiti portando il manubrio dietro la testa entro un arco comodo.','Estendi i gomiti senza compensare con la schiena.'],['Evita di allargare i gomiti o inarcare il busto.','Non forzare l’escursione della spalla.'],'french','side',
      [pose(seated,{2:[130,52],3:[112,88],4:[138,49],5:[119,83]}),pose(seated,{2:[132,53],3:[126,14],4:[140,49],5:[134,10]})],['Manubrio dietro la testa','Estendi i gomiti']),
    entry('leg-press',['Leg press','Pressa gambe','Leg press 45°'],'Pressa',['quadricipiti','glutei'],['femorali'],'Esempio su pressa inclinata',
      ['Regola schienale e fermo di sicurezza secondo la macchina; piedi stabili sulla pedana.','Spingi la pedana con controllo, ginocchia in linea con i piedi.','Rientra senza far sollevare bacino e zona lombare.'],['Non bloccare violentemente le ginocchia.','Non cercare una profondità che faccia staccare il bacino.'],'leg-press','side',
      [[ [112,112],[160,165],[127,145],[152,159],[120,138],[144,152],[210,109],[246,142],[202,102],[237,135] ],[ [112,112],[160,165],[127,145],[152,159],[120,138],[144,152],[220,142],[278,110],[212,135],[269,103] ]],['Ginocchia flesse','Spingi la pedana']),
    entry('leg-extension',['Leg extension','Leg extension macchina'],'Macchina leg extension',['quadricipiti'],[],'Estensione del ginocchio da seduto',
      ['Regola l’asse della macchina in corrispondenza del ginocchio, rullo sopra la caviglia.','Estendi le gambe mantenendo il bacino sul sedile.','Fletti di nuovo lentamente, senza far cadere il peso.'],['Non staccare il bacino.','Evita scatti e blocco brusco delle ginocchia.'],'leg-extension','side',
      [seated,pose(seated,{7:[243,163],9:[234,156]})],['Ginocchia flesse','Estensione controllata']),
    entry('leg-curl',['Leg curl','Leg curl seduto','Leg curl macchina seduta'],'Macchina leg curl',['femorali'],[],'Esempio seduto; la variante sdraiata è diversa',
      ['Se usi la macchina seduta, regola asse del ginocchio e rulli secondo le istruzioni.','Fletti le ginocchia, tenendo bacino e cosce stabili.','Torna alla posizione iniziale con controllo.'],['Non sollevare il bacino o spingere con la schiena.','Non usare questa illustrazione per una macchina sdraiata.'],'leg-curl','side',
      [pose(seated,{7:[243,163],9:[234,156]}),pose(seated,{7:[174,216],9:[165,209]})],['Gambe in avanti','Fletti le ginocchia']),
    entry('lateral-machine',['Lateral raise (macchina)','Lateral raise macchina','Alzate laterali macchina'],'Macchina alzate laterali',['spalle'],[],'Alzata laterale con appoggi',
      ['Regola il sedile per allinearti alle istruzioni della macchina.','Solleva lateralmente i bracci della macchina senza alzare le spalle.','Abbassa lentamente fino alla posizione di partenza.'],['Evita lo slancio e di sollevare le spalle verso le orecchie.','Non forzare un arco doloroso.'],'lateral','front',
      [pose(frontSeat,{2:[145,123],3:[132,151],4:[215,123],5:[228,151]}),pose(frontSeat,{2:[121,84],3:[96,105],4:[239,84],5:[264,105]})],['Braccia basse','Alzata laterale']),
    entry('shoulder-press',['Converging shoulder press','Shoulder Press (Converging)','Shoulder Press macchina'],'Macchina convergente',['spalle'],['tricipiti'],'Pressa per spalle da seduto',
      ['Regola il sedile in modo che le impugnature partano vicino alle spalle.','Spingi verso l’alto mantenendo schiena appoggiata e controllo.','Riporta lentamente le impugnature alla posizione iniziale.'],['Non iperestendere la schiena.','Non bloccare bruscamente i gomiti.'],'shoulder','front',
      [pose(frontSeat,{2:[129,114],3:[133,72],4:[231,114],5:[227,72]}),pose(frontSeat,{2:[144,53],3:[151,20],4:[216,53],5:[209,20]})],['Maniglie alle spalle','Spinta verso l’alto']),
    entry('decline-crunch',['Crunches su panca declinata','Crunch su panca declinata'],'Panca declinata',['addome'],[],'Crunch breve con piedi fissati',
      ['Regola la panca e fissa i piedi agli appoggi.','Avvicina delicatamente le costole al bacino sollevando le spalle.','Ritorna lentamente mantenendo il controllo del busto.'],['Non tirare la testa con le mani.','Evita di trasformare il crunch in uno slancio completo del busto.'],'decline','side',
      [[ [126,169],[187,140],[138,155],[119,147],[130,151],[113,141],[215,104],[252,118],[208,97],[244,111] ],[ [141,135],[187,140],[150,119],[126,119],[143,114],[121,113],[215,104],[252,118],[208,97],[244,111] ]],['Spalle appoggiate','Solleva le spalle'])
  ];
  var names=Object.create(null), byId=Object.create(null);
  guides.forEach(function(g){byId[g.id]=g;g.aliases.forEach(function(a){names[norm(a)]=g;});});
  function findGuide(name){return names[norm(name)]||null;}
  function progressOf(value){value=Number(value);return Number.isFinite(value)?Math.max(0,Math.min(1,value)):0;}
  function anchors(g,frame){
    var s=frame[0],h=frame[1],dx=h[0]-s[0],dy=h[1]-s[1],l=Math.sqrt(dx*dx+dy*dy)||1,nx=dy/l,ny=-dx/l;
    var sw=g.orientation==='front'?24:12,hw=g.orientation==='front'?11:7;
    return [[s[0]-nx*sw,s[1]-ny*sw],[s[0]+nx*sw,s[1]+ny*sw],[h[0]-nx*hw,h[1]-ny*hw],[h[0]+nx*hw,h[1]+ny*hw]];
  }
  function vecLen(a,b){return Math.hypot(b[0]-a[0],b[1]-a[1]);}
  function vecAngle(a,b){return Math.atan2(b[1]-a[1],b[0]-a[0]);}
  function angularLerp(a,b,t){var d=b-a;while(d>Math.PI)d-=2*Math.PI;while(d<-Math.PI)d+=2*Math.PI;return a+d*t;}
  function advance(p,angle,len){return [p[0]+Math.cos(angle)*len,p[1]+Math.sin(angle)*len];}
  // Interpolate rigid joint angles rather than shrinking the forearm between
  // endpoints. Projected segment lengths are fixed across a motion cycle.
  function interpolate(g,progress){
    var f=g.frames, pos=progressOf(progress)*f.length, i=Math.floor(pos)%f.length, j=(i+1)%f.length,t=pos-Math.floor(pos);
    t=t*t*(3-2*t);
    var result=f[i].map(function(a,k){return [a[0]+(f[j][k][0]-a[0])*t,a[1]+(f[j][k][1]-a[1])*t];});
    var current=anchors(g,result), from=anchors(g,f[i]), to=anchors(g,f[j]);
    [[2,3,37,35],[4,5,37,35],[6,7,48,46],[8,9,48,46]].forEach(function(chain,n){
      var e=chain[0],hand=chain[1],upper=0,lower=0;
      // The forward fly is foreshortened towards the viewer; use its projected
      // endpoints directly rather than forcing the front projection to full length.
      if(g.machine==='fly'&&n<2)return;
      // Fixed limbs keep their original support point (feet/seat) exactly.
      if(f.every(function(frame){return [e,hand].every(function(k){return frame[k][0]===f[0][k][0]&&frame[k][1]===f[0][k][1];});}))return;
      f.forEach(function(frame){var a=anchors(g,frame)[n];upper+=vecLen(a,frame[e]);lower+=vecLen(frame[e],frame[hand]);});
      upper=Math.min(chain[2]+4,Math.max(chain[2]-14,upper/f.length));lower=Math.min(chain[3]+5,Math.max(chain[3]-14,lower/f.length));
      var firstAngle=angularLerp(vecAngle(from[n],f[i][e]),vecAngle(to[n],f[j][e]),t);
      var secondAngle=angularLerp(vecAngle(f[i][e],f[i][hand]),vecAngle(f[j][e],f[j][hand]),t);
      result[e]=advance(current[n],firstAngle,upper);result[hand]=advance(result[e],secondAngle,lower);
    });
    return result;
  }
  function fmt(n){return Number(n.toFixed(2));}
  function pstr(p){return fmt(p[0])+','+fmt(p[1]);}
  function line(a,b,stroke,w){return '<path d="M'+pstr(a)+' L'+pstr(b)+'" fill="none" stroke="'+stroke+'" stroke-width="'+w+'" stroke-linecap="round"/>';}
  function poly(points,stroke,w){return '<path d="M'+points.map(pstr).join(' L')+'" fill="none" stroke="'+stroke+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round"/>';}
  function rect(x,y,w,h,fill,rx){return '<rect x="'+fmt(x)+'" y="'+fmt(y)+'" width="'+fmt(w)+'" height="'+fmt(h)+'" rx="'+(rx||3)+'" fill="'+fill+'"/>';}
  function circle(p,r,fill){return '<circle cx="'+fmt(p[0])+'" cy="'+fmt(p[1])+'" r="'+r+'" fill="'+fill+'"/>';}
  function ellipse(p,rx,ry,fill,angle){return '<ellipse cx="'+fmt(p[0])+'" cy="'+fmt(p[1])+'" rx="'+rx+'" ry="'+ry+'" fill="'+fill+'"'+(angle?' transform="rotate('+angle+' '+fmt(p[0])+' '+fmt(p[1])+')"':'')+'/>';}
  function machineBack(g,id,P){
    var metal='url(#'+id+'-metal)', pad='url(#'+id+'-pad)', base='#5a625d', accent='#9dbd38';
    var x=g.orientation==='front'?180:138;
    var out=ellipse([180,224],145,8,'#0a0d0a');
    function rail(points){return poly(points,'#303a34',12)+poly(points,metal,8);}
    function tower(x,y,h){return rect(x,y,34,h,metal,6)+rect(x+5,y+10,24,h-20,'#141b17',4)+Array.from({length:8},function(_,i){return rect(x+8,y+18+i*(h-33)/8,18,4,'#444a46',1);}).join('')+line([x+17,y+10],[x+17,y+h-10],accent,1.4);}
    function seat(x,y,w){return rect(x-w/2,y,w,10,pad,5)+rail([[x,y+8],[x,y+57]])+rail([[x-36,y+58],[x+38,y+58]]);}
    switch(g.machine){
      case 'press':case 'incline':case 'high-row':
        out+=tower(42,36,163)+rail([[55,220],[55,38],[258,38],[258,220],[75,220]])+seat(x,153,49);
        if(g.machine==='incline')out+=rail([[105,65],[145,148]])+poly([[107,69],[141,139]],pad,17);
        else if(g.machine==='high-row')out+=poly([[162,94],[172,144]],pad,17)+rail([[174,145],[177,213]]);
        else out+=rail([[115,72],[115,153]])+poly([[120,76],[120,149]],pad,18);
        break;
      case 'fly':case 'shoulder':case 'lateral':case 'lat':
        out+=tower(37,34,168)+rail([[53,220],[53,25],[307,25],[307,220]])+seat(180,153,62)+poly([[180,66],[180,149]],pad,36);
        if(g.machine==='lat')out+=rect(130,159,100,10,pad,5)+rail([[133,160],[133,211]]);
        break;
      case 'low-row':
        out+=tower(263,35,162)+rail([[279,218],[105,218],[105,156]])+seat(138,153,53)+poly([[221,190],[245,216]],pad,15)+rail([[278,76],[278,151]]);break;
      case 'cable-low':case 'cable-high':
        out+=tower(255,32,175)+rail([[270,220],[270,18],[226,18]])+rail([[236,219],[302,219]]);break;
      case 'french':out+=seat(137,153,48)+poly([[120,84],[120,149]],pad,18);break;
      case 'dumbbell':out+=rail([[91,222],[269,222]]);break;
      case 'leg-press':
        out+=rail([[78,219],[102,103],[165,172],[305,63],[327,219],[83,219]])+rail([[179,198],[308,90]])+poly([[91,99],[161,168]],pad,19)+poly([[153,171],[185,165]],pad,15);break;
      case 'leg-extension':case 'leg-curl':
        out+=tower(48,44,154)+rail([[65,220],[65,153],[201,153],[201,218]])+seat(140,153,91)+poly([[120,78],[120,149]],pad,18);if(g.machine==='leg-curl')out+=rect(150,145,60,11,pad,5);break;
      case 'decline':out+=rail([[91,221],[112,191],[226,121],[249,112],[255,219]])+poly([[110,191],[220,125]],pad,20)+poly([[247,111],[258,123]],pad,14);break;
    }
    return out;
  }
  // Tapered, shaded limb segments. No straight-line stick figure; all joints move
  // together in the rig and the grips/runners follow the animated extremities.
  function limb(a,b,r1,r2,id,fill){
    var dx=b[0]-a[0],dy=b[1]-a[1],l=Math.sqrt(dx*dx+dy*dy)||1,nx=-dy/l,ny=dx/l;
    var q1=[a[0]+nx*r1,a[1]+ny*r1],q2=[b[0]+nx*r2,b[1]+ny*r2],q3=[b[0]-nx*r2,b[1]-ny*r2],q4=[a[0]-nx*r1,a[1]-ny*r1];
    var d='M'+pstr(q1)+' Q'+pstr([a[0]+dx*.55+nx*r1,a[1]+dy*.55+ny*r1])+' '+pstr(q2)+' Q'+pstr([b[0]+dx/l*r2,b[1]+dy/l*r2])+' '+pstr(q3)+' Q'+pstr([a[0]+dx*.55-nx*r1,a[1]+dy*.55-ny*r1])+' '+pstr(q4)+' Q'+pstr([a[0]-dx/l*r1,a[1]-dy/l*r1])+' '+pstr(q1)+'Z';
    return '<path d="'+d+'" fill="'+(fill||'url(#'+id+'-skin)')+'" stroke="#343d3a" stroke-width=".7"/>';
  }
  function avatar(g,id,P){
    var s=P[0],h=P[1],dx=h[0]-s[0],dy=h[1]-s[1],l=Math.sqrt(dx*dx+dy*dy)||1,nx=dy/l,ny=-dx/l;
    var front=g.orientation==='front', sw=front?24:12, hw=front?11:7;
    var leftS=[s[0]-nx*sw,s[1]-ny*sw],rightS=[s[0]+nx*sw,s[1]+ny*sw];
    var leftH=[h[0]-nx*hw,h[1]-ny*hw],rightH=[h[0]+nx*hw,h[1]+ny*hw];
    var skin='url(#'+id+'-skin)', dark='url(#'+id+'-shorts)', bright='url(#'+id+'-skin-light)';
    function muscle(m){return g.primary.indexOf(m)>=0?'#c9ee38':g.secondary.indexOf(m)>=0?'#8aa64d':'';}
    function shine(a,b,region,width){var fill=muscle(region);return fill?limb([a[0]+(b[0]-a[0])*.13,a[1]+(b[1]-a[1])*.13],[a[0]+(b[0]-a[0])*.8,a[1]+(b[1]-a[1])*.8],width,width*.52,id,fill):'';}
    function leg(hip,knee,ankle,far){return limb(hip,knee,12,8,id,dark)+shine(hip,knee,muscle('quadricipiti')?'quadricipiti':muscle('femorali')?'femorali':'glutei',5)+limb(knee,ankle,7.8,4.7,id,far?skin:bright)+ellipse([ankle[0]+(front?0:8),ankle[1]+3],front?7:13,4.5,'#474e4c',front?0:-7)+line([ankle[0]-(front?5:3),ankle[1]+6],[ankle[0]+(front?5:17),ankle[1]+6],'#a2aba5',1.8);}
    function arm(origin,elbow,hand,far){return limb(origin,elbow,7.8,5.3,id,far?skin:bright)+shine(origin,elbow,muscle('bicipiti')?'bicipiti':'tricipiti',3.6)+ (muscle('spalle')?ellipse(origin,6,6,muscle('spalle')):'')+limb(elbow,hand,5.6,3.8,id,skin)+shine(elbow,hand,'avambracci',2.4)+circle(hand,4.7,bright);}
    var out=leg(rightH,P[8],P[9],true)+arm(rightS,P[4],P[5],true)+leg(leftH,P[6],P[7],false);
    var ang=Math.atan2(dy,dx)*180/Math.PI-90, sx=front?1:.8, sy=l/70;
    out+='<g transform="translate('+pstr(s)+') rotate('+fmt(ang)+') scale('+sx+' '+fmt(sy)+')">'+
      '<path d="M-25 -5 Q-17 -11 -9 -7 L-6 -19 L6 -19 L9 -7 Q17 -11 25 -5 Q28 9 20 24 L16 46 Q19 57 17 70 Q0 81 -17 70 Q-19 57 -16 46 L-20 24 Q-28 9 -25 -5Z" fill="'+skin+'" stroke="#38413d" stroke-width=".9"/>'+
      '<path d="M-22 4 Q-10 -2 -1 4 L-1 22 Q-13 22 -21 16Z M22 4 Q10 -2 1 4 L1 22 Q13 22 21 16Z" fill="'+(muscle('petto')||bright)+'" stroke="#6e7774" stroke-width=".55"/>'+
      (muscle('addome')?'<path d="M-13 25 L13 25 L10 48 Q0 54 -10 48Z" fill="'+muscle('addome')+'" opacity=".85"/>':'')+
      '<path d="M0 24 L0 50 M-8 29 L-2 29 M2 29 L8 29 M-8 37 L-2 37 M2 37 L8 37 M-7 45 L-2 45 M2 45 L7 45" stroke="#798480" stroke-width="1" opacity=".55" fill="none"/>'+
      '<path d="M-17 53 Q0 59 17 53 L19 68 Q12 76 0 74 Q-12 76 -19 68Z" fill="'+dark+'" stroke="#444b49" stroke-width="1"/>'+
      '<ellipse cx="0" cy="-31" rx="12" ry="15" fill="'+bright+'" stroke="#626b67" stroke-width=".6"/>'+
      (front?'<path d="M-5 -32 L-2 -32 M2 -32 L5 -32 M0 -32 L-1 -27 M-3 -23 Q0 -22 3 -23" stroke="#65706a" stroke-width=".8" fill="none"/>':'<path d="M5 -34 L11 -30 L12 -27 L8 -26 M4 -23 L9 -23" stroke="#65706a" stroke-width=".9" fill="none"/>')+'</g>';
    return out+arm(leftS,P[2],P[3],false);
  }
  function equipment(g,id,P){
    var metal='url(#'+id+'-metal)', pad='url(#'+id+'-pad)', a=P[3],b=P[5],c=P[7],d=P[9],out='';
    function grip(q){return line([q[0]-6,q[1]+1],[q[0]+6,q[1]-1],'#171e1a',5)+line([q[0]-5,q[1]],[q[0]+5,q[1]-2],'#aeb9af',1.4);}
    function bar(q,z){return line(q,z,'#232a26',6)+line(q,z,metal,3);}
    function dumb(q){return line([q[0]-11,q[1]],[q[0]+11,q[1]],metal,3)+rect(q[0]-13,q[1]-6,5,12,'#515b54',2)+rect(q[0]+8,q[1]-6,5,12,'#515b54',2);}
    switch(g.machine){
      case 'press': case 'incline': case 'high-row':
        out+=poly([[258,40],[250,a[1]-20],a],metal,7)+poly([[246,39],[240,b[1]-20],b],'#58625c',5)+grip(a)+grip(b);break;
      case 'fly':out+=poly([[65,55],[a[0],a[1]-20],a],metal,8)+poly([[295,55],[b[0],b[1]-20],b],metal,8)+grip(a)+grip(b);break;
      case 'lat':out+=line([180,25],[(a[0]+b[0])/2,(a[1]+b[1])/2],'#9fb643',1.6)+bar(a,b)+grip(a)+grip(b);break;
      case 'shoulder':out+=poly([[70,142],[a[0]-15,a[1]+10],a],metal,7)+poly([[290,142],[b[0]+15,b[1]+10],b],metal,7)+grip(a)+grip(b);break;
      case 'lateral':out+=poly([[70,157],[P[2][0]-15,P[2][1]+10],P[2]],metal,7)+poly([[290,157],[P[4][0]+15,P[4][1]+10],P[4]],metal,7)+ellipse(P[2],10,5,pad)+ellipse(P[4],10,5,pad);break;
      case 'dumbbell':out+=dumb(a)+dumb(b);break;
      case 'french':out+=dumb([(a[0]+b[0])/2,(a[1]+b[1])/2]);break;
      case 'cable-low':case 'cable-high':case 'low-row':
        var center=[(a[0]+b[0])/2,(a[1]+b[1])/2], anchor=g.machine==='cable-high'?[270,25]:[270,g.machine==='low-row'?146:204];
        out+=line(anchor,center,'#a7c452',1.8)+bar(a,b)+grip(a)+grip(b);break;
      case 'leg-extension':case 'leg-curl':out+=poly([[201,153],c],metal,6)+ellipse([c[0]+3,c[1]-7],9,6,pad)+ellipse([d[0]+3,d[1]-7],7,5,pad);break;
      case 'leg-press':var mid=[(c[0]+d[0])/2+7,(c[1]+d[1])/2];out+=line([mid[0]-17,mid[1]-24],[mid[0]+17,mid[1]+24],metal,12)+line([mid[0]-17,mid[1]-24],[mid[0]+17,mid[1]+24],'#9ba79c',4);break;
    }
    return out;
  }
  function renderScene(id,progress,suffix){
    var g=byId[id];if(!g)return '';
    var k='eg-'+g.id+(suffix==='preview'?'-preview':'-scene'),P=interpolate(g,progress);
    var defs='<defs><linearGradient id="'+k+'-metal" x1="0" y1="0" x2="1" y2=".5"><stop stop-color="#414b45"/><stop offset=".48" stop-color="#9ba49e"/><stop offset="1" stop-color="#505b55"/></linearGradient><linearGradient id="'+k+'-skin" x1="0" y1="0" x2="1" y2=".3"><stop stop-color="#c6cdc8"/><stop offset=".48" stop-color="#929d97"/><stop offset="1" stop-color="#58665e"/></linearGradient><linearGradient id="'+k+'-skin-light" x1="0" y1="0" x2="1" y2=".3"><stop stop-color="#edf0e9"/><stop offset=".6" stop-color="#b0bcb2"/><stop offset="1" stop-color="#77837c"/></linearGradient><linearGradient id="'+k+'-pad" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#424b44"/><stop offset="1" stop-color="#19231c"/></linearGradient><linearGradient id="'+k+'-shorts" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#535c58"/><stop offset="1" stop-color="#212b24"/></linearGradient></defs>';
    return '<svg class="eg-scene" viewBox="0 0 360 236" aria-hidden="true" focusable="false">'+defs+machineBack(g,k,P)+avatar(g,k,P)+equipment(g,k,P)+'</svg>';
  }
  var outline='M45 6 C36 6 33 12 34 19 L38 26 L38 31 Q18 34 14 48 L9 78 L4 91 Q6 97 12 94 L21 69 L24 54 L25 82 L23 103 L25 132 L23 160 Q25 165 32 162 L36 144 L40 119 L45 104 L50 119 L54 144 L58 162 Q65 165 67 160 L65 132 L67 103 L65 82 L66 54 L69 69 L78 94 Q84 97 86 91 L81 78 L76 48 Q72 34 52 31 L52 26 L56 19 C57 12 54 6 45 6Z';
  var regions={front:[['petto','M26 38Q35 33 44 38 L44 52 Q31 55 25 47Z M64 38Q55 33 46 38 L46 52 Q59 55 65 47Z'],['spalle','M24 37Q14 39 15 50 Q21 54 25 47Z M66 37Q76 39 75 50 Q69 54 65 47Z'],['bicipiti','M15 54L11 70Q17 73 21 57Z M75 54L79 70Q73 73 69 57Z'],['avambracci','M11 73L6 89 L14 85 L18 73Z M79 73L84 89 L76 85 L72 73Z'],['addome','M31 55Q45 57 59 55L56 81Q45 86 34 81Z'],['quadricipiti','M27 89 Q36 85 43 91 L37 125 Q27 138 26 119Z M63 89Q54 85 47 91L53 125Q63 138 64 119Z']],back:[['dorso','M27 38 L44 35 L45 52 L46 35 L63 38 L58 72 L45 80 L32 72Z'],['spalle','M24 37Q14 39 15 50 Q21 54 25 47Z M66 37Q76 39 75 50 Q69 54 65 47Z'],['tricipiti','M15 53L11 69Q18 73 21 56Z M75 53L79 69Q72 73 69 56Z'],['avambracci','M11 73L6 89 L14 85 L18 73Z M79 73L84 89 L76 85 L72 73Z'],['glutei','M26 82 Q36 77 44 85 L44 101 Q30 104 25 95Z M64 82Q54 77 46 85L46 101 Q60 104 65 95Z'],['femorali','M27 104 Q35 103 41 106 L36 131 L28 133Z M63 104Q55 103 49 106 L54 131 L62 133Z']]};
  var labels={petto:'petto',spalle:'spalle',tricipiti:'tricipiti',bicipiti:'bicipiti',avambracci:'avambracci',dorso:'dorso',addome:'addome',quadricipiti:'quadricipiti',glutei:'glutei',femorali:'femorali'};
  function anatomy(g,side){var paths=regions[side].map(function(group){var c=g.primary.indexOf(group[0])>=0?'eg-muscle-primary':g.secondary.indexOf(group[0])>=0?'eg-muscle-secondary':'eg-muscle-base';return '<path class="'+c+'" d="'+group[1]+'"/>';}).join('');return '<svg viewBox="0 0 90 170" aria-hidden="true" focusable="false"><path class="eg-body" d="'+outline+'"/>'+paths+'</svg>';}
  function renderGuideHtml(name){
    var g=findGuide(name);if(!g)return '';
    var p=g.primary.map(function(x){return labels[x];}).join(', '),s=g.secondary.map(function(x){return labels[x];}).join(', ');
    return '<article class="card eg-guide" data-exercise-guide="'+g.id+'"><p class="eg-kicker">GUIDA AL MOVIMENTO</p><p class="muted eg-variant">'+esc(g.variant)+' · '+esc(g.equipment)+'</p><div class="eg-stage" data-guide-stage>'+renderScene(g.id,0)+'</div><div class="eg-play-row"><button type="button" class="primary eg-play" data-guide-action="play" aria-pressed="false" aria-label="Riproduci dimostrazione">Riproduci</button><label class="eg-range"><span class="sr-only">Fase del movimento</span><input type="range" min="0" max="100" value="0" step="1" data-guide-scrub aria-label="Fase del movimento"></label></div><div class="eg-poses"><button type="button" class="ghost" data-guide-action="start">Partenza</button><span data-guide-phase aria-live="off">'+esc(g.phaseLabels[0])+'</span><button type="button" class="ghost" data-guide-action="end">Arrivo</button></div><p class="muted eg-note">Illustrazione schematica. Il ritmo è indicativo; adatta il gesto alla tua macchina e all’ampiezza confortevole.</p><div class="eg-muscles"><div class="eg-map">'+anatomy(g,'front')+anatomy(g,'back')+'</div><div class="eg-legend"><p><i class="eg-dot eg-primary"></i><b>Principali</b><br>'+esc(p)+'</p><p><i class="eg-dot eg-secondary"></i><b>Secondari</b><br>'+esc(s||'—')+'</p></div></div><section class="eg-technique"><h3>Tecnica</h3><ol>'+g.steps.map(function(t){return '<li>'+esc(t)+'</li>';}).join('')+'</ol><h3>Da evitare</h3><ul>'+g.avoid.map(function(t){return '<li>'+esc(t)+'</li>';}).join('')+'</ul></section><p class="muted eg-note">Se avverti dolore o non riconosci l’attrezzo, fermati e chiedi indicazioni a un istruttore qualificato.</p></article>';
  }
  function renderPreviewHtml(name){var g=findGuide(name);if(!g)return '';return '<button type="button" class="eg-preview" data-action="howto" data-name="'+esc(name)+'" aria-label="Guida esercizio: '+esc(name)+'"><span class="eg-thumb">'+renderScene(g.id,0,'preview')+'</span><span class="eg-preview-copy"><b>Guarda il movimento</b><small>Guida · muscoli · tecnica</small></span><span aria-hidden="true">›</span></button>';}
  var active=null;
  function stop(){if(!active)return;var a=active;if(a.raf)cancelAnimationFrame(a.raf);a.raf=0;a.playing=false;if(a.play){a.play.setAttribute('aria-pressed','false');a.play.textContent='Riproduci';a.play.setAttribute('aria-label','Riproduci dimostrazione');}}
  function unmount(){if(!active)return;stop();var a=active;a.el.removeEventListener('click',a.click);a.el.removeEventListener('input',a.input);if(a.mq){if(a.mq.removeEventListener)a.mq.removeEventListener('change',a.motion);else if(a.mq.removeListener)a.mq.removeListener(a.motion);}active=null;}
  function mount(el){
    if(active&&active.el===el)return;
    unmount();if(!el)return;
    var stage=el.querySelector('[data-guide-stage]'),range=el.querySelector('[data-guide-scrub]'),play=el.querySelector('[data-guide-action="play"]'),phase=el.querySelector('[data-guide-phase]'),id=el.getAttribute('data-exercise-guide'),g=byId[id];
    if(!stage||!range||!play||!phase||!g)return;
    var mq=typeof matchMedia==='function'?matchMedia('(prefers-reduced-motion: reduce)'):null;
    var a={el:el,play:play,range:range,stage:stage,phase:phase,mq:mq,position:0,raf:0,playing:false};active=a;
    function update(pos){a.position=progressOf(pos);a.stage.innerHTML=renderScene(id,a.position);a.range.value=String(Math.round(a.position*100));var activePhase=g.frames.length===4?Math.abs(Math.sin(a.position*Math.PI*2))>.35:Math.sin(a.position*Math.PI)>.45;a.phase.textContent=g.phaseLabels[activePhase?1:0];}
    function motion(){if(mq&&mq.matches){stop();play.disabled=true;play.textContent='Movimento ridotto';play.setAttribute('aria-label','Animazione disattivata: movimento ridotto');}else{play.disabled=false;play.textContent='Riproduci';play.setAttribute('aria-label','Riproduci dimostrazione');}}
    a.motion=motion;if(mq){if(mq.addEventListener)mq.addEventListener('change',motion);else if(mq.addListener)mq.addListener(motion);}motion();
    function start(){if(mq&&mq.matches||document.hidden)return;a.playing=true;play.setAttribute('aria-pressed','true');play.textContent='Pausa';play.setAttribute('aria-label','Metti in pausa la dimostrazione');var started=null,initial=a.position,last=0,duration=g.frames.length===4?8000:4000;
      function tick(ts){if(active!==a||!a.playing||document.hidden||!a.el.isConnected||a.el.closest('[hidden]')){stop();return;}if(started===null)started=ts;if(ts-last>=40){update((initial+(ts-started)/duration)%1);last=ts;}a.raf=requestAnimationFrame(tick);}a.raf=requestAnimationFrame(tick);}
    a.click=function(event){var b=event.target.closest('[data-guide-action]');if(!b||!el.contains(b))return;var action=b.getAttribute('data-guide-action');if(action==='play'){if(a.playing)stop();else start();}else if(action==='start'||action==='end'){stop();update(action==='start'?0:g.frames.length===4?.25:.5);}};
    a.input=function(event){if(event.target!==range)return;stop();update(Number(range.value)/100);};
    el.addEventListener('click',a.click);el.addEventListener('input',a.input);
  }
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',function(){if(document.hidden)stop();});
  return {findGuide:findGuide,renderScene:renderScene,renderGuideHtml:renderGuideHtml,renderPreviewHtml:renderPreviewHtml,mount:mount,unmount:unmount};
});
