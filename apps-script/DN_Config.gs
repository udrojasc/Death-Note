// Death Note: configuración compartida y utilidades.
const DN_SPREADSHEET_ID = "1i3UC_XWS3ULTLjMVckn0c8o-tOT_XfLPuhhHS9BvWO0";
const DN_SHAREPOINT_BASE = "https://partnerservicepe-my.sharepoint.com";
const DN_SHAREPOINT_PATH = "/personal/calidad2_partnerservicepe_onmicrosoft_com";
const DN_SHARE_ID = "IQCvTltIS1NJQppOAlPLuk21AeCoWDug5oG56aMxTnRGMC8";
const DN_SOURCE_SHEET = "DATA PREVENTIVA POST";
const DN_DOTA_SHEET = "DOTACION";
const DN_ALERTS_SHEET = "ALERTAS_CALIDAD";
const DN_FOLLOWUPS_SHEET = "SEGUIMIENTOS_DN";
const DN_SCAN_ROWS = 5000;
const DN_TZ = "America/Lima";
const DN_SUPERVISORS = ["Frank Carrion", "Yudy Cordova", "Josue Antuares", "Ulises Rojas"];
const DN_CATEGORIES = ["Retención", "Contacto efectivo", "Adherencia", "Ventas", "APEX", "Penalidades", "Faltas y Tardanzas", "Calidad", "TNPS"];
const DN_DISCIPLINES = ["Llamado de Atención", "Suspensión", "Baja", "Cambio de horario"];
const DN_ALERT_HEADERS = ["id","sourceId","monitor","dni","advisorId","advisorUser","advisorName","advisorStatus","advisorBase","advisorSupervisor","supervisor","callEvaluationDate","callDate","sn","callNumber","errorCategory","errorDetail","matchStatus","status","commitmentId","createdAt","attendedAt","attendedBy","closedAt","result"];
const DN_FOLLOWUP_HEADERS = ["id","advisorId","advisorName","advisorSupervisor","createdBy","category","objective","createdAt","reviewAt","result","reviewNote","discipline","reviewedAt","reviewedBy","source","qualityAlertId","qualityAuditJson"];

function dnSpreadsheet_() { return SpreadsheetApp.openById(DN_SPREADSHEET_ID); }
function dnNormalize_(v) {
  return String(v == null ? "" : v).trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, "_");
}
function dnClean_(v, max) { return String(v == null ? "" : v).trim().slice(0, max || 2000); }
function dnDigits_(v) { return String(v == null ? "" : v).replace(/\D/g, ""); }
function dnCanonicalSupervisor_(v) {
  const s = dnNormalize_(v).replace(/_/g, " ");
  if (s.includes("frank") && s.includes("carrion")) return "Frank Carrion";
  if (s.includes("yudy") && s.includes("cordova")) return "Yudy Cordova";
  if (s.includes("josue") && s.includes("antuares")) return "Josue Antuares";
  if (s.includes("ulises") && s.includes("rojas")) return "Ulises Rojas";
  return "";
}
function dnDate_(v) {
  if (v instanceof Date && !isNaN(v.getTime())) return Utilities.formatDate(v, DN_TZ, "yyyy-MM-dd'T'HH:mm:ss");
  if (typeof v === "number" && isFinite(v)) return Utilities.formatDate(new Date(Date.UTC(1899,11,30)+v*86400000), DN_TZ, "yyyy-MM-dd'T'HH:mm:ss");
  return dnClean_(v, 80);
}
function dnDigest_(v) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(v), Utilities.Charset.UTF_8)
    .map(b => ("0" + (b & 255).toString(16)).slice(-2)).join("");
}
function dnEnsureSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (!sh.getLastRow()) { sh.getRange(1,1,1,headers.length).setValues([headers]); sh.setFrozenRows(1); return sh; }
  const row = sh.getRange(1,1,1,headers.length).getDisplayValues()[0];
  if (row.every(v => !String(v || "").trim())) { sh.getRange(1,1,1,headers.length).setValues([headers]); sh.setFrozenRows(1); return sh; }
  if (headers.some((h,i) => dnNormalize_(row[i]) !== dnNormalize_(h))) throw new Error("La pestaña " + name + " ya existe con encabezados distintos; no se sobrescribió.");
  return sh;
}
function dnSetupQualityTabs_() {
  const ss = dnSpreadsheet_();
  dnEnsureSheet_(ss, DN_ALERTS_SHEET, DN_ALERT_HEADERS);
  dnEnsureSheet_(ss, DN_FOLLOWUPS_SHEET, DN_FOLLOWUP_HEADERS);
  return [DN_ALERTS_SHEET, DN_FOLLOWUPS_SHEET];
}
function dnReadObjects_(sh, headers) {
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(1,1,sh.getLastRow(),headers.length).getValues().slice(1)
    .filter(row => String(row[0] || "").trim() !== "")
    .map(row => { const o={}; headers.forEach((h,i) => o[h]=row[i]); return o; });
}
function dnAppendObject_(sh, headers, o) {
  sh.appendRow(headers.map(h => h === "qualityAuditJson" ? (o.qualityAudit ? JSON.stringify(o.qualityAudit) : "") : (o[h] == null ? "" : o[h])));
}
function dnWriteObject_(sh, headers, row, o) {
  sh.getRange(row,1,1,headers.length).setValues([headers.map(h => h === "qualityAuditJson" ? (o.qualityAudit ? JSON.stringify(o.qualityAudit) : (o.qualityAuditJson || "")) : (o[h] == null ? "" : o[h]))]);
}
function dnFindRecord_(sh, headers, id) {
  if (sh.getLastRow() < 2) return null;
  const ids=sh.getRange(2,1,sh.getLastRow()-1,1).getDisplayValues();
  for (let i=0;i<ids.length;i++) if (String(ids[i][0])===String(id)) {
    const n=i+2, row=sh.getRange(n,1,1,headers.length).getValues()[0], o={};
    headers.forEach((h,j)=>o[h]=row[j]); return {rowNumber:n,record:o};
  }
  return null;
}
