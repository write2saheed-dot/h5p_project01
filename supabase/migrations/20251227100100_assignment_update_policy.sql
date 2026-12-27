create policy "course_assignments_update_own_status"
  on public.course_assignments for update
  to authenticated
  using (
    user_id = auth.uid()
    or lower(email) = (
      select lower(email) from public.profiles where id = auth.uid()
    )
  )
  with check (status in ('in_progress', 'completed'));