import { serviceClient } from "./supabase.ts";
import type { User } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export async function getProfile(userId: string) {
  const supabase = serviceClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, role, display_name")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function assertReporterOrAdmin(user: User) {
  const profile = await getProfile(user.id);
  if (!profile || (profile.role !== "reporter" && profile.role !== "admin")) {
    return null;
  }
  return profile;
}

export async function learnerHasAssignment(
  userId: string,
  email: string,
  courseId: string,
): Promise<boolean> {
  const supabase = serviceClient();
  const normalized = email.toLowerCase().trim();
  const { data, error } = await supabase
    .from("course_assignments")
    .select("id")
    .eq("course_id", courseId)
    .or(`user_id.eq.${userId},email.eq.${normalized}`)
    .limit(1);
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}