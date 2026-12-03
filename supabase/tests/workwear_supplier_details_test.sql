-- The workwear supplier details load (supabase/migrations/20261203000103). It has just run once as part of the pending set; run it again to prove it is safe to repeat.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;

select count(*) as opts_before from flow.supplier_shipping_options \gset
select count(*) as sups_before from flow.suppliers \gset
\i :ROOT/supabase/migrations/20261203000103_flow_workwear_supplier_details.sql
select pg_temp.assert((select count(*) from flow.supplier_shipping_options) = :opts_before, 'running it twice adds no duplicate delivery options');
select pg_temp.assert((select count(*) from flow.suppliers) = :sups_before, 'running it twice adds no duplicate suppliers');

select pg_temp.assert((select account_number = 'BC1052' and email = 'sales@beeswift.com' and free_delivery_over = 150 from flow.suppliers where name = 'Beeswift'), 'Beeswift is created with its account, email and free-delivery level');
select pg_temp.assert((select count(*) = 6 from flow.supplier_shipping_options o join flow.suppliers s on s.id = o.supplier_id where s.name = 'Absolute Apparel' and o.is_active), 'Absolute Apparel has its six options');
select pg_temp.assert((select o.cost = 6.95 and o.free_over = 150 and o.is_default from flow.supplier_shipping_options o join flow.suppliers s on s.id = o.supplier_id where s.name = 'Beeswift'), 'Beeswift Next Day: £6.95, free over £150, the default');
select pg_temp.assert((select count(*) = 9 from flow.supplier_shipping_options o join flow.suppliers s on s.id = o.supplier_id where s.name = 'PenCarrie' and o.is_active), 'PenCarrie has all nine options');
select pg_temp.assert((select count(*) = 4 from flow.supplier_shipping_options o join flow.suppliers s on s.id = o.supplier_id where s.name = 'BTC activewear' and o.is_active) , 'BTC loads four options; the price-on-application one is left out');
select pg_temp.assert((select notes like '%Problem with an order: csteam@btcactivewear.co.uk%' and length(notes) - length(replace(notes, 'Problem with an order', '')) = length('Problem with an order') from flow.suppliers where name = 'BTC activewear'), 'the problem email is in the notes once');
select pg_temp.assert((select o.free_over = 175 and o.cost = 8.6 from flow.supplier_shipping_options o join flow.suppliers s on s.id = o.supplier_id where s.name = 'Prestige Leisure' and o.name = 'Next Day'), 'Prestige Next Day: £8.60, free from £175');
select pg_temp.assert(not exists (select 1 from flow.suppliers where coalesce(notes, '') ~* '(password|passwd|pwd|login)' ), 'no login or password words are stored on any supplier');
\echo workwear_supplier_details_test: OK
