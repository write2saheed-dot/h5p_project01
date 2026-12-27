import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import {
  getProfile,
  learnerHasAssignment,
} from "../_shared/authz.ts";
import { serviceClient, userFromRequest } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "GET") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const user = await userFromRequest(req);
  if (!user) {
    return jsonResponse({ allowed: false, reason: "unauthenticated" }, 401);
  }

  const slug = new URL(req.url).searchParams.get("course_slug")?.trim();
  if (!slug) {
    return jsonResponse({ error: "course_slug required" }, 400);
  }

  const supabase = serviceClient();
  const { data: course } = await supabase
    .from("courses")
    .select("id, slug, title")
    .eq("slug", slug)
    .maybeSingle();

  if (!course) {
    return jsonResponse({ error: "Course not found" }, 404);
  }

  const profile = await getProfile(user.id);
  if (!profile) {
    return jsonResponse({ allowed: false, reason: "no_profile" }, 403);
  }

  if (profile.role === "reporter" || profile.role === "admin") {
    return jsonResponse({
      allowed: true,
      course,
      role: profile.role,
      staff_preview: true,
    });
  }

  const requireAssignment = Deno.env.get("REQUIRE_ASSIGNMENT") !== "false";
  if (!requireAssignment) {
    return jsonResponse({ allowed: true, course, role: profile.role });
  }

  const allowed = await learnerHasAssignment(
    user.id,
    profile.email,
    course.id,
  );

  return jsonResponse({
    allowed,
    course,
    role: profile.role,
    reason: allowed ? null : "not_assigned",
  }, allowed ? 200 : 403);
});