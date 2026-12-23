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
  return {KEY:KEY,GOALS:GOALS,LEVELS:LEVELS,EQUIPMENT:EQUIPMENT,normalize:normalize,hasProfile:hasProfile,load:load,save:save,compatible:compatible,orderAlternatives:orderAlternatives,coachSummary:coachSummary};
}));
