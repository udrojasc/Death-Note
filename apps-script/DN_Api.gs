// Death Note: entrada web y acciones HTTP.
function deathNoteDoGet_(p) {
  try {
    const a=String(p.action||"");
    if(a==="health")return jsonOut_({ok:true,service:"death-note",time:new Date().toISOString()});
    if(a==="followups")return jsonOut_({ok:true,followups:dnGetFollowups_()});
    if(a==="quality-alerts")return jsonOut_({ok:true,alerts:dnGetQualityAlerts_(p.supervisor)});
    if(a==="monitor")return jsonOut_({ok:true,monitor:dnRunQualityMonitor_()});
    if(a==="setup")return jsonOut_({ok:true,sheets:dnSetupQualityTabs_()});
    return jsonOut_({ok:false,error:"Acción Death Note no reconocida."});
  }catch(e){return jsonOut_({ok:false,error:String(e.message||e)});}
}
function deathNoteDoPost_(b) {
  try {
    const a=String(b.action||"");
    if(a==="createFollowup")return jsonOut_(dnCreateFollowup_(b.followup||b));
    if(a==="updateFollowup")return jsonOut_(dnUpdateFollowup_(b.followup||b));
    if(a==="createQualityCommitment")return jsonOut_(dnCreateQualityCommitment_(b));
    return jsonOut_({ok:false,error:"Acción Death Note no reconocida."});
  }catch(e){return jsonOut_({ok:false,error:String(e.message||e)});}
}
