-- 29 Dec 2026: Daniel asked that artwork that is missing or not approved does not stop an order. It is still flagged, so it can be chased, but it no longer
-- blocks production, dispatch or completion. Everything else that stops an order (quality, returns, order changes, the holding pen) is unchanged.
-- Also unchanged: goods still need an up-to-date job pack before they go out to a decorator (flow.trg_artwork_dispatch_gate), because the decorator works from the file.

update flow.exception_types set blocks = '{}', label = 'Artwork to check',
  recommended_action = 'Add or approve the artwork on the Designs page when you can. The order can carry on without it.' where code = 'artwork_blocked';

-- The open ones now, without waiting for the next check. One raised by hand with its own block is left as the person set it.
update flow.exceptions set blocks = '{}', customer_impact = 'The order can carry on, but nobody has approved its artwork',
  recommended_action = 'Add or approve the artwork on the Designs page when you can. The order can carry on without it.'
where type_code = 'artwork_blocked' and detector is not null and status in ('open','investigating','awaiting_supplier','awaiting_producer','awaiting_customer');

-- The check itself: same rows, new words for what it means.
do $$
declare v text := pg_get_functiondef('flow.exc_detect_artwork()'::regprocedure);
  a text := $a$format('Cannot be released to production; due %s', (o.due_date at time zone 'Europe/London')::date)$a$;
begin
  if position('The order can carry on' in v) > 0 then return; end if;
  if position(a in v) = 0 then raise exception 'exc_detect_artwork anchor not found; update migration'; end if;
  execute replace(v, a, $b$'The order can carry on, but nobody has approved its artwork'$b$);
end $$;
