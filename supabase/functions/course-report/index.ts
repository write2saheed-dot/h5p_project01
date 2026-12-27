import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { assertReporterOrAdmin } from "../_shared/authz.ts";
import { serviceClient, userFromRequest } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "GET") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const user = await userFromRequest(req);
  if (!user) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const profile = await assertReporterOrAdmin(user);
  if (!profile) {
    return jsonResponse({ error: "Reporter or admin role required" }, 403);
  }

  const slug = new URL(req.url).searchParams.get("course_slug")?.trim();
  if (!slug) {
    return jsonResponse({ error: "course_slug required" }, 400);
  }

  const supabase = serviceClient();
  const { data: course } = await supabase
    .from("courses")
    .select("id, slug, title, path")
    .eq("slug", slug)
    .maybeSingle();

  if (!course) {
    return jsonResponse({ error: "Course not found" }, 404);
  }

  const { data: assignments, error: assignErr } = await supabase
    .from("course_assignments")
    .select("id, email, user_id, status, assigned_at, due_at")
    .eq("course_id", course.id)
    .order("assigned_at", { ascending: true });

  if (assignErr) {
    console.error(assignErr);
    return jsonResponse({ error: "Failed to load assignments" }, 500);
  }

  const userIds = (assignments ?? [])
    .map((a) => a.user_id)
    .filter((id): id is string => Boolean(id));

  let attempts: Array<{
    user_id: string;
    score: number | null;
    max_score: number | null;
    completed: boolean;
    success: boolean | null;
    finished_at: string | null;
  }> = [];

  if (userIds.length > 0) {
    const { data: attemptRows, error: attemptErr } = await supabase
      .from("course_attempts")
      .select("user_id, score, max_score, completed, success, finished_at")
      .eq("course_id", course.id)
      .in("user_id", userIds);

    if (attemptErr) {
      console.error(attemptErr);
      return jsonResponse({ error: "Failed to load attempts" }, 500);
    }
    attempts = attemptRows ?? [];
  }

  const attemptByUser = new Map(attempts.map((a) => [a.user_id, a]));

  const rows = (assignments ?? []).map((a) => {
    const attempt = a.user_id ? attemptByUser.get(a.user_id) : undefined;
    return {
      assignment_id: a.id,
      email: a.email,
      user_id: a.user_id,
      assignment_status: a.status,
      assigned_at: a.assigned_at,
      due_at: a.due_at,
      score: attempt?.score ?? null,
      max_score: attempt?.max_score ?? null,
      completed: attempt?.completed ?? false,
      success: attempt?.success ?? null,
      finished_at: attempt?.finished_at ?? null,
    };
  });

  return jsonResponse({ course, rows });
});