CREATE TABLE public.clara_memories (
  user_id uuid PRIMARY KEY,
  summary text NOT NULL DEFAULT '',
  facts jsonb NOT NULL DEFAULT '[]'::jsonb,
  moments jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.clara_memories TO authenticated;
GRANT ALL ON public.clara_memories TO service_role;
ALTER TABLE public.clara_memories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own memory select" ON public.clara_memories FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Own memory insert" ON public.clara_memories FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Own memory update" ON public.clara_memories FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Own memory delete" ON public.clara_memories FOR DELETE TO authenticated USING (user_id = (select auth.uid()));

CREATE TABLE public.clara_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  entry jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX clara_activity_user_created_idx ON public.clara_activity (user_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.clara_activity TO authenticated;
GRANT ALL ON public.clara_activity TO service_role;
ALTER TABLE public.clara_activity ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own activity select" ON public.clara_activity FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Own activity insert" ON public.clara_activity FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Own activity delete" ON public.clara_activity FOR DELETE TO authenticated USING (user_id = (select auth.uid()));