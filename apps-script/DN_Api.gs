// Death Note: entrada web y acciones HTTP.
function dnJsonOut_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
function deathNoteDoGet_(p) {
  try {
    const a=String(p.action||"");
    if(a==="health")return dnJsonOut_({ok:true,service:"death-note",time:new Date().toISOString()});
    if(a==="followups")return dnJsonOut_({ok:true,followups:dnGetFollowups_()});
    if(a==="quality-alerts")return dnJsonOut_({ok:true,alerts:dnGetQualityAlerts_(p.supervisor)});
    if(a==="monitor")return dnJsonOut_({ok:true,monitor:dnRunQualityMonitor_()});
    if(a==="setup")return dnJsonOut_({ok:true,sheets:dnSetupQualityTabs_()});
    return dnJsonOut_({ok:false,error:"Acción Death Note no reconocida."});
  }catch(e){return dnJsonOut_({ok:false,error:String(e.message||e)});}
}
function deathNoteDoPost_(b) {
  try {
    const a=String(b.action||"");
    if(a==="createFollowup")return dnJsonOut_(dnCreateFollowup_(b.followup||b));
    if(a==="updateFollowup")return dnJsonOut_(dnUpdateFollowup_(b.followup||b));
    if(a==="createQualityCommitment")return dnJsonOut_(dnCreateQualityCommitment_(b));
    return dnJsonOut_({ok:false,error:"Acción Death Note no reconocida."});
  }catch(e){return dnJsonOut_({ok:false,error:String(e.message||e)});}
}
