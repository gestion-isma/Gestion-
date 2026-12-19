"use strict";

const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL est obligatoire pour les tests d'isolation PostgreSQL.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : false,
  max: 1
});

async function main() {
  const client = await pool.connect();
  let rejected = 0;
  try {
    await client.query("BEGIN");

    const suffix = Date.now() + "-" + Math.random().toString(16).slice(2);
    const companyA = (await client.query(
      "INSERT INTO companies(name,owner_name,email) VALUES($1,$2,$3) RETURNING id",
      ["Test isolation A", "Test A", "isolation-a-" + suffix + "@example.invalid"]
    )).rows[0].id;
    const companyB = (await client.query(
      "INSERT INTO companies(name,owner_name,email) VALUES($1,$2,$3) RETURNING id",
      ["Test isolation B", "Test B", "isolation-b-" + suffix + "@example.invalid"]
    )).rows[0].id;

    const productA = (await client.query(
      "INSERT INTO products(company_id,name) VALUES($1,'Produit A') RETURNING id", [companyA]
    )).rows[0].id;
    const productB = (await client.query(
      "INSERT INTO products(company_id,name) VALUES($1,'Produit B') RETURNING id", [companyB]
    )).rows[0].id;

    const invoiceA = (await client.query(
      "INSERT INTO invoices(company_id,invoice_no,subtotal,total) VALUES($1,$2,100,100) RETURNING id",
      [companyA, "TEST-A-" + suffix]
    )).rows[0].id;
    const invoiceB = (await client.query(
      "INSERT INTO invoices(company_id,invoice_no,subtotal,total) VALUES($1,$2,100,100) RETURNING id",
      [companyB, "TEST-B-" + suffix]
    )).rows[0].id;

    const supplierA = (await client.query(
      "INSERT INTO suppliers(company_id,name) VALUES($1,'Fournisseur A') RETURNING id", [companyA]
    )).rows[0].id;
    const supplierB = (await client.query(
      "INSERT INTO suppliers(company_id,name) VALUES($1,'Fournisseur B') RETURNING id", [companyB]
    )).rows[0].id;

    const purchaseA = (await client.query(
      "INSERT INTO purchases(company_id,supplier_id,total) VALUES($1,$2,100) RETURNING id",
      [companyA, supplierA]
    )).rows[0].id;
    const purchaseB = (await client.query(
      "INSERT INTO purchases(company_id,supplier_id,total) VALUES($1,$2,100) RETURNING id",
      [companyB, supplierB]
    )).rows[0].id;

    const cashA = (await client.query(
      "INSERT INTO cash_sessions(company_id,opening_amount) VALUES($1,0) RETURNING id", [companyA]
    )).rows[0].id;
    const cashB = (await client.query(
      "INSERT INTO cash_sessions(company_id,opening_amount) VALUES($1,0) RETURNING id", [companyB]
    )).rows[0].id;

    const saleA = (await client.query(
      "INSERT INTO quick_sales(company_id,total,paid,cash_session_id) VALUES($1,100,0,$2) RETURNING id",
      [companyA, cashA]
    )).rows[0].id;
    const saleB = (await client.query(
      "INSERT INTO quick_sales(company_id,total,paid,cash_session_id) VALUES($1,100,0,$2) RETURNING id",
      [companyB, cashB]
    )).rows[0].id;

    async function expectForeignKeyRejection(label, sql, params) {
      await client.query("SAVEPOINT tenant_case");
      try {
        await client.query(sql, params);
        await client.query("ROLLBACK TO SAVEPOINT tenant_case");
        await client.query("RELEASE SAVEPOINT tenant_case");
        throw new Error("FAIL: PostgreSQL a accepté une relation inter-entreprises : " + label);
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT tenant_case");
        await client.query("RELEASE SAVEPOINT tenant_case");
        if (error.code !== "23503") throw error;
        rejected++;
        console.log("OK — relation inter-entreprises rejetée : " + label);
      }
    }

    // Contrôles positifs : une entreprise peut toujours relier ses propres données.
    await client.query(
      "INSERT INTO invoice_items(company_id,invoice_id,product_id,product_name,quantity,unit_price,purchase_price,line_total) VALUES($1,$2,$3,'Produit A',1,100,50,100)",
      [companyA, invoiceA, productA]
    );
    await client.query(
      "INSERT INTO purchase_items(company_id,purchase_id,product_id,product_name,quantity,unit_cost,line_total) VALUES($1,$2,$3,'Produit A',1,50,50)",
      [companyA, purchaseA, productA]
    );
    await client.query(
      "INSERT INTO quick_sale_items(company_id,sale_id,product_id,product_name,quantity,unit_price,purchase_price,line_total) VALUES($1,$2,$3,'Produit A',1,100,50,100)",
      [companyA, saleA, productA]
    );

    await expectForeignKeyRejection("ligne de facture → facture étrangère",
      "INSERT INTO invoice_items(company_id,invoice_id,product_id,product_name,quantity,unit_price,purchase_price,line_total) VALUES($1,$2,$3,'X',1,1,1,1)",
      [companyA, invoiceB, productA]);
    await expectForeignKeyRejection("ligne de facture → produit étranger",
      "INSERT INTO invoice_items(company_id,invoice_id,product_id,product_name,quantity,unit_price,purchase_price,line_total) VALUES($1,$2,$3,'X',1,1,1,1)",
      [companyA, invoiceA, productB]);

    await expectForeignKeyRejection("ligne d'achat → achat étranger",
      "INSERT INTO purchase_items(company_id,purchase_id,product_id,product_name,quantity,unit_cost,line_total) VALUES($1,$2,$3,'X',1,1,1)",
      [companyA, purchaseB, productA]);
    await expectForeignKeyRejection("ligne d'achat → produit étranger",
      "INSERT INTO purchase_items(company_id,purchase_id,product_id,product_name,quantity,unit_cost,line_total) VALUES($1,$2,$3,'X',1,1,1)",
      [companyA, purchaseA, productB]);

    await expectForeignKeyRejection("ligne de vente rapide → vente étrangère",
      "INSERT INTO quick_sale_items(company_id,sale_id,product_id,product_name,quantity,unit_price,purchase_price,line_total) VALUES($1,$2,$3,'X',1,1,1,1)",
      [companyA, saleB, productA]);
    await expectForeignKeyRejection("ligne de vente rapide → produit étranger",
      "INSERT INTO quick_sale_items(company_id,sale_id,product_id,product_name,quantity,unit_price,purchase_price,line_total) VALUES($1,$2,$3,'X',1,1,1,1)",
      [companyA, saleA, productB]);

    await expectForeignKeyRejection("paiement facture → facture étrangère",
      "INSERT INTO invoice_payments(company_id,invoice_id,amount) VALUES($1,$2,1)",
      [companyA, invoiceB]);
    await expectForeignKeyRejection("paiement facture → caisse étrangère",
      "INSERT INTO invoice_payments(company_id,invoice_id,cash_session_id,amount) VALUES($1,$2,$3,1)",
      [companyA, invoiceA, cashB]);

    await expectForeignKeyRejection("paiement fournisseur → fournisseur étranger",
      "INSERT INTO supplier_payments(company_id,supplier_id,amount) VALUES($1,$2,1)",
      [companyA, supplierB]);
    await expectForeignKeyRejection("paiement fournisseur → achat étranger",
      "INSERT INTO supplier_payments(company_id,supplier_id,purchase_id,amount) VALUES($1,$2,$3,1)",
      [companyA, supplierA, purchaseB]);

    await expectForeignKeyRejection("mouvement de stock → produit étranger",
      "INSERT INTO stock_movements(company_id,product_id,movement_type,quantity) VALUES($1,$2,'adjustment',1)",
      [companyA, productB]);
    await expectForeignKeyRejection("mouvement de caisse → session étrangère",
      "INSERT INTO cash_movements(company_id,cash_session_id,movement_type,label,amount) VALUES($1,$2,'in','Test',1)",
      [companyA, cashB]);
    await expectForeignKeyRejection("achat → fournisseur étranger",
      "INSERT INTO purchases(company_id,supplier_id,total) VALUES($1,$2,1)",
      [companyA, supplierB]);
    await expectForeignKeyRejection("vente rapide → caisse étrangère",
      "INSERT INTO quick_sales(company_id,total,paid,cash_session_id) VALUES($1,1,0,$2)",
      [companyA, cashB]);

    if (rejected !== 14) throw new Error("Nombre de rejets inattendu : " + rejected + "/14");
    await client.query("ROLLBACK");
    console.log("Tests d'isolation PostgreSQL réussis : 3 relations valides acceptées, 14 relations inter-entreprises rejetées. Toutes les données de test ont été annulées.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(error => {
  console.error("Échec des tests d'isolation multi-entreprises :", error);
  process.exit(1);
});
