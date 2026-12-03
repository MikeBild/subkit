create role product_client nologin nobypassrls;
create schema api;
grant usage on schema api to product_client;
create table api.delivery_preference (
    owner_id uuid primary key,
    method text not null check (method in ('locker', 'doorstep'))
);
alter table api.delivery_preference enable row level security;
grant select, insert, update on api.delivery_preference to product_client;
create policy caller_preference on api.delivery_preference to product_client
    using (owner_id = nullif(current_setting('qa.owner', true), '')::uuid)
    with check (owner_id = nullif(current_setting('qa.owner', true), '')::uuid);
create function api.save_delivery_preference(caller_id uuid, delivery_method text)
returns jsonb language plpgsql as $$
begin
    perform set_config('qa.owner', caller_id::text, true);
    insert into api.delivery_preference values (caller_id, delivery_method)
        on conflict (owner_id) do update set method = excluded.method;
    return jsonb_build_object('method', delivery_method, 'confirmation', 'Delivery preference saved: ' || delivery_method);
end
$$;
create function api.read_delivery_preference(caller_id uuid)
returns jsonb language plpgsql as $$
declare selected text;
begin
    perform set_config('qa.owner', caller_id::text, true);
    select method into strict selected from api.delivery_preference where owner_id = caller_id;
    return jsonb_build_object('method', selected, 'confirmation', 'Saved delivery preference: ' || selected);
end
$$;
create function api.ready() returns jsonb language sql stable as $$ select '{"ready":true}'::jsonb $$;
revoke execute on all functions in schema api from public;
grant execute on all functions in schema api to product_client;
