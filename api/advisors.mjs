import { checkApiAccess, getAdvisors, json, serverError } from "../lib/server.mjs";

export async function GET(request) {
  const denied = checkApiAccess(request);
  if (denied) return denied;
  try {
    return json({ advisors: await getAdvisors() });
  } catch (error) {
    return serverError(error);
  }
}
