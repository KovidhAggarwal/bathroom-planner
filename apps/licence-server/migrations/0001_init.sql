-- Shops that bought the planner, their logins, the PCs they use it on, and what they paid.
CREATE TABLE shops (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  paid_until TEXT NOT NULL,             -- YYYY-MM-DD, last day the app works (inclusive)
  max_devices INTEGER NOT NULL DEFAULT 2,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  UNIQUE (shop_id, device_id)
);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,              -- rupees
  months INTEGER NOT NULL,
  method TEXT NOT NULL DEFAULT '',      -- UPI / bank / cash
  reference TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  paid_on TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX users_shop ON users (shop_id);
CREATE INDEX devices_shop ON devices (shop_id);
CREATE INDEX payments_shop ON payments (shop_id);
