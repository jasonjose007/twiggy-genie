BEGIN;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  email text,
  password_hash text,
  account_type text NOT NULL CHECK (account_type IN ('standard', 'evaluation')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (account_type = 'standard' AND email IS NOT NULL AND password_hash IS NOT NULL)
    OR (account_type = 'evaluation' AND email IS NULL AND password_hash IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique
  ON users (lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  city text NOT NULL CHECK (city IN ('Bengaluru', 'Chennai', 'Delhi', 'Hyderabad', 'Mumbai', 'Pune')),
  address text CHECK (address IS NULL OR length(address) <= 300),
  latitude double precision CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  diet text NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens text[] NOT NULL DEFAULT '{}'
    CHECK (allergens <@ ARRAY['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish']::text[]),
  budget integer NOT NULL CHECK (budget BETWEEN 1 AND 100000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((latitude IS NULL) = (longitude IS NULL))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash char(64) PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS cart_revisions (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cart_items (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dish_id text NOT NULL CHECK (dish_id ~ '^D[0-9]{4}$'),
  restaurant_id text NOT NULL CHECK (restaurant_id ~ '^R[0-9]{3}$'),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, dish_id)
);
CREATE INDEX IF NOT EXISTS cart_items_user_restaurant_idx ON cart_items(user_id, restaurant_id);

CREATE TABLE IF NOT EXISTS order_previews (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_version bigint NOT NULL CHECK (cart_version >= 0),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  total integer NOT NULL CHECK (total >= 0),
  expires_at timestamptz NOT NULL,
  approved_at timestamptz,
  second_approved_at timestamptz,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE order_previews DROP CONSTRAINT IF EXISTS order_previews_snapshot_check;
ALTER TABLE order_previews ADD CONSTRAINT order_previews_snapshot_check
  CHECK (jsonb_typeof(snapshot) = 'object');
CREATE INDEX IF NOT EXISTS order_previews_user_idx ON order_previews(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS order_previews_expiry_idx ON order_previews(expires_at) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  preview_id uuid NOT NULL UNIQUE REFERENCES order_previews(id),
  total integer NOT NULL CHECK (total >= 0),
  status text NOT NULL CHECK (status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS restaurant_suborders (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL CHECK (restaurant_id ~ '^R[0-9]{3}$'),
  status text NOT NULL CHECK (status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')),
  eta_minutes integer NOT NULL CHECK (eta_minutes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, restaurant_id)
);

CREATE TABLE IF NOT EXISTS order_items (
  id uuid PRIMARY KEY,
  suborder_id uuid NOT NULL REFERENCES restaurant_suborders(id) ON DELETE CASCADE,
  dish_id text NOT NULL CHECK (dish_id ~ '^D[0-9]{4}$'),
  dish_name text NOT NULL,
  unit_price integer NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_items_suborder_idx ON order_items(suborder_id);

CREATE OR REPLACE FUNCTION reject_order_item_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'order item snapshots are immutable';
END;
$$;
DROP TRIGGER IF EXISTS order_items_immutable ON order_items;
CREATE TRIGGER order_items_immutable
  BEFORE UPDATE OR DELETE ON order_items
  FOR EACH ROW EXECUTE FUNCTION reject_order_item_mutation();

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key_hash char(64) PRIMARY KEY CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz NOT NULL,
  window_seconds integer NOT NULL CHECK (window_seconds > 0),
  attempts integer NOT NULL CHECK (attempts > 0)
);

CREATE TABLE IF NOT EXISTS chat_turns (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
  content text NOT NULL CHECK (length(content) <= 8000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_turns_user_idx ON chat_turns(user_id, id);

CREATE TABLE IF NOT EXISTS schema_migrations (
  version integer PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO schema_migrations(version) VALUES (1) ON CONFLICT (version) DO NOTHING;

COMMIT;
