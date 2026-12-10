CREATE TABLE public.clara_ai_usage (
  user_id uuid NOT NULL,
  day date NOT NULL DEFAULT current_date,
  calls integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
GRANT SELECT ON public.clara_ai_usage TO authenticated;
GRANT ALL ON public.clara_ai_usage TO service_role;
ALTER TABLE public.clara_ai_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own usage select" ON public.clara_ai_usage FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

CREATE OR REPLACE FUNCTION public.clara_use_ai(p_limit integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  n integer;
BEGIN
  IF uid IS NULL THEN RETURN false; END IF;
  INSERT INTO public.clara_ai_usage (user_id, day, calls) VALUES (uid, current_date, 1)
  ON CONFLICT (user_id, day) DO UPDATE SET calls = public.clara_ai_usage.calls + 1
  RETURNING calls INTO n;
  RETURN n <= LEAST(GREATEST(p_limit, 1), 200);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.clara_use_ai(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.clara_use_ai(integer) TO authenticated, service_role;