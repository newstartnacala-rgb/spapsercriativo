-- SPAP v2.9.299 — TEMPO REAL MAIS LEVE (menos trabalho e memória no Supabase)
-- Correr UMA vez no Supabase (SQL Editor → New query → colar → Run), DE PREFERÊNCIA AMANHÃ
-- (depois de todos os aparelhos terem recebido a atualização automática 2.9.299 / Banca 3.7.76).
-- Pode correr-se de novo sem problema. Não mexe em nenhum dado.
--
-- 1) Tira a tabela «venda_itens» do tempo real: as apps novas já não a escutam (a venda avisa e os itens
--    são lidos logo a seguir). Cada item vendido deixa de obrigar o servidor a processar o tempo real.
-- 2) Índice para as consultas de vendas por loja e data (Monitor, Monitor da Banca, Loja).
--
-- PARA DESFAZER o ponto 1 (se algum dia for preciso):
--   ALTER PUBLICATION supabase_realtime ADD TABLE public.venda_itens;

-- 1) venda_itens fora do tempo real
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables
             WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'venda_itens') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.venda_itens;
  END IF;
END $$;

-- 2) vendas por loja e data (o mais usado pelas apps)
CREATE INDEX IF NOT EXISTS idx_vendas_loja_criado ON public.vendas (loja_id, criado_em DESC);

-- Verificação: tabelas que continuam no tempo real
SELECT tablename AS "tabelas no tempo real" FROM pg_publication_tables
 WHERE pubname = 'supabase_realtime' AND schemaname = 'public' ORDER BY 1;
