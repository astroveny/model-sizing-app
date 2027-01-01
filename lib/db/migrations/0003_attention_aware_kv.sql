ALTER TABLE `llm_models` ADD `attention_type` text;--> statement-breakpoint
ALTER TABLE `llm_models` ADD `kv_lora_rank` integer;--> statement-breakpoint
ALTER TABLE `llm_models` ADD `qk_rope_head_dim` integer;--> statement-breakpoint
ALTER TABLE `llm_models` ADD `full_attention_layers` integer;--> statement-breakpoint
ALTER TABLE `llm_models` ADD `sliding_window` integer;--> statement-breakpoint
-- P14.6b: the seed loader only inserts missing rows, so bring unedited seed rows (origin = 'seed') up to date.
-- Rows the user added ('user') or edited ('seed-edited') are left alone.
UPDATE `llm_models` SET `attention_type` = 'mla', `kv_lora_rank` = 512, `qk_rope_head_dim` = 64,
  `notes` = 'MLA (Multi-Head Latent Attention): caches a 512-value latent + 64-value RoPE key per layer per token. KV heads / head dim are not used for MLA. Active params ~37B from 256 experts with top-8 routing.'
  WHERE `id` = 'deepseek-v3' AND `origin` = 'seed' AND `attention_type` IS NULL;--> statement-breakpoint
UPDATE `llm_models` SET `attention_type` = 'gqa', `full_attention_layers` = 21, `sliding_window` = 4096
  WHERE `id` = 'gemma-2-9b' AND `origin` = 'seed' AND `attention_type` IS NULL;--> statement-breakpoint
UPDATE `llm_models` SET `attention_type` = 'gqa', `full_attention_layers` = 23, `sliding_window` = 4096
  WHERE `id` = 'gemma-2-27b' AND `origin` = 'seed' AND `attention_type` IS NULL;
