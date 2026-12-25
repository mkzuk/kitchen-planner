alter table public.quotes drop constraint quotes_status_check;
alter table public.quotes add constraint quotes_status_check check (status in ('active', 'completed', 'archived'));
alter table public.quotes add column completed_at timestamptz;

create or replace function public.can_edit_quote(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.quotes q
    where q.id = p_id and q.status in ('active', 'completed')
      and (public.is_admin() or (q.created_by = auth.uid() and public.has_permission('quotes.own')))
  );
$$;

create or replace function public.lock_editable_quote(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotes;
begin
  select * into v_quote from public.quotes where id = p_id for update;
  if not found or v_quote.status not in ('active', 'completed')
    or not (public.is_admin() or (v_quote.created_by = auth.uid() and public.has_permission('quotes.own'))) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
end;
$$;

drop policy "quotes: delete active" on public.quotes;
create policy "quotes: delete editable" on public.quotes for delete
  to authenticated using (status in ('active', 'completed') and (select public.can_edit_quote(id)));

create function public.complete_quote(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_editable_quote(p_id);
  update public.quotes set status = 'completed', completed_at = now() where id = p_id and status = 'active';
  if not found then
    raise exception 'only an active project can be completed' using errcode = '23514';
  end if;
end;
$$;

create function public.reopen_quote(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_editable_quote(p_id);
  update public.quotes set status = 'active', completed_at = null where id = p_id and status = 'completed';
  if not found then
    raise exception 'only a completed project can be reopened' using errcode = '23514';
  end if;
end;
$$;

revoke all on function public.complete_quote(uuid), public.reopen_quote(uuid) from public, anon;
grant execute on function public.complete_quote(uuid), public.reopen_quote(uuid) to authenticated, service_role;
