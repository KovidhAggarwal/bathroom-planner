-- Online payments (Razorpay): prices you set on the admin page, and every payment started online.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO settings (key, value) VALUES
  ('price_month', '999'),          -- rupees for 1 month
  ('price_year', '9999'),          -- rupees for 12 months
  ('new_shop_devices', '2'),       -- computers allowed for a shop that buys online
  ('contact', '');                 -- your phone / WhatsApp, shown on the buy page

CREATE TABLE orders (
  id TEXT PRIMARY KEY,                  -- Razorpay order id
  kind TEXT NOT NULL CHECK (kind IN ('new', 'renew')),
  shop_id TEXT,                         -- renew: the shop; new: set once the shop is made
  username TEXT NOT NULL,
  plan TEXT NOT NULL,                   -- month / year
  months INTEGER NOT NULL,
  amount INTEGER NOT NULL,              -- rupees
  details TEXT NOT NULL DEFAULT '{}',   -- new shop: name, phone, city, owner name, password hash
  status TEXT NOT NULL DEFAULT 'created', -- created / paid
  payment_id TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT
);
CREATE INDEX orders_status ON orders (status, created_at);
