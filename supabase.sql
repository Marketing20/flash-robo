-- FLASH PODER PLAY — fila + feed (rodar 1x no SQL Editor do Supabase)
create table if not exists fila_flash(
  id uuid primary key default gen_random_uuid(),
  link text not null, titulo text not null, credito text not null,
  origem text not null check (origem in ('Material meu','Enviado pelo usuário no ENVIAR MEU FLASH','Autorizado com crédito registrado')),
  categoria text not null check (categoria in ('Pregação','Louvor','Testemunho')),
  autorizado boolean not null default false,
  status text not null default 'processando' check (status in ('processando','publicado','erro')),
  motivo text, mp4_url text, capa_url text, bytes bigint,
  criado_em timestamptz default now(), publicado_em timestamptz);
alter table fila_flash enable row level security;
-- Bucket público "flash" (Storage): criar no painel, limite 5MB/arquivo.
-- Feed = select * from fila_flash where status='publicado'
--        and publicado_em > now() - interval '7 days'
--        order by publicado_em desc limit 140;
