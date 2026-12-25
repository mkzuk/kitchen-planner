alter table public.quotes drop constraint quotes_client_id_fkey;
alter table public.quotes add constraint quotes_client_id_fkey foreign key (client_id) references public.clients (id) on delete restrict;
