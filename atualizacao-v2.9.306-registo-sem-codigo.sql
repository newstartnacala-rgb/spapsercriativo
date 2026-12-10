-- =====================================================================
-- SPAP Sercriativo — v2.9.306: registo SEM código por email
-- Correr UMA vez no Supabase: SQL Editor → New query → colar tudo → Run.
-- Pode correr-se outra vez sem problema (não duplica nada).
--
-- 1) Contas novas (Loja e Banca) ficam confirmadas na hora: o registo entra logo, sem pedir o código.
-- 2) Contas que ficaram presas no código ficam confirmadas.
-- 3) guilhermefranciscocarlos87@gmail.com: confirmado e com a loja criada no sistema
--    (Código da Plataforma 0000 e código do balconista 0000 — o dono muda depois no Monitor).
-- =====================================================================

-- 1) Confirmação automática das contas novas com email
create or replace function public.spap_confirmar_email_auto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is not null and new.email_confirmed_at is null then
    new.email_confirmed_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists spap_confirmar_email_auto on auth.users;
create trigger spap_confirmar_email_auto
  before insert on auth.users
  for each row execute function public.spap_confirmar_email_auto();

-- 2) Desbloqueia quem ficou preso no código (só contas com email; os gerentes por link não têm email)
update auth.users
   set email_confirmed_at = now()
 where email is not null
   and email_confirmed_at is null;

-- 3) Guilherme: confirma e põe a loja no sistema (só se ainda não tiver loja nem banca)
do $$
declare
  uid  uuid;
  lid  uuid;
  nm   text := 'Loja Guilherme Carlos';
  tent int  := 0;
begin
  select id into uid from auth.users where lower(email) = 'guilhermefranciscocarlos87@gmail.com' limit 1;
  if uid is null then
    raise notice 'O email guilhermefranciscocarlos87@gmail.com ainda não existe: basta registar-se de novo (já não pede código).';
    return;
  end if;

  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = uid;

  if exists (select 1 from public.membros_loja where user_id = uid) then
    raise notice 'Este email já tem loja/banca: já pode entrar.';
    return;
  end if;

  loop
    begin
      insert into public.lojas (nome, dono_user_id, telefone, email_dono, nome_empresa, vendedores, codigo_admin, tipo_loja, plano, estado)
      values (nm, uid, '', 'guilhermefranciscocarlos87@gmail.com', nm, '["0000"]'::jsonb, '0000', 'comercial', 'trial', 'pendente')
      returning id into lid;
      exit;
    exception when unique_violation then
      tent := tent + 1;
      if tent > 5 then raise; end if;
      nm := 'Loja Guilherme Carlos ' || (tent + 1);
    end;
  end loop;

  insert into public.membros_loja (loja_id, user_id, papel, nome_exibicao)
  values (lid, uid, 'admin', 'Guilherme Francisco Carlos')
  on conflict (loja_id, user_id) do nothing;

  raise notice 'Loja "%" criada para guilhermefranciscocarlos87@gmail.com (estado: pendente, como qualquer registo novo).', nm;
end;
$$;

-- Verificação (deve mostrar o email confirmado e a loja):
select u.email, u.email_confirmed_at is not null as confirmado, l.nome as loja, l.estado, l.tipo_loja
  from auth.users u
  left join public.membros_loja m on m.user_id = u.id
  left join public.lojas l on l.id = m.loja_id
 where lower(u.email) = 'guilhermefranciscocarlos87@gmail.com';
