import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { verifyFinishToken } from "../_shared/finish-token.ts";
import { serviceClient } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const url = new URL(req.url);
  const token = url.searchParams.get("token");
  if (!token) {
    return jsonResponse({ error: "Missing token" }, 401);
  }

  const payload = await verifyFinishToken(token);
  if (!payload) {
    return jsonResponse({ error: "Invalid or expired token" }, 401);
  }

  let statement: Record<string, unknown>;
  try {
    statement = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  const verbId = (statement.verb as { id?: string } | undefined)?.id ?? "";
  const isCompleted = verbId.includes("completed");
  const result = statement.result as {
    score?: { raw?: number; max?: number };
    completion?: boolean;
    success?: boolean;
  } | undefined;

  if (isCompleted && result) {
    const score = Number(result.score?.raw ?? 0);
    const maxScore = Number(result.score?.max ?? 0);
    const supabase = serviceClient();
    await supabase.from("course_attempts").upsert(
      {
        user_id: payload.sub,
        course_id: payload.course_id,
        score: Number.isNaN(score) ? null : score,
        max_score: Number.isNaN(maxScore) ? null : maxScore,
        completed: Boolean(result.completion ?? true),
        success: result.success ?? null,
        finished_at: new Date().toISOString(),
        raw_xapi: statement,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,course_id" },
    );

    const { data: profile } = await supabase
      .from("profiles")
      .select("email")
      .eq("id", payload.sub)
      .maybeSingle();

    if (profile?.email) {
      await supabase
        .from("course_assignments")
        .update({ status: "completed" })
        .eq("course_id", payload.course_id)
        .or(`user_id.eq.${payload.sub},email.eq.${profile.email}`);
    }
  }

  return jsonResponse({ ok: true });
});