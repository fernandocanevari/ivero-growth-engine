import json
import time
import psycopg2

DSN = 'host=/tmp/p191a/socket port=55491 dbname=p191a user=postgres'
BRAND = '50000000-0000-4000-8000-000000000001'
USER = '60000000-0000-4000-8000-000000000001'
QUESTION = '70000000-0000-4000-8000-000000000001'
READING = '80000000-0000-4000-8000-000000000001'

conn = psycopg2.connect(DSN)
try:
    with conn.cursor() as cur:
        cur.execute('INSERT INTO public.brand_settings(id,brand_name,website,user_id) VALUES(%s,%s,%s,%s)', (BRAND,'Ivero','ivero.com.br',USER))
        cur.execute('INSERT INTO public.collection_questions(id,brand_id,user_id,texto) VALUES(%s,%s,%s,%s)', (QUESTION,BRAND,USER,'Pergunta de performance'))
        cur.execute('INSERT INTO public.collection_readings(id,brand_id,user_id,status) VALUES(%s,%s,%s,%s)', (READING,BRAND,USER,'completed'))
        cur.execute('''
            INSERT INTO public.collection_answers(reading_id,brand_id,user_id,question_id,engine,repetition,status,resposta_texto,executado_em)
            SELECT %s,%s,%s,%s,'chatgpt',g,'ok',repeat('cliente ',199)||'Ivero.',now()+g*interval '1 microsecond'
            FROM generate_series(1,10000) AS g
        ''', (READING,BRAND,USER,QUESTION))
    started = time.perf_counter()
    calls = 0
    with conn.cursor() as cur:
        cur.execute('SELECT public.analyze_collection_answers(200)')
        first = cur.fetchone()[0]
        calls += 1
        assert first['analyzed'] == 200 and first['errors'] == 0 and first['remaining'] == 9800, first
        cur.execute('SELECT public.analyze_collection_answers(999)')
        second = cur.fetchone()[0]
        calls += 1
        assert second['analyzed'] == 500 and second['errors'] == 0 and second['remaining'] == 9300, second
        total = first['analyzed'] + second['analyzed']
        remaining = second['remaining']
        while remaining:
            cur.execute('SELECT public.analyze_collection_answers(500)')
            result = cur.fetchone()[0]
            calls += 1
            assert result['errors'] == 0, result
            total += result['analyzed']
            remaining = result['remaining']
        assert total == 10000 and remaining == 0, (total, remaining)
        cur.execute('SELECT count(*) FROM public.collection_answer_analysis')
        rows = cur.fetchone()[0]
        cur.execute('SELECT count(*) FROM (SELECT answer_id,analysis_version FROM public.collection_answer_analysis GROUP BY answer_id,analysis_version HAVING count(*)>1) d')
        duplicates = cur.fetchone()[0]
    elapsed = time.perf_counter() - started
    assert rows == 10000 and duplicates == 0, (rows, duplicates)
    print(json.dumps({'answers':10000,'words_per_answer':200,'first_default_limit':first['analyzed'],'second_requested_999_capped_to':second['analyzed'],'batches':calls,'rows':rows,'duplicates':duplicates,'total_seconds':round(elapsed,3)}), flush=True)
finally:
    conn.rollback()
    with conn.cursor() as cur:
        cur.execute('SELECT (SELECT count(*) FROM public.collection_answers), (SELECT count(*) FROM public.collection_answer_analysis)')
        counts = cur.fetchone()
        assert counts == (0,0), counts
    conn.close()
