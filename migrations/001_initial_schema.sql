 -- Schéma initial idempotent repris de la version actuellement déployée.
CREATE TABLE IF NOT EXISTS companies (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      address TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','disabled')),
      plan TEXT NOT NULL DEFAULT 'free',
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Administrateur',
      is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      sku TEXT,
      purchase_price DOUBLE PRECISION NOT NULL DEFAULT 0,
      suggested_price DOUBLE PRECISION NOT NULL DEFAULT 0,
      stock DOUBLE PRECISION NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      invoice_no TEXT NOT NULL,
      customer_name TEXT,
      subtotal DOUBLE PRECISION NOT NULL,
      discount DOUBLE PRECISION NOT NULL DEFAULT 0,
      total DOUBLE PRECISION NOT NULL,
      paid DOUBLE PRECISION NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'Espèces',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(company_id, invoice_no)
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id SERIAL PRIMARY KEY,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      product_name TEXT NOT NULL,
      quantity DOUBLE PRECISION NOT NULL,
      unit_price DOUBLE PRECISION NOT NULL,
      purchase_price DOUBLE PRECISION NOT NULL,
      line_total DOUBLE PRECISION NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      sid VARCHAR NOT NULL PRIMARY KEY,
      sess JSON NOT NULL,
      expire TIMESTAMP(6) NOT NULL
    );
    CREATE INDEX IF NOT EXISTS user_sessions_expire_idx ON user_sessions(expire);
    CREATE INDEX IF NOT EXISTS products_company_idx ON products(company_id);
    CREATE INDEX IF NOT EXISTS invoices_company_created_idx ON invoices(company_id, created_at DESC);
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
    CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, action TEXT NOT NULL,
      details JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS customers (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS suppliers (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS expenses (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      label TEXT NOT NULL, amount NUMERIC(14,2) NOT NULL CHECK(amount >= 0), category TEXT,
      note TEXT, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS stock_movements (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, movement_type TEXT NOT NULL,
      quantity NUMERIC(14,3) NOT NULL, note TEXT, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS customers_company_idx ON customers(company_id);
    CREATE INDEX IF NOT EXISTS suppliers_company_idx ON suppliers(company_id);
    CREATE INDEX IF NOT EXISTS expenses_company_created_idx ON expenses(company_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS audit_company_created_idx ON audit_logs(company_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS purchases (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      supplier_id BIGINT REFERENCES suppliers(id) ON DELETE SET NULL, reference TEXT, total NUMERIC(14,2) NOT NULL DEFAULT 0,
      paid NUMERIC(14,2) NOT NULL DEFAULT 0, note TEXT, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS purchase_items (
      id BIGSERIAL PRIMARY KEY, purchase_id BIGINT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id), product_name TEXT NOT NULL,
      quantity NUMERIC(14,3) NOT NULL, unit_cost NUMERIC(14,2) NOT NULL, line_total NUMERIC(14,2) NOT NULL
    );
    CREATE TABLE IF NOT EXISTS supplier_payments (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      supplier_id BIGINT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
      purchase_id BIGINT REFERENCES purchases(id) ON DELETE SET NULL, amount NUMERIC(14,2) NOT NULL CHECK(amount > 0),
      note TEXT, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS invoice_payments (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, amount NUMERIC(14,2) NOT NULL CHECK(amount > 0),
      method TEXT NOT NULL DEFAULT 'Espèces', note TEXT, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS cash_sessions (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      opened_by INTEGER REFERENCES users(id) ON DELETE SET NULL, opening_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
      closing_amount NUMERIC(14,2), expected_amount NUMERIC(14,2), note TEXT,
      opened_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, closed_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS cash_movements (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      cash_session_id BIGINT REFERENCES cash_sessions(id) ON DELETE CASCADE, movement_type TEXT NOT NULL CHECK(movement_type IN ('in','out')),
      label TEXT NOT NULL, amount NUMERIC(14,2) NOT NULL CHECK(amount > 0), created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS company_settings (
      company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
      legal_name TEXT, phone TEXT, email TEXT, address TEXT, currency TEXT NOT NULL DEFAULT 'GNF',
      invoice_prefix TEXT NOT NULL DEFAULT 'GES', updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS purchases_company_idx ON purchases(company_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS supplier_payments_company_idx ON supplier_payments(company_id, supplier_id);
    CREATE INDEX IF NOT EXISTS invoice_payments_company_idx ON invoice_payments(company_id, invoice_id);
    CREATE INDEX IF NOT EXISTS cash_company_idx ON cash_sessions(company_id, opened_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS one_open_cash_per_company ON cash_sessions(company_id) WHERE closed_at IS NULL;

    -- Abonnements ISMAGLOBAL : période d'essai et suivi de facturation.
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS subscription_status TEXT NOT NULL DEFAULT 'trialing';
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS billing_cycle TEXT NOT NULL DEFAULT 'monthly';
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ;
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS current_period_end TIMESTAMPTZ;
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS subscription_started_at TIMESTAMPTZ;
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS subscription_price_gnf NUMERIC(14,2) NOT NULL DEFAULT 0;
    UPDATE companies SET trial_ends_at = created_at + INTERVAL '7 days'
      WHERE trial_ends_at IS NULL AND plan <> 'platform';
    UPDATE companies SET plan='starter' WHERE plan='free';
    UPDATE companies SET subscription_started_at = created_at
      WHERE subscription_started_at IS NULL AND plan <> 'platform';
    CREATE TABLE IF NOT EXISTS platform_payments (
      id BIGSERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      plan_code TEXT NOT NULL,
      amount_gnf NUMERIC(14,2) NOT NULL CHECK(amount_gnf >= 0),
      billing_cycle TEXT NOT NULL CHECK(billing_cycle IN ('monthly','yearly')),
      payment_method TEXT NOT NULL,
      provider TEXT,
      provider_reference TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','failed','cancelled','refunded')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      paid_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS platform_payments_company_idx ON platform_payments(company_id, created_at DESC);
