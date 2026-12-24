ALTER FUNCTION public.enforce_collection_question_limit() SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.enforce_collection_question_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_collection_question_limit() TO service_role;

ALTER POLICY "collection_questions_owner_select" ON public.collection_questions
  USING ((select auth.uid()) = user_id);
ALTER POLICY "collection_questions_admin_select" ON public.collection_questions
  USING (public.has_role((select auth.uid()), 'admin'));
ALTER POLICY "collection_readings_owner_select" ON public.collection_readings
  USING ((select auth.uid()) = user_id);
ALTER POLICY "collection_readings_admin_select" ON public.collection_readings
  USING (public.has_role((select auth.uid()), 'admin'));
ALTER POLICY "collection_answers_owner_select" ON public.collection_answers
  USING ((select auth.uid()) = user_id);
ALTER POLICY "collection_answers_admin_select" ON public.collection_answers
  USING (public.has_role((select auth.uid()), 'admin'));
ALTER POLICY "collection_citations_owner_select" ON public.collection_citations
  USING ((select auth.uid()) = user_id);
ALTER POLICY "collection_citations_admin_select" ON public.collection_citations
  USING (public.has_role((select auth.uid()), 'admin'));