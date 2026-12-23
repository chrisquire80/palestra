/* Optional device-local preferences. No account, telemetry or workout mutations. */
(function(root,factory){
  if(typeof module==="object"&&module.exports)module.exports=factory();
  else root.PalestraTrainingProfile=factory();
}(typeof self!=="undefined"?self:this,function(){
  "use strict";
  var KEY="palestra-training-profile-v1";
  var GOALS={strength:"Forza",muscle:"Massa muscolare",fitness:"Forma fisica",consistency:"Costanza"};
  var LEVELS={beginner:"Principiante",intermediate:"Intermedio",advanced:"Avanzato"};
  var EQUIPMENT=["Manubri","Bilanciere","Cavi","Macchina","Corpo libero"];
  function own(o,k){return typeof k==="string"&&Object.prototype.hasOwnProperty.call(o,k);}
  function normalize(p){
    p=p&&typeof p==="object"&&!Array.isArray(p)?p:{};
    return {goal:own(GOALS,p.goal)?p.goal:"",experience:own(LEVELS,p.experience)?p.experience:"",
      days:Number.isInteger(p.days)&&p.days>=1&&p.days<=7?p.days:0,
      equipment:EQUIPMENT.filter(function(k){return Array.isArray(p.equipment)&&p.equipment.indexOf(k)>=0;})};
  }
  function hasProfile(p){p=normalize(p);return !!(p.goal||p.experience||p.days||p.equipment.length);}
  function load(storage){try{return normalize(JSON.parse(storage.getItem(KEY)||"null"));}catch(e){return normalize(null);}}
  function save(storage,p){
    p=normalize(p);
    try{
      if(hasProfile(p))storage.setItem(KEY,JSON.stringify(p));else storage.removeItem(KEY);
      return JSON.stringify(load(storage))===JSON.stringify(p)&&(!hasProfile(p)?storage.getItem(KEY)===null:true);
    }catch(e){return false;}
  }
  function compatible(name,p,lookup){
    p=normalize(p);var e=lookup(name)||{};
    return !!e.equipment&&p.equipment.indexOf(e.equipment)>=0;
  }
  function orderAlternatives(list,p,lookup){
    return list.map(function(name,index){return {name:name,index:index,known:compatible(name,p,lookup)};})
      .sort(function(a,b){return Number(b.known)-Number(a.known)||a.index-b.index;})
      .map(function(x){return x.name;});
  }
  function coachSummary(p,model){
    p=normalize(p);if(!hasProfile(p))return null;model=model||{};
    var goals={strength:"Confronta carichi e ripetizioni equivalenti nello storico; valuta ogni proposta prima di applicarla.",
      muscle:"Osserva le serie registrate per gruppo muscolare e i confronti di volume, senza aumenti automatici.",
      fitness:"Confronta la regolarità delle sessioni e i dati disponibili, senza trasformarli in un punteggio di forma.",
      consistency:"Dai priorità alle sessioni previste dalla tua scheda e al diario, senza recuperare automaticamente giorni mancanti."};
    var levels={beginner:"Prima di aumentare i carichi, controlla tecnica e sensazioni.",intermediate:"Confronta soltanto sessioni comparabili.",advanced:"Valuta tendenze e sforzo registrato nelle singole serie."};
    var n=model.activeDays;
    var frequency=p.days?(Number.isInteger(n)&&n>=0&&n<=7?n+" di "+p.days+" giorni registrati negli ultimi 7 · storico disponibile, non misura tutti gli allenamenti.":"Storico non disponibile per il confronto con l’obiettivo."):"Frequenza non impostata.";
    var fresh=model.recovery&&model.recovery.fresh;
    var recovery=fresh===3?"Dati di recupero odierni disponibili: consultali, senza giudizio automatico.":fresh>0?"Dati di recupero parziali: non stimiamo la prontezza.":"Dati di recupero odierni non disponibili.";
    return {goal:goals[p.goal]||"",experience:levels[p.experience]||"",frequency:frequency,recovery:recovery};
  }
  // Read-only context for all profile-linked views. Days are calendar days,
  // not individual records or sets; partial/queued sessions are not counted.
  function validDay(d){
    return typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+"T12:00:00Z"))&&new Date(d+"T12:00:00Z").toISOString().slice(0,10)===d;
  }
  function shiftDay(d,n){var t=new Date(d+"T12:00:00Z");t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);}
  function weekday(d){return new Date(d+"T12:00:00Z").getUTCDay()||7;}
  function positive(v){if(v==null||String(v).trim()==="")return null;var n=Number(String(v).replace(",","."));return Number.isFinite(n)&&n>0?n:null;}
  function weeklyContext(profile,input){
    var p=normalize(profile),o=input||{},today=o.today;
    if(!hasProfile(p)||!validDay(today))return null;
    var start=shiftDay(today,1-weekday(today)),rolling=shiftDay(today,-6),priorStart=shiftDay(today,-13);
    var historyKnown=Array.isArray(o.recent),dates=Object.create(null);
    (historyKnown?o.recent:[]).forEach(function(s){
      if(!s||!validDay(s.date)||s.date>today||s.date<priorStart||s.partial||s.complete===false||s.queued||s.skipped||!positive(s.sets))return;
      dates[s.date]=true;
    });
    var all=Object.keys(dates).sort(),registered=all.filter(function(d){return d>=rolling;}),current=all.filter(function(d){return d>=start;}),prior=all.filter(function(d){return d<rolling;});
    var days=Array.from(new Set((Array.isArray(o.trainingDays)?o.trainingDays:[]).filter(function(n){return Number.isInteger(n)&&n>=1&&n<=7;}))).sort(function(a,b){return a-b;});
    var next=[];
    for(var i=1;i<=7;i++){var date=shiftDay(today,i);if(days.indexOf(weekday(date))>=0)next.push(date);}
    var groups=(Array.isArray(o.groups)?o.groups:[]).filter(function(g){
      return g&&typeof g.key==="string"&&g.key!=="Non classificato"&&positive(g.sets)!=null&&Number.isInteger(g.daysSince)&&g.daysSince>=0&&g.daysSince<7;
    }).map(function(g){return {key:g.key,sets:g.sets,daysSince:g.daysSince};}).sort(function(a,b){return a.daysSince-b.daysSince||a.key.localeCompare(b.key);});
    var weights=Object.create(null),ambiguous=false;
    (Array.isArray(o.weights)?o.weights:[]).forEach(function(w){
      if(!w||!validDay(w.date)||w.date>today||w.date<shiftDay(today,-27))return;
      var kg=positive(w.kg);if(kg===null)return;
      if(weights[w.date]!=null&&weights[w.date]!==kg)ambiguous=true;
      weights[w.date]=kg;
    });
    var wd=Object.keys(weights).sort(),weight=null;
    if(!ambiguous&&wd.length>=2){var f=wd[0],l=wd[wd.length-1];weight={first:{date:f,kg:weights[f]},latest:{date:l,kg:weights[l]},delta:Math.round((weights[l]-weights[f])*100)/100};}
    var matched=days.length&&historyKnown?current.filter(function(d){return days.indexOf(weekday(d))>=0;}).length:null;
    return {goal:p.goal,goalMetric:p.goal==="strength"?"carichi":p.goal==="muscle"?"serie":"giorni",
      target:p.days,registeredDays:historyKnown?registered.length:null,previousDays:historyKnown?prior.length:null,weekDays:historyKnown?current.length:null,
      weekStart:start,plannedDays:days.length,matchedDays:matched,offPlanDays:matched==null?null:current.length-matched,
      mismatch:!!(p.days&&days.length&&p.days!==days.length),nextDates:next,
      comparableCount:(Array.isArray(o.charts)?o.charts:[]).filter(function(c){return c&&Array.isArray(c.points)&&c.points.length>=2;}).length,
      recentGroups:groups,weight:weight};
  }
  return {KEY:KEY,GOALS:GOALS,LEVELS:LEVELS,EQUIPMENT:EQUIPMENT,normalize:normalize,hasProfile:hasProfile,load:load,save:save,compatible:compatible,orderAlternatives:orderAlternatives,coachSummary:coachSummary,weeklyContext:weeklyContext};
}));
