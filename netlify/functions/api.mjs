import { randomUUID } from "node:crypto";
import { getStore } from "@netlify/blobs";
import * as XLSX from "xlsx";

const SUPERVISORS = new Set([
  "Frank Carrion",
  "Yudy Cordova",
  "Josue Antuares",
  "Ulises Rojas",
]);
const CATEGORIES = new Set([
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
const DISCIPLINES = new Set(["Llamado de Atención", "Suspensión", "Baja"]);
const FOLLOWUP_STORE = "preventiva-followups";
const MAX_BODY_CHARS = 20_000;
const MAX_WORKBOOK_BYTES = 25 * 1024 * 1024;
let advisorsCache = { expiresAt: 0, data: null };

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

function clean(value, maxLength = 1500) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function normalize(value) {
  return String(value ?? "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isActive(status) {
  return ["activo", "ojt"].includes(normalize(status));
}

function findColumn(headers, name) {
  const wanted = normalize(name);
  return headers.findIndex((value) => normalize(value) === wanted);
}

async function readAdvisorsFromSharePoint() {
  const shareUrl = process.env.SHAREPOINT_DOTA_DOWNLOAD_URL;
  if (!shareUrl) {
    throw new Error("Falta configurar SHAREPOINT_DOTA_DOWNLOAD_URL en el entorno del servicio.");
  }

  let url;
  try {
    url = new URL(shareUrl);
  } catch {
    throw new Error("SHAREPOINT_DOTA_DOWNLOAD_URL no es una URL válida.");
  }
  if (url.protocol !== "https:") {
    throw new Error("El enlace de SharePoint debe utilizar HTTPS.");
  }
  if (!url.searchParams.has("download")) url.searchParams.set("download", "1");

  const response = await fetch(url, {
    redirect: "follow",
    headers: {
      Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/octet-stream,*/*",
    },
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) {
    throw new Error("SharePoint no entregó el libro (HTTP " + response.status + "). Revisa que el enlace permita descargar el archivo.");
  }

  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > MAX_WORKBOOK_BYTES) {
    throw new Error("El libro supera el límite de lectura configurado.");
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_WORKBOOK_BYTES) {
    throw new Error("El archivo descargado está vacío o supera el límite de lectura.");
  }
  // XLSX is a ZIP container. Reject the Office viewer HTML page rather than parsing it as a workbook.
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error("El enlace entregó una página web, no el archivo XLSX. Configura en SHAREPOINT_DOTA_DOWNLOAD_URL un enlace de descarga directa del libro DOTA.");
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
      // This API field is intentionally mapped from column J (Nueva Base), not K (Base).
      base: clean(row[columns.nuevaBase], 120),
    });
  }
  if (!advisors.length) throw new Error("La hoja DOTA se leyó, pero no contiene asesores debajo de sus encabezados.");
  return advisors;
}

async function getAdvisors({ refresh = false } = {}) {
  if (!refresh && advisorsCache.data && advisorsCache.expiresAt > Date.now()) {
    return advisorsCache.data;
  }
  const data = await readAdvisorsFromSharePoint();
  advisorsCache = { data, expiresAt: Date.now() + 90_000 };
  return data;
}

async function getFollowups() {
  const store = getStore(FOLLOWUP_STORE);
  const { blobs = [] } = await store.list({ prefix: "record:" });
  const values = await Promise.all(blobs.map((entry) => store.get(entry.key, { type: "json" })));
  return values.filter(Boolean).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function getRoutePath(requestUrl) {
  const pathname = new URL(requestUrl).pathname.replace(/\/+$/, "");
  return pathname.replace(/^\/\.netlify\/functions\/api/, "/api");
}

function checkApiAccess(request) {
  if (process.env.ENABLE_APP_API !== "true") {
    return { error: json({ error: "API deshabilitada. Actívala únicamente después de proteger el sitio." }, 503) };
  }
  const allowedOrigin = process.env.APP_ALLOWED_ORIGIN;
  if (!allowedOrigin) {
    return { error: json({ error: "Falta configurar APP_ALLOWED_ORIGIN." }, 503) };
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== allowedOrigin) {
    return { error: json({ error: "Origen no autorizado." }, 403) };
  }
  return { allowedOrigin };
}

export default async (request) => {
  const access = checkApiAccess(request);
  if (access.error) return access.error;

  const headers = {
    "Access-Control-Allow-Origin": access.allowedOrigin,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  const path = getRoutePath(request.url);
  try {
    if (request.method === "GET" && (path === "/api/advisors" || path.endsWith("/advisors"))) {
      return json({ advisors: await getAdvisors() }, 200, headers);
    }

    if (request.method === "GET" && (path === "/api/followups" || path.endsWith("/followups"))) {
      return json({ followups: await getFollowups() }, 200, headers);
    }

    if (request.method === "POST" && (path === "/api/followups" || path.endsWith("/followups"))) {
      const bodyText = await request.text();
      if (bodyText.length > MAX_BODY_CHARS) return json({ error: "El registro supera el tamaño permitido." }, 413, headers);
      let body;
      try { body = JSON.parse(bodyText); } catch { return json({ error: "El cuerpo JSON no es válido." }, 400, headers); }

      const advisorId = clean(body.advisorId, 120);
      const createdBy = clean(body.createdBy, 120);
      const category = clean(body.category, 80);
      const objective = clean(body.objective, 1500);
      const reviewAt = new Date(body.reviewAt);
      if (!advisorId || !SUPERVISORS.has(createdBy) || !CATEGORIES.has(category) || !objective) {
        return json({ error: "Faltan campos obligatorios o contienen valores no permitidos." }, 400, headers);
      }
      if (Number.isNaN(reviewAt.getTime()) || reviewAt.getTime() <= Date.now()) {
        return json({ error: "La fecha de revisión debe ser válida y futura." }, 400, headers);
      }
      const advisors = await getAdvisors();
      const advisor = advisors.find((item) => String(item.id) === advisorId);
      if (!advisor || !isActive(advisor.estado)) {
        return json({ error: "El asesor no existe o no está activo en DOTA." }, 400, headers);
      }

      const record = {
        id: randomUUID(),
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
      await getStore(FOLLOWUP_STORE).setJSON("record:" + record.id, record);
      return json({ followup: record }, 201, headers);
    }

    const match = path.match(/\/(?:api\/)?followups\/([^/]+)$/);
    if (request.method === "PATCH" && match) {
      const followupId = decodeURIComponent(match[1]);
      const store = getStore(FOLLOWUP_STORE);
      const key = "record:" + followupId;
      const existing = await store.get(key, { type: "json" });
      if (!existing) return json({ error: "No se encontró el seguimiento." }, 404, headers);
      if (existing.result) return json({ error: "Este seguimiento ya fue revisado y no puede cerrarse de nuevo." }, 409, headers);

      const bodyText = await request.text();
      if (bodyText.length > MAX_BODY_CHARS) return json({ error: "La revisión supera el tamaño permitido." }, 413, headers);
      let body;
      try { body = JSON.parse(bodyText); } catch { return json({ error: "El cuerpo JSON no es válido." }, 400, headers); }

      const result = clean(body.result, 30);
      const reviewNote = clean(body.reviewNote, 1500);
      const reviewedBy = clean(body.reviewedBy, 120);
      const discipline = clean(body.discipline, 80);
      if (!["Mejoró", "No Mejoró"].includes(result) || !reviewNote || !SUPERVISORS.has(reviewedBy)) {
        return json({ error: "Completa el resultado, la anotación y el supervisor que revisa." }, 400, headers);
      }
      if (result === "No Mejoró" && !DISCIPLINES.has(discipline)) {
        return json({ error: "Selecciona una medida disciplinaria válida para No Mejoró." }, 400, headers);
      }

      const updated = {
        ...existing,
        result,
        reviewNote,
        discipline: result === "No Mejoró" ? discipline : "",
        reviewedAt: new Date().toISOString(),
        reviewedBy,
      };
      await store.setJSON(key, updated);
      return json({ followup: updated }, 200, headers);
    }

    return json({ error: "Ruta no encontrada." }, 404, headers);
  } catch (error) {
    // Do not log or return workbook contents or employee notes.
    console.error("Seguimiento API error:", error?.message || "unknown");
    return json({ error: error?.message || "Error interno del servicio." }, 500, headers);
  }
};