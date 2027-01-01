// Death Note: descarga de SharePoint y monitor incremental por ID.
function dnSourceUrls_() {
  return [
    DN_SHAREPOINT_BASE+DN_SHAREPOINT_PATH+"/_layouts/15/download.aspx?share="+encodeURIComponent(DN_SHARE_ID),
    DN_SHAREPOINT_BASE+"/:x:/g"+DN_SHAREPOINT_PATH+"/"+DN_SHARE_ID+"?download=1",
    DN_SHAREPOINT_BASE+"/:x:/r"+DN_SHAREPOINT_PATH+"/"+DN_SHARE_ID+"?download=1"
  ];
}
function dnDownloadQualityWorkbook_() {
  const errors=[], urls=dnSourceUrls_();
  for(let i=0;i<urls.length;i++){
    try{
      const r=UrlFetchApp.fetch(urls[i],{followRedirects:true,muteHttpExceptions:true,headers:{Accept:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/octet-stream,*/*"}});
      const bytes=r.getContent(), type=String(r.getHeaders()["Content-Type"]||r.getHeaders()["content-type"]||"");
      if(r.getResponseCode()>=200&&r.getResponseCode()<300&&bytes&&bytes.length>4&&bytes[0]===80&&bytes[1]===75)return bytes;
      errors.push("Intento "+(i+1)+": HTTP "+r.getResponseCode()+", "+type+", "+(bytes?bytes.length:0)+" bytes");
    }catch(e){errors.push("Intento "+(i+1)+": "+e);}
  }
  throw new Error("SharePoint no entregó un XLSX descargable. "+errors.join(" | "));
}
function dnConvertXlsxToSheet_(bytes) {
  const boundary="----DN"+Utilities.getUuid().replace(/-/g,""), meta=JSON.stringify({name:"DN_TEMP_CALIDAD_"+Date.now(),mimeType:"application/vnd.google-apps.spreadsheet"});
  const pre="--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+meta+"\r\n--"+boundary+"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n";
  const post="\r\n--"+boundary+"--";
  const payload=Utilities.newBlob(pre).getBytes().concat(bytes).concat(Utilities.newBlob(post).getBytes());
  const r=UrlFetchApp.fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id",{method:"post",contentType:"multipart/related; boundary="+boundary,headers:{Authorization:"Bearer "+ScriptApp.getOAuthToken()},payload,muteHttpExceptions:true});
  const body=r.getContentText();
  if(r.getResponseCode()<200||r.getResponseCode()>=300)throw new Error("Drive no pudo convertir el XLSX (HTTP "+r.getResponseCode()+"): "+body.slice(0,500));
  const data=JSON.parse(body); if(!data.id)throw new Error("Drive no devolvió el ID temporal."); return data.id;
}
function dnDeleteTempFile_(id) {
  try{UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(id),{method:"delete",headers:{Authorization:"Bearer "+ScriptApp.getOAuthToken()},muteHttpExceptions:true});}catch(e){console.warn("No se pudo eliminar el temporal "+id+": "+e);}
}
function dnReadQualitySource_() {
  const bytes=dnDownloadQualityWorkbook_(), temp=dnConvertXlsxToSheet_(bytes);
  try{
    const sh=SpreadsheetApp.openById(temp).getSheetByName(DN_SOURCE_SHEET);
    if(!sh)throw new Error("No existe la pestaña "+DN_SOURCE_SHEET+" en el Excel.");
    const last=sh.getLastRow(), width=sh.getLastColumn();
    if(last<2||width<32)throw new Error("La hoja de calidad no tiene registros o columnas suficientes.");
    const h=sh.getRange(1,1,1,width).getDisplayValues()[0].map(dnNormalize_);
    const find=(names,fallback)=>{for(const n of names){const i=h.indexOf(dnNormalize_(n));if(i>=0)return i;}return fallback;};
    const c={id:find(["id"],0),monitor:find(["monitor_calidad"],1),dni:find(["dni_asesor"],4),evaluation:find(["fecha_correcta_evaluacion"],9),call:find(["fecha_llamada"],14),sn:find(["sn"],16),number:find(["numero","umero"],20),category:find(["motino_no_retenido_consolidado","motivo_no_retenido_consolidado"],27),detail:find(["motivo_no_retenido_asesor"],31)};
    if(c.id!==0||c.monitor!==1||c.dni!==4||c.evaluation!==9||c.call!==14||c.sn!==16||c.number!==20||c.category!==27||c.detail!==31)throw new Error("Cambió la posición de uno o más encabezados del archivo de calidad.");
    const count=Math.min(last-1,DN_SCAN_ROWS);
    return {rows:sh.getRange(2,1,count,width).getValues(),columns:c};
  }finally{dnDeleteTempFile_(temp);}
}
function dnRunQualityMonitor_() {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))return {mode:"busy",created:0};
  try{
    dnSetupQualityTabs_();
    const source=dnReadQualitySource_(), c=source.columns;
    const rows=source.rows.filter(r=>dnClean_(r[c.id],160)!=="");
    if(!rows.length)throw new Error("No hay IDs en DATA PREVENTIVA POST.");
    const props=PropertiesService.getScriptProperties(), cursor=props.getProperty("DN_QUALITY_LAST_ID")||"", top=dnClean_(rows[0][c.id],160);
    if(!cursor){props.setProperty("DN_QUALITY_LAST_ID",top);props.setProperty("DN_QUALITY_INITIALIZED_AT",new Date().toISOString());return {mode:"baseline",created:0,topId:top,message:"Línea base creada; no se importó el histórico."};}
    const pos=rows.findIndex(r=>dnClean_(r[c.id],160)===cursor);
    if(pos<0)throw new Error("No se encontró el último ID en las primeras "+rows.length+" filas. El cursor no se movió.");
    const fresh=rows.slice(0,pos);
    if(!fresh.length){props.setProperty("DN_QUALITY_LAST_CHECKED_AT",new Date().toISOString());return {mode:"incremental",created:0,message:"No hay auditorías nuevas."};}
    const sh=dnEnsureSheet_(dnSpreadsheet_(),DN_ALERTS_SHEET,DN_ALERT_HEADERS), existing=dnReadObjects_(sh,DN_ALERT_HEADERS), seen=new Set(existing.map(a=>String(a.sourceId))), dota=dnDotaIndex_();
    let created=0, skipped=0;
    fresh.slice().reverse().forEach(r=>{
      const sourceId=dnClean_(r[c.id],160);
      if(!sourceId||seen.has(sourceId)){skipped++;return;}
      const advisor=dota.byDni.get(dnDigits_(r[c.dni]))||null, supervisor=advisor?advisor.supervisor:"";
      const alert={id:dnDigest_(sourceId),sourceId,monitor:dnClean_(r[c.monitor],180),dni:dnDigits_(r[c.dni]),advisorId:advisor?advisor.id:"",advisorUser:advisor?advisor.usuario:"",advisorName:advisor?advisor.nombre:"Asesor no identificado",advisorStatus:advisor?advisor.estado:"",advisorBase:advisor?advisor.base:"",advisorSupervisor:advisor?advisor.supervisorRaw:"",supervisor,callEvaluationDate:dnDate_(r[c.evaluation]),callDate:dnDate_(r[c.call]),sn:dnClean_(r[c.sn],120),callNumber:dnClean_(r[c.number],120),errorCategory:dnClean_(r[c.category],500),errorDetail:dnClean_(r[c.detail],2000),matchStatus:advisor?"matched":"unmatched",status:supervisor?"pending":"unassigned",commitmentId:"",createdAt:new Date().toISOString(),attendedAt:"",attendedBy:"",closedAt:"",result:""};
      dnAppendObject_(sh,DN_ALERT_HEADERS,alert);seen.add(sourceId);created++;
    });
    props.setProperty("DN_QUALITY_LAST_ID",top);props.setProperty("DN_QUALITY_LAST_CHECKED_AT",new Date().toISOString());props.setProperty("DN_QUALITY_LAST_RUN_CREATED",String(created));
    return {mode:"incremental",created,skipped,inspected:fresh.length,topId:top};
  }finally{lock.releaseLock();}
}
function monitorCalidadDN(){const r=dnRunQualityMonitor_();Logger.log(JSON.stringify(r));return r;}
function dnInstallQualityTrigger(){
  dnSetupQualityTabs_();
  ScriptApp.getProjectTriggers().forEach(t=>{if(t.getHandlerFunction()==="monitorCalidadDN")ScriptApp.deleteTrigger(t);});
  ScriptApp.newTrigger("monitorCalidadDN").timeBased().everyMinutes(5).create();
  Logger.log("Monitor de calidad instalado: cada cinco minutos.");
}
function dnTestQualitySource(){
  const bytes=dnDownloadQualityWorkbook_(), temp=dnConvertXlsxToSheet_(bytes);
  try{
    const sh=SpreadsheetApp.openById(temp).getSheetByName(DN_SOURCE_SHEET);
    if(!sh)throw new Error("No se encontró "+DN_SOURCE_SHEET+".");
    const h=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0];
    const result={ok:true,bytes:bytes.length,rows:sh.getLastRow(),columns:sh.getLastColumn(),headers:[h[0],h[1],h[4],h[9],h[14],h[16],h[20],h[27],h[31]]};
    Logger.log(JSON.stringify(result));return result;
  }finally{dnDeleteTempFile_(temp);}
}
