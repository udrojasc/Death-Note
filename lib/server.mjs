import { get, list, put } from "@vercel/blob";
import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import * as XLSX from "xlsx";

export const SUPERVISORS = new Set([
  "Frank Carrion",
  "Yudy Cordova",
  "Josue Antuares",
  "Ulises Rojas",
]);
export const CATEGORIES = new Set([
  "Retención",
  "Contacto efectivo",
  "Adherencia",
  "Ventas",
  "APEX",
  "Penalidades",
  "Faltas y Tardanzas",
  "Calidad",
  "TNPS",
]);
export const DISCIPLINES = new Set(["Llamado de Atención", "Suspensión", "Baja"]);

const MAX_BODY_CHARS = 20_000;
const MAX_WORKBOOK_BYTES = 25 * 1024 * 1024;
let advisorsCache = { expiresAt: 0, data: null };

export function json(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

export function clean(value, maxLength = 1500) {
  return String(value ?? "").trim().slice(0, maxLength);
}

export function normalize(value) {
  return String(value ?? "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function isActive(status) {
  return ["activo", "ojt"].includes(normalize(status));
}

export function checkApiOrigin(request) {
  if (process.env.ENABLE_APP_API !== "true") {
    return json({ error: "API deshabilitada. Configura el acceso protegido antes de activarla." }, 503);
  }
  const allowedOrigin = process.env.APP_ALLOWED_ORIGIN;
  if (!allowedOrigin) return json({ error: "Falta configurar APP_ALLOWED_ORIGIN." }, 503);
  const origin = request.headers.get("origin");
  if (origin && origin !== allowedOrigin) return json({ error: "Origen no autorizado." }, 403);
  return null;
}

function readCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  const entry = raw.split(";").map((part) => part.trim()).find((part) => part.startsWith(name + "="));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : "";
}

function signSession(payload) {
  const secret = process.env.APP_SESSION_SECRET || "";
  if (secret.length < 32) throw new Error("APP_SESSION_SECRET debe tener al menos 32 caracteres.");
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return encoded + "." + signature;
}

export function getSupervisorSession(request) {
  const token = readCookie(request, "dn_session");
  const secret = process.env.APP_SESSION_SECRET || "";
  if (!token || secret.length < 32) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const expected = createHmac("sha256", secret).update(parts[0]).digest();
  let supplied;
  try { supplied = Buffer.from(parts[1], "base64url"); } catch { return null; }
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (!SUPERVISORS.has(payload.supervisor) || !Number.isFinite(payload.exp) || payload.exp <= Date.now()) return null;
    return { supervisor: payload.supervisor, expiresAt: payload.exp };
  } catch {
    return null;
  }
}

export function loginSupervisor(request) {
  const denied = checkApiOrigin(request);
  if (denied) return denied;
  return readJsonBody(request).then(({ body, error }) => {
    if (error) return error;
    const supervisor = clean(body.supervisor, 120);
    const password = String(body.password || "");
    if (!SUPERVISORS.has(supervisor) || password.length < 1) return json({ error: "Credenciales no válidas." }, 401);
    let credentials;
    try { credentials = JSON.parse(process.env.SUPERVISOR_PASSWORDS_JSON || "{}"); }
    catch { return json({ error: "SUPERVISOR_PASSWORDS_JSON no contiene un JSON válido." }, 503); }
    const entry = credentials[supervisor];
    if (!entry || !entry.salt || !entry.hash) return json({ error: "Falta configurar la contraseña de este supervisor." }, 503);
    let actual;
    try { actual = scryptSync(password, String(entry.salt), 64); }
    catch { return json({ error: "No se pudo validar la contraseña." }, 500); }
    const expected = Buffer.from(String(entry.hash), "hex");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return json({ error: "Credenciales no válidas." }, 401);
    const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
    const token = signSession({ supervisor, exp: expiresAt });
    return json(
      { supervisor, expiresAt },
      200,
      { "Set-Cookie": "dn_session=" + encodeURIComponent(token) + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200" }
    );
  });
}

export function currentSupervisorSession(request) {
  const denied = checkApiOrigin(request);
  if (denied) return denied;
  const session = getSupervisorSession(request);
  return session ? json({ supervisor: session.supervisor, expiresAt: session.expiresAt }) : json({ error: "Sesión no iniciada." }, 401);
}

export function logoutSupervisor(request) {
  const denied = checkApiOrigin(request);
  if (denied) return denied;
  return json({ ok: true }, 200, { "Set-Cookie": "dn_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0" });
}

export function checkApiAccess(request) {
  const denied = checkApiOrigin(request);
  if (denied) return denied;
  if (!getSupervisorSession(request)) return json({ error: "Sesión no válida o expirada." }, 401);
  return null;
}

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";
let graphTokenCache = { token: "", expiresAt: 0 };

async function getGraphAccessToken() {
  const tenantId = process.env.MS_TENANT_ID;
  const clientId = process.env.MS_CLIENT_ID;
  const clientSecret = process.env.MS_CLIENT_SECRET;
  if (!tenantId || !clientId || !clientSecret) {
    throw new Error("Falta configurar MS_TENANT_ID, MS_CLIENT_ID y MS_CLIENT_SECRET en Vercel.");
  }
  if (graphTokenCache.token && graphTokenCache.expiresAt > Date.now() + 60_000) {
    return graphTokenCache.token;
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials",
  });
  const response = await fetch(
    "https://login.microsoftonline.com/" + encodeURIComponent(tenantId) + "/oauth2/v2.0/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(20_000),
    }
  );
  if (!response.ok) throw new Error("Microsoft Entra no entregó un token válido. Revisa la aplicación y sus permisos.");
  const tokenData = await response.json();
  if (!tokenData.access_token) throw new Error("Microsoft Entra respondió sin un token de acceso.");
  graphTokenCache = {
    token: tokenData.access_token,
    expiresAt: Date.now() + Math.max(60, Number(tokenData.expires_in) || 3600) * 1000,
  };
  return graphTokenCache.token;
}

async function graphGet(url, token) {
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    redirect: "follow",
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) {
    if (response.status === 403) throw new Error("Microsoft Graph denegó la lectura. Revisa el permiso Sites.Selected y el acceso de lectura concedido al sitio DOTA.");
    if (response.status === 404) throw new Error("Microsoft Graph no encontró el sitio o el archivo DOTA configurado.");
    if (response.status === 401) throw new Error("Microsoft Graph rechazó la autenticación. Revisa las credenciales de la aplicación.");
    throw new Error("Microsoft Graph no pudo completar la lectura (HTTP " + response.status + ").");
  }
  return response;
}

function normalizeFileStem(value) {
  return normalize(value).replace(/\.(xlsx|xlsm|xls)$/i, "").replace(/\s+/g, " ");
}

async function readDotaFileFromGraph() {
  const token = await getGraphAccessToken();
  const siteHost = process.env.SHAREPOINT_SITE_HOST || "partnerservicepe-my.sharepoint.com";
  const sitePath = process.env.SHAREPOINT_SITE_PATH || "/personal/operacion2_partnerservicepe_onmicrosoft_com";
  const fileName = process.env.SHAREPOINT_DOTA_FILE_NAME || "DOTACION PREVENTIVA POSTPAGO";
  if (!sitePath.startsWith("/")) throw new Error("SHAREPOINT_SITE_PATH debe comenzar con /.");

  const siteUrl = GRAPH_BASE + "/sites/" + siteHost + ":" + sitePath + "?$select=id";
  const siteResponse = await graphGet(siteUrl, token);
  const site = await siteResponse.json();
  if (!site.id) throw new Error("Microsoft Graph no devolvió el identificador del sitio de DOTA.");

  const searchUrl = GRAPH_BASE + "/sites/" + site.id +
    "/drive/root/search(q='" + encodeURIComponent(fileName) +
    "')?$select=id,name,size,eTag,lastModifiedDateTime,parentReference,file&$top=100";
  const searchResponse = await graphGet(searchUrl, token);
  const searchData = await searchResponse.json();
  const wanted = normalizeFileStem(fileName);
  const matches = (searchData.value || []).filter((item) =>
    item.file && normalizeFileStem(item.name) === wanted && item.id && item.parentReference?.driveId
  );
  if (!matches.length) throw new Error("No se encontró el archivo '" + fileName + "' en el sitio de SharePoint configurado.");
  matches.sort((a, b) => String(b.lastModifiedDateTime || "").localeCompare(String(a.lastModifiedDateTime || "")));
  const item = matches[0];

  const contentUrl = GRAPH_BASE + "/drives/" + encodeURIComponent(item.parentReference.driveId) +
    "/items/" + encodeURIComponent(item.id) + "/content";
  const contentResponse = await fetch(contentUrl, {
    headers: { Authorization: "Bearer " + token },
    redirect: "follow",
    signal: AbortSignal.timeout(30_000),
  });
  if (!contentResponse.ok) {
    if (contentResponse.status === 403) throw new Error("La aplicación no tiene permiso para descargar el libro DOTA.");
    throw new Error("No se pudo descargar el libro DOTA desde Microsoft Graph (HTTP " + contentResponse.status + ").");
  }

  const declaredLength = Number(contentResponse.headers.get("content-length") || 0);
  if (declaredLength > MAX_WORKBOOK_BYTES) throw new Error("El libro DOTA supera el límite de lectura configurado.");
  const bytes = Buffer.from(await contentResponse.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_WORKBOOK_BYTES) throw new Error("El libro DOTA está vacío o supera el límite permitido.");
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error("Microsoft Graph no devolvió un XLSX válido para la hoja DOTA.");
  }
  return {
    bytes,
    sourceModifiedAt: item.lastModifiedDateTime || "",
    sourceETag: item.eTag || "",
  };
}

function parseDotaAdvisors(bytes) {
  let workbook;
  try {
    workbook = bytes && Array.isArray(bytes.SheetNames)
      ? bytes
      : XLSX.read(bytes, { type: "buffer", cellDates: false, dense: true });
  } catch {
    throw new Error("No se pudo interpretar el archivo Excel o CSV recibido desde la fuente de dotación.");
  }

  const sheetName = workbook.SheetNames?.[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : null;
  if (!sheet) throw new Error("No se encontró una hoja de datos en la exportación de Google Sheets.");
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "" });
  const findColumn = (headers, name) => headers.findIndex((value) => normalize(value) === normalize(name));
  let headerIndex = -1;
  let headers = [];
  for (let i = 0; i < Math.min(rows.length, 15); i += 1) {
    const candidate = rows[i].map((value) => String(value ?? "").trim());
    if (findColumn(candidate, "USUARIO") >= 0 && findColumn(candidate, "Apellidos y Nombres") >= 0) {
      headerIndex = i;
      headers = candidate;
      break;
    }
  }
  if (headerIndex < 0) throw new Error("No se localizaron los encabezados USUARIO y Apellidos y Nombres en DOTA.");

  const columns = {
    documento: findColumn(headers, "N. Doc"),
    tipoDocumento: findColumn(headers, "Tipo. Doc"),
    usuario: findColumn(headers, "USUARIO"),
    nombre: findColumn(headers, "Apellidos y Nombres"),
    estado: findColumn(headers, "Estado"),
    supervisor: findColumn(headers, "Supervisor"),
    nuevaBase: findColumn(headers, "Nueva Base"),
  };
  const requiredColumns = ["documento", "usuario", "nombre", "estado", "supervisor", "nuevaBase"];
  if (requiredColumns.some((key) => columns[key] < 0)) {
    throw new Error("Falta una columna requerida en DOTA. Se necesitan N. Doc, USUARIO, Apellidos y Nombres, Estado, Supervisor y Nueva Base.");
  }

  const advisors = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const usuario = clean(row[columns.usuario], 120);
    const nombre = clean(row[columns.nombre], 180);
    const nuevaBase = clean(row[columns.nuevaBase], 120);
    if (!usuario || !nombre) continue;

    // DOTACION concatena DOTA, Bajas y Dota estructura. Las filas de
    // "Dota estructura" no comparten el esquema de DOTA y pueden traer
    // un teléfono en la posición N (Nueva Base). No deben convertirse
    // en asesores ni contaminar el selector de bases.
    const baseDigits = nuevaBase.replace(/\D/g, "");
    if (baseDigits.length >= 7 && /^\+?[\d\s().-]+$/.test(nuevaBase)) continue;

    advisors.push({
      id: usuario,
      dni: clean(row[columns.documento], 30).replace(/\D/g, ""),
      tipoDocumento: columns.tipoDocumento >= 0 ? clean(row[columns.tipoDocumento], 30) : "",
      usuario,
      nombre,
      estado: clean(row[columns.estado], 60),
      supervisor: clean(row[columns.supervisor], 120),
      nuevaBase,
      base: nuevaBase,
    });
  }
  if (!advisors.length) throw new Error("La hoja DOTA no contiene asesores debajo de sus encabezados.");
  return advisors;
}

const GOOGLE_SHEETS_CSV_URL = "https://docs.google.com/spreadsheets/d/1i3UC_XWS3ULTLjMVckn0c8o-tOT_XfLPuhhHS9BvWO0/export?format=csv&gid=525141950";

async function readAdvisorsFromGoogleSheets() {
  const response = await fetch(GOOGLE_SHEETS_CSV_URL, {
    headers: { Accept: "text/csv,text/plain,*/*" },
    redirect: "follow",
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) {
    throw new Error("No se pudo leer la dotación desde Google Sheets (HTTP " + response.status + ").");
  }
  const csv = await response.text();
  if (!csv || !csv.includes("USUARIO") || !csv.includes("Apellidos y Nombres")) {
    throw new Error("Google Sheets no devolvió un CSV de dotación válido.");
  }
  let workbook;
  try {
    workbook = XLSX.read(csv, { type: "string", raw: false });
  } catch {
    throw new Error("No se pudo interpretar la exportación CSV de Google Sheets.");
  }
  return {
    advisors: parseDotaAdvisors(workbook),
    sourceModifiedAt: response.headers.get("last-modified") || "",
    sourceETag: response.headers.get("etag") || "",
  };
}

async function readAdvisorsFromSharePoint() {
  return readAdvisorsFromGoogleSheets();
}

export async function getAdvisors({ refresh = false } = {}) {
  if (!refresh && advisorsCache.data && advisorsCache.expiresAt > Date.now()) return advisorsCache.data;
  const source = await readAdvisorsFromSharePoint();
  advisorsCache = {
    data: source.advisors,
    expiresAt: Date.now() + 90_000,
    syncedAt: new Date().toISOString(),
    sourceModifiedAt: source.sourceModifiedAt,
    sourceETag: source.sourceETag,
  };
  return advisorsCache.data;
}

export function getAdvisorsSyncInfo() {
  return {
    syncedAt: advisorsCache.syncedAt || "",
    sourceModifiedAt: advisorsCache.sourceModifiedAt || "",
    sourceETag: advisorsCache.sourceETag || "",
  };
}

async function readBlobJson(pathname) {
  const blob = await get(pathname, { access: "private" });
  if (!blob) return null;
  const content = await new Response(blob.stream).text();
  return JSON.parse(content);
}

export async function getFollowups() {
  const metadata = [];
  let cursor;
  let hasMore = true;
  while (hasMore) {
    const page = await list({ prefix: "followups/", limit: 1000, cursor });
    metadata.push(...page.blobs);
    hasMore = page.hasMore;
    cursor = page.cursor;
  }
  const rows = await Promise.all(metadata.map((blob) => readBlobJson(blob.pathname)));
  return rows.filter(Boolean).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

async function readJsonBody(request) {
  const bodyText = await request.text();
  if (bodyText.length > MAX_BODY_CHARS) return { error: json({ error: "La solicitud supera el tamaño permitido." }, 413) };
  try {
    return { body: JSON.parse(bodyText) };
  } catch {
    return { error: json({ error: "El cuerpo JSON no es válido." }, 400) };
  }
}

export async function createFollowup(request, authenticatedSupervisor = "") {
  const parsed = await readJsonBody(request);
  if (parsed.error) return parsed.error;
  const body = parsed.body;

  const advisorId = clean(body.advisorId, 120);
  const createdBy = clean(authenticatedSupervisor || body.createdBy, 120);
  const category = clean(body.category, 80);
  const objective = clean(body.objective, 1500);
  const reviewAt = new Date(body.reviewAt);
  if (!advisorId || !SUPERVISORS.has(createdBy) || !CATEGORIES.has(category) || !objective) {
    return json({ error: "Faltan campos obligatorios o contienen valores no permitidos." }, 400);
  }
  if (Number.isNaN(reviewAt.getTime()) || reviewAt.getTime() <= Date.now()) {
    return json({ error: "La fecha de revisión debe ser válida y futura." }, 400);
  }

  const advisors = await getAdvisors();
  const advisor = advisors.find((item) => String(item.id) === advisorId);
  if (!advisor || !isActive(advisor.estado)) return json({ error: "El asesor no existe o no está activo en DOTA." }, 400);

  const id = crypto.randomUUID();
  const record = {
    id,
    advisorId: advisor.id,
    advisorName: advisor.nombre,
    advisorSupervisor: advisor.supervisor,
    createdBy,
    category,
    objective,
    createdAt: new Date().toISOString(),
    reviewAt: reviewAt.toISOString(),
    result: "",
    reviewNote: "",
    discipline: "",
    reviewedAt: "",
    reviewedBy: "",
  };

  await put("followups/" + id + ".json", JSON.stringify(record), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
  });
  return json({ followup: record }, 201);
}

export async function updateFollowup(request, followupId, authenticatedSupervisor = "") {
  const id = clean(followupId, 80);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Identificador de seguimiento no válido." }, 400);
  const pathname = "followups/" + id + ".json";
  const existing = await readBlobJson(pathname);
  if (!existing) return json({ error: "No se encontró el seguimiento." }, 404);
  if (existing.result) return json({ error: "Este seguimiento ya fue revisado y no puede cerrarse de nuevo." }, 409);

  const parsed = await readJsonBody(request);
  if (parsed.error) return parsed.error;
  const body = parsed.body;
  const result = clean(body.result, 30);
  const reviewNote = clean(body.reviewNote, 1500);
  const reviewedBy = clean(authenticatedSupervisor || body.reviewedBy, 120);
  const discipline = clean(body.discipline, 80);
  if (!["Mejoró", "No Mejoró"].includes(result) || !reviewNote || !SUPERVISORS.has(reviewedBy)) {
    return json({ error: "Completa el resultado, la anotación y el supervisor que revisa." }, 400);
  }
  const canonicalDiscipline = [...DISCIPLINES].find((value) => normalize(value) === normalize(discipline));
  if (result === "No Mejoró" && !canonicalDiscipline) {
    return json({ error: "Selecciona una medida disciplinaria válida para No Mejoró." }, 400);
  }

  const updated = {
    ...existing,
    result,
    reviewNote,
    discipline: result === "No Mejoró" ? canonicalDiscipline : "",
    reviewedAt: new Date().toISOString(),
    reviewedBy,
  };
  await put(pathname, JSON.stringify(updated), {
    access: "private",
    contentType: "application/json",
    allowOverwrite: true,
  });
  return json({ followup: updated });
}

export function serverError(error) {
  console.error("Seguimiento API error:", error?.message || "unknown");
  return json({ error: "No se pudo completar la operación. Revisa la configuración del servicio." }, 500);
}
