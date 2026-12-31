import {
  checkApiAccess,
  createFollowup,
  getFollowups,
  json,
  serverError,
} from "../lib/server.mjs";

export async function GET(request) {
  const denied = checkApiAccess(request);
  if (denied) return denied;
  try {
    return json({ followups: await getFollowups() });
  } catch (error) {
    return serverError(error);
  }
}

export async function POST(request) {
  const denied = checkApiAccess(request);
  if (denied) return denied;
  try {
    return await createFollowup(request);
  } catch (error) {
    return serverError(error);
  }
}
