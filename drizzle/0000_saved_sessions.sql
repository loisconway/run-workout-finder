CREATE TABLE `saved_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_key_hash` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`distance_meters` integer NOT NULL,
	`estimated_duration_seconds` integer NOT NULL,
	`description` text NOT NULL,
	`plan_json` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `saved_sessions_owner_created_idx` ON `saved_sessions` (`owner_key_hash`,`created_at`);