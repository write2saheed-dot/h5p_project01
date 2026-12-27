import { corsHeaders, jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { verifyFinishToken } from "../_shared/finish-token.ts";
import { serviceClient } from "../_shared/supabase.ts";

function parseBody(req: Request): Promise<Record<string, string>> {
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    return req.json().then((o) =>
      Object.fromEntries(
        Object.entries(o as Record<string, unknown>).map(([k, v]) => [
          k,
          String(v ?? ""),
        ]),
      )
    );
  }
  return req.formData().then((fd) => {
    const out: Record<string, string> = {};
    fd.forEach((v, k) => {
      out[k] = String(v);
    });
    return out;
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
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

  let fields: Record<string, string>;
  try {
    fields = await parseBody(req);
  } catch {
    return jsonResponse({ error: "Bad body" }, 400);
  }

  const score = Number(fields.score);
  const maxScore = Number(fields.maxScore);
  const opened = fields.opened ? new Date(Number(fields.opened) * 1000) : null;
  const finished = fields.finished
    ? new Date(Number(fields.finished) * 1000)
    : new Date();

  if (Number.isNaN(score) || Number.isNaN(maxScore)) {
    return jsonResponse({ error: "Invalid score" }, 400);
  }
  if (score < 0 || maxScore < 0 || score > maxScore) {
    return jsonResponse({ error: "Score out of range" }, 400);
  }

  const success = maxScore > 0 ? score >= maxScore * 0.5 : score > 0;
  const supabase = serviceClient();

  const { error: attemptErr } = await supabase.from("course_attempts").upsert(
    {
      user_id: payload.sub,
      course_id: payload.course_id,
      score,
      max_score: maxScore,
      completed: true,
      success,
      opened_at: opened?.toISOString() ?? null,
      finished_at: finished.toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,course_id" },
  );

  if (attemptErr) {
    console.error(attemptErr);
    return jsonResponse({ error: "Failed to save attempt" }, 500);
  }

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
  } else {
    await supabase
      .from("course_assignments")
      .update({ status: "completed" })
      .eq("course_id", payload.course_id)
      .eq("user_id", payload.sub);
  }

  // H5P expects a simple success response
  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});