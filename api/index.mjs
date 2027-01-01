import {
  checkApiAccess,
  createFollowup,
  getAdvisors,
  getAdvisorsSyncInfo,
  getFollowups,
  json,
  serverError,
  updateFollowup,
} from "../lib/server.mjs";

export default {
  async fetch(request) {
    const denied = checkApiAccess(request);
    if (denied) return denied;

    const url = new URL(request.url);
    const path = String(url.searchParams.get("path") || "").replace(/^\/+|\/+$/g, "");
    const parts = path.split("/").filter(Boolean);

    try {
      if (request.method === "GET" && parts.length === 1 && parts[0] === "advisors") {
        const advisors = await getAdvisors({ refresh: url.searchParams.get("refresh") === "1" });
        return json({ advisors, sync: getAdvisorsSyncInfo() });
      }

      if (parts.length === 1 && parts[0] === "followups" && request.method === "GET") {
        return json({ followups: await getFollowups() });
      }

      if (parts.length === 1 && parts[0] === "followups" && request.method === "POST") {
        return await createFollowup(request);
      }

      if (parts.length === 2 && parts[0] === "followups" && request.method === "PATCH") {
        return await updateFollowup(request, parts[1]);
      }

      return json({ error: "Ruta no encontrada." }, 404);
    } catch (error) {
      return serverError(error);
    }
  },
};
