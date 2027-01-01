// Death Note: lectura de DOTA, alertas y compromisos compartidos.
function dnDotaIndex_() {
  const sh=dnSpreadsheet_().getSheetByName(DN_DOTA_SHEET);
  if (!sh) throw new Error("No existe DOTACION en GESTIÓN BACK OFFICE - PREVENTIVA.");
  const values=sh.getDataRange().getDisplayValues(), h=(values[0]||[]).map(dnNormalize_);
  const col=(names)=>{ for (const n of names) { const i=h.indexOf(dnNormalize_(n)); if(i>=0)return i; } return -1; };
  const c={dni:col(["N. Doc","N Doc","Documento"]),user:col(["USUARIO","Usuario"]),name:col(["Apellidos y Nombres","Nombre"]),status:col(["Estado"]),supervisor:col(["Supervisor"]),base:col(["Nueva Base","Base"])};
  if (Object.values(c).some(i=>i<0)) throw new Error("DOTACION debe incluir N. Doc, USUARIO, Apellidos y Nombres, Estado, Supervisor y Nueva Base.");
  const byDni=new Map(), byUser=new Map();
  values.slice(1).forEach(r=>{
    const dni=dnDigits_(r[c.dni]), user=dnClean_(r[c.user],120), name=dnClean_(r[c.name],180);
    if(!dni||!user||!name)return;
    const a={id:user,dni,usuario:user,nombre:name,estado:dnClean_(r[c.status],60),supervisorRaw:dnClean_(r[c.supervisor],160),supervisor:dnCanonicalSupervisor_(r[c.supervisor]),base:dnClean_(r[c.base],120)};
    const old=byDni.get(dni), active=["activo","ojt"].includes(dnNormalize_(a.estado)), oldActive=old&&["activo","ojt"].includes(dnNormalize_(old.estado));
    if(!old||(active&&!oldActive))byDni.set(dni,a);
    byUser.set(user,a);
  });
  return {byDni,byUser};
}
function dnGetFollowups_() {
  const sh=dnEnsureSheet_(dnSpreadsheet_(),DN_FOLLOWUPS_SHEET,DN_FOLLOWUP_HEADERS);
  return dnReadObjects_(sh,DN_FOLLOWUP_HEADERS).map(o=>{
    if(o.qualityAuditJson){try{o.qualityAudit=JSON.parse(o.qualityAuditJson);}catch(_){o.qualityAudit={};}}
    delete o.qualityAuditJson; return o;
  }).sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||"")));
}
function dnGetQualityAlerts_(name) {
  const actor=dnCanonicalSupervisor_(name), sh=dnEnsureSheet_(dnSpreadsheet_(),DN_ALERTS_SHEET,DN_ALERT_HEADERS);
  return dnReadObjects_(sh,DN_ALERT_HEADERS).filter(a=>String(a.supervisor||"")===actor||(actor==="Ulises Rojas"&&String(a.status)==="unassigned"))
    .map(a=>{const safe=Object.assign({},a);delete safe.dni;return safe;})
    .sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||"")));
}
function dnCreateFollowup_(b) {
  const actor=dnCanonicalSupervisor_(b.createdBy||b.supervisor), id=dnClean_(b.advisorId,120), category=dnClean_(b.category,80), objective=dnClean_(b.objective,1500), reviewAt=new Date(b.reviewAt);
  if(!DN_SUPERVISORS.includes(actor)||!id||!DN_CATEGORIES.includes(category)||!objective)return {ok:false,error:"Faltan campos obligatorios o contienen valores no válidos."};
  if(isNaN(reviewAt.getTime())||reviewAt.getTime()<=Date.now())return {ok:false,error:"La fecha de revisión debe ser futura."};
  const advisor=dnDotaIndex_().byUser.get(id);
  if(!advisor||!["activo","ojt"].includes(dnNormalize_(advisor.estado)))return {ok:false,error:"El asesor no existe o no está activo en DOTACION."};
  const f={id:Utilities.getUuid(),advisorId:advisor.id,advisorName:advisor.nombre,advisorSupervisor:advisor.supervisorRaw,createdBy:actor,category,objective,createdAt:new Date().toISOString(),reviewAt:reviewAt.toISOString(),result:"",reviewNote:"",discipline:"",reviewedAt:"",reviewedBy:"",source:"",qualityAlertId:"",qualityAudit:null};
  dnAppendObject_(dnEnsureSheet_(dnSpreadsheet_(),DN_FOLLOWUPS_SHEET,DN_FOLLOWUP_HEADERS),DN_FOLLOWUP_HEADERS,f);
  return {ok:true,followup:f};
}
function dnUpdateFollowup_(b) {
  const id=dnClean_(b.id,80), result=dnClean_(b.result,30), note=dnClean_(b.reviewNote,1500), actor=dnCanonicalSupervisor_(b.reviewedBy), discipline=dnClean_(b.discipline,80);
  if(!id||!["Mejoró","No Mejoró"].includes(result)||!note||!DN_SUPERVISORS.includes(actor))return {ok:false,error:"Completa el resultado, la anotación y el supervisor que revisa."};
  const valid=DN_DISCIPLINES.find(v=>dnNormalize_(v)===dnNormalize_(discipline));
  if(result==="No Mejoró"&&!valid)return {ok:false,error:"Selecciona una medida disciplinaria válida para No Mejoró."};
  const current=dnFindRecord_(dnEnsureSheet_(dnSpreadsheet_(),DN_FOLLOWUPS_SHEET,DN_FOLLOWUP_HEADERS),DN_FOLLOWUP_HEADERS,id);
  if(current&&dnNormalize_(current.record.category)!==dnNormalize_("Faltas y Tardanzas")&&valid==="Cambio de horario")return {ok:false,error:"El cambio de horario solo aplica a faltas o tardanzas."};
  const sh=dnEnsureSheet_(dnSpreadsheet_(),DN_FOLLOWUPS_SHEET,DN_FOLLOWUP_HEADERS), found=dnFindRecord_(sh,DN_FOLLOWUP_HEADERS,id);
  if(!found)return {ok:false,error:"No se encontró el seguimiento."};
  if(found.record.result)return {ok:false,error:"Este seguimiento ya fue revisado y no puede cerrarse de nuevo."};
  const f=Object.assign({},found.record,{result,reviewNote:note,discipline:result==="No Mejoró"?valid:"",reviewedAt:new Date().toISOString(),reviewedBy:actor});
  dnWriteObject_(sh,DN_FOLLOWUP_HEADERS,found.rowNumber,f);
  if(f.qualityAlertId){
    const as=dnEnsureSheet_(dnSpreadsheet_(),DN_ALERTS_SHEET,DN_ALERT_HEADERS), af=dnFindRecord_(as,DN_ALERT_HEADERS,f.qualityAlertId);
    if(af)dnWriteObject_(as,DN_ALERT_HEADERS,af.rowNumber,Object.assign({},af.record,{status:"closed",closedAt:f.reviewedAt,result:f.result}));
  }
  return {ok:true,followup:f};
}
function dnCreateQualityCommitment_(b) {
  const id=dnClean_(b.alertId,100), actor=dnCanonicalSupervisor_(b.supervisor), reviewAt=new Date(b.reviewAt), objective=dnClean_(b.objective,1500);
  if(!id||!DN_SUPERVISORS.includes(actor)||!objective||isNaN(reviewAt.getTime())||reviewAt.getTime()<=Date.now())return {ok:false,error:"Indica un objetivo, un supervisor y una fecha futura de revisión."};
  const sh=dnEnsureSheet_(dnSpreadsheet_(),DN_ALERTS_SHEET,DN_ALERT_HEADERS), found=dnFindRecord_(sh,DN_ALERT_HEADERS,id);
  if(!found)return {ok:false,error:"No se encontró la alerta de calidad."};
  const a=found.record;
  if(String(a.supervisor||"")!==actor&&!(actor==="Ulises Rojas"&&String(a.status)==="unassigned"))return {ok:false,error:"Esta alerta no está asignada a tu supervisión."};
  if(!["pending","unassigned"].includes(String(a.status)))return {ok:false,error:"La alerta ya fue atendida o no está disponible."};
  const now=new Date().toISOString(), followupId=Utilities.getUuid();
  const summary=["Alerta automática de calidad.","Monitor: "+(a.monitor||"—"),"Fecha de llamada: "+(a.callDate||"—"),"Fecha de evaluación: "+(a.callEvaluationDate||"—"),"SN: "+(a.sn||"—"),"Número: "+(a.callNumber||"—"),"Categoría: "+(a.errorCategory||"—"),"Detalle: "+(a.errorDetail||"—")].join("\n");
  const f={id:followupId,advisorId:a.advisorId||("quality-"+a.id),advisorName:a.advisorName||"Asesor no identificado",advisorSupervisor:a.advisorSupervisor||actor,createdBy:actor,category:"Calidad",objective:summary+"\n\nCompromiso del supervisor:\n"+objective,createdAt:now,reviewAt:reviewAt.toISOString(),result:"",reviewNote:"",discipline:"",reviewedAt:"",reviewedBy:"",source:"quality-alert",qualityAlertId:a.id,qualityAudit:{monitor:a.monitor,callDate:a.callDate,evaluationDate:a.callEvaluationDate,sn:a.sn,callNumber:a.callNumber,errorCategory:a.errorCategory,errorDetail:a.errorDetail}};
  dnAppendObject_(dnEnsureSheet_(dnSpreadsheet_(),DN_FOLLOWUPS_SHEET,DN_FOLLOWUP_HEADERS),DN_FOLLOWUP_HEADERS,f);
  const updated=Object.assign({},a,{status:"committed",commitmentId:followupId,attendedAt:now,attendedBy:actor});
  dnWriteObject_(sh,DN_ALERT_HEADERS,found.rowNumber,updated); delete updated.dni;
  return {ok:true,followup:f,alert:updated};
}
