CREATE TABLE `models` (
	`product_id` text PRIMARY KEY NOT NULL,
	`file` text NOT NULL,
	`bbox_mm` text NOT NULL,
	`triangles` integer NOT NULL,
	`file_bytes` integer NOT NULL,
	`made_by` text,
	`checked_at` text,
	`checked_by` text,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`brand` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`series` text,
	`category` text NOT NULL,
	`style` text,
	`finish` text,
	`width_mm` real NOT NULL,
	`height_mm` real NOT NULL,
	`depth_mm` real NOT NULL,
	`size_source` text NOT NULL,
	`web_size` text,
	`origin_rule` text NOT NULL,
	`mount` text NOT NULL,
	`install_height_mm` integer,
	`part` text NOT NULL,
	`pedestal` text NOT NULL,
	`set_of` text,
	`photo` text,
	`notes` text NOT NULL,
	`status` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_code_unique` ON `products` (`code`);--> statement-breakpoint
CREATE TABLE `shop_products` (
	`product_id` text PRIMARY KEY NOT NULL,
	`mrp` integer,
	`sell_price` integer,
	`stock` integer,
	`hidden` integer DEFAULT false NOT NULL,
	`shop_notes` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
