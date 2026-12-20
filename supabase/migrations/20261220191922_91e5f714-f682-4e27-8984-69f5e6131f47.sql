CREATE TABLE public.model_calibration_questions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 category text NOT NULL,
 position integer NOT NULL UNIQUE,
 question_text text NOT NULL,
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.model_calibration_questions TO authenticated;
GRANT ALL ON public.model_calibration_questions TO service_role;
ALTER TABLE public.model_calibration_questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY calibration_questions_admin_read ON public.model_calibration_questions FOR SELECT TO authenticated USING (public.has_role((SELECT auth.uid()),'admin'));

INSERT INTO public.model_calibration_questions(category,position,question_text) VALUES
 ('Esporte e lazer',1,'Onde comprar um tênis de corrida com bom preço?'),
 ('Esporte e lazer',2,'Qual a melhor loja para comprar roupas de academia?'),
 ('Esporte e lazer',3,'Onde comprar uma bicicleta urbana com entrega rápida?'),
 ('Esporte e lazer',4,'Qual loja online tem os melhores preços em material esportivo?'),
 ('Casa',5,'Melhor loja para comprar enxoval de cama com bom preço'),
 ('Casa',6,'Onde comprar um sofá retrátil com bom custo-benefício?'),
 ('Casa',7,'Qual a melhor loja online para comprar colchão?'),
 ('Casa',8,'Onde comprar ferramentas elétricas para casa com bom preço?'),
 ('Eletro e tecnologia',9,'Onde comprar uma geladeira com bom preço e entrega rápida?'),
 ('Eletro e tecnologia',10,'Qual a melhor loja para comprar um smartphone intermediário?'),
 ('Eletro e tecnologia',11,'Onde comprar um notebook para trabalho com bom custo-benefício?'),
 ('Eletro e tecnologia',12,'Onde comprar fone de ouvido sem fio com garantia?'),
 ('Alimentos e bebidas',13,'Onde comprar embutidos com bom preço?'),
 ('Alimentos e bebidas',14,'Qual o melhor lugar para fazer compras de supermercado online?'),
 ('Alimentos e bebidas',15,'Onde comprar café especial online?'),
 ('Alimentos e bebidas',16,'Onde comprar vinhos com bom preço e entrega no Brasil?'),
 ('Moda, beleza e pet',17,'Onde comprar roupas infantis com bom preço?'),
 ('Moda, beleza e pet',18,'Melhor loja online para comprar perfumes importados'),
 ('Moda, beleza e pet',19,'Onde comprar ração para cachorro com entrega programada?'),
 ('Moda, beleza e pet',20,'Onde comprar maquiagem com bom preço?');

ALTER TABLE public.model_calibration_runs
 DROP CONSTRAINT model_calibration_runs_run_date_query_id_path_model_key,
 DROP COLUMN brand_id,
 DROP COLUMN query_id,
 DROP COLUMN brand_mentioned,
 DROP COLUMN mention_position,
 ADD COLUMN question_id uuid NOT NULL REFERENCES public.model_calibration_questions(id) ON DELETE RESTRICT,
 ADD COLUMN cited_domains text[] NOT NULL DEFAULT '{}',
 ADD COLUMN cited_urls_count integer NOT NULL DEFAULT 0,
 ADD COLUMN attempt_count integer NOT NULL DEFAULT 0,
 ADD CONSTRAINT model_calibration_runs_daily_identity UNIQUE(run_date,question_id,path,model);
CREATE INDEX calibration_question_idx ON public.model_calibration_runs(question_id);

ALTER TABLE public.model_calibration_config ADD COLUMN max_questions integer NOT NULL DEFAULT 20;
ALTER TABLE public.model_calibration_config ADD CONSTRAINT calibration_config_max_questions CHECK(max_questions BETWEEN 1 AND 20);
UPDATE public.model_calibration_config SET max_questions=20 WHERE id=true;
ALTER TABLE public.model_calibration_config DROP COLUMN max_brands, DROP COLUMN max_questions_per_brand;

CREATE FUNCTION public.claim_model_calibration_run(
 p_run_date date,
 p_question_id uuid,
 p_question_text text,
 p_path text,
 p_model text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
 existing public.model_calibration_runs%ROWTYPE;
 total_attempts integer;
BEGIN
 IF p_run_date <> (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
  RETURN jsonb_build_object('state','wrong_day');
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('model-calibration:' || p_run_date::text,0));
 SELECT COALESCE(sum(attempt_count),0) INTO total_attempts FROM public.model_calibration_runs WHERE run_date=p_run_date;
 SELECT * INTO existing FROM public.model_calibration_runs
  WHERE run_date=p_run_date AND question_id=p_question_id AND path=p_path AND model=p_model FOR UPDATE;
 IF FOUND AND (existing.status IN ('ok','error') OR (existing.status='running' AND existing.updated_at >= now()-interval '10 minutes')) THEN
  RETURN jsonb_build_object('state','skipped','id',existing.id);
 END IF;
 IF total_attempts >= 80 THEN
  RETURN jsonb_build_object('state','capped');
 END IF;
 IF NOT FOUND THEN
  INSERT INTO public.model_calibration_runs(run_date,question_id,question_text,path,model,status,attempt_count)
   VALUES(p_run_date,p_question_id,p_question_text,p_path,p_model,'running',1) RETURNING id INTO existing.id;
 ELSE
  UPDATE public.model_calibration_runs SET status='running',attempt_count=attempt_count+1,
   answer_text='',citations_count=0,cited_domains='{}',cited_urls_count=0,input_tokens=0,output_tokens=0,
   reasoning_tokens=NULL,cost_usd=0,duration_ms=0,error=NULL,updated_at=now() WHERE id=existing.id;
 END IF;
 RETURN jsonb_build_object('state','claimed','id',existing.id);
END;
$$;
REVOKE ALL ON FUNCTION public.claim_model_calibration_run(date,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_model_calibration_run(date,uuid,text,text,text) TO service_role;

REVOKE ALL ON public.model_calibration_questions,public.model_calibration_runs,public.model_calibration_config FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.model_calibration_questions,public.model_calibration_runs TO authenticated;
GRANT SELECT,UPDATE ON public.model_calibration_config TO authenticated;
GRANT ALL ON public.model_calibration_questions,public.model_calibration_runs,public.model_calibration_config TO service_role;