-- =====================================================================
-- SPAP Sercriativo — v2.9.312: Centro de problemas (Painel do Super Admin)
-- Correr UMA vez no Supabase: SQL Editor → New query → colar tudo → Run.
-- Pode correr-se outra vez sem problema.
--
-- Guarda no banco de dados QUEM resolveu cada erro, QUANDO e COMO.
-- (Sem este SQL o Centro de problemas funciona na mesma, mas guarda isto só no aparelho de quem resolveu.)
-- =====================================================================

alter table public.spap_erros add column if not exists resolvido_em  timestamptz;
alter table public.spap_erros add column if not exists resolvido_por text;
alter table public.spap_erros add column if not exists resolucao     text;

-- erros já resolvidos antes deste SQL ficam com a data do último registo
update public.spap_erros set resolvido_em = coalesce(resolvido_em, ultimo_em) where resolvido and resolvido_em is null;

-- um erro resolvido que volta a acontecer abre um registo novo (o antigo fica no histórico «Resolvidos»)
create index if not exists spap_erros_resolvido_idx on public.spap_erros (resolvido, ultimo_em desc);

select count(*) filter (where not resolvido) as por_resolver,
       count(*) filter (where resolvido)     as resolvidos
  from public.spap_erros;
