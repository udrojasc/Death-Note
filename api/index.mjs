import {
  checkApiAccess,
  createFollowup,
  currentSupervisorSession,
  getAdvisors,
  getAdvisorsSyncInfo,
  getFollowups,
  getSupervisorSession,
  json,
  loginSupervisor,
  logoutSupervisor,
  serverError,
  updateFollowup,
} from "../lib/server.mjs";
import {
  closeQualityAlertFromFollowup,
  createQualityCommitment,
  getQualityAlertsForSupervisor,
  runQualityMonitor,
} from "../lib/quality.mjs";

function cronAuthorized(request) {
  const secret = process.env.CRON_SECRET || "";
  return secret.length >= 24 && request.headers.get("authorization") === "Bearer " + secret;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = String(url.searchParams.get("path") || "").replace(/^\/+|\/+$/g, "");
    const parts = path.split("/").filter(Boolean);

    try {
      // Session endpoints validate same-origin requests before accepting credentials.
      if (parts.length === 2 && parts[0] === "auth" && parts[1] === "login" && request.method === "POST") {
        return await loginSupervisor(request);
      }
      if (parts.length === 2 && parts[0] === "auth" && parts[1] === "session" && request.method === "GET") {
        return currentSupervisorSession(request);
      }
      if (parts.length === 2 && parts[0] === "auth" && parts[1] === "logout" && request.method === "POST") {
        return logoutSupervisor(request);
      }

      // Private scheduled worker. Vercel sends Authorization: Bearer CRON_SECRET.
      if (parts.length === 1 && parts[0] === "quality-monitor" && request.method === "GET") {
        if (!cronAuthorized(request)) return json({ error: "Monitor no autorizado." }, 401);
        return json({ ok: true, ...(await runQualityMonitor()) });
      }

      // Public roster only: the document number is deliberately removed from both public paths.
      if (request.method === "GET" && parts.length === 1 && parts[0] === "dota") {
        const advisors = await getAdvisors({ refresh: url.searchParams.get("refresh") === "1" });
        const publicAdvisors = advisors.map(({ id, usuario, nombre, estado, supervisor, nuevaBase, base }) => ({
          id, usuario, nombre, estado, supervisor, nuevaBase, base,
        }));
        return json({ advisors: publicAdvisors, sync: getAdvisorsSyncInfo() });
      }

      const denied = checkApiAccess(request);
      if (denied) return denied;
      const session = getSupervisorSession(request);
      if (!session) return json({ error: "Sesión no válida o expirada." }, 401);

      if (request.method === "GET" && parts.length === 1 && parts[0] === "advisors") {
        const advisors = await getAdvisors({ refresh: url.searchParams.get("refresh") === "1" });
        const safeAdvisors = advisors.map(({ id, usuario, nombre, estado, supervisor, nuevaBase, base }) => ({
          id, usuario, nombre, estado, supervisor, nuevaBase, base,
        }));
        return json({ advisors: safeAdvisors, sync: getAdvisorsSyncInfo() });
      }

      if (parts.length === 1 && parts[0] === "quality-alerts" && request.method === "GET") {
        return json({ alerts: await getQualityAlertsForSupervisor(session.supervisor) });
      }

      if (parts.length === 3 && parts[0] === "quality-alerts" && parts[2] === "commitment" && request.method === "POST") {
        if (!/^[a-f0-9]{64}$/i.test(parts[1])) return json({ error: "Identificador de alerta no válido." }, 400);
        let body;
        try { body = await request.json(); }
        catch { return json({ error: "El cuerpo JSON no es válido." }, 400); }
        const result = await createQualityCommitment(parts[1], body, session.supervisor);
        if (result.error) return json({ error: result.error }, result.status || 400);
        return json(result, 201);
      }

      if (parts.length === 1 && parts[0] === "followups" && request.method === "GET") {
        return json({ followups: await getFollowups() });
      }

      if (parts.length === 1 && parts[0] === "followups" && request.method === "POST") {
        return await createFollowup(request, session.supervisor);
      }

      if (parts.length === 2 && parts[0] === "followups" && request.method === "PATCH") {
        const response = await updateFollowup(request, parts[1], session.supervisor);
        if (response.ok) {
          try {
            const payload = await response.clone().json();
            if (payload.followup?.qualityAlertId) await closeQualityAlertFromFollowup(payload.followup);
          } catch {
            // The review is already saved; alert synchronization can be retried by a later consistency check.
          }
        }
        return response;
      }

      return json({ error: "Ruta no encontrada." }, 404);
    } catch (error) {
      return serverError(error);
    }
  },
};
