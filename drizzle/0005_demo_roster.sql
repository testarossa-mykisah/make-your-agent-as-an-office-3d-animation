-- Upgrade the old demo only when all eight agents match their original settings.
CREATE TEMP TABLE legacy_demo_agents (id INTEGER PRIMARY KEY, sort_order INTEGER NOT NULL);
--> statement-breakpoint
WITH legacy(sort_order, provider, model, role, color, char_key) AS (
  VALUES
    (0, 'OpenAI', 'GPT-5', 'Koordinator Misi', '#37C978', 'robot'),
    (1, 'Anthropic', 'Claude Sonnet 4.5', 'Programmer', '#E8833A', 'book'),
    (2, 'Google', 'Gemini 2.5 Pro', 'Peneliti', '#4C8DFF', 'star'),
    (3, 'Meta', 'Muse Wonder', 'Penulis dan Perencana', '#B465E8', 'spark'),
    (4, 'xAI', 'Grok 4', 'Pengkritik', '#E5484D', 'visor'),
    (5, 'DeepSeek', 'DeepSeek R1', 'Penalar Logika', '#00B8A9', 'whale'),
    (6, 'Alibaba', 'Qwen3-Max', 'Spesialis Multibahasa', '#FF6B9D', 'scarf'),
    (7, 'Mistral', 'Mistral Large', 'Editor dan Peringkas', '#F4B942', 'wind')
), matching_agents AS (
  SELECT agents.id, agents.sort_order
  FROM agents
  JOIN legacy USING (sort_order, provider, model, role, color, char_key)
  WHERE agents.is_custom = 0 AND agents.active = 1 AND agents.instruction = ''
)
INSERT INTO legacy_demo_agents (id, sort_order)
SELECT id, sort_order
FROM matching_agents
WHERE (SELECT COUNT(*) FROM agents) = 8
  AND (SELECT COUNT(DISTINCT sort_order) FROM matching_agents) = 8;
--> statement-breakpoint
UPDATE agents
SET model = CASE sort_order
  WHEN 0 THEN 'GPT-6.2 Astra'
  WHEN 1 THEN 'Claude Fable 5.2'
  WHEN 2 THEN 'Gemini 4 Neon'
END
WHERE id IN (SELECT id FROM legacy_demo_agents WHERE sort_order < 3);
--> statement-breakpoint
DELETE FROM agents
WHERE id IN (SELECT id FROM legacy_demo_agents WHERE sort_order >= 3);
--> statement-breakpoint
DROP TABLE legacy_demo_agents;
