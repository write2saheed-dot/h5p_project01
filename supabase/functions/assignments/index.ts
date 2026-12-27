import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { assertReporterOrAdmin } from "../_shared/authz.ts";
import { serviceClient, userFromRequest } from "../_shared/supabase.ts";

function normalizeEmail(email: string): string | null {
  const e = email.trim().toLowerCase();
  if (!e || !e.includes("@")) return null;
  return e;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();

  const user = await userFromRequest(req);
  if (!user) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const profile = await assertReporterOrAdmin(user);
  if (!profile) {
    return jsonResponse({ error: "Reporter or admin role required" }, 403);
  }

  const supabase = serviceClient();

  if (req.method === "POST") {
    let body: { course_slug?: string; emails?: string[] };
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON" }, 400);
    }

    const slug = body.course_slug?.trim();
    const emails = body.emails ?? [];
    if (!slug || emails.length === 0) {
      return jsonResponse({ error: "course_slug and emails required" }, 400);
    }

    const { data: course } = await supabase
      .from("courses")
      .select("id, slug, title")
      .eq("slug", slug)
      .maybeSingle();

    if (!course) {
      return jsonResponse({ error: "Course not found" }, 404);
    }

    const rows: Array<{
      course_id: string;
      email: string;
      assigned_by: string;
      user_id?: string;
    }> = [];

    for (const raw of emails) {
      const email = normalizeEmail(raw);
      if (!email) continue;

      const { data: existingProfile } = await supabase
        .from("profiles")
        .select("id")
        .eq("email", email)
        .maybeSingle();

      rows.push({
        course_id: course.id,
        email,
        assigned_by: user.id,
        ...(existingProfile?.id ? { user_id: existingProfile.id } : {}),
      });
    }

    if (rows.length === 0) {
      return jsonResponse({ error: "No valid emails" }, 400);
    }

    const { data, error } = await supabase
      .from("course_assignments")
      .upsert(rows, { onConflict: "course_id,email", ignoreDuplicates: false })
      .select("id, email, user_id, status");

    if (error) {
      console.error(error);
      return jsonResponse({ error: "Failed to assign" }, 500);
    }

    return jsonResponse({
      course,
      assignments: data,
      count: data?.length ?? 0,
    });
  }

  if (req.method === "PATCH") {
    let body: { assignment_id?: string; status?: string };
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON" }, 400);
    }

    const { assignment_id, status } = body;
    if (!assignment_id || !status) {
      return jsonResponse({ error: "assignment_id and status required" }, 400);
    }

    const allowed = ["assigned", "in_progress", "completed"];
    if (!allowed.includes(status)) {
      return jsonResponse({ error: "Invalid status" }, 400);
    }

    const { data, error } = await supabase
      .from("course_assignments")
      .update({ status })
      .eq("id", assignment_id)
      .select()
      .maybeSingle();

    if (error) {
      console.error(error);
      return jsonResponse({ error: "Update failed" }, 500);
    }

    return jsonResponse({ assignment: data });
  }

  return jsonResponse({ error: "Method not allowed" }, 405);
});