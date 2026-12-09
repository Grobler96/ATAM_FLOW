-- 9 Dec 2026: a service-role route into the catalogue import, so a big supplier price file can be loaded by n8n or by an operator without a signed-in manager.
-- public.catalogue_import (the screen's route) still needs a signed-in admin or manager. This wrapper is for the service role only (revoked from anon and authenticated),
-- takes the same rows, and writes the same audit entry under the actor given. flow.catalogue_import itself is unchanged.
create or replace function public.flow_catalogue_import(p_rows jsonb, p_actor text default 'service') returns jsonb
language sql security definer set search_path = flow, public as $$ select flow.catalogue_import(p_rows, coalesce(nullif(btrim(p_actor), ''), 'service')) $$;
revoke all on function public.flow_catalogue_import(jsonb, text) from public, anon, authenticated;
grant execute on function public.flow_catalogue_import(jsonb, text) to service_role;
