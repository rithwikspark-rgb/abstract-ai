-- A saved answer must retain its source and context limitations on reload.
ALTER TABLE public.chat_messages ADD COLUMN warning text CHECK (length(warning) <= 500);

CREATE OR REPLACE FUNCTION public.save_chat_turn(
  p_session uuid, p_new boolean, p_expected integer, p_title text,
  p_personalized boolean, p_question jsonb, p_answer jsonb,
  p_version timestamptz, p_patch jsonb, p_facts jsonb, p_summary text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  owner_id uuid := auth.uid();
  student public.user_profiles%ROWTYPE;
  before_count integer;
  changed boolean := false;
  can_learn boolean := false;
  n integer;
  stamp timestamptz;
  patch jsonb := jsonb_strip_nulls(coalesce(p_patch,'{}'::jsonb));
  normalized public.user_profiles%ROWTYPE;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF p_personalized AND p_version IS NOT NULL THEN
    SELECT * INTO student FROM public.user_profiles WHERE user_id=owner_id FOR UPDATE;
    can_learn := student.auto_memory_enabled AND student.personalized_mode AND student.updated_at=p_version;
  END IF;
  IF p_new THEN
    INSERT INTO public.chat_sessions(id,user_id,title) VALUES(p_session,owner_id,left(p_title,200))
    ON CONFLICT(id) DO NOTHING;
  END IF;
  SELECT message_count INTO before_count FROM public.chat_sessions
    WHERE id=p_session AND user_id=owner_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chat unavailable' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT FROM public.chat_messages WHERE id=(p_question->>'id')::uuid AND session_id=p_session AND role='user')
     AND EXISTS(SELECT FROM public.chat_messages WHERE id=(p_answer->>'id')::uuid AND session_id=p_session AND role='assistant') THEN
    RETURN jsonb_build_object('duplicate',true,'updated',false);
  END IF;
  IF before_count IS DISTINCT FROM p_expected OR (p_new AND before_count<>0) THEN
    RAISE EXCEPTION 'Chat changed during generation' USING ERRCODE='PT409';
  END IF;
  stamp := clock_timestamp();
  INSERT INTO public.chat_messages
    (id,session_id,user_id,role,content,web_search_used,personalized_used,attachments_meta,sources,
     followups,widgets_payload,token_estimate,created_at,grounding_entry,model,warning)
  VALUES
    ((p_question->>'id')::uuid,p_session,owner_id,'user',p_question->>'content',false,p_personalized,
      coalesce(p_question->'attachments_meta','[]'),'[]','{}','[]',(p_question->>'token_estimate')::int,stamp,NULL,NULL,NULL),
    ((p_answer->>'id')::uuid,p_session,owner_id,'assistant',p_answer->>'content',
      (p_answer->>'web_search_used')::boolean,p_personalized,'[]',coalesce(p_answer->'sources','[]'),
      ARRAY(SELECT jsonb_array_elements_text(p_answer->'followups')),coalesce(p_answer->'widgets_payload','[]'),
      (p_answer->>'token_estimate')::int,stamp+interval '1 microsecond',p_answer->>'grounding_entry',p_answer->>'model',nullif(p_answer->>'warning',''));

  IF can_learn THEN
    IF patch <> '{}'::jsonb THEN
      -- Populate only the allowed user-facing fields. Existing scores survive
      -- a partial update. The model cannot change consent or ownership.
      normalized := jsonb_populate_record(student,patch);
      IF patch ? 'exam_scores' THEN normalized.exam_scores := student.exam_scores || normalized.exam_scores; END IF;
      IF normalized IS DISTINCT FROM student THEN
        UPDATE public.user_profiles SET
          highest_education=normalized.highest_education, currently_studying=normalized.currently_studying,
          current_course=normalized.current_course, current_institution=normalized.current_institution,
          current_year=normalized.current_year, current_city=normalized.current_city, career_goal=normalized.career_goal,
          learning_mode=normalized.learning_mode, target_degree=normalized.target_degree,
          interests=normalized.interests, annual_budget_inr=normalized.annual_budget_inr,
          exam_scores=normalized.exam_scores, preferred_locations=normalized.preferred_locations
        WHERE user_id=owner_id;
        changed := true;
      END IF;
    END IF;
    INSERT INTO public.user_memories AS m(user_id,memory_key,category,fact_text,source_session_id)
    SELECT owner_id,f.memory_key,f.category,f.fact_text,p_session
    FROM jsonb_to_recordset(coalesce(p_facts,'[]')) AS f(memory_key text,category text,fact_text text)
    ON CONFLICT (user_id,memory_key) DO UPDATE SET
      fact_text=excluded.fact_text,category=excluded.category,source_session_id=excluded.source_session_id,is_active=true
    WHERE (m.fact_text,m.category,m.is_active) IS DISTINCT FROM (excluded.fact_text,excluded.category,true);
    GET DIAGNOSTICS n = ROW_COUNT;
    changed := changed OR n>0;
    IF nullif(trim(p_summary),'') IS NOT NULL AND (before_count=0 OR (before_count+2)%4=0) THEN
      UPDATE public.chat_sessions SET rolling_summary=left(p_summary,600) WHERE id=p_session AND user_id=owner_id;
    END IF;
  END IF;
  RETURN jsonb_build_object('duplicate',false,'updated',changed);
END;
$$;
REVOKE ALL ON FUNCTION public.save_chat_turn FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_chat_turn TO authenticated;

NOTIFY pgrst, 'reload schema';
