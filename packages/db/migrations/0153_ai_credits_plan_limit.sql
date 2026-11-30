-- One ai_credits limit replaces the four per-unit AI allowances. Known plans take the catalogue
-- placeholders; any other plan keeps its old allowances counted at their credit weights
-- (chat 1, Ask 2, content 5, scan 5).
UPDATE plans
SET limits = (limits - 'ai_conversation' - 'ai_content' - 'ai_ask' - 'ai_scan')
  || jsonb_build_object('ai_credits', CASE code
    WHEN 'free' THEN 100
    WHEN 'starter' THEN 500
    WHEN 'growth' THEN 2000
    WHEN 'pro' THEN 8000
    ELSE coalesce((limits->>'ai_conversation')::int, 0)
      + coalesce((limits->>'ai_ask')::int, 0) * 2
      + coalesce((limits->>'ai_content')::int, 0) * 5
      + coalesce((limits->>'ai_scan')::int, 0) * 5
  END)
WHERE limits->'ai_credits' IS NULL;
