const GOOGLE_SHEETS_CSV_URL = "https://docs.google.com/spreadsheets/d/1i3UC_XWS3ULTLjMVckn0c8o-tOT_XfLPuhhHS9BvWO0/export?format=csv&gid=525141950";
let advisorsCache = { expiresAt: 0, data: null, syncedAt: "", sourceETag: "", sourceModifiedAt: "" };

export function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell.length || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
  return rows;
}
const norm = (v) => String(v ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const clean = (v, n = 200) => String(v ?? "").trim().slice(0, n);
const digits = (v) => String(v ?? "").replace(/\D/g, "");

function parseAdvisors(csv) {
  const rows = parseCsv(csv);
  let headerIndex = -1, headers = [];
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const candidate = rows[i].map(v => String(v).trim());
    if (candidate.some(v => norm(v) === "usuario") && candidate.some(v => norm(v) === "apellidos y nombres")) {
      headerIndex = i; headers = candidate; break;
    }
  }
  if (headerIndex < 0) throw new Error("No se localizaron los encabezados USUARIO y Apellidos y Nombres en DOTACION.");
  const find = (name) => headers.findIndex(v => norm(v) === norm(name));
  const c = { dni: find("N. Doc"), user: find("USUARIO"), name: find("Apellidos y Nombres"), status: find("Estado"), supervisor: find("Supervisor"), base: find("Nueva Base") };
  if (Object.values(c).some(i => i < 0)) throw new Error("DOTACION debe incluir N. Doc, USUARIO, Apellidos y Nombres, Estado, Supervisor y Nueva Base.");
  const out = [];
  for (const r of rows.slice(headerIndex + 1)) {
    const usuario = clean(r[c.user], 120), nombre = clean(r[c.name], 180), base = clean(r[c.base], 120);
    if (!usuario || !nombre) continue;
    if (digits(base).length >= 7 && /^\+?[\d\s().-]+$/.test(base)) continue;
    out.push({ id: usuario, dni: digits(r[c.dni]), usuario, nombre, estado: clean(r[c.status], 60), supervisor: clean(r[c.supervisor], 120), nuevaBase: base, base });
  }
  if (!out.length) throw new Error("La pestaña DOTACION no contiene asesores válidos.");
  return out;
}

export async function getAdvisors({ refresh = false } = {}) {
  if (!refresh && advisorsCache.data && advisorsCache.expiresAt > Date.now()) return advisorsCache.data;
  const response = await fetch(GOOGLE_SHEETS_CSV_URL, { headers: { Accept: "text/csv,text/plain,*/*" }, redirect: "follow", signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error("No se pudo leer DOTACION desde Google Sheets (HTTP " + response.status + ").");
  const csv = await response.text();
  if (!csv.includes("USUARIO") || !csv.includes("Apellidos y Nombres")) throw new Error("Google Sheets no devolvió un CSV de DOTACION válido.");
  const data = parseAdvisors(csv);
  advisorsCache = { data, expiresAt: Date.now() + 90000, syncedAt: new Date().toISOString(), sourceETag: response.headers.get("etag") || "", sourceModifiedAt: response.headers.get("last-modified") || "" };
  return data;
}
export function getAdvisorsSyncInfo() {
  return { syncedAt: advisorsCache.syncedAt, sourceETag: advisorsCache.sourceETag, sourceModifiedAt: advisorsCache.sourceModifiedAt };
}
export function serverError(error) {
  console.error("Death Note API error:", error?.message || "unknown");
  return json({ error: String(error?.message || "No se pudo completar la operación.") }, 500);
}
