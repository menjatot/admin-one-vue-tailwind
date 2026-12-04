-- ============================================================================
-- Datos para SINAC (SINAQ) — capa de preparación entre `analiticas` y el XML.
-- Ejecutar en el SQL Editor de Supabase. Idempotente: se puede re-ejecutar.
--
-- Qué hace:
--   · `analiticas_sinac`  : satélite 1:1 versionado con lo que se comunica a
--                           SINAC cuando difiere de lo medido. No toca nunca
--                           `analiticas`: los originales se quedan como están.
--   · `xml_sinac_analiticas`: qué se envió exactamente en cada XML (valores +
--                           hash del fichero), para que lo enviado sea un hecho
--                           histórico y no se reescriba.
--   · triggers            : versionado, inmutabilidad, prohibición de borrado,
--                           detección de deriva (el medido cambió después de
--                           preparar → la preparación queda desfasada y bloquea
--                           marcar `listo`) y auditoría de los cambios sobre el
--                           original.
--   · vista `v_analiticas_sinac_deriva` para pintar el estado en el listado.
--
-- Decisiones aplicadas: §9.1 del plan (permisos admin/gestor, marca obligatoria,
-- estados borrador/listo/anulado, siete parámetros emitibles, obsolescencia A).
-- El bloque `DOWN` está al final, comentado.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Extensiones y helpers
-- ---------------------------------------------------------------------------
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Cabecera que inyecta PostgREST. OJO: la pone el cliente, así que sirve para
-- registrar quién dice ser y para que la UI no se equivoque, NO como
-- autenticación real (ver §9.3 del plan: requiere Edge Function o Supabase Auth).
create or replace function public.sinac_header(p_clave text)
returns text
language sql
stable
as $$
  select nullif(btrim(coalesce(current_setting('request.headers', true)::json ->> p_clave, '')), '');
$$;

-- Editor de la preparación: admin (99) y gestor (2). El resto, solo lectura.
create or replace function public.sinac_es_editor()
returns boolean
language sql
stable
as $$
  select coalesce(public.sinac_header('x-user-role'), '') in ('99', '2');
$$;

-- Huella de los siete parámetros emitibles. Congelada al preparar y comparada
-- después: si el medido cambia, la huella deja de coincidir y salta la deriva.
-- Los `cloro_total`, `aluminio` y `totalizador` NO entran: no se emiten al XML,
-- así que editarlos no invalida nada.
create or replace function public.sinac_huella(
  p_cloro           numeric,
  p_cloro_combinado numeric,
  p_ph              numeric,
  p_turbidez        numeric,
  p_color           numeric,
  p_olor            numeric,
  p_sabor           numeric
)
returns text
language sql
immutable
as $$
  select encode(extensions.digest(concat_ws('|',
    coalesce(p_cloro::text, '~'),
    coalesce(p_cloro_combinado::text, '~'),
    coalesce(p_ph::text, '~'),
    coalesce(p_turbidez::text, '~'),
    coalesce(p_color::text, '~'),
    coalesce(p_olor::text, '~'),
    coalesce(p_sabor::text, '~')
  ), 'sha256'), 'hex');
$$;

-- Huella de una analítica concreta, leída de la BD. Es la forma recomendada de
-- obtenerla (el frontend no debe replicar el hash: se llama a esta función por
-- RPC y punto). Los triggers la usan igual.
create or replace function public.sinac_huella_analitica(p_analitica bigint)
returns text
language sql
stable
as $$
  select public.sinac_huella(a.cloro::numeric, a.cloro_combinado::numeric, a.ph::numeric,
                             a.turbidez::numeric, a.color::numeric, a.olor::numeric,
                             a.sabor::numeric)
    from public.analiticas a where a.id = p_analitica;
$$;

-- Número en formato español para el aviso al usuario: 0,96 · 0,50 · 7,40
create or replace function public.sinac_fmt(p_valor numeric, p_decimales integer default 2)
returns text
language sql
immutable
as $$
  select case
    when p_valor is null then '∅'
    when p_decimales = 0 then to_char(p_valor, 'FM999999990')
    else replace(to_char(p_valor, 'FM999999990.00'), '.', ',')
  end;
$$;

-- Texto legible de qué cambió, para el aviso del panel.
-- Ejemplo: 'medido cambiado: cloro 0,96 → 0,50'
create or replace function public.sinac_motivo_deriva(p_old public.analiticas, p_new public.analiticas)
returns text
language sql
immutable
as $$
  select 'medido cambiado: ' || concat_ws(', ',
    case when p_new.cloro is distinct from p_old.cloro
      then 'cloro ' || public.sinac_fmt(p_old.cloro::numeric) || ' → ' || public.sinac_fmt(p_new.cloro::numeric) end,
    case when p_new.cloro_combinado is distinct from p_old.cloro_combinado
      then 'cloro combinado ' || public.sinac_fmt(p_old.cloro_combinado::numeric) || ' → ' || public.sinac_fmt(p_new.cloro_combinado::numeric) end,
    case when p_new.ph is distinct from p_old.ph
      then 'ph ' || public.sinac_fmt(p_old.ph::numeric) || ' → ' || public.sinac_fmt(p_new.ph::numeric) end,
    case when p_new.turbidez is distinct from p_old.turbidez
      then 'turbidez ' || public.sinac_fmt(p_old.turbidez::numeric) || ' → ' || public.sinac_fmt(p_new.turbidez::numeric) end,
    case when p_new.color is distinct from p_old.color
      then 'color ' || public.sinac_fmt(p_old.color::numeric, 0) || ' → ' || public.sinac_fmt(p_new.color::numeric, 0) end,
    case when p_new.olor is distinct from p_old.olor
      then 'olor ' || public.sinac_fmt(p_old.olor::numeric, 0) || ' → ' || public.sinac_fmt(p_new.olor::numeric, 0) end,
    case when p_new.sabor is distinct from p_old.sabor
      then 'sabor ' || public.sinac_fmt(p_old.sabor::numeric, 0) || ' → ' || public.sinac_fmt(p_new.sabor::numeric, 0) end
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Preparación por analítica (1:1 versionada)
-- ---------------------------------------------------------------------------
create table if not exists public.analiticas_sinac (
  id                  uuid primary key default gen_random_uuid(),
  analitica_fk        bigint not null references public.analiticas(id) on delete restrict,
  version             integer not null default 1,
  vigente             boolean not null default true,

  -- Valores a comunicar. NULL = se hereda el medido (no se duplica).
  cloro               numeric,
  cloro_combinado     numeric,
  ph                  numeric,
  turbidez            numeric,
  color               smallint,
  olor                smallint,
  sabor               smallint,
  observaciones_sinac text,
  campos_omitidos     text[] not null default '{}',

  -- Justificación: obligatoria en cada versión.
  motivo_codigo       text not null,
  motivo_detalle      text,
  notas_por_campo     jsonb not null default '{}'::jsonb,

  -- Los rellena el trigger de inserción (no el cliente). La huella queda
  -- congelada: se calcula una vez al insertar y no se recalcula nunca.
  original_snapshot   jsonb not null,
  huella_original     text  not null,

  estado              text  not null default 'borrador',
  autor_email         text  not null,
  autor_nombre        text,
  creado_en           timestamptz not null default now(),
  actualizado_en      timestamptz not null default now(),
  aprobado_por_email  text,      -- reservado: hoy no hay segundo aprobador
  aprobado_en         timestamptz,

  -- Deriva respecto al original. Nulo = preparación válida.
  obsoleto_desde      timestamptz,
  obsoleto_motivo     text,
  reconfirmado_en     timestamptz,

  constraint analiticas_sinac_estado_chk
    check (estado in ('borrador', 'listo', 'aprobado', 'anulado')),
  constraint analiticas_sinac_motivo_chk
    check (motivo_codigo in ('error_medicion', 'muestra_no_valida',
                             'limite_deteccion', 'redondeo', 'valor_estimado',
                             'incidencia_red', 'otro')),
  constraint analiticas_sinac_motivo_detalle_chk
    check (motivo_codigo not in ('valor_estimado', 'otro')
           or btrim(coalesce(motivo_detalle, '')) <> ''),
  -- Debe haber algo que comunicar: un valor, una omisión, una observación o la anulación.
  constraint analiticas_sinac_algo_chk
    check (cloro is not null or cloro_combinado is not null or ph is not null
           or turbidez is not null or color is not null or olor is not null
           or sabor is not null or cardinality(campos_omitidos) > 0
           or btrim(coalesce(observaciones_sinac, '')) <> ''
           or estado = 'anulado'),
  constraint analiticas_sinac_omitidos_chk
    check (campos_omitidos <@ array['cloro','cloro_combinado','ph','turbidez','color','olor','sabor']::text[]),
  -- Un parámetro no puede ir con valor y omitido a la vez.
  constraint analiticas_sinac_exclusivo_chk
    check (not (cloro is not null and 'cloro' = any(campos_omitidos))
       and not (cloro_combinado is not null and 'cloro_combinado' = any(campos_omitidos))
       and not (ph is not null and 'ph' = any(campos_omitidos))
       and not (turbidez is not null and 'turbidez' = any(campos_omitidos))
       and not (color is not null and 'color' = any(campos_omitidos))
       and not (olor is not null and 'olor' = any(campos_omitidos))
       and not (sabor is not null and 'sabor' = any(campos_omitidos)))
);

create unique index if not exists analiticas_sinac_vigente_uq
  on public.analiticas_sinac (analitica_fk) where vigente;
create index if not exists analiticas_sinac_analitica_idx
  on public.analiticas_sinac (analitica_fk, version desc);
create index if not exists analiticas_sinac_estado_idx
  on public.analiticas_sinac (estado) where vigente;
create index if not exists analiticas_sinac_obsoletas_idx
  on public.analiticas_sinac (obsoleto_desde) where obsoleto_desde is not null;

-- ---------------------------------------------------------------------------
-- 3. Qué se envió en cada XML (hecho histórico, no se reescribe)
-- ---------------------------------------------------------------------------
create table if not exists public.xml_sinac_analiticas (
  id               bigint generated by default as identity primary key,
  xml_id           uuid not null references public.xml_sinac(id) on delete cascade,
  analitica_fk     bigint not null references public.analiticas(id) on delete restrict,
  preparacion_id   uuid references public.analiticas_sinac(id) on delete set null,
  cod_muestra_lab  text not null,
  valores_enviados jsonb not null,          -- los siete valores tal como salieron
  adaptada         boolean not null default false,
  hash_xml         text,                    -- sha256 del fichero enviado
  creado_en        timestamptz not null default now(),
  unique (xml_id, analitica_fk)
);

create index if not exists xml_sinac_analiticas_analitica_idx
  on public.xml_sinac_analiticas (analitica_fk);
create index if not exists xml_sinac_analiticas_prep_idx
  on public.xml_sinac_analiticas (preparacion_id);

-- ---------------------------------------------------------------------------
-- 4. Triggers
-- ---------------------------------------------------------------------------

-- 4.1 Cada guardado es una versión nueva: la anterior deja de ser vigente.
--     Además rellena `original_snapshot` y `huella_original` desde la BD, para
--     que el cliente no tenga que calcular nada ni pueda enviarlas "a mano".
create or replace function public.analiticas_sinac_versionar()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_max integer;
begin
  select coalesce(max(version), 0) into v_max
    from public.analiticas_sinac where analitica_fk = new.analitica_fk;

  update public.analiticas_sinac
     set vigente = false
   where analitica_fk = new.analitica_fk and vigente;

  select to_jsonb(a) into new.original_snapshot
    from public.analiticas a where a.id = new.analitica_fk;
  if new.original_snapshot is null then
    raise exception 'No existe la analítica %', new.analitica_fk using errcode = '23503';
  end if;

  -- Siempre se recalcula al insertar; a partir de ahí queda congelada.
  new.huella_original := public.sinac_huella_analitica(new.analitica_fk);
  new.version        := v_max + 1;
  new.vigente        := true;
  new.estado         := coalesce(nullif(btrim(new.estado), ''), 'borrador');
  return new;
end;
$$;

drop trigger if exists analiticas_sinac_versionar_trg on public.analiticas_sinac;
create trigger analiticas_sinac_versionar_trg
  before insert on public.analiticas_sinac
  for each row execute function public.analiticas_sinac_versionar();

-- 4.2 Lo guardado no se reescribe: para cambiar algo, versión nueva.
--     Solo se permite tocar estado, vigencia, aprobación y deriva.
create or replace function public.analiticas_sinac_inmutable()
returns trigger
language plpgsql
as $$
begin
  if new.analitica_fk      is distinct from old.analitica_fk
  or new.version           is distinct from old.version
  or new.cloro             is distinct from old.cloro
  or new.cloro_combinado   is distinct from old.cloro_combinado
  or new.ph                is distinct from old.ph
  or new.turbidez          is distinct from old.turbidez
  or new.color             is distinct from old.color
  or new.olor              is distinct from old.olor
  or new.sabor             is distinct from old.sabor
  or new.observaciones_sinac is distinct from old.observaciones_sinac
  or new.campos_omitidos   is distinct from old.campos_omitidos
  or new.motivo_codigo     is distinct from old.motivo_codigo
  or new.motivo_detalle    is distinct from old.motivo_detalle
  or new.notas_por_campo   is distinct from old.notas_por_campo
  or new.original_snapshot is distinct from old.original_snapshot
  or new.huella_original   is distinct from old.huella_original
  or new.autor_email       is distinct from old.autor_email
  or new.creado_en         is distinct from old.creado_en then
    raise exception 'analiticas_sinac es inmutable: guarda una versión nueva (analítica %, versión %)',
      old.analitica_fk, old.version
      using errcode = '42501',
            hint = 'INSERT de una fila nueva; la anterior queda vigente = false.';
  end if;

  new.actualizado_en := now();
  return new;
end;
$$;

drop trigger if exists analiticas_sinac_inmutable_trg on public.analiticas_sinac;
create trigger analiticas_sinac_inmutable_trg
  before update on public.analiticas_sinac
  for each row execute function public.analiticas_sinac_inmutable();

-- 4.3 No se borra: los anulados y las versiones antiguas son trazabilidad.
create or replace function public.analiticas_sinac_no_borrar()
returns trigger
language plpgsql
as $$
begin
  raise exception 'analiticas_sinac no admite DELETE: usa estado = ''anulado'' (analítica %, versión %)',
    old.analitica_fk, old.version
    using errcode = '42501';
end;
$$;

drop trigger if exists analiticas_sinac_no_borrar_trg on public.analiticas_sinac;
create trigger analiticas_sinac_no_borrar_trg
  before delete on public.analiticas_sinac
  for each row execute function public.analiticas_sinac_no_borrar();

-- 4.4 Nadie marca `listo` mientras la preparación esté desfasada (decisión 9.1.8).
--     No bloquea el UPDATE que solo anota la deriva, para poder marcarla.
create or replace function public.analiticas_sinac_listo_sin_deriva()
returns trigger
language plpgsql
as $$
begin
  if new.estado = 'listo'
     and new.obsoleto_desde is not null
     and (tg_op = 'INSERT' or old.estado is distinct from new.estado) then
    raise exception 'La preparación está desfasada (%): reconfirma antes de marcarla lista', new.obsoleto_motivo
      using errcode = '23514',
            hint = 'Inserta una versión nueva con la huella recalculada y obsoleto_* a null.';
  end if;
  return new;
end;
$$;

drop trigger if exists analiticas_sinac_listo_sin_deriva_trg on public.analiticas_sinac;
create trigger analiticas_sinac_listo_sin_deriva_trg
  before insert or update on public.analiticas_sinac
  for each row execute function public.analiticas_sinac_listo_sin_deriva();

-- 4.5 Deriva: si el medido cambia, la preparación vigente queda desfasada.
create or replace function public.analiticas_sinac_deriva()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_huella text;
begin
  v_huella := public.sinac_huella_analitica(new.id);

  update public.analiticas_sinac s
     set obsoleto_desde  = coalesce(s.obsoleto_desde, now()),
         obsoleto_motivo = public.sinac_motivo_deriva(old, new)
   where s.analitica_fk = new.id
     and s.vigente
     and s.estado in ('borrador', 'listo')
     and s.huella_original <> v_huella;

  return null;
end;
$$;

drop trigger if exists analiticas_sinac_deriva_trg on public.analiticas;
create trigger analiticas_sinac_deriva_trg
  after update of cloro, cloro_combinado, ph, turbidez, color, olor, sabor
  on public.analiticas
  for each row execute function public.analiticas_sinac_deriva();

-- 4.6 Auditoría del original: quién editó qué, aunque no haya preparación.
-- Fuente ÚNICA de auditoría de `analiticas`: la app ya no llama a logAudit para
-- esta tabla (lo hacía solo en un camino de código y podía fallar en silencio).
-- Cubre INSERT/UPDATE/DELETE y todas las columnas; el no-op no genera fila.
create or replace function public.analiticas_auditar_cambio()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_accion  text;
  v_id      bigint;
  v_antes   jsonb;
  v_despues jsonb;
begin
  if tg_op = 'DELETE' then
    v_accion  := 'DELETE';
    v_id      := old.id;
    v_antes   := to_jsonb(old) - 'created_at';
  elsif tg_op = 'INSERT' then
    v_accion  := 'CREATE';
    v_id      := new.id;
    v_despues := to_jsonb(new) - 'created_at';
  else
    v_accion  := 'UPDATE';
    v_id      := new.id;
    v_antes   := to_jsonb(old) - 'created_at';
    v_despues := to_jsonb(new) - 'created_at';
    if v_antes is not distinct from v_despues then
      return null;
    end if;
  end if;

  insert into public.audit_log (user_id, user_name, action, entity, record_id, before_values, after_values)
  values (
    coalesce(public.sinac_header('x-user-email'), 'desconocido'),
    coalesce(public.sinac_header('x-user-name'), 'Desconocido'),
    v_accion, 'analiticas', v_id, v_antes, v_despues
  );

  return null;
end;
$$;

drop trigger if exists analiticas_auditar_cambio_trg on public.analiticas;
create trigger analiticas_auditar_cambio_trg
  after insert or update or delete
  on public.analiticas
  for each row execute function public.analiticas_auditar_cambio();

-- ---------------------------------------------------------------------------
-- 5. Vista de estado para el listado y el panel
-- ---------------------------------------------------------------------------
create or replace view public.v_analiticas_sinac_deriva
with (security_invoker = true) as
select
  a.id                                        as analitica_id,
  s.id                                        as preparacion_id,
  s.version,
  s.estado,
  s.autor_email,
  s.creado_en,
  s.obsoleto_desde,
  s.obsoleto_motivo,
  s.reconfirmado_en,
  (s.obsoleto_desde is not null)              as desfasada,
  (s.estado = 'listo' and s.obsoleto_desde is null) as lista_para_exportar,
  (s.estado = 'borrador')                     as en_borrador,
  (s.estado = 'anulado')                      as anulada,
  cardinality(s.campos_omitidos)              as num_omitidos
from public.analiticas a
join public.analiticas_sinac s
  on s.analitica_fk = a.id and s.vigente;

-- ---------------------------------------------------------------------------
-- 6. RLS: lectura para todos, escritura solo admin/gestor, sin DELETE
-- ---------------------------------------------------------------------------
alter table public.analiticas_sinac     enable row level security;
alter table public.xml_sinac_analiticas enable row level security;

drop policy if exists "analiticas_sinac lectura" on public.analiticas_sinac;
create policy "analiticas_sinac lectura" on public.analiticas_sinac
  for select to anon, authenticated using (true);

drop policy if exists "analiticas_sinac alta" on public.analiticas_sinac;
create policy "analiticas_sinac alta" on public.analiticas_sinac
  for insert to anon, authenticated with check (public.sinac_es_editor());

drop policy if exists "analiticas_sinac cambios" on public.analiticas_sinac;
create policy "analiticas_sinac cambios" on public.analiticas_sinac
  for update to anon, authenticated
  using (public.sinac_es_editor())
  with check (public.sinac_es_editor());

drop policy if exists "xml_sinac_analiticas lectura" on public.xml_sinac_analiticas;
create policy "xml_sinac_analiticas lectura" on public.xml_sinac_analiticas
  for select to anon, authenticated using (true);

drop policy if exists "xml_sinac_analiticas alta" on public.xml_sinac_analiticas;
create policy "xml_sinac_analiticas alta" on public.xml_sinac_analiticas
  for insert to anon, authenticated with check (public.sinac_es_editor());

-- ---------------------------------------------------------------------------
-- 7. Comprobaciones tras aplicar (manual, en el SQL Editor)
-- ---------------------------------------------------------------------------
-- select public.sinac_huella(0.96, null, 7.4, 0.43, 1, 1, 1);
-- select * from public.v_analiticas_sinac_deriva limit 20;
-- select count(*) filter (where desfasada) as desfasadas from public.v_analiticas_sinac_deriva;

-- ---------------------------------------------------------------------------
-- 8. DOWN (revertir). Descomentar solo si hay que deshacer.
-- ---------------------------------------------------------------------------
-- drop trigger if exists analiticas_auditar_cambio_trg on public.analiticas;
-- drop trigger if exists analiticas_sinac_deriva_trg on public.analiticas;
-- drop function if exists public.analiticas_auditar_cambio();
-- drop function if exists public.analiticas_sinac_deriva();
-- drop view if exists public.v_analiticas_sinac_deriva;
-- drop table if exists public.xml_sinac_analiticas;
-- drop table if exists public.analiticas_sinac;
-- drop function if exists public.analiticas_sinac_listo_sin_deriva();
-- drop function if exists public.analiticas_sinac_no_borrar();
-- drop function if exists public.analiticas_sinac_inmutable();
-- drop function if exists public.analiticas_sinac_versionar();
-- drop function if exists public.sinac_motivo_deriva(public.analiticas, public.analiticas);
-- drop function if exists public.sinac_fmt(numeric, integer);
-- drop function if exists public.sinac_huella(numeric, numeric, numeric, numeric, numeric, numeric, numeric);
-- drop function if exists public.sinac_huella_analitica(bigint);
-- drop function if exists public.sinac_es_editor();
-- drop function if exists public.sinac_header(text);
