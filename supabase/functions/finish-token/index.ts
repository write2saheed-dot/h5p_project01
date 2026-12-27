import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { createFinishToken } from "../_shared/finish-token.ts";
import {
  getProfile,
  learnerHasAssignment,
} from "../_shared/authz.ts";
import { serviceClient, userFromRequest } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const user = await userFromRequest(req);
  if (!user?.email) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  let body: { course_slug?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  const slug = body.course_slug?.trim();
  if (!slug) {
    return jsonResponse({ error: "course_slug required" }, 400);
  }

  const supabase = serviceClient();
  const { data: course, error: courseErr } = await supabase
    .from("courses")
    .select("id, slug, h5p_content_id")
    .eq("slug", slug)
    .maybeSingle();

  if (courseErr) {
    console.error(courseErr);
    return jsonResponse({ error: "Database error" }, 500);
  }
  if (!course) {
    return jsonResponse({ error: "Course not found" }, 404);
  }

  const profile = await getProfile(user.id);
  if (!profile) {
    return jsonResponse({ error: "Profile not found" }, 403);
  }

  const requireAssignment = Deno.env.get("REQUIRE_ASSIGNMENT") !== "false";
  const isStaff = profile.role === "reporter" || profile.role === "admin";

  if (requireAssignment && !isStaff) {
    const allowed = await learnerHasAssignment(
      user.id,
      profile.email,
      course.id,
    );
    if (!allowed) {
      return jsonResponse({ error: "Not assigned to this course" }, 403);
    }
  }

  const functionsBase = Deno.env.get("SUPABASE_URL") + "/functions/v1";

  try {
    const token = await createFinishToken({
      sub: user.id,
      course_id: course.id,
      course_slug: course.slug,
    });
    const setFinishedUrl =
      `${functionsBase}/h5p-finished?token=${encodeURIComponent(token)}`;

    return jsonResponse({
      token,
      setFinishedUrl,
      h5p_content_id: course.h5p_content_id,
    });
  } catch (e) {
    console.error(e);
    return jsonResponse({ error: "Token generation failed" }, 500);
  }
});