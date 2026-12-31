import { checkApiAccess, serverError, updateFollowup } from "../../lib/server.mjs";

export async function PATCH(request) {
  const denied = checkApiAccess(request);
  if (denied) return denied;
  try {
    const url = new URL(request.url);
    const followupId = url.pathname.split("/").filter(Boolean).pop();
    return await updateFollowup(request, followupId);
  } catch (error) {
    return serverError(error);
  }
}
