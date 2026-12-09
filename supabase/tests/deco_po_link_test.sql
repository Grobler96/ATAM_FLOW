-- The DecoNetwork PO link switch (supabase/migrations/20261209000110).
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
select pg_temp.assert(flow.deco_link_on(), 'linked by default');
select pg_temp.assert(flow.po_counts('deconetwork') and flow.po_counts('atam_flow'), 'both origins count while linked');
select flow.set_deco_po_link(false, 'test');
select pg_temp.assert(not flow.deco_link_on(), 'switched off');
select pg_temp.assert(not flow.po_counts('deconetwork'), 'DecoNetwork POs ignored when off');
select pg_temp.assert(flow.po_counts('atam_flow'), 'Flow POs still count when off');
select pg_temp.assert((select count(*) from flow.audit_log where action = 'deco_po_link_off' and actor = 'test') = 1, 'the change is audited');
select flow.set_deco_po_link(true, 'test');
select pg_temp.assert(flow.po_counts('deconetwork'), 'reconnected');
