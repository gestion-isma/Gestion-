-- Modules métier initiaux pour les espaces scolaire et pharmacie.
-- Toutes les tables sont isolées par company_id ; aucune donnée inter-secteur n'est partagée.
CREATE TABLE IF NOT EXISTS school_classes (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  level VARCHAR(80) NOT NULL DEFAULT '',
  school_year VARCHAR(20) NOT NULL DEFAULT '',
  capacity INTEGER NOT NULL DEFAULT 0 CHECK (capacity >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(company_id, name, school_year),
  UNIQUE(company_id, id)
);
CREATE TABLE IF NOT EXISTS school_students (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  student_no VARCHAR(60) NOT NULL,
  full_name VARCHAR(180) NOT NULL,
  birth_date DATE,
  gender VARCHAR(20) NOT NULL DEFAULT '',
  guardian_name VARCHAR(180) NOT NULL DEFAULT '',
  guardian_phone VARCHAR(40) NOT NULL DEFAULT '',
  class_id BIGINT,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','transferred')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(company_id, student_no),
  CONSTRAINT school_students_class_company_fk FOREIGN KEY(class_id, company_id) REFERENCES school_classes(id, company_id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS school_teachers (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  full_name VARCHAR(180) NOT NULL,
  email VARCHAR(254) NOT NULL DEFAULT '',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  specialty VARCHAR(120) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS school_students_company_class_idx ON school_students(company_id,class_id);
CREATE INDEX IF NOT EXISTS school_teachers_company_idx ON school_teachers(company_id);

CREATE TABLE IF NOT EXISTS pharmacy_products (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  sku VARCHAR(80) NOT NULL,
  name VARCHAR(180) NOT NULL,
  active_ingredient VARCHAR(180) NOT NULL DEFAULT '',
  dosage VARCHAR(100) NOT NULL DEFAULT '',
  form VARCHAR(80) NOT NULL DEFAULT '',
  category VARCHAR(100) NOT NULL DEFAULT '',
  barcode VARCHAR(100) NOT NULL DEFAULT '',
  purchase_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  sale_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
  min_stock INTEGER NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  prescription_required BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','recalled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(company_id, sku),
  UNIQUE(company_id, id)
);
CREATE TABLE IF NOT EXISTS pharmacy_batches (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL,
  batch_number VARCHAR(100) NOT NULL,
  expiry_date DATE NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  received_at DATE NOT NULL DEFAULT CURRENT_DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'available' CHECK (status IN ('available','quarantine','recalled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pharmacy_batches_product_company_fk FOREIGN KEY(product_id, company_id) REFERENCES pharmacy_products(id, company_id) ON DELETE RESTRICT,
  UNIQUE(company_id, product_id, batch_number)
);
CREATE INDEX IF NOT EXISTS pharmacy_batches_expiry_idx ON pharmacy_batches(company_id, expiry_date);
CREATE INDEX IF NOT EXISTS pharmacy_products_company_name_idx ON pharmacy_products(company_id, name);
