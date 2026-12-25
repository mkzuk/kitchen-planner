-- Only legs and hangers drive cabinet rules; the other codes did nothing.
update public.accessory_types set code = null where code in ('hinge', 'handle', 'runner');

alter table public.accessory_types drop constraint accessory_types_code_check;
alter table public.accessory_types add constraint accessory_types_code_check check (code in ('legs', 'hanger'));
