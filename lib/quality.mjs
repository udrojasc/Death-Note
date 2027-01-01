import { createHash } from "node:crypto";
import { get, list, put } from "@vercel/blob";
import * as XLSX from "xlsx";
import { getAdvisors, normalize, clean, SUPERVISORS } from "./server.mjs";

const SOURCE_ENV = "QUALITY_WORKBOOK_DOWNLOAD_URL";
const STATE_PATH = "quality-monitor/state.json";
const ALERT_PREFIX = "quality-alerts/";
const MAX_WORKBOOK_BYTES = 100 * 1024 * 1024;
const DEFAULT_SCAN_ROWS = 5000;

function jsonSafe(value, fallback = "") {
  return String(value == null ? fallback : value).trim();
}

function normalizeDni(value) {
  return String(value == null ? "" : value).replace(/\D/g, "");
}

function dateValue(value) {
  if (value == null || value === "") return "";
  if (typeof value === "number" && Number.isFinite(value)) {
    const parts = XLSX.SSF.parse_date_code(value);
    if (parts) {
      const pad = (n) => String(n).padStart(2, "0");
      return parts.y + "-" + pad(parts.m) + "-" + pad(parts.d);
    }
  }
  return String(value).trim();
}

function canonicalSupervisor(value) {
  const key = normalize(value);
  for (const supervisor of SUPERVISORS) {
    if (normalize(supervisor) === key) return supervisor;
  }
  const aliases = [
    { supervisor: "Frank Carrion", tokens: ["frank", "carrion"] },
    { supervisor: "Yudy Cordova", tokens: ["yudy", "cordova"] },
    { supervisor: "Josue Antuares", tokens: ["josue", "antuares"] },
    { supervisor: "Ulises Rojas", tokens: ["ulises", "rojas"] },
  ];
  const matched = aliases.find((item) => item.tokens.every((token) => key.includes(token)));
  return matched ? matched.supervisor : "";
}

async function readPrivateJson(pathname) {
  const blob = await get(pathname, { access: "private" });
  if (!blob) return null;
  const body = await new Response(blob.stream).text();
  return JSON.parse(body);
}

async function writePrivateJson(pathname, value) {
  await put(pathname, JSON.stringify(value), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
  });
}

function stableUuid(value) {
  const chars = createHash("sha256").update(String(value)).digest("hex").slice(0, 32).split("");
  chars[12] = "5";
  chars[16] = ((parseInt(chars[16], 16) & 3) | 8).toString(16);
  const hex = chars.join("");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
}

function alertPath(sourceId) {
  return ALERT_PREFIX + createHash("sha256").update(String(sourceId)).digest("hex") + ".json";
}

function publicAlert(alert) {
  if (!alert) return null;
  const { dni, ...safe } = alert;
  return safe;
}

async function getAuditWorkbook() {
  const configuredUrl = process.env[SOURCE_ENV];
  if (!configuredUrl) throw new Error("Falta configurar QUALITY_WORKBOOK_DOWNLOAD_URL en Vercel.");
  const url = new URL(configuredUrl);
  if (!url.searchParams.has("download")) url.searchParams.set("download", "1");

  const response = await fetch(url, {
    headers: { Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/octet-stream,*/*" },
    redirect: "follow",
    signal: AbortSignal.timeout(240_000),
  });
  if (!response.ok) throw new Error("SharePoint no pudo entregar el libro de calidad (HTTP " + response.status + ").");

  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > MAX_WORKBOOK_BYTES) throw new Error("El libro de calidad supera el límite de 100 MB configurado.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_WORKBOOK_BYTES) throw new Error("El libro de calidad está vacío o supera el límite de 100 MB.");
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error("SharePoint no devolvió un XLSX descargable. La URL debe permitir descarga anónima con download=1.");
  }
  return { bytes, sourceETag: response.headers.get("etag") || "", sourceLastModified: response.headers.get("last-modified") || "" };
}

function getQualityRows(bytes) {
  const scanRows = Math.max(100, Math.min(20_000, Number(process.env.QUALITY_SCAN_MAX_ROWS) || DEFAULT_SCAN_ROWS));
  const workbook = XLSX.read(bytes, {
    type: "buffer",
    dense: true,
    cellDates: false,
    sheetRows: scanRows + 1,
  });
  const wantedSheet = normalize("DATA PREVENTIVA POST");
  const sheetName = (workbook.SheetNames || []).find((name) => normalize(name) === wantedSheet);
  if (!sheetName) throw new Error("No se encontró la hoja DATA PREVENTIVA POST en el libro de calidad.");

  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "" });
  if (!rows.length) throw new Error("La hoja DATA PREVENTIVA POST no contiene encabezados.");

  const headers = rows[0].map((value) => normalize(value));
  const expected = [
    [0, ["id"]],
    [1, ["monitor_calidad"]],
    [4, ["dni_asesor"]],
    [9, ["fecha_correcta_evaluacion"]],
    [14, ["fecha_llamada"]],
    [16, ["sn"]],
    [20, ["numero", "umero"]],
    [27, ["motino_no_retenido_consolidado", "motivo_no_retenido_consolidado"]],
    [31, ["motivo_no_retenido_asesor"]],
  ];
  for (const [index, aliases] of expected) {
    const actual = headers[index] || "";
    if (!aliases.includes(actual)) {
      throw new Error("Estructura inesperada en DATA PREVENTIVA POST: columna " + String.fromCharCode(65 + index) + " contiene '" + actual + "'.");
    }
  }
  return rows.slice(1);
}

async function createAlertFromRow(row, advisorsByDni) {
  const sourceId = jsonSafe(row[0]);
  if (!sourceId) return { created: false, reason: "missing_id" };
  const pathname = alertPath(sourceId);
  const existing = await readPrivateJson(pathname);
  if (existing) return { created: false, reason: "already_seen" };

  const dni = normalizeDni(row[4]);
  const advisor = dni ? advisorsByDni.get(dni) : null;
  const rawSupervisor = advisor?.supervisor || jsonSafe(row[8]);
  const supervisor = canonicalSupervisor(rawSupervisor);
  const now = new Date().toISOString();

  const alert = {
    id: createHash("sha256").update(String(sourceId)).digest("hex"),
    sourceId,
    source: "DATA PREVENTIVA POST",
    monitor: clean(row[1], 180),
    dni,
    advisorId: advisor?.id || "",
    advisorName: advisor?.nombre || clean(row[5], 180) || "Asesor no identificado",
    advisorUser: advisor?.usuario || clean(row[7], 80),
    advisorStatus: advisor?.estado || "",
    advisorBase: advisor?.base || "",
    advisorSupervisor: rawSupervisor,
    supervisor,
    callEvaluationDate: dateValue(row[9]),
    callDate: dateValue(row[14]),
    sn: clean(row[16], 120),
    callNumber: clean(row[20], 120),
    errorCategory: clean(row[27], 500),
    errorDetail: clean(row[31], 2000),
    matchStatus: advisor ? "matched" : "unmatched",
    status: supervisor && advisor ? "pending" : "unassigned",
    commitmentId: "",
    createdAt: now,
    attendedAt: "",
    attendedBy: "",
    closedAt: "",
    result: "",
  };

  await writePrivateJson(pathname, alert);
  return { created: true, id: alert.id, status: alert.status };
}

export async function getQualityAlertsForSupervisor(supervisor) {
  const items = [];
  let cursor;
  let hasMore = true;
  while (hasMore) {
    const page = await list({ prefix: ALERT_PREFIX, limit: 1000, cursor });
    items.push(...page.blobs);
    hasMore = page.hasMore;
    cursor = page.cursor;
  }
  const alerts = await Promise.all(items.map((item) => readPrivateJson(item.pathname)));
  const actor = canonicalSupervisor(supervisor);
  return alerts
    .filter(Boolean)
    .filter((alert) => alert.supervisor === actor || (actor === "Ulises Rojas" && alert.status === "unassigned"))
    .map(publicAlert)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export async function runQualityMonitor() {
  if (process.env.QUALITY_MONITOR_ENABLED !== "true") {
    throw new Error("El monitor de calidad está desactivado. Configura QUALITY_MONITOR_ENABLED=true.");
  }

  const { bytes, sourceETag, sourceLastModified } = await getAuditWorkbook();
  const rows = getQualityRows(bytes);
  const state = await readPrivateJson(STATE_PATH) || {};
  const validRows = rows.filter((row) => jsonSafe(row[0]));
  if (!validRows.length) throw new Error("No hay registros con ID en la parte superior de DATA PREVENTIVA POST.");

  const firstId = jsonSafe(validRows[0][0]);
  if (!state.lastSeenId) {
    await writePrivateJson(STATE_PATH, {
      lastSeenId: firstId,
      initializedAt: new Date().toISOString(),
      lastCheckedAt: new Date().toISOString(),
      sourceETag,
      sourceLastModified,
    });
    return { mode: "baseline", created: 0, message: "Línea base inicial registrada; no se importó el histórico.", topId: firstId };
  }

  const cursorIndex = validRows.findIndex((row) => jsonSafe(row[0]) === String(state.lastSeenId));
  if (cursorIndex < 0) {
    throw new Error("No se encontró el último ID procesado dentro de las primeras filas inspeccionadas. No se movió el cursor para evitar saltar auditorías; aumenta QUALITY_SCAN_MAX_ROWS.");
  }

  const freshRows = validRows.slice(0, cursorIndex);
  if (!freshRows.length) {
    await writePrivateJson(STATE_PATH, {
      ...state,
      lastCheckedAt: new Date().toISOString(),
      sourceETag,
      sourceLastModified,
    });
    return { mode: "incremental", created: 0, skipped: 0, message: "No hay auditorías nuevas." };
  }

  const advisors = await getAdvisors({ refresh: true });
  const advisorsByDni = new Map();
  for (const advisor of advisors) {
    const key = normalizeDni(advisor.dni);
    if (key && !advisorsByDni.has(key)) advisorsByDni.set(key, advisor);
  }

  let created = 0;
  let skipped = 0;
  const createdIds = [];
  for (const row of freshRows.reverse()) {
    const result = await createAlertFromRow(row, advisorsByDni);
    if (result.created) {
      created += 1;
      createdIds.push(result.id);
    } else {
      skipped += 1;
    }
  }

  await writePrivateJson(STATE_PATH, {
    ...state,
    lastSeenId: firstId,
    lastCheckedAt: new Date().toISOString(),
    sourceETag,
    sourceLastModified,
    lastRunCreated: created,
    lastRunSkipped: skipped,
    lastCreatedIds: createdIds.slice(-50),
  });

  return { mode: "incremental", created, skipped, inspected: freshRows.length, lastSeenId: firstId };
}

export async function createQualityCommitment(alertId, body, actor) {
  const pathname = ALERT_PREFIX + String(alertId) + ".json";
  const alert = await readPrivateJson(pathname);
  if (!alert) return { error: "No se encontró la alerta de calidad.", status: 404 };
  const supervisor = canonicalSupervisor(actor);
  if (alert.supervisor !== supervisor && !(supervisor === "Ulises Rojas" && alert.status === "unassigned")) {
    return { error: "Esta alerta no está asignada a tu supervisión.", status: 403 };
  }
  if (alert.status !== "pending" && alert.status !== "unassigned") {
    return { error: "La alerta ya fue atendida o no está disponible para crear otro compromiso.", status: 409 };
  }
  const advisors = await getAdvisors();
  const matchedAdvisor = advisors.find((item) => String(item.id) === String(alert.advisorId));
  // A quality finding remains actionable even when the adviser has since left or DOTA no longer has the row.
  // Unmatched audits can be committed by the senior supervisor using the audit's own name field.
  const advisor = matchedAdvisor || {
    id: "quality-" + alert.id,
    nombre: alert.advisorName || "Asesor no identificado",
    usuario: alert.advisorUser || "",
    supervisor: alert.advisorSupervisor || "",
    base: alert.advisorBase || "",
  };
  const reviewAt = new Date(body.reviewAt);
  const objective = clean(body.objective, 1500);
  if (!objective || Number.isNaN(reviewAt.getTime()) || reviewAt.getTime() <= Date.now()) {
    return { error: "Indica un objetivo y una fecha futura de revisión.", status: 400 };
  }

  const id = stableUuid("quality-commitment:" + alert.id);
  const followupPath = "followups/" + id + ".json";
  const alreadyCreated = await readPrivateJson(followupPath);
  const now = new Date().toISOString();
  const auditSummary = [
    "Alerta automática de calidad.",
    "Monitor: " + (alert.monitor || "—"),
    "Fecha de llamada: " + (alert.callDate || "—"),
    "Fecha de evaluación: " + (alert.callEvaluationDate || "—"),
    "SN: " + (alert.sn || "—"),
    "Número: " + (alert.callNumber || "—"),
    "Categoría: " + (alert.errorCategory || "—"),
    "Detalle: " + (alert.errorDetail || "—"),
  ].join("\n");

  const followup = {
    id,
    advisorId: advisor.id,
    advisorName: advisor.nombre,
    advisorSupervisor: advisor.supervisor,
    createdBy: supervisor,
    supervisor,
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
      errorDetail: alert.errorDetail,
    },
  };

  if (!alreadyCreated) {
    await put(followupPath, JSON.stringify(followup), {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
    });
  }

  const committedFollowup = alreadyCreated || followup;
  const updatedAlert = {
    ...alert,
    status: committedFollowup.result ? "closed" : "committed",
    commitmentId: id,
    attendedAt: committedFollowup.createdAt || now,
    attendedBy: committedFollowup.createdBy || supervisor,
    closedAt: committedFollowup.reviewedAt || alert.closedAt || "",
    result: committedFollowup.result || alert.result || "",
  };
  await writePrivateJson(pathname, updatedAlert);
  return { followup: committedFollowup, alert: publicAlert(updatedAlert) };
}

export async function closeQualityAlertFromFollowup(followup) {
  if (!followup?.qualityAlertId || !followup?.result) return;
  const pathname = ALERT_PREFIX + String(followup.qualityAlertId) + ".json";
  const alert = await readPrivateJson(pathname);
  if (!alert) return;
  await writePrivateJson(pathname, {
    ...alert,
    status: "closed",
    closedAt: followup.reviewedAt || new Date().toISOString(),
    result: followup.result,
  });
}
