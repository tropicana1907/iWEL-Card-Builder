begin;
-- Public site reads the sanitized feed (same data the public page already shows)
grant select on public.iwel_live_feed to anon;
drop policy if exists iwel_feed_public_read on public.iwel_live_feed;
create policy iwel_feed_public_read on public.iwel_live_feed for select to anon, authenticated using (true);
-- Least privilege: visitors without login get nothing else
revoke all on public.iwel_documents, public.iwel_editors, public.iwel_changes from anon;
revoke all on public.iwel_live_feed from anon;
grant select on public.iwel_live_feed to anon;
-- Logged-in users: only what the cabinet uses (RLS still limits to editors)
revoke all on public.iwel_documents, public.iwel_editors, public.iwel_changes, public.iwel_live_feed from authenticated;
grant select, update on public.iwel_documents to authenticated;
grant select on public.iwel_editors, public.iwel_live_feed to authenticated;
commit;
