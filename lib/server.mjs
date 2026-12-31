import { get, list, put } from "@vercel/blob";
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

export function checkApiAccess(request) {
  if (process.env.ENABLE_APP_API !== "true") {
    return json({ error: "API deshabilitada. Actívala solo después de proteger el sitio y sus funciones." }, 503);
  }
  const allowedOrigin = process.env.APP_ALLOWED_ORIGIN;
  if (!allowedOrigin) return json({ error: "Falta configurar APP_ALLOWED_ORIGIN." }, 503);
  const origin = request.headers.get("origin");
  if (origin && origin !== allowedOrigin) return json({ error: "Origen no autorizado." }, 403);
  return null;
}

async function readAdvisorsFromSharePoint() {
  const shareUrl = process.env.SHAREPOINT_DOTA_DOWNLOAD_URL;
  if (!shareUrl) throw new Error("Falta configurar SHAREPOINT_DOTA_DOWNLOAD_URL en Vercel.");

  let url;
  try {
    url = new URL(shareUrl);
  } catch {
    throw new Error("SHAREPOINT_DOTA_DOWNLOAD_URL no es una URL válida.");
  }
  if (url.protocol !== "https:") throw new Error("El enlace de SharePoint debe utilizar HTTPS.");
  if (!url.searchParams.has("download")) url.searchParams.set("download", "1");

  const response = await fetch(url, {
    redirect: "follow",
    headers: { Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/octet-stream,*/*" },
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) {
    throw new Error("SharePoint no entregó el libro (HTTP " + response.status + "). Revisa el enlace de descarga.");
  }

  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > MAX_WORKBOOK_BYTES) throw new Error("El libro supera el límite de lectura configurado.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_WORKBOOK_BYTES) throw new Error("El archivo descargado está vacío o supera el límite permitido.");
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error("SharePoint devolvió una página del visor, no un XLSX. Configura un enlace de descarga directa.");
  }

  let workbook;
  try {
    workbook = XLSX.read(bytes, { type: "buffer", cellDates: false, dense: true });
  } catch {
    throw new Error("No se pudo interpretar el archivo Excel recibido desde SharePoint.");
  }

  const sheet = workbook.Sheets.DOTA;
  if (!sheet) throw new Error("No se encontró la pestaña DOTA en el libro configurado.");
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
    usuario: findColumn(headers, "USUARIO"),
    nombre: findColumn(headers, "Apellidos y Nombres"),
    estado: findColumn(headers, "Estado"),
    supervisor: findColumn(headers, "Supervisor"),
    nuevaBase: findColumn(headers, "Nueva Base"),
  };
  if (Object.values(columns).some((index) => index < 0)) {
    throw new Error("Falta una columna requerida en DOTA. Se necesitan USUARIO, Apellidos y Nombres, Estado, Supervisor y Nueva Base.");
  }

  const advisors = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const usuario = clean(row[columns.usuario], 120);
    const nombre = clean(row[columns.nombre], 180);
    if (!usuario || !nombre) continue;
    advisors.push({
      id: usuario,
      usuario,
      nombre,
      estado: clean(row[columns.estado], 60),
      supervisor: clean(row[columns.supervisor], 120),
      nuevaBase: clean(row[columns.nuevaBase], 120),
      base: clean(row[columns.nuevaBase], 120),
    });
  }
  if (!advisors.length) throw new Error("La hoja DOTA no contiene asesores debajo de sus encabezados.");
  return advisors;
}

export async function getAdvisors({ refresh = false } = {}) {
  if (!refresh && advisorsCache.data && advisorsCache.expiresAt > Date.now()) return advisorsCache.data;
  const data = await readAdvisorsFromSharePoint();
  advisorsCache = { data, expiresAt: Date.now() + 90_000 };
  return data;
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

export async function createFollowup(request) {
  const parsed = await readJsonBody(request);
  if (parsed.error) return parsed.error;
  const body = parsed.body;

  const advisorId = clean(body.advisorId, 120);
  const createdBy = clean(body.createdBy, 120);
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

export async function updateFollowup(request, followupId) {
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
  const reviewedBy = clean(body.reviewedBy, 120);
  const discipline = clean(body.discipline, 80);
  if (!["Mejoró", "No Mejoró"].includes(result) || !reviewNote || !SUPERVISORS.has(reviewedBy)) {
    return json({ error: "Completa el resultado, la anotación y el supervisor que revisa." }, 400);
  }
  if (result === "No Mejoró" && !DISCIPLINES.has(discipline)) {
    return json({ error: "Selecciona una medida disciplinaria válida para No Mejoró." }, 400);
  }

  const updated = {
    ...existing,
    result,
    reviewNote,
    discipline: result === "No Mejoró" ? discipline : "",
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
