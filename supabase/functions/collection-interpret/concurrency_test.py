"""Only disposable localhost PostgreSQL; no provider calls or environment credentials."""
import concurrent.futures
import json
import threading
import time
import uuid
import psycopg2
DSN='host=/tmp/p190/socket port=55490 dbname=p190d_verification user=postgres'
def connect(): return psycopg2.connect(DSN)
def setup(conn):
 b,u,r,q=[str(uuid.uuid4()) for _ in range(4)]
 with conn.cursor() as c:
  c.execute("SET LOCAL request.jwt.claim.role='service_role'")
  c.execute("INSERT INTO public.brand_settings(id,user_id,brand_name,website) VALUES(%s,%s,'Casa Verde','casaverde.com.br')",(b,u))
  c.execute("INSERT INTO public.assinaturas(user_id,status,plano) VALUES(%s,'ativo','presenca')",(u,))
  c.execute("INSERT INTO public.collection_questions(id,brand_id,user_id,texto,origem,confirmed_at) VALUES(%s,%s,%s,'Como escolher um serviço?','ivero',now())",(q,b,u))
  for i in range(4):c.execute("INSERT INTO public.collection_questions(brand_id,user_id,texto,origem,confirmed_at) VALUES(%s,%s,%s,'ivero',now())",(b,u,'Qual serviço atende a necessidade '+str(i)+'?'))
  c.execute("INSERT INTO public.collection_readings(id,brand_id,user_id,status,trigger,engines,repetitions,questions_count,estimated_cost_usd,reserved_at) VALUES(%s,%s,%s,'completed','manual',ARRAY['chatgpt'],1,5,0,now()-interval '21 days')",(r,b,u))
  c.execute("INSERT INTO public.collection_answers(reading_id,brand_id,user_id,question_id,engine,repetition,status,resposta_texto) VALUES(%s,%s,%s,%s,'chatgpt',1,'ok','construa uma casa verde') RETURNING id",(r,b,u,q));a=str(c.fetchone()[0])
  c.execute('SELECT public.analyze_collection_answers(200)');assert c.fetchone()[0]['analyzed']==1
 conn.commit();return b,u,a

def clean(conn,b,u):
 with conn.cursor() as c:
  c.execute("SET LOCAL request.jwt.claim.role='service_role'")
  c.execute('DELETE FROM public.collection_answers WHERE brand_id=%s',(b,))
  c.execute('DELETE FROM public.brand_settings WHERE id=%s',(b,))
  c.execute('DELETE FROM public.assinaturas WHERE user_id=%s',(u,))
 conn.commit()
results={'claim_wins':0,'reservation_wins':0,'both_succeeded':0,'double_claims':0,'escaped_errors':0}
with connect() as control:
 with control.cursor() as c:c.execute("UPDATE public.collection_limits SET daily_cost_cap_usd=.05,monthly_cost_cap_usd=.05 WHERE plano='presenca'")
 control.commit()
 for iteration in range(200):
  b,u,a=setup(control);barrier=threading.Barrier(2);locked=threading.Event();first='claim' if iteration%2 else 'reserve'
  def race(action):
   with connect() as conn:
    with conn.cursor() as c:
     c.execute("SET LOCAL request.jwt.claim.role='service_role'");barrier.wait(timeout=10)
     if action==first:
      c.execute("SELECT pg_advisory_xact_lock(hashtextextended('collection_brand:'||%s,0))",(b,));locked.set()
      deadline=time.monotonic()+10
      with connect() as observer:
       while True:
        with observer.cursor() as check:
         check.execute("SELECT count(*) FROM pg_stat_activity WHERE datname='p190d_verification' AND wait_event_type='Lock' AND (query LIKE 'SELECT public.claim_collection_interpretations%%' OR query LIKE 'SELECT public.reserve_collection_reading%%')")
         waiting=check.fetchone()[0]
        observer.commit()
        if waiting:break
        if time.monotonic()>deadline:raise AssertionError('other transaction never reached shared lock')
        threading.Event().wait(.001)
     else:assert locked.wait(timeout=10)
     if action=='claim':c.execute('SELECT public.claim_collection_interpretations(20)')
     else:c.execute("SELECT public.reserve_collection_reading(%s,'manual',.05)",(b,))
     return c.fetchone()[0]
  try:
   with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
    left=ex.submit(race,'claim');right=ex.submit(race,'reserve');claim=left.result(timeout=20);reserve=right.result(timeout=20)
   got=len(claim['answers'])>0;paid=reserve['allowed'];assert got!=paid,(claim,reserve)
   if got:
    results['claim_wins']+=1;assert reserve['reason'] in ['daily_cap','monthly_cap'];v=claim['answers'][0]
    with control.cursor() as c:
     c.execute('SELECT public.record_collection_interpretation(%s,1,%s,%s)',(a,v['lease_created_at'],json.dumps({'status':'ok','brand_reference':'no','cost_usd':.04})));assert c.fetchone()[0]['recorded']
     c.execute('SELECT (SELECT count(*) FROM public.collection_interpretation_leases WHERE answer_id=%s),(SELECT cost_usd FROM public.collection_answer_interpretation WHERE answer_id=%s)',(a,a));lease,cost=c.fetchone();assert lease==0 and float(cost)==.04
     c.execute("SELECT public.reserve_collection_reading(%s,'manual',.02)",(b,));assert c.fetchone()[0]['reason']=='daily_cap'
    control.commit()
   else:results['reservation_wins']+=1;assert claim['reason'] in ['daily_cap','monthly_cap']
  finally:clean(control,b,u)
 for iteration in range(50):
  b,u,a=setup(control);barrier=threading.Barrier(2)
  def claim_once():
   with connect() as conn:
    with conn.cursor() as c:barrier.wait(timeout=10);c.execute('SELECT public.claim_collection_interpretations(20)');return c.fetchone()[0]
  try:
   with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
    fs=[ex.submit(claim_once) for _ in range(2)];claimed=[f.result(timeout=20) for f in fs]
   assert sum(len(v['answers']) for v in claimed)==1,claimed
  finally:clean(control,b,u)
 with control.cursor() as c:
  for table in ['collection_answers','collection_readings','collection_questions','collection_citations','collection_answer_analysis','collection_answer_interpretation','collection_interpretation_leases']:
   c.execute('SELECT count(*) FROM public.'+table);assert c.fetchone()[0]==0
  c.execute('UPDATE public.collection_limits SET daily_cost_cap_usd=NULL,monthly_cost_cap_usd=NULL')
 control.commit()
print(json.dumps({'budget_race_repetitions':200,'overlapping_claim_repetitions':50,**results,'remaining_fixture_rows':0}),flush=True)
