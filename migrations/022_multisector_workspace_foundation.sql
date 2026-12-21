-- Fondations multisectorielles ISMAGLOBAL.
-- Les espaces existants restent de type commerce par défaut.
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS sector_type TEXT NOT NULL DEFAULT 'commerce';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'companies_sector_type_check'
      AND conrelid = 'companies'::regclass
  ) THEN
    ALTER TABLE companies
      ADD CONSTRAINT companies_sector_type_check
      CHECK (sector_type IN ('commerce','scolaire','immobilier','pharmacie'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS users_id_company_uidx ON users(id, company_id);

CREATE INDEX IF NOT EXISTS companies_sector_status_idx
  ON companies(sector_type, status, created_at DESC);

CREATE TABLE IF NOT EXISTS school_classes (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  school_year TEXT NOT NULL,
  section TEXT,
  room TEXT,
  capacity INTEGER CHECK (capacity IS NULL OR capacity >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(id, company_id),
  UNIQUE(company_id, name, school_year, section)
);

CREATE TABLE IF NOT EXISTS school_students (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  student_number TEXT NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  birth_date DATE,
  gender TEXT,
  guardian_name TEXT,
  guardian_phone TEXT,
  address TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(id, company_id),
  UNIQUE(company_id, student_number)
);

CREATE TABLE IF NOT EXISTS school_enrollments (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL,
  class_id BIGINT NOT NULL,
  school_year TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','completed','transferred','cancelled')),
  enrolled_at DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(id, company_id),
  UNIQUE(company_id, student_id, school_year),
  FOREIGN KEY(student_id, company_id)
    REFERENCES school_students(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY(class_id, company_id)
    REFERENCES school_classes(id, company_id)
);

CREATE TABLE IF NOT EXISTS school_fee_payments (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  enrollment_id BIGINT NOT NULL,
  label TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL DEFAULT 'Espèces',
  reference TEXT,
  received_by INTEGER,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(received_by, company_id) REFERENCES users(id, company_id) ON DELETE SET NULL (received_by),
  FOREIGN KEY(enrollment_id, company_id)
    REFERENCES school_enrollments(id, company_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS school_classes_company_year_idx
  ON school_classes(company_id, school_year, active);
CREATE INDEX IF NOT EXISTS school_students_company_name_idx
  ON school_students(company_id, last_name, first_name);
CREATE INDEX IF NOT EXISTS school_enrollments_company_class_idx
  ON school_enrollments(company_id, class_id, school_year);
CREATE INDEX IF NOT EXISTS school_fee_payments_company_date_idx
  ON school_fee_payments(company_id, paid_at DESC);

CREATE TABLE IF NOT EXISTS real_estate_properties (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  reference TEXT NOT NULL,
  title TEXT NOT NULL,
  property_type TEXT NOT NULL,
  address TEXT,
  city TEXT,
  owner_name TEXT,
  owner_phone TEXT,
  bedrooms INTEGER CHECK (bedrooms IS NULL OR bedrooms >= 0),
  monthly_target_rent NUMERIC(14,2) CHECK (monthly_target_rent IS NULL OR monthly_target_rent >= 0),
  status TEXT NOT NULL DEFAULT 'available'
    CHECK (status IN ('available','rented','reserved','maintenance','archived')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(id, company_id),
  UNIQUE(company_id, reference)
);

CREATE TABLE IF NOT EXISTS real_estate_leases (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  property_id BIGINT NOT NULL,
  tenant_name TEXT NOT NULL,
  tenant_phone TEXT,
  start_date DATE NOT NULL,
  end_date DATE,
  monthly_rent NUMERIC(14,2) NOT NULL CHECK (monthly_rent >= 0),
  deposit_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  due_day SMALLINT NOT NULL DEFAULT 5 CHECK (due_day BETWEEN 1 AND 28),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('draft','active','ended','terminated')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(id, company_id),
  FOREIGN KEY(property_id, company_id)
    REFERENCES real_estate_properties(id, company_id)
);

CREATE TABLE IF NOT EXISTS real_estate_rent_payments (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  lease_id BIGINT NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL DEFAULT 'Espèces',
  reference TEXT,
  received_by INTEGER,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(received_by, company_id) REFERENCES users(id, company_id) ON DELETE SET NULL,
  FOREIGN KEY(lease_id, company_id)
    REFERENCES real_estate_leases(id, company_id) ON DELETE CASCADE,
  CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS real_estate_properties_company_status_idx
  ON real_estate_properties(company_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS real_estate_leases_company_property_idx
  ON real_estate_leases(company_id, property_id, status);
CREATE INDEX IF NOT EXISTS real_estate_rent_payments_company_date_idx
  ON real_estate_rent_payments(company_id, paid_at DESC);

CREATE TABLE IF NOT EXISTS pharmacy_batches (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  batch_number TEXT NOT NULL,
  expiry_date DATE NOT NULL,
  quantity_received NUMERIC(14,3) NOT NULL CHECK (quantity_received > 0),
  quantity_remaining NUMERIC(14,3) NOT NULL CHECK (quantity_remaining >= 0),
  purchase_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  sale_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
  supplier_name TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(id, company_id),
  UNIQUE(company_id, product_id, batch_number),
  FOREIGN KEY(product_id, company_id)
    REFERENCES products(id, company_id) ON DELETE CASCADE,
  CHECK (quantity_remaining <= quantity_received)
);

CREATE TABLE IF NOT EXISTS pharmacy_batch_movements (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  batch_id BIGINT NOT NULL,
  movement_type TEXT NOT NULL
    CHECK (movement_type IN ('receipt','sale','return','loss','adjustment','expiry')),
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  note TEXT,
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(created_by, company_id) REFERENCES users(id, company_id) ON DELETE SET NULL (created_by),
  FOREIGN KEY(batch_id, company_id)
    REFERENCES pharmacy_batches(id, company_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS pharmacy_batches_company_expiry_idx
  ON pharmacy_batches(company_id, expiry_date, quantity_remaining);
CREATE INDEX IF NOT EXISTS pharmacy_batches_company_product_idx
  ON pharmacy_batches(company_id, product_id);
CREATE INDEX IF NOT EXISTS pharmacy_batch_movements_company_date_idx
  ON pharmacy_batch_movements(company_id, created_at DESC);
