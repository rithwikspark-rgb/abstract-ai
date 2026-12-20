-- Short-lived, pseudonymous quota counters only. No prompts or chat metadata.
CREATE SCHEMA IF NOT EXISTS abstract_internal;
REVOKE ALL ON SCHEMA abstract_internal FROM PUBLIC,anon,authenticated;
CREATE TABLE abstract_internal.chat_windows (
  bucket text PRIMARY KEY,
  hits timestamptz[] NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX chat_windows_expiry ON abstract_internal.chat_windows(expires_at);
ALTER TABLE abstract_internal.chat_windows ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.admit_chat(p_user text, p_ip text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  tick timestamptz;
  u timestamptz[]; ip timestamptz[];
  wait_until timestamptz;
BEGIN
  IF p_user IS NULL OR p_ip IS NULL OR p_user !~ '^u:[a-f0-9]{64}$' OR p_ip !~ '^i:[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid bucket';
  END IF;
  -- Consistent lock order. Only requests sharing a bucket contend.
  PERFORM pg_advisory_xact_lock(1121,hashtext(p_user));
  PERFORM pg_advisory_xact_lock(1122,hashtext(p_ip));
  tick := clock_timestamp();
  SELECT ARRAY(SELECT t FROM abstract_internal.chat_windows,unnest(hits) t
    WHERE bucket=p_user AND t>tick-interval '60 seconds' ORDER BY t) INTO u;
  SELECT ARRAY(SELECT t FROM abstract_internal.chat_windows,unnest(hits) t
    WHERE bucket=p_ip AND t>tick-interval '60 seconds' ORDER BY t) INTO ip;
  wait_until:=greatest(CASE WHEN cardinality(u)>=20 THEN u[1] END,
                       CASE WHEN cardinality(ip)>=20 THEN ip[1] END);
  IF wait_until IS NOT NULL THEN
    RETURN greatest(1,ceil(60-extract(epoch FROM tick-wait_until))::integer);
  END IF;
  INSERT INTO abstract_internal.chat_windows(bucket,hits,expires_at)
  VALUES (p_user,array_append(u,tick),tick+interval '60 seconds'),
         (p_ip,array_append(ip,tick),tick+interval '60 seconds')
  ON CONFLICT(bucket) DO UPDATE SET hits=excluded.hits,expires_at=excluded.expires_at;
  IF random()<0.04 THEN
    DELETE FROM abstract_internal.chat_windows WHERE bucket IN (
      SELECT bucket FROM abstract_internal.chat_windows WHERE expires_at<tick
      ORDER BY expires_at LIMIT 200 FOR UPDATE SKIP LOCKED
    );
  END IF;
  RETURN 0;
END;
$$;
REVOKE ALL ON FUNCTION public.admit_chat FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admit_chat TO service_role;
NOTIFY pgrst, 'reload schema';
