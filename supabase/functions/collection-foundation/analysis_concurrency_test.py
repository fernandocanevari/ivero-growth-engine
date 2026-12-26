import concurrent.futures
import json
import threading
import psycopg2

DSN = 'host=/tmp/p191a/socket port=55491 dbname=p191a user=postgres'
REPETITIONS = 50
ANSWERS = 20
stats = {'busy': 0, 'empty': 0, 'errors': 0, 'duplicates': 0}

for iteration in range(REPETITIONS):
    suffix = f'{iteration + 1:012d}'
    brand = f'50000000-0000-4000-8000-{suffix}'
    user = f'60000000-0000-4000-8000-{suffix}'
    question = f'70000000-0000-4000-8000-{suffix}'
    reading = f'80000000-0000-4000-8000-{suffix}'
    setup = psycopg2.connect(DSN)
    try:
        with setup.cursor() as cur:
            cur.execute('INSERT INTO public.brand_settings(id,brand_name,website,user_id) VALUES(%s,%s,%s,%s)', (brand,'Ivero','ivero.com.br',user))
            cur.execute('INSERT INTO public.collection_questions(id,brand_id,user_id,texto) VALUES(%s,%s,%s,%s)', (question,brand,user,'Pergunta de concorrência'))
            cur.execute('INSERT INTO public.collection_readings(id,brand_id,user_id,status) VALUES(%s,%s,%s,%s)', (reading,brand,user,'completed'))
            cur.execute('''INSERT INTO public.collection_answers(reading_id,brand_id,user_id,question_id,engine,repetition,status,resposta_texto)
                SELECT %s,%s,%s,%s,'chatgpt',g,'ok','Ivero.' FROM generate_series(1,%s) g''', (reading,brand,user,question,ANSWERS))
        setup.commit()
        barrier = threading.Barrier(2)
        def invoke():
            with psycopg2.connect(DSN) as connection:
                with connection.cursor() as cur:
                    cur.execute('SET ROLE service_role')
                    barrier.wait(timeout=20)
                    cur.execute('SELECT public.analyze_collection_answers(200)')
                    return cur.fetchone()[0]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
            futures = [executor.submit(invoke) for _ in range(2)]
            results = [future.result(timeout=40) for future in futures]
        assert sum(r.get('errors', 0) for r in results) == 0, results
        assert sum(r.get('analyzed', 0) for r in results) == ANSWERS, results
        for result in results:
            if result.get('skipped') == 'busy':
                stats['busy'] += 1
            elif result.get('analyzed') == 0:
                stats['empty'] += 1
        with setup.cursor() as cur:
            cur.execute('SELECT count(*) FROM public.collection_answer_analysis WHERE brand_id=%s', (brand,))
            assert cur.fetchone()[0] == ANSWERS
            cur.execute('SELECT count(*) FROM (SELECT answer_id,analysis_version FROM public.collection_answer_analysis WHERE brand_id=%s GROUP BY answer_id,analysis_version HAVING count(*)>1) d', (brand,))
            assert cur.fetchone()[0] == 0
    finally:
        setup.rollback()
        with setup.cursor() as cur:
            cur.execute('DELETE FROM public.brand_settings WHERE id=%s', (brand,))
        setup.commit()
        setup.close()

with psycopg2.connect(DSN) as connection:
    with connection.cursor() as cur:
        cur.execute('SELECT (SELECT count(*) FROM public.collection_answers), (SELECT count(*) FROM public.collection_readings), (SELECT count(*) FROM public.collection_answer_analysis)')
        counts = cur.fetchone()
        assert counts == (0,0,0), counts
print(json.dumps({'repetitions': REPETITIONS, 'sessions_per_repetition': 2, 'answers_per_repetition': ANSWERS, **stats, 'final_rows': 0}), flush=True)
