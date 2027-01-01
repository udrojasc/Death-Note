/*
 * Death Note — seguimiento compartido y monitor de calidad.
 * Almacena alertas y compromisos en el Google Sheet GESTIÓN BACK OFFICE - PREVENTIVA.
 * Este archivo vive en el proyecto Apps Script que ya contiene API_PLANTILLAS.gs.
 * Las funciones públicas doGet/doPost despachan aquí mediante dn=death-note / app=death-note.
 */

const DN_SPREADSHEET_ID = "1i3UC_XWS3ULTLjMVckn0c8o-tOT_XfLPuhhHS9BvWO0";
const DN_SHAREPOINT_BASE = "https://partnerservicepe-my.sharepoint.com";
const DN_SHAREPOINT_PATH = "/personal/calidad2_partnerservicepe_onmicrosoft_com";
const DN_SHARE_ID = "IQCvTltIS1NJQppOAlPLuk21AeCoWDug5oG56aMxTnRGMC8";
const DN_QUALITY_SHEET_NAME = "DATA PREVENTIVA POST";
const DN_DOTA_SHEET_NAME = "DOTACION";
const DN_ALERTS_SHEET_NAME = "ALERTAS_CALIDAD";
const DN_FOLLOWUPS_SHEET_NAME = "SEGUIMIENTOS_DN";
const DN_SCAN_ROWS = 5000;
const DN_TIME_ZONE = "America/Lima";

const DN_SUPERVISORS = ["Frank Carrion", "Yudy Cordova", "Josue Antuares", "Ulises Rojas"];
const DN_CATEGORIES = ["Retención", "Contacto efectivo", "Adherencia", "Ventas", "APEX", "Penalidades", "Faltas y Tardanzas", "Calidad", "TNPS"];
const DN_DISCIPLINES = ["Llamado de Atención", "Suspensión", "Baja", "Cambio de horario"];

const DN_ALERT_HEADERS = [
  "id", "sourceId", "monitor", "dni", "advisorId", "advisorUser", "advisorName",
  "advisorStatus", "advisorBase", "advisorSupervisor", "supervisor",
  "callEvaluationDate", "callDate", "sn", "callNumber", "errorCategory",
  "errorDetail", "matchStatus", "status", "commitmentId", "createdAt",
  "attendedAt", "attendedBy", "closedAt", "result"
];

const DN_FOLLOWUP_HEADERS = [
  "id", "advisorId", "advisorName", "advisorSupervisor", "createdBy",
  "category", "objective", "createdAt", "reviewAt", "result", "reviewNote",
  "discipline", "reviewedAt", "reviewedBy", "source", "qualityAlertId",
  "qualityAuditJson"
];

function deathNoteDoGet_(params) {
  try {
    const action = String(params.action || "");
    if (action === "health") {
      return jsonOut_({ ok: true, service: "death-note", spreadsheet: DN_SPREADSHEET_ID, time: new Date().toISOString() });
    }
    if (action === "followups") {
      return jsonOut_({ ok: true, followups: dnGetFollowups_() });
    }
    if (action === "quality-alerts") {
      return jsonOut_({ ok: true, alerts: dnGetQualityAlerts_(params.supervisor) });
    }
    if (action === "monitor") {
      return jsonOut_({ ok: true, monitor: dnRunQualityMonitor_() });
    }
    if (action === "setup") {
      return jsonOut_({ ok: true, sheets: dnSetupQualityTabs_() });
    }
    return jsonOut_({ ok: false, error: "Acción Death Note no reconocida." });
  } catch (error) {
    return jsonOut_({ ok: false, error: String(error && error.message ? error.message : error) });
  }
}

function deathNoteDoPost_(body) {
  try {
    const action = String(body.action || "");
    if (action === "createFollowup") {
      return jsonOut_(dnCreateFollowup_(body.followup || body));
    }
    if (action === "updateFollowup") {
      return jsonOut_(dnUpdateFollowup_(body.followup || body));
    }
    if (action === "createQualityCommitment") {
      return jsonOut_(dnCreateQualityCommitment_(body));
    }
    return jsonOut_({ ok: false, error: "Acción Death Note no reconocida." });
  } catch (error) {
    return jsonOut_({ ok: false, error: String(error && error.message ? error.message : error) });
  }
}

function dnSpreadsheet_() {
  return SpreadsheetApp.openById(DN_SPREADSHEET_ID);
}

function dnSetupQualityTabs_() {
  const ss = dnSpreadsheet_();
  dnEnsureSheet_(ss, DN_ALERTS_SHEET_NAME, DN_ALERT_HEADERS);
  dnEnsureSheet_(ss, DN_FOLLOWUPS_SHEET_NAME, DN_FOLLOWUP_HEADERS);
  return [DN_ALERTS_SHEET_NAME, DN_FOLLOWUPS_SHEET_NAME];
}

function dnEnsureSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  const existing = sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0];
  const hasContent = existing.some(function (value) { return String(value || "").trim() !== ""; });
  if (!hasContent) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  const expected = headers.map(dnNormalize_);
  const actual = existing.map(dnNormalize_);
  if (expected.some(function (value, index) { return actual[index] !== value; })) {
    throw new Error("La pestaña " + name + " ya existe, pero sus encabezados no coinciden. No se sobrescribió.");
  }
  return sheet;
}

function dnNormalize_(value) {
  return String(value == null ? "" : value)
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, "_");
}

function dnClean_(value, maxLength) {
  return String(value == null ? "" : value).trim().slice(0, maxLength || 2000);
}

function dnDigits_(value) {
  return String(value == null ? "" : value).replace(/\D/g, "");
}

function dnCanonicalSupervisor_(value) {
  const key = dnNormalize_(value).replace(/_/g, " ");
  if (key.indexOf("frank") >= 0 && key.indexOf("carrion") >= 0) return "Frank Carrion";
  if (key.indexOf("yudy") >= 0 && key.indexOf("cordova") >= 0) return "Yudy Cordova";
  if (key.indexOf("josue") >= 0 && key.indexOf("antuares") >= 0) return "Josue Antuares";
  if (key.indexOf("ulises") >= 0 && key.indexOf("rojas") >= 0) return "Ulises Rojas";
  return "";
}

function dnDate_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, DN_TIME_ZONE, "yyyy-MM-dd'T'HH:mm:ss");
  }
  if (typeof value === "number" && isFinite(value)) {
    const date = new Date(Date.UTC(1899, 11, 30) + value * 86400000);
    return Utilities.formatDate(date, DN_TIME_ZONE, "yyyy-MM-dd'T'HH:mm:ss");
  }
  return dnClean_(value, 80);
}

function dnDigest_(value) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(value),
    Utilities.Charset.UTF_8
  );
  return bytes.map(function (byte) {
    return ("0" + (byte & 255).toString(16)).slice(-2);
  }).join("");
}

function dnReadObjects_(sheet, headers) {
  if (sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(1, 1, sheet.getLastRow(), headers.length).getValues();
  return values.slice(1).filter(function (row) {
    return String(row[0] == null ? "" : row[0]).trim() !== "";
  }).map(function (row) {
    const record = {};
    headers.forEach(function (header, index) { record[header] = row[index]; });
    return record;
  });
}

function dnAppendObject_(sheet, headers, record) {
  const row = headers.map(function (header) {
    if (header === "qualityAuditJson") return record.qualityAudit ? JSON.stringify(record.qualityAudit) : "";
    return record[header] == null ? "" : record[header];
  });
  sheet.appendRow(row);
}

function dnWriteObject_(sheet, headers, rowNumber, record) {
  const row = headers.map(function (header) {
    if (header === "qualityAuditJson") return record.qualityAudit ? JSON.stringify(record.qualityAudit) : (record.qualityAuditJson || "");
    return record[header] == null ? "" : record[header];
  });
  sheet.getRange(rowNumber, 1, 1, headers.length).setValues([row]);
}

function dnFindRecord_(sheet, headers, id) {
  if (sheet.getLastRow() < 2) return null;
  const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      const rowNumber = i + 2;
      const values = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
      const record = {};
      headers.forEach(function (header, index) { record[header] = values[index]; });
      return { rowNumber: rowNumber, record: record };
    }
  }
  return null;
}

function dnDotaIndex_() {
  const sheet = dnSpreadsheet_().getSheetByName(DN_DOTA_SHEET_NAME);
  if (!sheet) throw new Error("No existe la pestaña DOTACION en GESTIÓN BACK OFFICE - PREVENTIVA.");
  const values = sheet.getDataRange().getDisplayValues();
  if (!values.length) throw new Error("La pestaña DOTACION está vacía.");
  const headers = values[0].map(dnNormalize_);
  const find = function (aliases) {
    for (let i = 0; i < aliases.length; i++) {
      const index = headers.indexOf(dnNormalize_(aliases[i]));
      if (index >= 0) return index;
    }
    return -1;
  };
  const columns = {
    dni: find(["N. Doc", "N Doc", "Documento"]),
    user: find(["USUARIO", "Usuario"]),
    name: find(["Apellidos y Nombres", "Nombre"]),
    status: find(["Estado"]),
    supervisor: find(["Supervisor"]),
    base: find(["Nueva Base", "Base"])
  };
  const required = ["dni", "user", "name", "status", "supervisor", "base"];
  if (required.some(function (key) { return columns[key] < 0; })) {
    throw new Error("DOTACION debe incluir N. Doc, USUARIO, Apellidos y Nombres, Estado, Supervisor y Nueva Base.");
  }

  const byDni = new Map();
  const byUser = new Map();
  values.slice(1).forEach(function (row) {
    const dni = dnDigits_(row[columns.dni]);
    const user = dnClean_(row[columns.user], 120);
    const name = dnClean_(row[columns.name], 180);
    if (!dni || !user || !name) return;
    const advisor = {
      id: user,
      dni: dni,
      usuario: user,
      nombre: name,
      estado: dnClean_(row[columns.status], 60),
      supervisorRaw: dnClean_(row[columns.supervisor], 160),
      supervisor: dnCanonicalSupervisor_(row[columns.supervisor]),
      base: dnClean_(row[columns.base], 120)
    };
    const old = byDni.get(dni);
    const active = ["activo", "ojt"].indexOf(dnNormalize_(advisor.estado)) >= 0;
    const oldActive = old && ["activo", "ojt"].indexOf(dnNormalize_(old.estado)) >= 0;
    if (!old || (active && !oldActive)) byDni.set(dni, advisor);
    byUser.set(user, advisor);
  });
  return { byDni: byDni, byUser: byUser };
}

function dnSourceUrls_() {
  return [
    DN_SHAREPOINT_BASE + DN_SHAREPOINT_PATH + "/_layouts/15/download.aspx?share=" + encodeURIComponent(DN_SHARE_ID),
    DN_SHAREPOINT_BASE + "/:x:/g" + DN_SHAREPOINT_PATH + "/" + DN_SHARE_ID + "?download=1",
    DN_SHAREPOINT_BASE + "/:x:/r" + DN_SHAREPOINT_PATH + "/" + DN_SHARE_ID + "?download=1"
  ];
}

function dnDownloadQualityWorkbook_() {
  const errors = [];
  const urls = dnSourceUrls_();
  for (let i = 0; i < urls.length; i++) {
    try {
      const response = UrlFetchApp.fetch(urls[i], {
        followRedirects: true,
        muteHttpExceptions: true,
        headers: { Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/octet-stream,*/*" }
      });
      const code = response.getResponseCode();
      const bytes = response.getContent();
      if (code >= 200 && code < 300 && bytes && bytes.length > 4 && bytes[0] === 80 && bytes[1] === 75) {
        return bytes;
      }
      const type = String(response.getHeaders()["Content-Type"] || response.getHeaders()["content-type"] || "");
      errors.push("Intento " + (i + 1) + ": HTTP " + code + ", Content-Type " + type + ", bytes " + (bytes ? bytes.length : 0));
    } catch (error) {
      errors.push("Intento " + (i + 1) + ": " + String(error));
    }
  }
  throw new Error("No se pudo descargar un XLSX público desde SharePoint. " + errors.join(" | "));
}

function dnConvertXlsxToSheet_(xlsxBytes) {
  const boundary = "----DeathNote" + Utilities.getUuid().replace(/-/g, "");
  const metadata = JSON.stringify({
    name: "DN_TEMP_CALIDAD_" + new Date().getTime(),
    mimeType: "application/vnd.google-apps.spreadsheet"
  });
  const prefix = "--" + boundary +
    "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
    metadata +
    "\r\n--" + boundary +
    "\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n";
  const suffix = "\r\n--" + boundary + "--";
  const payload = Utilities.newBlob(prefix).getBytes()
    .concat(xlsxBytes)
    .concat(Utilities.newBlob(suffix).getBytes());
  const response = UrlFetchApp.fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name",
    {
      method: "post",
      contentType: "multipart/related; boundary=" + boundary,
      headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
      payload: payload,
      muteHttpExceptions: true
    }
  );
  const code = response.getResponseCode();
  const body = response.getContentText();
  if (code < 200 || code >= 300) throw new Error("Drive no pudo convertir el XLSX (HTTP " + code + "): " + body.slice(0, 800));
  const result = JSON.parse(body);
  if (!result.id) throw new Error("Drive no devolvió el ID del archivo temporal.");
  return result.id;
}

function dnDeleteTempFile_(fileId) {
  try {
    UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId), {
      method: "delete",
      headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    });
  } catch (error) {
    console.warn("No se pudo eliminar el XLSX temporal " + fileId + ": " + error);
  }
}

function dnReadQualitySourceRows_() {
  const bytes = dnDownloadQualityWorkbook_();
  const tempId = dnConvertXlsxToSheet_(bytes);
  try {
    const workbook = SpreadsheetApp.openById(tempId);
    const sheet = workbook.getSheetByName(DN_QUALITY_SHEET_NAME);
    if (!sheet) throw new Error("El Excel descargado no contiene la pestaña " + DN_QUALITY_SHEET_NAME + ".");
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow < 2 || lastColumn < 32) throw new Error("DATA PREVENTIVA POST no contiene datos o no tiene las columnas esperadas.");
    const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0].map(dnNormalize_);
    const find = function (aliases, fallbackIndex) {
      for (let i = 0; i < aliases.length; i++) {
        const index = headers.indexOf(dnNormalize_(aliases[i]));
        if (index >= 0) return index;
      }
      return fallbackIndex;
    };
    const columns = {
      id: find(["id"], 0),
      monitor: find(["monitor_calidad"], 1),
      dni: find(["dni_asesor"], 4),
      evaluationDate: find(["fecha_correcta_evaluacion"], 9),
      callDate: find(["fecha_llamada"], 14),
      sn: find(["sn"], 16),
      callNumber: find(["numero", "umero"], 20),
      errorCategory: find(["motino_no_retenido_consolidado", "motivo_no_retenido_consolidado"], 27),
      errorDetail: find(["motivo_no_retenido_asesor"], 31)
    };
    if (columns.id !== 0 || columns.dni !== 4 || columns.callDate !== 14) {
      throw new Error("Los encabezados principales de DATA PREVENTIVA POST cambiaron de posición. No se avanzó el cursor.");
    }
    const scanRows = Math.max(100, Math.min(20000, DN_SCAN_ROWS));
    const count = Math.min(lastRow - 1, scanRows);
    const values = sheet.getRange(2, 1, count, lastColumn).getValues();
    return { rows: values, columns: columns, totalRows: lastRow - 1 };
  } finally {
    dnDeleteTempFile_(tempId);
  }
}

function dnGetQualityAlertObjects_() {
  const sheet = dnEnsureSheet_(dnSpreadsheet_(), DN_ALERTS_SHEET_NAME, DN_ALERT_HEADERS);
  return dnReadObjects_(sheet, DN_ALERT_HEADERS);
}

function dnRunQualityMonitor_() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { mode: "busy", created: 0, message: "Ya existe una ejecución del monitor." };
  try {
    dnSetupQualityTabs_();
    const source = dnReadQualitySourceRows_();
    const validRows = source.rows.filter(function (row) { return dnClean_(row[source.columns.id], 160) !== ""; });
    if (!validRows.length) throw new Error("No hay registros con ID en la parte superior de DATA PREVENTIVA POST.");
    const properties = PropertiesService.getScriptProperties();
    const cursor = properties.getProperty("DN_QUALITY_LAST_ID") || "";
    const topId = dnClean_(validRows[0][source.columns.id], 160);

    if (!cursor) {
      properties.setProperty("DN_QUALITY_LAST_ID", topId);
      properties.setProperty("DN_QUALITY_INITIALIZED_AT", new Date().toISOString());
      properties.setProperty("DN_QUALITY_LAST_CHECKED_AT", new Date().toISOString());
      return { mode: "baseline", created: 0, topId: topId, message: "Línea base creada. No se importó el histórico." };
    }

    const cursorIndex = validRows.findIndex(function (row) {
      return dnClean_(row[source.columns.id], 160) === cursor;
    });
    if (cursorIndex < 0) {
      throw new Error("No se encontró el último ID procesado entre las primeras " + validRows.length + " filas. No se movió el cursor.");
    }

    const freshRows = validRows.slice(0, cursorIndex);
    if (!freshRows.length) {
      properties.setProperty("DN_QUALITY_LAST_CHECKED_AT", new Date().toISOString());
      return { mode: "incremental", created: 0, skipped: 0, message: "No hay auditorías nuevas.", topId: topId };
    }

    const alertSheet = dnEnsureSheet_(dnSpreadsheet_(), DN_ALERTS_SHEET_NAME, DN_ALERT_HEADERS);
    const existing = dnReadObjects_(alertSheet, DN_ALERT_HEADERS);
    const existingIds = new Set(existing.map(function (item) { return String(item.sourceId); }));
    const dota = dnDotaIndex_();
    let created = 0;
    let skipped = 0;

    freshRows.slice().reverse().forEach(function (row) {
      const sourceId = dnClean_(row[source.columns.id], 160);
      if (!sourceId || existingIds.has(sourceId)) {
        skipped++;
        return;
      }
      const dni = dnDigits_(row[source.columns.dni]);
      const advisor = dni ? dota.byDni.get(dni) : null;
      const rawSupervisor = advisor ? advisor.supervisorRaw : "";
      const supervisor = advisor ? advisor.supervisor : "";
      const alert = {
        id: dnDigest_(sourceId),
        sourceId: sourceId,
        monitor: dnClean_(row[source.columns.monitor], 180),
        dni: dni,
        advisorId: advisor ? advisor.id : "",
        advisorUser: advisor ? advisor.usuario : "",
        advisorName: advisor ? advisor.nombre : "Asesor no identificado",
        advisorStatus: advisor ? advisor.estado : "",
        advisorBase: advisor ? advisor.base : "",
        advisorSupervisor: rawSupervisor,
        supervisor: supervisor,
        callEvaluationDate: dnDate_(row[source.columns.evaluationDate]),
        callDate: dnDate_(row[source.columns.callDate]),
        sn: dnClean_(row[source.columns.sn], 120),
        callNumber: dnClean_(row[source.columns.callNumber], 120),
        errorCategory: dnClean_(row[source.columns.errorCategory], 500),
        errorDetail: dnClean_(row[source.columns.errorDetail], 2000),
        matchStatus: advisor ? "matched" : "unmatched",
        status: supervisor ? "pending" : "unassigned",
        commitmentId: "",
        createdAt: new Date().toISOString(),
        attendedAt: "",
        attendedBy: "",
        closedAt: "",
        result: ""
      };
      dnAppendObject_(alertSheet, DN_ALERT_HEADERS, alert);
      existingIds.add(sourceId);
      created++;
    });

    properties.setProperty("DN_QUALITY_LAST_ID", topId);
    properties.setProperty("DN_QUALITY_LAST_CHECKED_AT", new Date().toISOString());
    properties.setProperty("DN_QUALITY_LAST_RUN_CREATED", String(created));
    return { mode: "incremental", created: created, skipped: skipped, inspected: freshRows.length, topId: topId };
  } finally {
    lock.releaseLock();
  }
}

function dnGetQualityAlerts_(supervisorName) {
  const actor = dnCanonicalSupervisor_(supervisorName);
  const alerts = dnGetQualityAlertObjects_();
  return alerts.filter(function (alert) {
    return String(alert.supervisor || "") === actor ||
      (actor === "Ulises Rojas" && String(alert.status) === "unassigned");
  }).map(function (alert) {
    const safe = Object.assign({}, alert);
    delete safe.dni;
    return safe;
  }).sort(function (a, b) {
    return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  });
}

function dnGetFollowups_() {
  const sheet = dnEnsureSheet_(dnSpreadsheet_(), DN_FOLLOWUPS_SHEET_NAME, DN_FOLLOWUP_HEADERS);
  return dnReadObjects_(sheet, DN_FOLLOWUP_HEADERS).map(function (record) {
    if (record.qualityAuditJson) {
      try { record.qualityAudit = JSON.parse(record.qualityAuditJson); } catch (_) { record.qualityAudit = {}; }
    }
    delete record.qualityAuditJson;
    return record;
  }).sort(function (a, b) {
    return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  });
}

function dnCreateFollowup_(body) {
  const actor = dnCanonicalSupervisor_(body.createdBy || body.supervisor);
  const advisorId = dnClean_(body.advisorId, 120);
  const category = dnClean_(body.category, 80);
  const objective = dnClean_(body.objective, 1500);
  const reviewAt = new Date(body.reviewAt);
  if (!DN_SUPERVISORS.includes(actor) || !advisorId || DN_CATEGORIES.indexOf(category) < 0 || !objective) {
    return { ok: false, error: "Faltan campos obligatorios o contienen valores no válidos." };
  }
  if (isNaN(reviewAt.getTime()) || reviewAt.getTime() <= Date.now()) {
    return { ok: false, error: "La fecha de revisión debe ser válida y futura." };
  }
  const dota = dnDotaIndex_();
  const advisor = dota.byUser.get(advisorId);
  if (!advisor || ["activo", "ojt"].indexOf(dnNormalize_(advisor.estado)) < 0) {
    return { ok: false, error: "El asesor no existe o no está activo en DOTACION." };
  }
  const record = {
    id: Utilities.getUuid(),
    advisorId: advisor.id,
    advisorName: advisor.nombre,
    advisorSupervisor: advisor.supervisorRaw,
    createdBy: actor,
    category: category,
    objective: objective,
    createdAt: new Date().toISOString(),
    reviewAt: reviewAt.toISOString(),
    result: "",
    reviewNote: "",
    discipline: "",
    reviewedAt: "",
    reviewedBy: "",
    source: "",
    qualityAlertId: "",
    qualityAudit: null
  };
  const sheet = dnEnsureSheet_(dnSpreadsheet_(), DN_FOLLOWUPS_SHEET_NAME, DN_FOLLOWUP_HEADERS);
  dnAppendObject_(sheet, DN_FOLLOWUP_HEADERS, record);
  return { ok: true, followup: record };
}

function dnUpdateFollowup_(body) {
  const id = dnClean_(body.id, 80);
  const result = dnClean_(body.result, 30);
  const reviewNote = dnClean_(body.reviewNote, 1500);
  const reviewedBy = dnCanonicalSupervisor_(body.reviewedBy);
  const discipline = dnClean_(body.discipline, 80);
  if (!id || ["Mejoró", "No Mejoró"].indexOf(result) < 0 || !reviewNote || !DN_SUPERVISORS.includes(reviewedBy)) {
    return { ok: false, error: "Completa el resultado, la anotación y el supervisor que revisa." };
  }
  const canonicalDiscipline = DN_DISCIPLINES.find(function (value) { return dnNormalize_(value) === dnNormalize_(discipline); });
  if (result === "No Mejoró" && !canonicalDiscipline) {
    return { ok: false, error: "Selecciona una medida disciplinaria válida para No Mejoró." };
  }

  const sheet = dnEnsureSheet_(dnSpreadsheet_(), DN_FOLLOWUPS_SHEET_NAME, DN_FOLLOWUP_HEADERS);
  const found = dnFindRecord_(sheet, DN_FOLLOWUP_HEADERS, id);
  if (!found) return { ok: false, error: "No se encontró el seguimiento." };
  if (found.record.result) return { ok: false, error: "Este seguimiento ya fue revisado y no puede cerrarse de nuevo." };

  const updated = Object.assign({}, found.record, {
    result: result,
    reviewNote: reviewNote,
    discipline: result === "No Mejoró" ? canonicalDiscipline : "",
    reviewedAt: new Date().toISOString(),
    reviewedBy: reviewedBy
  });
  dnWriteObject_(sheet, DN_FOLLOWUP_HEADERS, found.rowNumber, updated);

  if (updated.qualityAlertId) {
    const alertSheet = dnEnsureSheet_(dnSpreadsheet_(), DN_ALERTS_SHEET_NAME, DN_ALERT_HEADERS);
    const alertFound = dnFindRecord_(alertSheet, DN_ALERT_HEADERS, updated.qualityAlertId);
    if (alertFound) {
      const closed = Object.assign({}, alertFound.record, {
        status: "closed",
        closedAt: updated.reviewedAt,
        result: updated.result
      });
      dnWriteObject_(alertSheet, DN_ALERT_HEADERS, alertFound.rowNumber, closed);
    }
  }
  return { ok: true, followup: updated };
}

function dnCreateQualityCommitment_(body) {
  const alertId = dnClean_(body.alertId, 100);
  const actor = dnCanonicalSupervisor_(body.supervisor);
  const reviewAt = new Date(body.reviewAt);
  const objective = dnClean_(body.objective, 1500);
  if (!alertId || !DN_SUPERVISORS.includes(actor) || !objective ||
      isNaN(reviewAt.getTime()) || reviewAt.getTime() <= Date.now()) {
    return { ok: false, error: "Indica un objetivo, un supervisor y una fecha futura de revisión." };
  }

  const alertSheet = dnEnsureSheet_(dnSpreadsheet_(), DN_ALERTS_SHEET_NAME, DN_ALERT_HEADERS);
  const found = dnFindRecord_(alertSheet, DN_ALERT_HEADERS, alertId);
  if (!found) return { ok: false, error: "No se encontró la alerta de calidad." };
  const alert = found.record;
  if (String(alert.supervisor || "") !== actor && !(actor === "Ulises Rojas" && String(alert.status) === "unassigned")) {
    return { ok: false, error: "Esta alerta no está asignada a tu supervisión." };
  }
  if (String(alert.status) !== "pending" && String(alert.status) !== "unassigned") {
    return { ok: false, error: "La alerta ya fue atendida o no está disponible para otro compromiso." };
  }

  const now = new Date().toISOString();
  const followupId = Utilities.getUuid();
  const auditSummary = [
    "Alerta automática de calidad.",
    "Monitor: " + (alert.monitor || "—"),
    "Fecha de llamada: " + (alert.callDate || "—"),
    "Fecha de evaluación: " + (alert.callEvaluationDate || "—"),
    "SN: " + (alert.sn || "—"),
    "Número: " + (alert.callNumber || "—"),
    "Categoría: " + (alert.errorCategory || "—"),
    "Detalle: " + (alert.errorDetail || "—")
  ].join("\n");
  const followup = {
    id: followupId,
    advisorId: alert.advisorId || ("quality-" + alert.id),
    advisorName: alert.advisorName || "Asesor no identificado",
    advisorSupervisor: alert.advisorSupervisor || actor,
    createdBy: actor,
    category: "Calidad",
    objective: auditSummary + "\n\nCompromiso del supervisor:\n" + objective,
    createdAt: now,
    reviewAt: reviewAt.toISOString(),
    result: "",
    reviewNote: "",
    discipline: "",
    reviewedAt: "",
    reviewedBy: "",
    source: "quality-alert",
    qualityAlertId: alert.id,
    qualityAudit: {
      monitor: alert.monitor,
      callDate: alert.callDate,
      evaluationDate: alert.callEvaluationDate,
      sn: alert.sn,
      callNumber: alert.callNumber,
      errorCategory: alert.errorCategory,
      errorDetail: alert.errorDetail
    }
  };
  const followupSheet = dnEnsureSheet_(dnSpreadsheet_(), DN_FOLLOWUPS_SHEET_NAME, DN_FOLLOWUP_HEADERS);
  dnAppendObject_(followupSheet, DN_FOLLOWUP_HEADERS, followup);
  const updatedAlert = Object.assign({}, alert, {
    status: "committed",
    commitmentId: followupId,
    attendedAt: now,
    attendedBy: actor
  });
  dnWriteObject_(alertSheet, DN_ALERT_HEADERS, found.rowNumber, updatedAlert);
  const safeAlert = Object.assign({}, updatedAlert);
  delete safeAlert.dni;
  return { ok: true, followup: followup, alert: safeAlert };
}

function dnInstallQualityTrigger() {
  dnSetupQualityTabs_();
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === "monitorCalidadDN") ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger("monitorCalidadDN").timeBased().everyMinutes(5).create();
  Logger.log("Monitor de calidad instalado: revisión cada 5 minutos.");
}

function monitorCalidadDN() {
  const result = dnRunQualityMonitor_();
  Logger.log(JSON.stringify(result));
  return result;
}

function dnTestQualitySource() {
  const bytes = dnDownloadQualityWorkbook_();
  Logger.log("SharePoint XLSX recibido: " + bytes.length + " bytes.");
  const tempId = dnConvertXlsxToSheet_(bytes);
  try {
    const sheet = SpreadsheetApp.openById(tempId).getSheetByName(DN_QUALITY_SHEET_NAME);
    if (!sheet) throw new Error("No se encontró " + DN_QUALITY_SHEET_NAME + " después de convertir el libro.");
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
    Logger.log("Hoja encontrada: " + DN_QUALITY_SHEET_NAME + ". Filas: " + sheet.getLastRow() + ". Columnas: " + sheet.getLastColumn());
    Logger.log("Encabezados principales: " + JSON.stringify([headers[0], headers[1], headers[4], headers[9], headers[14], headers[16], headers[20], headers[27], headers[31]]));
    return { ok: true, bytes: bytes.length, rows: sheet.getLastRow(), columns: sheet.getLastColumn() };
  } finally {
    dnDeleteTempFile_(tempId);
  }
}
