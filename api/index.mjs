import { getAdvisors, getAdvisorsSyncInfo, json, serverError } from "../lib/server.mjs";

const SUPERVISORS = ["Frank Carrion", "Yudy Cordova", "Josue Antuares", "Ulises Rojas"];
const APPS_SCRIPT_URL = () => process.env.GOOGLE_APPS_SCRIPT_URL || "";

async function callAppsScript(action, { method = "GET", supervisor = "", body = null } = {}) {
  const endpoint = APPS_SCRIPT_URL();
  if (!endpoint) return json({ error: "Falta configurar GOOGLE_APPS_SCRIPT_URL en Vercel." }, 503);
  const url = new URL(endpoint);
  url.searchParams.set("app", "death-note");
  if (method === "GET") {
    url.searchParams.set("action", action);
    if (supervisor) url.searchParams.set("supervisor", supervisor);
  }
  const response = await fetch(url, {
    method,
    headers: method === "POST" ? { "Content-Type": "text/plain;charset=utf-8" } : { Accept: "application/json" },
    body: method === "POST" ? JSON.stringify({ ...body, action }) : undefined,
    redirect: "follow",
    signal: AbortSignal.timeout(30000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) return json({ error: payload?.error || "Apps Script respondió HTTP " + response.status }, response.status);
  if (!payload) return json({ error: "Apps Script no devolvió JSON válido." }, 502);
  return json(payload, payload.ok === false ? 400 : 200);
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = String(url.searchParams.get("path") || "").replace(/^\/+|\/+$/g, "");
    const parts = path.split("/").filter(Boolean);
    try {
      if (request.method === "GET" && parts.length === 1 && parts[0] === "dota") {
        const advisors = await getAdvisors({ refresh: url.searchParams.get("refresh") === "1" });
        return json({ advisors: advisors.map(({ id, usuario, nombre, estado, supervisor, nuevaBase, base }) => ({ id, usuario, nombre, estado, supervisor, nuevaBase, base })), sync: getAdvisorsSyncInfo() });
      }
      if (request.method === "GET" && parts.length === 1 && parts[0] === "advisors") {
        const advisors = await getAdvisors({ refresh: url.searchParams.get("refresh") === "1" });
        return json({ advisors: advisors.map(({ id, usuario, nombre, estado, supervisor, nuevaBase, base }) => ({ id, usuario, nombre, estado, supervisor, nuevaBase, base })), sync: getAdvisorsSyncInfo() });
      }
      if (request.method === "GET" && parts.length === 1 && parts[0] === "health") return callAppsScript("health");
      if (request.method === "GET" && parts.length === 1 && parts[0] === "followups") return callAppsScript("followups");
      if (request.method === "POST" && parts.length === 1 && parts[0] === "followups") {
        const body = await request.json();
        return callAppsScript("createFollowup", { method: "POST", body: { followup: body } });
      }
      if (request.method === "PATCH" && parts.length === 2 && parts[0] === "followups") {
        const body = await request.json();
        return callAppsScript("updateFollowup", { method: "POST", body: { followup: { ...body, id: parts[1] } } });
      }
      if (request.method === "GET" && parts.length === 1 && parts[0] === "quality-alerts") {
        const supervisor = url.searchParams.get("supervisor") || "";
        if (!SUPERVISORS.includes(supervisor)) return json({ error: "Supervisor no válido." }, 400);
        return callAppsScript("quality-alerts", { supervisor });
      }
      if (request.method === "POST" && parts.length === 3 && parts[0] === "quality-alerts" && parts[2] === "commitment") {
        const body = await request.json();
        const supervisor = String(body.supervisor || "");
        if (!SUPERVISORS.includes(supervisor)) return json({ error: "Supervisor no válido." }, 400);
        return callAppsScript("createQualityCommitment", { method: "POST", body: { ...body, alertId: parts[1], supervisor } });
      }
      return json({ error: "Ruta no encontrada." }, 404);
    } catch (error) { return serverError(error); }
  },
};
