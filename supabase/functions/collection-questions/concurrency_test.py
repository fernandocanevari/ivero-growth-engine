"""Disposable PostgreSQL only. Never accepts a remote host or environment credentials."""
import concurrent.futures
import json
import threading
import time
import psycopg2
from psycopg2.extras import register_uuid

register_uuid()

DSN = "host=/tmp/p190/socket port=55490 dbname=postgres user=postgres"
BRAND = "10000000-0000-4000-8000-000000000010"
OWNER = "20000000-0000-4000-8000-000000000010"
TEXTS = ["Como escolher um dentista?", "Qual tratamento é acessível?", "Como avaliar a qualidade?", "Qual opção atende crianças?", "Como tratar dentes sensíveis?"]
ORIGINS = ["ivero"] * 5

def connect():
    return psycopg2.connect(DSN)

def wave(controller):
    barrier = threading.Barrier(11)
    def invoke(_):
        with connect() as conn:
            with conn.cursor() as cur:
                cur.execute("SET LOCAL request.jwt.claim.role = 'service_role'")
                barrier.wait()
                cur.execute("SELECT public.reserve_collection_suggestion(%s,%s)", (BRAND, OWNER))
                return cur.fetchone()[0]
    with controller.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(hashtextextended('collection_brand:'||%s,0))", (BRAND,))
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
        futures = [executor.submit(invoke, i) for i in range(10)]
        barrier.wait()
        with connect() as observer:
            deadline = time.monotonic() + 15
            while True:
                with observer.cursor() as cur:
                    cur.execute("SELECT count(*) FROM pg_stat_activity WHERE query LIKE 'SELECT public.reserve_collection_suggestion%%' AND wait_event_type='Lock'")
                    waiting = cur.fetchone()[0]
                observer.commit()
                if waiting == 10:
                    break
                if time.monotonic() > deadline:
                    raise AssertionError(f"expected ten blocked sessions, got {waiting}")
                threading.Event().wait(0.01)
        controller.commit()
        return [f.result() for f in futures]

with connect() as controller:
    with controller.cursor() as cur:
        cur.execute("INSERT INTO public.brand_settings(id,user_id) VALUES(%s,%s)", (BRAND, OWNER))
        cur.execute("INSERT INTO public.assinaturas(user_id,status,plano) VALUES(%s,'ativo','presenca')", (OWNER,))
    controller.commit()  # Local-only session coordination, discarded below.
    try:
        for n in range(1, 5):
            results = wave(controller)
            winners = [r for r in results if r['ok']]
            assert len(winners) == (1 if n <= 3 else 0), results
            refused = [r['reason'] for r in results if not r['ok']]
            assert refused == (["suggestion_in_progress"] * 9 if n <= 3 else ["rate_limited"] * 10), results
            print(json.dumps({"wave": n, "sessions": 10, "allowed": len(winners), "refused": len(refused), "reason": refused[0]}), flush=True)
            with controller.cursor() as cur:
                if winners:
                    cur.execute("SELECT public.finish_collection_suggestion(%s,'failed',NULL,NULL,NULL,NULL,'claude-sonnet-4-6',0)", (winners[0]['id'],))
                cur.execute("SELECT count(*) FROM public.collection_question_suggestions WHERE brand_id=%s AND status IN ('reserved','ready','failed')", (BRAND,))
                assert cur.fetchone()[0] == min(n, 3)
            controller.commit()
        # Confirm then delay the replacement inside a test-only trigger.
        with controller.cursor() as cur:
            cur.execute("SET LOCAL request.jwt.claim.role='service_role'")
            cur.execute("SELECT public.confirm_collection_questions(%s,%s,%s,%s)", (BRAND, OWNER, TEXTS, ORIGINS))
            assert cur.fetchone()[0]['ok']
            cur.execute("UPDATE public.collection_questions SET locked_until=now()-interval '1 second' WHERE brand_id=%s", (BRAND,))
            cur.execute("CREATE OR REPLACE FUNCTION public.test_pause_question() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_advisory_xact_lock(918901);RETURN NEW;END $$")
            cur.execute("CREATE TRIGGER test_pause_question BEFORE INSERT ON public.collection_questions FOR EACH ROW EXECUTE FUNCTION public.test_pause_question()")
        controller.commit()
        with controller.cursor() as cur:
            cur.execute("SELECT pg_advisory_xact_lock(918901)")
        def replace():
            with connect() as conn:
                with conn.cursor() as cur:
                    cur.execute("SET LOCAL request.jwt.claim.role='service_role'")
                    cur.execute("SELECT public.confirm_collection_questions(%s,%s,%s,%s)", (BRAND, OWNER, TEXTS, ORIGINS))
                    return cur.fetchone()[0]
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as executor:
            future = executor.submit(replace)
            with connect() as observer:
                deadline = time.monotonic() + 15
                while True:
                    with observer.cursor() as cur:
                        cur.execute("SELECT count(*) FROM pg_stat_activity WHERE query LIKE 'SELECT public.confirm_collection_questions%%' AND wait_event_type='Lock'")
                        blocked = cur.fetchone()[0]
                    observer.commit()
                    if blocked:
                        break
                    if time.monotonic() > deadline:
                        raise AssertionError("replacement did not reach test trigger")
                    threading.Event().wait(0.01)
                with observer.cursor() as cur:
                    cur.execute("SELECT count(*),array_agg(id ORDER BY id) FROM public.collection_questions WHERE brand_id=%s AND ativo AND confirmed_at IS NOT NULL", (BRAND,))
                    count, old_ids = cur.fetchone()
                    assert count == 5  # Scheduler's exact-five candidate, not the uncommitted zero.
                observer.commit()
            controller.commit()
            result = future.result()
            assert result['ok'] and result['replaced'] == 5
        with controller.cursor() as cur:
            cur.execute("SELECT count(*),array_agg(id ORDER BY id) FROM public.collection_questions WHERE brand_id=%s AND ativo AND confirmed_at IS NOT NULL", (BRAND,))
            count, new_ids = cur.fetchone()
            assert count == 5 and set(new_ids).isdisjoint(old_ids)
            cur.execute("SELECT count(*) FROM public.collection_questions WHERE brand_id=%s AND NOT ativo", (BRAND,))
            assert cur.fetchone()[0] == 5
        print(json.dumps({"scheduler_candidate_before_commit": 5, "after_commit": 5, "old_inactive": 5}), flush=True)
        controller.commit()
    finally:
        controller.rollback()
        with controller.cursor() as cur:
            cur.execute("SET LOCAL request.jwt.claim.role='service_role'")
            cur.execute("DROP TRIGGER IF EXISTS test_pause_question ON public.collection_questions")
            cur.execute("DROP FUNCTION IF EXISTS public.test_pause_question()")
            cur.execute("DELETE FROM public.brand_settings WHERE id=%s", (BRAND,))
            cur.execute("DELETE FROM public.assinaturas WHERE user_id=%s", (OWNER,))
        controller.commit()
    with controller.cursor() as cur:
        for table in ['collection_questions','collection_readings','collection_answers','collection_question_suggestions']:
            cur.execute(f"SELECT count(*) FROM public.{table}")
            assert cur.fetchone()[0] == 0
    print("All concurrency fixtures discarded; four collection tables remain empty.")
