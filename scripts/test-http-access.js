"use strict";

const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const bcrypt = require("bcryptjs");

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL requis.");
process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = process.env.SESSION_SECRET || "http-access-test-session-secret";

const { app, pool } = require("../server");
const suffix = randomBytes(6).toString("hex");
const base = "http-test-" + suffix;
const password = "Test-password-2026!";
let httpServer;
const fixture = { companyIds: [] };

async function request(path, { cookie, method = "GET", body, omitOrigin = false } = {}) {
  const response = await fetch("http://127.0.0.1:" + httpServer.address().port + path, {
    method,
    headers: { ...(!omitOrigin ? { origin: "http://127.0.0.1:" + httpServer.address().port } : {}), ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual"
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) {}
  return { status: response.status, data, response };
}

async function login(email) {
  const result = await request("/api/login", { method: "POST", body: { email, password } });
  assert.equal(result.status, 200, "Connexion de test attendue pour " + email + "; réponse: " + JSON.stringify(result.data));
  const setCookies = result.response.headers.getSetCookie?.() || [];
  const sessionCookie = setCookies.map(value => value.split(";")[0]).find(value => value.startsWith("ismaglobal.sid="));
  assert.ok(sessionCookie, "Cookie de session absent pour " + email);
  return sessionCookie;
}

async function createCompany(label, plan = "pro") {
  const email = base + "-" + label + "@example.test";
  const result = await pool.query(
    "INSERT INTO companies(name,owner_name,email,status,plan,subscription_status,trial_ends_at,subscription_started_at) VALUES($1,$2,$3,'active',$4,'trialing',NOW()+INTERVAL '2 days',NOW()) RETURNING id",
    [base + " " + label, label, email, plan]
  );
  fixture.companyIds.push(result.rows[0].id);
  return { id: result.rows[0].id, email };
}

async function createUser(companyId, label, role, { platform = false, type = null, active = true } = {}) {
  const email = base + "-" + label + "@example.test";
  const hash = await bcrypt.hash(password, 4);
  const account = await pool.query(
    "INSERT INTO personal_accounts(email,full_name,password_hash) VALUES($1,$2,$3) RETURNING id",
    [email, label, hash]
  );
  const result = await pool.query(
    "INSERT INTO users(company_id,full_name,email,password_hash,role,is_platform_admin,platform_admin_type,active,email_verified_at,personal_account_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,NOW(),$9) RETURNING id",
    [companyId, label, email, hash, role, platform, type || 'owner', active, account.rows[0].id]
  );
  await pool.query(
    "INSERT INTO personal_account_memberships(personal_account_id,user_id,company_id,membership_type) VALUES($1,$2,$3,'member')",
    [account.rows[0].id, result.rows[0].id, companyId]
  );
  return { id: result.rows[0].id, email };
}

function check(label, actual, expected) {
  assert.equal(actual, expected, label + " — statut reçu " + actual + ", attendu " + expected);
  console.log("OK — " + label + " (" + actual + ")");
}

async function main() {
  const companyA = await createCompany("societe-a");
  const companyB = await createCompany("societe-b");
  const companyC = await createCompany("societe-c");
  const expiredTrialCompany = await createCompany("essai-expire");
  const expiredPaidCompany = await createCompany("abonnement-expire-grace");
  const previouslySuspendedPaidCompany = await createCompany("abonnement-suspendu-ancienne-regle");
  const expiredPaidBeyondGraceCompany = await createCompany("abonnement-expire-hors-grace");
  await pool.query("UPDATE companies SET trial_ends_at=NOW()-INTERVAL '1 day' WHERE id=$1",[expiredTrialCompany.id]);
  await pool.query("UPDATE companies SET subscription_status='active',current_period_end=NOW()-INTERVAL '1 day' WHERE id=$1",[expiredPaidCompany.id]);
  await pool.query("UPDATE companies SET subscription_status='suspended',current_period_end=NOW()-INTERVAL '1 day' WHERE id=$1",[previouslySuspendedPaidCompany.id]);
  await pool.query("UPDATE companies SET subscription_status='active',current_period_end=NOW()-INTERVAL '8 days' WHERE id=$1",[expiredPaidBeyondGraceCompany.id]);
  const platformCompany = await createCompany("plateforme", "platform");
  const ownerA = await createUser(companyA.id, "owner-a", "Administrateur");
  const cashier = await createUser(companyA.id, "cashier", "Caissier");
  const cashierPayments = await createUser(companyA.id, "cashier-payments", "Caissier");
  const warehouse = await createUser(companyA.id, "warehouse", "Magasinier");
  const vendor = await createUser(companyA.id, "vendor", "Vendeur");
  const manager = await createUser(companyA.id, "manager", "Gérant");
  const disabledUser = await createUser(companyA.id, "disabled", "Vendeur");
  const ownerB = await createUser(companyB.id, "owner-b", "Administrateur");
  const ownerC = await createUser(companyC.id, "owner-c", "Administrateur");
  const expiredTrialOwner = await createUser(expiredTrialCompany.id, "owner-expired-trial", "Administrateur");
  const expiredPaidOwner = await createUser(expiredPaidCompany.id, "owner-expired-paid", "Administrateur");
  const previouslySuspendedPaidOwner = await createUser(previouslySuspendedPaidCompany.id, "owner-old-suspended-paid", "Administrateur");
  const expiredPaidBeyondGraceOwner = await createUser(expiredPaidBeyondGraceCompany.id, "owner-expired-paid-beyond-grace", "Administrateur");
  const secondary = await createUser(platformCompany.id, "secondary-admin", "Administrateur central", { platform: true, type: "secondary" });
  const founder = await createUser(platformCompany.id, "founder-admin", "Administrateur", { platform: true, type: "owner" });

  await pool.query("UPDATE companies SET owner_user_id=$1 WHERE id=$2", [ownerA.id, companyA.id]);
  await pool.query("UPDATE companies SET owner_user_id=$1 WHERE id=$2", [ownerB.id, companyB.id]);
  await pool.query("UPDATE companies SET owner_user_id=$1 WHERE id=$2", [ownerC.id, companyC.id]);
  await pool.query("UPDATE personal_account_memberships SET membership_type='owner' WHERE user_id=ANY($1::int[])", [[ownerA.id,ownerB.id,ownerC.id]]);
  const invoice = await pool.query(
    "INSERT INTO invoices(company_id,invoice_no,subtotal,total,paid) VALUES($1,$2,1500,1500,0) RETURNING id",
    [companyB.id, base + "-INV-1"]
  );
  const ownInvoice = await pool.query(
    "INSERT INTO invoices(company_id,invoice_no,subtotal,total,paid) VALUES($1,$2,100,100,0) RETURNING id",
    [companyA.id, base + "-INV-A"]
  );
  const productA = await pool.query("INSERT INTO products(company_id,name,stock,purchase_price,suggested_price) VALUES($1,$2,10,5,10) RETURNING id", [companyA.id, base + "-product-a"]);
  const productB = await pool.query("INSERT INTO products(company_id,name,stock,purchase_price,suggested_price) VALUES($1,$2,20,5,10) RETURNING id", [companyB.id, base + "-product-b"]);
  const productC = await pool.query("INSERT INTO products(company_id,name,stock,purchase_price,suggested_price) VALUES($1,$2,10,5,10) RETURNING id", [companyA.id, base + "-product-c"]);
  const expiredRetainedProduct = await pool.query("INSERT INTO products(company_id,name,stock,purchase_price,suggested_price) VALUES($1,$2,13,7,15) RETURNING id", [expiredPaidBeyondGraceCompany.id, base + "-retained-product"]);
  // Produit témoin du premier espace du même compte personnel que le nouvel espace sectoriel.
  const sectorProductC = await pool.query("INSERT INTO products(company_id,name,stock,purchase_price,suggested_price) VALUES($1,$2,7,3,8) RETURNING id", [companyC.id, base + "-produit-espace-initial"]);
  const sectorProductImage = await pool.query("INSERT INTO product_images(company_id,product_id,mime_type,image_data,is_primary) VALUES($1,$2,'image/png',$3,TRUE) RETURNING id", [companyC.id, sectorProductC.rows[0].id, Buffer.from([137,80,78,71,13,10,26,10])]);
  const supplierA = await pool.query("INSERT INTO suppliers(company_id,name) VALUES($1,$2) RETURNING id", [companyA.id, base + "-supplier-a"]);
  const customerA = await pool.query("INSERT INTO customers(company_id,name) VALUES($1,$2) RETURNING id", [companyA.id, base + "-customer-a"]);
  await pool.query("UPDATE invoices SET customer_id=$1,due_date=CURRENT_DATE+5 WHERE id=$2 AND company_id=$3", [customerA.rows[0].id, ownInvoice.rows[0].id, companyA.id]);
  const supplierB = await pool.query("INSERT INTO suppliers(company_id,name) VALUES($1,$2) RETURNING id", [companyB.id, base + "-supplier-b"]);
  const purchaseB = await pool.query("INSERT INTO purchases(company_id,supplier_id,reference,total,paid) VALUES($1,$2,$3,50,0) RETURNING id", [companyB.id, supplierB.rows[0].id, base + "-PUR-B"]);
  const purchaseA = await pool.query("INSERT INTO purchases(company_id,supplier_id,reference,total,paid) VALUES($1,$2,$3,25,0) RETURNING id", [companyA.id, supplierA.rows[0].id, base + "-PUR-A"]);
  const purchaseItemA = await pool.query("INSERT INTO purchase_items(company_id,purchase_id,product_id,product_name,quantity,unit_cost,line_total) VALUES($1,$2,$3,$4,5,5,25) RETURNING id", [companyA.id, purchaseA.rows[0].id, productA.rows[0].id, base + "-product-a"]);

  httpServer = app.listen(0, "127.0.0.1");
  await new Promise(resolve => httpServer.once("listening", resolve));
  check("une mutation sans Origin ni Referer est bloquée contre les attaques CSRF", (await request("/api/login", { method: "POST", omitOrigin: true, body: { email: "intrus@example.test", password: "incorrect" } })).status, 403);
  const health = await request("/health");
  check("le contrôle de santé répond après connexion à PostgreSQL", health.status, 200);
  assert.deepEqual(health.data, { status: "ok", database: "connected" }, "Le contrôle de santé doit confirmer la base sans exposer de détails sensibles.");
  const directEmail = base + "-inscription-directe@example.test";
  const directRegistration = await request("/api/register", { method: "POST", body: {
    company: base + " entreprise directe", name: "Responsable test", email: directEmail,
    phone: "+224600000000", address: "Conakry", password
  }});
  check("une inscription crée directement le compte sans code e-mail", directRegistration.status, 201);
  assert.ok(directRegistration.data?.user?.id, "L'inscription doit retourner le compte créé.");
  assert.equal(directRegistration.data.user.email, directEmail);
  const registrationCookies = directRegistration.response.headers.getSetCookie?.() || [];
  const directCookie = registrationCookies.map(value => value.split(";")[0]).find(value => value.startsWith("ismaglobal.sid="));
  assert.ok(directCookie, "L'inscription doit ouvrir une session immédiatement.");
  const directCompanyId = directRegistration.data.user.companyId || directRegistration.data.user.company_id;
  assert.ok(directCompanyId, "L'inscription doit associer le compte à une entreprise.");
  fixture.companyIds.push(Number(directCompanyId));
  check("le compte créé directement peut utiliser les API métier", (await request("/api/products", { cookie: directCookie })).status, 200);
  const directStored = await pool.query("SELECT email_verified_at FROM users WHERE id=$1", [directRegistration.data.user.id]);
  assert.equal(directStored.rows[0].email_verified_at, null, "L'inscription directe ne doit pas prétendre que l'adresse a été vérifiée.");
  check("une adresse e-mail déjà utilisée est refusée", (await request("/api/register", { method: "POST", body: {
    company: "Autre entreprise", name: "Autre responsable", email: directEmail, password
  }})).status, 409);
  const clientEmail=base+"-compte-client@example.test";
  const customerRegistration=await request("/api/customer/register",{method:"POST",body:{name:"Client de test",email:clientEmail,phone:"+224600000001",password}});
  check("un compte client MARKET se crée sans entreprise",customerRegistration.status,201);
  assert.equal(customerRegistration.data.user.accountType,"customer");
  assert.equal(customerRegistration.data.user.companyId,undefined,"Un compte client ne doit recevoir aucun identifiant d'entreprise.");
  const storedCustomer=await pool.query("SELECT id,email FROM customer_accounts WHERE LOWER(email)=$1",[clientEmail]);
  assert.equal(storedCustomer.rowCount,1);
  const customerCompany=await pool.query("SELECT id FROM companies WHERE LOWER(email)=$1",[clientEmail]);
  assert.equal(customerCompany.rowCount,0,"L'inscription client ne doit créer aucune entreprise.");
  const customerCookies=customerRegistration.response.headers.getSetCookie?.()||[];
  const customerCookie=customerCookies.map(value=>value.split(";")[0]).find(value=>value.startsWith("ismaglobal.sid="));
  assert.ok(customerCookie,"L'inscription client doit ouvrir une session.");
  check("la session client est reconnue après actualisation", (await request("/api/me",{cookie:customerCookie})).data.user.accountType,"customer");
  check("le profil du compte client est accessible", (await request("/api/customer/me",{cookie:customerCookie})).status,200);
  check("l'historique client démarre sans commande", (await request("/api/customer/orders",{cookie:customerCookie})).data.orders.length,0);
  check("un compte client ne peut pas accéder aux produits internes", (await request("/api/products",{cookie:customerCookie})).status,401);
  check("un compte client ne peut pas accéder à la gestion MARKET", (await request("/api/market/manage",{cookie:customerCookie})).status,401);
  check("un compte client ne peut pas créer d'espace entreprise", (await request("/api/account/workspaces",{cookie:customerCookie})).status,401);
  check("une entreprise ne peut pas réutiliser l'e-mail d'un compte client", (await request("/api/register",{method:"POST",body:{company:"Boutique test",name:"Responsable",email:clientEmail,password}})).status,409);
  const updatedCustomer=await request("/api/customer/profile",{cookie:customerCookie,method:"PUT",body:{name:"Client modifié",phone:"+224600000002"}});
  check("le client peut modifier son profil",updatedCustomer.status,200);
  const customerLoginCookie=await login(clientEmail);
  check("un client peut se reconnecter avec son e-mail et son mot de passe", (await request("/api/customer/me",{cookie:customerLoginCookie})).status,200);
  const ownerCookie = await login(ownerA.email);
  const cashierCookie = await login(cashier.email);
  const cashierPaymentsCookie = await login(cashierPayments.email);
  const warehouseCookie = await login(warehouse.email);
  const vendorCookie = await login(vendor.email);
  const managerCookie = await login(manager.email);
  const disabledCookie = await login(disabledUser.email);
  const secondaryCookie = await login(secondary.email);
  const founderCookie = await login(founder.email);
  const expiredTrialCookie = await login(expiredTrialOwner.email);
  const expiredPaidCookie = await login(expiredPaidOwner.email);
  const previouslySuspendedPaidCookie = await login(previouslySuspendedPaidOwner.email);
  const expiredPaidBeyondGraceCookie = await login(expiredPaidBeyondGraceOwner.email);



  check("un essai expiré bloque les API métier", (await request("/api/products", { cookie: expiredTrialCookie })).status, 402);
  check("un essai expiré conserve l’accès à la page d’abonnement", (await request("/api/subscription", { cookie: expiredTrialCookie })).status, 200);
  const expiredTrialStatus = await pool.query("SELECT subscription_status FROM companies WHERE id=$1",[expiredTrialCompany.id]);
  assert.equal(expiredTrialStatus.rows[0].subscription_status,"suspended","Un essai expiré doit être suspendu automatiquement.");
  check("un abonnement payé reste utilisable pendant les 7 jours de grâce", (await request("/api/products", { cookie: expiredPaidCookie })).status, 200);
  check("un abonnement en grâce conserve l’accès au renouvellement", (await request("/api/subscription", { cookie: expiredPaidCookie })).status, 200);
  const expiredPaidStatus = await pool.query("SELECT subscription_status FROM companies WHERE id=$1",[expiredPaidCompany.id]);
  assert.equal(expiredPaidStatus.rows[0].subscription_status,"active","L'abonnement ne doit pas être suspendu pendant la semaine de grâce.");
  check("un abonnement suspendu par l’ancienne règle retrouve sa semaine de grâce", (await request("/api/products", { cookie: previouslySuspendedPaidCookie })).status, 200);  check("après les 7 jours de grâce, les API métier sont bloquées", (await request("/api/products", { cookie: expiredPaidBeyondGraceCookie })).status, 402);  check("après les 7 jours, le renouvellement reste accessible", (await request("/api/subscription", { cookie: expiredPaidBeyondGraceCookie })).status, 200);  const expiredBeyondStatus = await pool.query("SELECT subscription_status FROM companies WHERE id=$1",[expiredPaidBeyondGraceCompany.id]);  assert.equal(expiredBeyondStatus.rows[0].subscription_status,"suspended","Après les 7 jours, l'abonnement doit être suspendu.");
  const retainedDuringSuspension = await pool.query("SELECT id,stock FROM products WHERE company_id=$1 AND id=$2",[expiredPaidBeyondGraceCompany.id,expiredRetainedProduct.rows[0].id]);
  assert.equal(retainedDuringSuspension.rowCount,1,"La suspension ne doit jamais supprimer les produits ni les données de l'entreprise.");
  assert.equal(Number(retainedDuringSuspension.rows[0].stock),13,"Le stock doit rester inchangé pendant la suspension.");

  const graceRenewalPayment = await pool.query("INSERT INTO platform_payments(company_id,plan_code,amount_gnf,billing_cycle,payment_method,provider,status) VALUES($1,'pro',50000,'monthly','Orange Money','manual','pending') RETURNING id",[expiredPaidBeyondGraceCompany.id]);
  check("le renouvellement après suspension est validé", (await request("/api/platform/payments/"+graceRenewalPayment.rows[0].id+"/approve",{cookie:secondaryCookie,method:"POST",body:{}})).status, 200);
  check("le renouvellement réactive immédiatement les fonctionnalités", (await request("/api/products",{cookie:expiredPaidBeyondGraceCookie})).status, 200);
  const renewedCompany = await pool.query("SELECT subscription_status,status,current_period_end FROM companies WHERE id=$1",[expiredPaidBeyondGraceCompany.id]);
  assert.equal(renewedCompany.rows[0].subscription_status,"active");
  assert.equal(renewedCompany.rows[0].status,"active");
  assert.ok(new Date(renewedCompany.rows[0].current_period_end).getTime()>Date.now(),"Le nouvel abonnement doit avoir une échéance future.");
    const wrongAmountPayment = await pool.query("INSERT INTO platform_payments(company_id,plan_code,amount_gnf,billing_cycle,payment_method,provider,status) VALUES($1,'pro',110000,'monthly','Orange Money','manual','pending') RETURNING id",[companyB.id]);
  check("un paiement au montant obsolète est refusé", (await request("/api/platform/payments/"+wrongAmountPayment.rows[0].id+"/approve",{cookie:secondaryCookie,method:"POST",body:{}})).status,400);
  await pool.query("UPDATE platform_payments SET status='failed' WHERE id=$1 AND status='pending'", [wrongAmountPayment.rows[0].id]);
  const validPayment = await pool.query("INSERT INTO platform_payments(company_id,plan_code,amount_gnf,billing_cycle,payment_method,provider,status) VALUES($1,'pro',50000,'monthly','Orange Money','manual','pending') RETURNING id",[companyA.id]);
  const approvedPayment = await request("/api/platform/payments/"+validPayment.rows[0].id+"/approve",{cookie:secondaryCookie,method:"POST",body:{}});
  check("la validation du paiement mensuel active directement l'abonnement",approvedPayment.status,200);
  assert.equal(approvedPayment.data.subscription.subscription_status,"active");
  assert.equal(approvedPayment.data.subscription.billing_cycle,"monthly");
  assert.equal(Number(approvedPayment.data.subscription.subscription_price_gnf),50000);
  const storedPayment = await pool.query("SELECT status,paid_at FROM platform_payments WHERE id=$1",[validPayment.rows[0].id]);
  assert.equal(storedPayment.rows[0].status,"paid","Le paiement validé doit être marqué payé.");
  assert.ok(storedPayment.rows[0].paid_at,"La date de confirmation doit être enregistrée.");
  const storedCodes = await pool.query("SELECT id FROM subscription_activation_codes WHERE payment_id=$1",[validPayment.rows[0].id]);
  assert.equal(storedCodes.rowCount,0,"Le flux actuel ne doit pas générer de code d'activation.");
  const beforeDuplicate = await pool.query("SELECT current_period_end FROM companies WHERE id=$1",[companyA.id]);
  check("une seconde validation du même paiement est refusée", (await request("/api/platform/payments/"+validPayment.rows[0].id+"/approve",{cookie:secondaryCookie,method:"POST",body:{}})).status,409);
  const afterDuplicate = await pool.query("SELECT current_period_end FROM companies WHERE id=$1",[companyA.id]);
  assert.equal(new Date(afterDuplicate.rows[0].current_period_end).getTime(),new Date(beforeDuplicate.rows[0].current_period_end).getTime(),"Une validation répétée ne doit pas prolonger deux fois l'abonnement.");

  const ownerBCookie = await login(ownerB.email);
  const ownerCCookie = await login(ownerC.email);

  const initialWorkspaces = await request("/api/account/workspaces", { cookie: ownerCCookie });
  check("un compte personnel consulte ses espaces autorisés", initialWorkspaces.status, 200);
  assert.equal(initialWorkspaces.data.length, 1, "Le compte de test doit commencer avec un seul espace.");
  const secondWorkspace = await request("/api/account/workspaces", {
    cookie: ownerCCookie, method: "POST",
    body: { company: base + " boutique mode", businessType: "fashion", businessSubtype: "Vêtements et chaussures" }
  });
  check("un compte personnel crée un deuxième espace sectoriel", secondWorkspace.status, 201);
  const secondWorkspaceId = Number(secondWorkspace.data.user.companyId);
  fixture.companyIds.push(secondWorkspaceId);
  const secondWorkspaceCookie = (secondWorkspace.response.headers.getSetCookie?.() || [])
    .map(value => value.split(";")[0]).find(value => value.startsWith("ismaglobal.sid="));
  assert.ok(secondWorkspaceCookie, "La création d’un espace doit ouvrir une session dans ce nouvel espace.");
  const secondWorkspaceMe = await request("/api/me", { cookie: secondWorkspaceCookie });
  assert.equal(Number(secondWorkspaceMe.data.user.companyId), secondWorkspaceId);
  check("le nouvel espace possède son propre catalogue vide", (await request("/api/products", { cookie: secondWorkspaceCookie })).status, 200);
  const secondWorkspaceProducts = await request("/api/products", { cookie: secondWorkspaceCookie });
  assert.equal(secondWorkspaceProducts.data.length, 0, "Le catalogue du nouvel espace ne doit pas reprendre les produits d'une autre entreprise.");
  check("une photo du premier espace est inaccessible depuis le deuxième espace sectoriel",
    (await request("/api/products/"+sectorProductC.rows[0].id+"/images/"+sectorProductImage.rows[0].id,{cookie:secondWorkspaceCookie})).status,404);
  const updatedWorkspaces = await request("/api/account/workspaces", { cookie: secondWorkspaceCookie });
  assert.equal(updatedWorkspaces.data.length, 2, "Le compte doit retrouver ses deux espaces.");
  check("un compte ne peut pas basculer vers une entreprise dont il n’est pas membre",
    (await request("/api/account/workspaces/switch", { cookie: secondWorkspaceCookie, method: "POST", body: { companyId: companyA.id } })).status, 403);
  const switchedBack = await request("/api/account/workspaces/switch", {
    cookie: secondWorkspaceCookie, method: "POST", body: { companyId: companyC.id }
  });
  check("le propriétaire peut revenir à son premier espace", switchedBack.status, 200);
  const restoredCookie = (switchedBack.response.headers.getSetCookie?.() || [])
    .map(value => value.split(";")[0]).find(value => value.startsWith("ismaglobal.sid="));
  assert.ok(restoredCookie, "Le changement d’espace doit renouveler la session.");
  const switchedBackMe = await request("/api/me", { cookie: restoredCookie });
  assert.equal(Number(switchedBackMe.data.user.companyId), companyC.id);
  const restoredSectorProducts = await request("/api/products", { cookie: restoredCookie });
  assert.equal(restoredSectorProducts.status,200);
  assert.equal(restoredSectorProducts.data.length,1,"Le premier espace doit retrouver uniquement son propre produit après le changement d’espace.");
  assert.equal(Number(restoredSectorProducts.data[0].id),Number(sectorProductC.rows[0].id),"Le catalogue du premier espace doit retrouver son produit et ne pas reprendre celui du deuxième espace.");

  const semiannualPayment = await pool.query("INSERT INTO platform_payments(company_id,plan_code,amount_gnf,billing_cycle,payment_method,provider,status) VALUES($1,'pro',280000,'semiannual','Orange Money','manual','pending') RETURNING id",[companyB.id]);
  const concurrentApprovals = await Promise.all([
    request("/api/platform/payments/"+semiannualPayment.rows[0].id+"/approve",{cookie:secondaryCookie,method:"POST",body:{}}),
    request("/api/platform/payments/"+semiannualPayment.rows[0].id+"/approve",{cookie:secondaryCookie,method:"POST",body:{}})
  ]);
  assert.equal(concurrentApprovals.filter(x=>x.status===200).length,1,"Une seule validation concurrente doit réussir.");
  assert.equal(concurrentApprovals.filter(x=>x.status===409).length,1,"La seconde validation concurrente doit être rejetée.");
  const semiannualCompany = await pool.query("SELECT subscription_status,billing_cycle,subscription_price_gnf FROM companies WHERE id=$1",[companyB.id]);
  assert.equal(semiannualCompany.rows[0].subscription_status,"active");
  assert.equal(semiannualCompany.rows[0].billing_cycle,"semiannual");
  assert.equal(Number(semiannualCompany.rows[0].subscription_price_gnf),280000);

  const annualPayment = await pool.query("INSERT INTO platform_payments(company_id,plan_code,amount_gnf,billing_cycle,payment_method,provider,status) VALUES($1,'pro',500000,'yearly','Orange Money','manual','pending') RETURNING id",[companyC.id]);
  const annualApproval = await request("/api/platform/payments/"+annualPayment.rows[0].id+"/approve",{cookie:secondaryCookie,method:"POST",body:{}});
  check("le paiement annuel au tarif exact active l'abonnement annuel",annualApproval.status,200);
  assert.equal(annualApproval.data.subscription.subscription_status,"active");
  assert.equal(annualApproval.data.subscription.billing_cycle,"yearly");
  assert.equal(Number(annualApproval.data.subscription.subscription_price_gnf),500000);
  console.log("Tests abonnements : validation mensuelle, semestrielle et annuelle, refus des montants obsolètes, double validation et concurrence réussis.");

  check("un vendeur ne peut pas consulter l'équipe", (await request("/api/team", { cookie: vendorCookie })).status, 403);
  check("un administrateur consulte les permissions de son entreprise", (await request("/api/team/permissions", { cookie: ownerCookie })).status, 200);
  check("un vendeur ne peut pas consulter les permissions des rôles", (await request("/api/team/permissions", { cookie: vendorCookie })).status, 403);
  const denyVendorDashboard = await request("/api/team/permissions/Vendeur", { cookie: ownerCookie, method: "PUT", body: { permissions: { "dashboard.view": false } } });
  check("un administrateur peut retirer une permission au rôle vendeur", denyVendorDashboard.status, 200);
  check("le retrait d'une permission prend effet immédiatement pour le vendeur", (await request("/api/dashboard", { cookie: vendorCookie })).status, 403);
  const restoreVendorDashboard = await request("/api/team/permissions/Vendeur", { cookie: ownerCookie, method: "PUT", body: { permissions: { "dashboard.view": true } } });
  check("un administrateur peut rétablir une permission du rôle vendeur", restoreVendorDashboard.status, 200);
  check("le rétablissement d'une permission prend effet immédiatement pour le vendeur", (await request("/api/dashboard", { cookie: vendorCookie })).status, 200);
  check("les permissions du rôle administrateur ne peuvent pas être modifiées", (await request("/api/team/permissions/Administrateur", { cookie: ownerCookie, method: "PUT", body: { permissions: { "dashboard.view": false } } })).status, 400);
  check("un vendeur ne peut pas modifier les permissions des rôles", (await request("/api/team/permissions/Vendeur", { cookie: vendorCookie, method: "PUT", body: { permissions: { "dashboard.view": false } } })).status, 403);
  check("un caissier ne peut pas ouvrir les paramètres administrateur", (await request("/api/settings/full", { cookie: cashierCookie })).status, 403);
  check("une facture d'une autre entreprise reste invisible", (await request("/api/invoices/" + invoice.rows[0].id, { cookie: cashierCookie })).status, 404);
  check("un caissier actif accède à la caisse", (await request("/api/cash/current", { cookie: cashierCookie })).status, 200);
  await pool.query("UPDATE users SET role='Vendeur' WHERE id=$1", [cashier.id]);
  check("un changement de rôle prend effet sans reconnexion", (await request("/api/cash/current", { cookie: cashierCookie })).status, 403);
  await pool.query("UPDATE users SET active=FALSE WHERE id=$1", [disabledUser.id]);
  check("un compte désactivé perd immédiatement sa session", (await request("/api/products", { cookie: disabledCookie })).status, 403);
  check("un administrateur central secondaire ne peut pas consulter les entreprises", (await request("/api/platform/administrators", { cookie: secondaryCookie })).status, 403);
  check("le compte fondateur ne peut pas accéder aux API métier des boutiques", (await request("/api/products", { cookie: founderCookie })).status, 403);
  check("le compte fondateur conserve l’accès au tableau de bord central", (await request("/api/platform/summary", { cookie: founderCookie })).status, 200);

  check("un magasinier ne peut pas consulter l'achat d'une autre entreprise", (await request("/api/purchases/" + purchaseB.rows[0].id, { cookie: warehouseCookie })).status, 404);
  check("un magasinier ne peut pas réceptionner un achat d'une autre entreprise", (await request("/api/purchases/" + purchaseB.rows[0].id + "/receipts", { cookie: warehouseCookie, method: "POST", body: { requestKey: base + "-foreign-receipt", items: [{ purchaseItemId: 1, quantity: 1 }] } })).status, 404);
  const stockBeforeReceipt = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2", [productA.rows[0].id, companyA.id]);
  const partialReceipt = await request("/api/purchases/" + purchaseA.rows[0].id + "/receipts", { cookie: warehouseCookie, method: "POST", body: { requestKey: base + "-partial-receipt-1", reference: "BL-TEST-1", items: [{ purchaseItemId: purchaseItemA.rows[0].id, quantity: 2 }] } });
  check("une réception partielle ajoute seulement les quantités livrées", partialReceipt.status, 201);
  assert.equal(partialReceipt.data.pendingQuantity, 3);
  const duplicateReceipt = await request("/api/purchases/" + purchaseA.rows[0].id + "/receipts", { cookie: warehouseCookie, method: "POST", body: { requestKey: base + "-partial-receipt-1", reference: "BL-TEST-1", items: [{ purchaseItemId: purchaseItemA.rows[0].id, quantity: 2 }] } });
  check("une double requête de réception ne double pas le stock", duplicateReceipt.status, 200);
  const stockAfterDuplicate = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2", [productA.rows[0].id, companyA.id]);
  assert.equal(Number(stockAfterDuplicate.rows[0].stock), Number(stockBeforeReceipt.rows[0].stock) + 2);
  const finalReceipt = await request("/api/purchases/" + purchaseA.rows[0].id + "/receipts", { cookie: warehouseCookie, method: "POST", body: { requestKey: base + "-partial-receipt-2", reference: "BL-TEST-2", items: [{ purchaseItemId: purchaseItemA.rows[0].id, quantity: 3 }] } });
  check("la réception du solde termine l'achat sans dépasser la quantité commandée", finalReceipt.status, 201);
  assert.equal(finalReceipt.data.pendingQuantity, 0);
  const overReceipt = await request("/api/purchases/" + purchaseA.rows[0].id + "/receipts", { cookie: warehouseCookie, method: "POST", body: { requestKey: base + "-partial-receipt-3", items: [{ purchaseItemId: purchaseItemA.rows[0].id, quantity: 1 }] } });
  check("une quantité supérieure au reste à recevoir est rejetée", overReceipt.status, 400);
  const finalStock = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2", [productA.rows[0].id, companyA.id]);
  assert.equal(Number(finalStock.rows[0].stock), Number(stockBeforeReceipt.rows[0].stock) + 5);
  const lotCount = await pool.query("SELECT COUNT(*)::int n FROM stock_lots WHERE company_id=$1 AND purchase_id=$2", [companyA.id, purchaseA.rows[0].id]);
  assert.equal(lotCount.rows[0].n, 2, "Chaque réception partielle doit créer son propre lot.");
  // Deux utilisateurs réceptionnent simultanément des quantités distinctes du même achat.
  const concurrentReceiptPurchase=await pool.query(
    "INSERT INTO purchases(company_id,supplier_id,reference,total,paid) VALUES($1,$2,$3,40,0) RETURNING id",
    [companyA.id,supplierA.rows[0].id,base+"-PUR-CONCURRENT-RECEIPT"]
  );
  const concurrentReceiptItem=await pool.query(
    "INSERT INTO purchase_items(company_id,purchase_id,product_id,product_name,quantity,unit_cost,line_total) VALUES($1,$2,$3,$4,8,5,40) RETURNING id",
    [companyA.id,concurrentReceiptPurchase.rows[0].id,productC.rows[0].id,base+"-product-c"]
  );
  const concurrentReceiptStockBefore=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productC.rows[0].id,companyA.id]);
  const concurrentReceipts=await Promise.all([
    request("/api/purchases/"+concurrentReceiptPurchase.rows[0].id+"/receipts",{cookie:warehouseCookie,method:"POST",body:{requestKey:base+"-concurrent-receipt-a",reference:"BL-CONCURRENT-A",items:[{purchaseItemId:concurrentReceiptItem.rows[0].id,quantity:3}]}}),
    request("/api/purchases/"+concurrentReceiptPurchase.rows[0].id+"/receipts",{cookie:ownerCookie,method:"POST",body:{requestKey:base+"-concurrent-receipt-b",reference:"BL-CONCURRENT-B",items:[{purchaseItemId:concurrentReceiptItem.rows[0].id,quantity:4}]}})
  ]);
  assert.equal(concurrentReceipts.filter(x=>x.status===201).length,2,"Les deux réceptions simultanées doivent être acceptées.");
  const concurrentReceiptStockAfter=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productC.rows[0].id,companyA.id]);
  assert.equal(Number(concurrentReceiptStockAfter.rows[0].stock),Number(concurrentReceiptStockBefore.rows[0].stock)+7,"Les deux réceptions doivent additionner exactement leurs quantités.");
  const concurrentReceiptLine=await pool.query("SELECT quantity_received FROM purchase_items WHERE id=$1 AND company_id=$2",[concurrentReceiptItem.rows[0].id,companyA.id]);
  assert.equal(Number(concurrentReceiptLine.rows[0].quantity_received),7,"La quantité reçue doit refléter les deux opérations concurrentes.");
  const concurrentReceiptMovements=await pool.query("SELECT COUNT(*)::int n FROM stock_movements WHERE company_id=$1 AND product_id=$2 AND note LIKE $3",[companyA.id,productC.rows[0].id,"%BL-CONCURRENT-%"]);
  assert.equal(concurrentReceiptMovements.rows[0].n,2,"Chaque réception doit créer exactement son mouvement.");
  console.log("OK — deux utilisateurs réceptionnent simultanément le même achat sans perte de quantité.");

  const directReceiptKey=base+"-direct-stock-receipt";
  const stockBeforeDirectReceipt=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  const directReceiptBody={requestKey:directReceiptKey,productId:productA.rows[0].id,quantity:3,unitCost:5,reference:"TEST-RECEIPT"};
  const directReceipt=await request("/api/stock/lots",{cookie:ownerCookie,method:"POST",body:directReceiptBody});
  check("une réception directe de stock est enregistrée",directReceipt.status,201);
  const duplicateDirectReceipt=await request("/api/stock/lots",{cookie:ownerCookie,method:"POST",body:directReceiptBody});
  check("une double réception avec la même clé ne double pas le stock",duplicateDirectReceipt.status,200);
  assert.equal(Number(duplicateDirectReceipt.data.stock),Number(stockBeforeDirectReceipt.rows[0].stock)+3);
  const directReceiptLots=await pool.query("SELECT COUNT(*)::int n FROM stock_lots WHERE company_id=$1 AND product_id=$2 AND reference='TEST-RECEIPT'",[companyA.id,productA.rows[0].id]);
  assert.equal(Number(directReceiptLots.rows[0].n),1,"Une requête répétée ne doit créer qu'un seul lot.");
  const directReceiptConflict=await request("/api/stock/lots",{cookie:ownerCookie,method:"POST",body:{...directReceiptBody,quantity:4}});
  check("une clé de réception réutilisée avec un contenu différent est refusée",directReceiptConflict.status,409);
  // Vérifie qu'un stock historique sans lot peut être diminué sans falsifier les lots.
  await pool.query("UPDATE products SET stock=stock+4 WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  const legacyStockBefore=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  const lotsBeforeLegacyAdjustment=await pool.query("SELECT COALESCE(SUM(quantity_remaining),0)::int n FROM stock_lots WHERE company_id=$1 AND product_id=$2",[companyA.id,productA.rows[0].id]);
  const legacyAdjustment=await request("/api/stock/adjustments",{cookie:ownerCookie,method:"POST",body:{requestKey:base+"-stock-adjustment-1",productId:productA.rows[0].id,quantity:-2,reason:"Test diminution du stock général"}});
  check("une diminution peut utiliser le stock général historique sans lot",legacyAdjustment.status,200);
  assert.equal(Number(legacyAdjustment.data.stock),Number(legacyStockBefore.rows[0].stock)-2);
  const duplicateLegacyAdjustment=await request("/api/stock/adjustments",{cookie:ownerCookie,method:"POST",body:{requestKey:base+"-stock-adjustment-1",productId:productA.rows[0].id,quantity:-2,reason:"Test diminution du stock général"}});
  check("un ajustement répété avec la même clé ne diminue pas deux fois le stock",duplicateLegacyAdjustment.status,200);
  assert.equal(Number(duplicateLegacyAdjustment.data.stock),Number(legacyAdjustment.data.stock));

  const lotsAfterLegacyAdjustment=await pool.query("SELECT COALESCE(SUM(quantity_remaining),0)::int n FROM stock_lots WHERE company_id=$1 AND product_id=$2",[companyA.id,productA.rows[0].id]);
  assert.equal(Number(lotsAfterLegacyAdjustment.rows[0].n),Number(lotsBeforeLegacyAdjustment.rows[0].n),"Une diminution du stock général ne doit pas modifier les lots.");
  const rejectedOverAdjustment=await request("/api/stock/adjustments",{cookie:ownerCookie,method:"POST",body:{requestKey:base+"-stock-adjustment-over",productId:productA.rows[0].id,quantity:-999999,reason:"Test dépassement"}});
  check("un ajustement supérieur au stock est refusé",rejectedOverAdjustment.status,400);
  const afterRejectedAdjustment=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  assert.equal(Number(afterRejectedAdjustment.rows[0].stock),Number(legacyAdjustment.data.stock),"Un ajustement refusé ne doit laisser aucune modification partielle.");
  await pool.query("UPDATE products SET stock=stock+2 WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  check("un paiement fournisseur en espèces sans caisse ouverte est refusé", (await request("/api/supplier-payments", { cookie: ownerCookie, method: "POST", body: { requestKey: base + "-supplier-no-till", supplierId: supplierA.rows[0].id, amount: 1, paymentMethod: "Espèces" } })).status, 400);
  check("l'ouverture de caisse accepte un solde entier", (await request("/api/cash/open", { cookie: ownerCookie, method: "POST", body: { openingAmount: 1000 } })).status, 201);
  const customerPaymentBody = { requestKey: base + "-customer-payment", amount: 40, method: "Orange Money", note: "Test paiement client" };
  check("un règlement client est enregistré", (await request("/api/invoices/" + ownInvoice.rows[0].id + "/payments", { cookie: ownerCookie, method: "POST", body: customerPaymentBody })).status, 200);
  const duplicateCustomerPayment = await request("/api/invoices/" + ownInvoice.rows[0].id + "/payments", { cookie: ownerCookie, method: "POST", body: customerPaymentBody });
  check("un règlement client répété avec la même clé ne double pas le paiement", duplicateCustomerPayment.status, 200);
  assert.equal(duplicateCustomerPayment.data.duplicate, true);
  const customerAccount = await request("/api/customers/" + customerA.rows[0].id + "/account", { cookie: ownerCookie });
  check("la fiche client restitue ses factures, paiements et échéances", customerAccount.status, 200);
  assert.equal(Number(customerAccount.data.total), 100);
  assert.equal(Number(customerAccount.data.paid), 40);
  assert.equal(Number(customerAccount.data.balance), 60);
  assert.ok(customerAccount.data.invoices[0].due_date, "L'échéance de facture doit être conservée dans le compte client.");
  const customerSummary = await request("/api/customers/summary", { cookie: ownerCookie });
  check("le récapitulatif client calcule correctement la créance", customerSummary.status, 200);
  const customerSummaryRow = customerSummary.data.find(x => Number(x.id) === Number(customerA.rows[0].id));
  assert.equal(Number(customerSummaryRow.balance), 60);
  const customerPayments = await request("/api/customer-payments?from=" + new Date().toISOString().slice(0,10) + "&to=" + new Date().toISOString().slice(0,10), { cookie: ownerCookie });
  check("l'historique des encaissements clients filtre les dates", customerPayments.status, 200);
  assert.equal(customerPayments.data.filter(x => Number(x.invoice_id) === Number(ownInvoice.rows[0].id)).length, 1);
  const dashboardBeforeArchive = await request("/api/dashboard", { cookie: ownerCookie });
  const reportsBeforeArchive = await request("/api/reports?range=day", { cookie: ownerCookie });
  check("le tableau de bord répond avant contrôle des archives", dashboardBeforeArchive.status, 200);
  check("les rapports répondent avant contrôle des archives", reportsBeforeArchive.status, 200);
  const archivedReportInvoice = await pool.query("INSERT INTO invoices(company_id,invoice_no,subtotal,total,paid) VALUES($1,$2,123,123,0) RETURNING id", [companyA.id, base + "-ARCHIVED-REPORT"]);
  const archivedReportPurchase = await pool.query("INSERT INTO purchases(company_id,supplier_id,reference,total,paid) VALUES($1,$2,$3,77,0) RETURNING id", [companyA.id, supplierA.rows[0].id, base + "-ARCHIVED-REPORT-PUR"]);
  await pool.query("UPDATE invoices SET deleted_at=NOW() WHERE id=$1 AND company_id=$2", [archivedReportInvoice.rows[0].id, companyA.id]);
  await pool.query("UPDATE purchases SET deleted_at=NOW() WHERE id=$1 AND company_id=$2", [archivedReportPurchase.rows[0].id, companyA.id]);
  const dashboardAfterArchive = await request("/api/dashboard", { cookie: ownerCookie });
  const reportsAfterArchive = await request("/api/reports?range=day", { cookie: ownerCookie });
  check("le tableau de bord reste stable après archivage", dashboardAfterArchive.status, 200);
  check("les rapports restent stables après archivage", reportsAfterArchive.status, 200);
  assert.deepEqual(dashboardAfterArchive.data.sales, dashboardBeforeArchive.data.sales, "Une facture archivée ne doit pas augmenter les ventes du tableau de bord.");
  assert.deepEqual(reportsAfterArchive.data.sales, reportsBeforeArchive.data.sales, "Une facture archivée ne doit pas augmenter les ventes des rapports.");  assert.equal(Number(reportsAfterArchive.data.allReceivables), Number(reportsBeforeArchive.data.allReceivables), "Une facture archivée ne doit pas rester dans les créances.");
  assert.equal(Number(reportsAfterArchive.data.purchases), Number(reportsBeforeArchive.data.purchases), "Un achat archivé ne doit pas rester dans les rapports d'achats.");  assert.equal(Number(reportsAfterArchive.data.grossMargin), Number(reportsBeforeArchive.data.grossMargin), "Une facture archivée ne doit pas rester dans la marge brute.");
  const archivedHistoryInvoice = await pool.query("INSERT INTO invoices(company_id,customer_id,invoice_no,subtotal,total,paid) VALUES($1,$2,$3,25,25,0) RETURNING id", [companyA.id, customerA.rows[0].id, base + "-ARCHIVED-HISTORY"]);  await pool.query("UPDATE invoices SET deleted_at=NOW() WHERE id=$1 AND company_id=$2", [archivedHistoryInvoice.rows[0].id, companyA.id]);
  const customerHistoryAfterArchive = await request("/api/customers/" + customerA.rows[0].id + "/history", { cookie: ownerCookie });  check("l'historique client exclut les factures archivées", customerHistoryAfterArchive.status, 200);
  assert.equal(customerHistoryAfterArchive.data.some(x => Number(x.id) === Number(archivedHistoryInvoice.rows[0].id)), false, "Une facture archivée ne doit plus apparaître dans l'historique client.");

  const stockBeforeInvoiceSale = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  const invoiceSale = await request("/api/invoices",{cookie:ownerCookie,method:"POST",body:{requestKey:base+"-cancel-invoice",customerName:"Client test annulation",paid:10,paymentMethod:"Espèces",items:[{productId:productA.rows[0].id,quantity:1,unitPrice:10}]}});
  check("une facture test est créée avant annulation",invoiceSale.status,200);
  const invoiceSaleId=invoiceSale.data.id;
  const invoiceAllocation=await pool.query("SELECT COALESCE(SUM(quantity),0)::numeric quantity FROM sale_lot_consumptions WHERE company_id=$1 AND sale_type='invoice' AND sale_id=$2",[companyA.id,invoiceSaleId]);
  assert.equal(Number(invoiceAllocation.rows[0].quantity),1,"La facture doit conserver la trace du lot réellement consommé.");
  const lotCountBeforeInvoiceCancel=await pool.query("SELECT COUNT(*)::int n FROM stock_lots WHERE company_id=$1 AND product_id=$2",[companyA.id,productA.rows[0].id]);
  const movementCountBeforeInvoiceCancel=await pool.query("SELECT COUNT(*)::int n FROM stock_movements WHERE company_id=$1 AND product_id=$2",[companyA.id,productA.rows[0].id]);
  const invoiceCancel=await request("/api/sales/invoice/"+invoiceSaleId+"/cancel",{cookie:ownerCookie,method:"POST",body:{reason:"Test d’annulation facture"}});
  check("l’annulation de facture restaure le stock",invoiceCancel.status,200);
  const stockAfterInvoiceCancel=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  assert.equal(Number(stockAfterInvoiceCancel.rows[0].stock),Number(stockBeforeInvoiceSale.rows[0].stock),"Le stock doit revenir exactement à sa valeur initiale.");
  const lotCountAfterInvoiceCancel=await pool.query("SELECT COUNT(*)::int n FROM stock_lots WHERE company_id=$1 AND product_id=$2",[companyA.id,productA.rows[0].id]);
  const movementCountAfterInvoiceCancel=await pool.query("SELECT COUNT(*)::int n FROM stock_movements WHERE company_id=$1 AND product_id=$2",[companyA.id,productA.rows[0].id]);
  assert.equal(Number(lotCountAfterInvoiceCancel.rows[0].n),Number(lotCountBeforeInvoiceCancel.rows[0].n),"Une annulation ne doit créer aucune ligne ou référence de lot.");
  assert.equal(Number(movementCountAfterInvoiceCancel.rows[0].n),Number(movementCountBeforeInvoiceCancel.rows[0].n)+1,"Une annulation doit créer exactement un mouvement de retour dans Gestion du stock.");
  const returnMovement=await pool.query("SELECT movement_type,quantity,note FROM stock_movements WHERE company_id=$1 AND product_id=$2 AND movement_type='return' AND note LIKE $3 ORDER BY id DESC LIMIT 1",[companyA.id,productA.rows[0].id,"%facture "+invoiceSale.data.invoiceNo+"%"]);
  assert.equal(returnMovement.rowCount,1,"Le journal doit contenir un retour relié à la facture annulée.");
  assert.equal(Number(returnMovement.rows[0].quantity),1,"Le mouvement de retour doit réintégrer la quantité exacte en unité de stock.");
  assert.match(returnMovement.rows[0].note,/Test d’annulation facture/,"Le mouvement doit conserver le motif d'annulation.");
  const cashRefund=await pool.query("SELECT amount FROM cash_movements WHERE company_id=$1 AND cash_session_id=(SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL) AND label LIKE $2 ORDER BY id DESC LIMIT 1",[companyA.id,"%facture "+invoiceSaleId]);
  assert.equal(Number(cashRefund.rows[0]?.amount||0),10,"Le remboursement en espèces doit être inscrit comme sortie de caisse.");
  const duplicateInvoiceCancel=await request("/api/sales/invoice/"+invoiceSaleId+"/cancel",{cookie:ownerCookie,method:"POST",body:{reason:"Deuxième tentative"}});
  check("une facture ne peut pas être annulée deux fois",duplicateInvoiceCancel.status,409);
  const stockAfterDuplicateCancel=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  assert.equal(Number(stockAfterDuplicateCancel.rows[0].stock),Number(stockBeforeInvoiceSale.rows[0].stock),"Une double annulation ne doit pas doubler le stock.");

  await pool.query("UPDATE stock_lots SET quantity_remaining=0 WHERE company_id=$1 AND product_id=$2",[companyA.id,productA.rows[0].id]);
  // Deux ventes simultanées avec les mêmes produits dans des ordres opposés
  // doivent se terminer sans deadlock grâce au verrouillage trié par identifiant.
  const concurrentProductIds=[productA.rows[0].id,productC.rows[0].id];
  const concurrentStockBefore=await pool.query("SELECT id,stock FROM products WHERE company_id=$1 AND id=ANY($2::int[]) ORDER BY id",[companyA.id,concurrentProductIds]);
  const concurrentStockBaseline=new Map(concurrentStockBefore.rows.map(row=>[Number(row.id),Number(row.stock)]));
  const concurrentSaleBodies=[
    {requestKey:base+"-deadlock-a",paymentMethod:"Orange Money",items:[{productId:productA.rows[0].id,quantity:1,unitPrice:10},{productId:productC.rows[0].id,quantity:1,unitPrice:10}]},
    {requestKey:base+"-deadlock-b",paymentMethod:"Orange Money",items:[{productId:productC.rows[0].id,quantity:1,unitPrice:10},{productId:productA.rows[0].id,quantity:1,unitPrice:10}]}
  ];
  const concurrentSales=await Promise.all(concurrentSaleBodies.map(body=>request("/api/quick-sales",{cookie:ownerCookie,method:"POST",body})));
  check("deux ventes simultanées sur plusieurs produits terminent sans deadlock",concurrentSales.every(x=>x.status===201),true);
  const concurrentStock=await pool.query("SELECT id,stock FROM products WHERE company_id=$1 AND id=ANY($2::int[]) ORDER BY id",[companyA.id,concurrentProductIds]);
  assert.equal(concurrentStock.rowCount,2);
  for(const row of concurrentStock.rows){
    assert.equal(Number(row.stock),concurrentStockBaseline.get(Number(row.id))-2,"Chaque produit doit être décrémenté exactement deux fois.");
  }
  // Deux vendeurs créent puis annulent simultanément des ventes sur le même produit.
  const concurrentSaleStockBeforeCancel=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  const multiUserSales=await Promise.all([
    request("/api/quick-sales",{cookie:ownerCookie,method:"POST",body:{requestKey:base+"-multiuser-sale-owner",paymentMethod:"Orange Money",items:[{productId:productA.rows[0].id,quantity:1,unitPrice:10}]}}),
    request("/api/quick-sales",{cookie:vendorCookie,method:"POST",body:{requestKey:base+"-multiuser-sale-vendor",paymentMethod:"Orange Money",items:[{productId:productA.rows[0].id,quantity:1,unitPrice:10}]}})
  ]);
  assert.equal(multiUserSales.filter(x=>x.status===201).length,2,"Les deux utilisateurs doivent pouvoir créer leur vente simultanément.");
  const multiUserSaleIds=multiUserSales.map(x=>x.data.sale.id);
  const stockAfterMultiUserSales=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  assert.equal(Number(stockAfterMultiUserSales.rows[0].stock),Number(concurrentSaleStockBeforeCancel.rows[0].stock)-2,"Deux ventes simultanées doivent retirer exactement deux unités.");
  const vendorCancellationDenied=await request("/api/sales/quick-sale/"+multiUserSaleIds[1]+"/cancel",{cookie:vendorCookie,method:"POST",body:{reason:"Tentative vendeur",refundConfirmed:true}});
  check("un vendeur ne peut pas annuler une vente",vendorCancellationDenied.status,403);
  const concurrentCancellations=await Promise.all([
    request("/api/sales/quick-sale/"+multiUserSaleIds[0]+"/cancel",{cookie:ownerCookie,method:"POST",body:{reason:"Test annulation concurrente A",refundConfirmed:true}}),
    request("/api/sales/quick-sale/"+multiUserSaleIds[1]+"/cancel",{cookie:managerCookie,method:"POST",body:{reason:"Test annulation concurrente B",refundConfirmed:true}})
  ]);
  assert.equal(concurrentCancellations.filter(x=>x.status===200).length,2,"Les deux annulations distinctes par rôles autorisés doivent réussir.");
  const stockAfterMultiUserCancellations=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  assert.equal(Number(stockAfterMultiUserCancellations.rows[0].stock),Number(concurrentSaleStockBeforeCancel.rows[0].stock),"Les deux annulations doivent restaurer exactement les deux unités.");
  const cancellationRows=await pool.query("SELECT COUNT(*)::int n FROM sale_cancellations WHERE company_id=$1 AND sale_type='quick_sale' AND sale_id=ANY($2::int[])",[companyA.id,multiUserSaleIds]);
  assert.equal(cancellationRows.rows[0].n,2,"Chaque vente doit avoir une seule trace d'annulation.");
  console.log("OK — ventes et annulations simultanées par deux utilisateurs, stock réconcilié.");

  const stockBeforeQuickSale=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  const quickSale=await request("/api/quick-sales",{cookie:ownerCookie,method:"POST",body:{requestKey:base+"-cancel-quick",paymentMethod:"Orange Money",items:[{productId:productA.rows[0].id,quantity:1,unitPrice:10}]}});
  check("une vente rapide test est créée avant annulation",quickSale.status,201);
  const quickSaleId=quickSale.data.sale.id;
  const missingRefundConfirmation=await request("/api/sales/quick-sale/"+quickSaleId+"/cancel",{cookie:ownerCookie,method:"POST",body:{reason:"Test annulation vente rapide"}});
  check("un remboursement électronique doit être confirmé",missingRefundConfirmation.status,409);
  const quickSaleCancel=await request("/api/sales/quick-sale/"+quickSaleId+"/cancel",{cookie:ownerCookie,method:"POST",body:{reason:"Test annulation vente rapide",refundConfirmed:true}});
  check("une vente rapide peut utiliser le stock général sans lot",quickSale.status,201);
  check("l’annulation d’une vente rapide restaure le stock général",quickSaleCancel.status,200);
  const stockAfterQuickCancel=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  assert.equal(Number(stockAfterQuickCancel.rows[0].stock),Number(stockBeforeQuickSale.rows[0].stock),"La vente rapide annulée doit restaurer exactement le stock.");
  const quickLotCount=await pool.query("SELECT COUNT(*)::int n FROM stock_lots WHERE company_id=$1 AND product_id=$2",[companyA.id,productA.rows[0].id]);
  assert.equal(Number(quickLotCount.rows[0].n),Number(lotCountAfterInvoiceCancel.rows[0].n),"L’annulation de vente rapide ne doit pas créer de doublon de lot.");

  // Test complet des conversions commerciales : réception en cartons, ventes en pièces/paquets, annulations.
  const convertedProduct = await pool.query(
    "INSERT INTO products(company_id,name,stock,purchase_price,suggested_price,attributes) VALUES($1,$2,0,10,15,$3::jsonb) RETURNING id",
    [companyA.id, base + "-produit-conversion", JSON.stringify({ unitConfig: {
      baseUnit: { code: "piece", label: "Pièce", factor: 1 },
      purchaseUnit: { code: "carton", label: "Carton", factor: 24 },
      saleUnit: { code: "piece", label: "Pièce", factor: 1 },
      additionalUnits: [{ code: "paquet", label: "Paquet", factor: 6 }]
    } })]
  );
  const convertedProductId = convertedProduct.rows[0].id;
  const cartonReceipt = await request("/api/stock/lots", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-conversion-carton-receipt", productId: convertedProductId,
    quantity: 5, unitCode: "carton", unitCost: 240, reference: "TEST-CARTONS"
  }});
  check("réception de 5 cartons convertie en 120 pièces", cartonReceipt.status, 201);
  assert.equal(Number(cartonReceipt.data.stock), 120);
  const cartonLot = await pool.query(
    "SELECT quantity_received,quantity_remaining,entered_quantity,unit_code,unit_factor,unit_cost FROM stock_lots WHERE company_id=$1 AND product_id=$2 AND reference='TEST-CARTONS'",
    [companyA.id, convertedProductId]
  );
  assert.equal(cartonLot.rowCount, 1);
  assert.equal(Number(cartonLot.rows[0].quantity_received), 120);
  assert.equal(Number(cartonLot.rows[0].entered_quantity), 5);
  assert.equal(cartonLot.rows[0].unit_code, "Carton");
  assert.equal(Number(cartonLot.rows[0].unit_factor), 24);
  assert.equal(Number(cartonLot.rows[0].unit_cost), 10);

  const invalidUnitReceipt = await request("/api/stock/lots", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-conversion-invalid-unit", productId: convertedProductId,
    quantity: 1, unitCode: "palette-inconnue", unitCost: 240
  }});
  check("une unité non configurée est refusée à la réception", invalidUnitReceipt.status, 400);
  const stockAfterInvalidUnit = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2", [convertedProductId, companyA.id]);
  assert.equal(Number(stockAfterInvalidUnit.rows[0].stock), 120);

  const pieceSale = await request("/api/quick-sales", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-conversion-sale-pieces", paymentMethod: "Orange Money",
    items: [{ productId: convertedProductId, quantity: 3, unitCode: "piece", unitPrice: 15 }]
  }});
  check("vente de 3 pièces déduit 3 unités de référence", pieceSale.status, 201);
  const packSale = await request("/api/quick-sales", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-conversion-sale-packs", paymentMethod: "Orange Money",
    items: [{ productId: convertedProductId, quantity: 2, unitCode: "paquet", unitPrice: 90 }]
  }});
  check("vente de 2 paquets de 6 déduit 12 pièces", packSale.status, 201);
  const stockAfterConvertedSales = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2", [convertedProductId, companyA.id]);
  assert.equal(Number(stockAfterConvertedSales.rows[0].stock), 105);
  const convertedLines = await pool.query(
    "SELECT quantity,stock_quantity,unit_code,unit_factor FROM quick_sale_items WHERE company_id=$1 AND product_id=$2 ORDER BY id",
    [companyA.id, convertedProductId]
  );
  assert.equal(convertedLines.rowCount, 2);
  assert.deepEqual(convertedLines.rows.map(x => [Number(x.quantity), Number(x.stock_quantity), x.unit_code, Number(x.unit_factor)]), [
    [3, 3, "Pièce", 1], [2, 12, "Paquet", 6]
  ]);

  const cancelPackSale = await request("/api/sales/quick-sale/" + packSale.data.sale.id + "/cancel", {
    cookie: ownerCookie, method: "POST", body: { reason: "Test restauration conversion paquet", refundConfirmed: true }
  });
  check("annulation de la vente en paquets restaure 12 pièces", cancelPackSale.status, 200);
  const stockAfterPackCancel = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2", [convertedProductId, companyA.id]);
  assert.equal(Number(stockAfterPackCancel.rows[0].stock), 117);
  const cancelPieceSale = await request("/api/sales/quick-sale/" + pieceSale.data.sale.id + "/cancel", {
    cookie: ownerCookie, method: "POST", body: { reason: "Test restauration conversion pièce", refundConfirmed: true }
  });
  check("annulation de la vente en pièces restaure 3 pièces", cancelPieceSale.status, 200);
  const stockAfterAllConversionCancels = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2", [convertedProductId, companyA.id]);
  assert.equal(Number(stockAfterAllConversionCancels.rows[0].stock), 120);
  const conversionLotAfterCancel = await pool.query(
    "SELECT quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 AND reference='TEST-CARTONS'",
    [companyA.id, convertedProductId]
  );
  assert.equal(Number(conversionLotAfterCancel.rows[0].quantity_remaining), 120);
  console.log("Tests de conversion réussis : carton ×24, paquet ×6, pièce ×1, unités invalides refusées et annulations restaurées.");


  // Test complet du suivi IMEI : réception unitaire, vente, blocage du doublon et annulation.
  const serialProduct = await pool.query(
    "INSERT INTO products(company_id,name,stock,purchase_price,suggested_price,attributes) VALUES($1,$2,0,80,100,$3::jsonb) RETURNING id",
    [companyA.id, base + "-telephone-imei", JSON.stringify({ track_serials: true })]
  );
  const serialProductId = serialProduct.rows[0].id;
  const serialReceipt = await request("/api/stock/lots", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-imei-receipt", productId: serialProductId, quantity: 2, unitCode: "piece",
    unitCost: 80, serialNumbers: ["IMEI-TEST-0001", "IMEI-TEST-0002"], reference: "TEST-IMEI"
  }});
  check("réception de deux appareils avec leurs deux IMEI", serialReceipt.status, 201);
  assert.equal(Number(serialReceipt.data.stock), 2);
  const missingSerialSale = await request("/api/quick-sales", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-imei-sale-missing", paymentMethod: "Orange Money",
    items: [{ productId: serialProductId, quantity: 1, unitCode: "piece", unitPrice: 100 }]
  }});
  check("vente d’un appareil suivie par IMEI sans numéro refusée", missingSerialSale.status, 400);
  const imeiSale = await request("/api/quick-sales", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-imei-sale", paymentMethod: "Orange Money",
    items: [{ productId: serialProductId, quantity: 1, unitCode: "piece", unitPrice: 100, serialNumbers: ["IMEI-TEST-0001"] }]
  }});
  check("vente d’un appareil avec son IMEI disponible", imeiSale.status, 201);
  const serialStatusAfterSale = await pool.query("SELECT status FROM product_serials WHERE company_id=$1 AND product_id=$2 AND normalized_serial='IMEITEST0001'", [companyA.id, serialProductId]);
  assert.equal(serialStatusAfterSale.rows[0]?.status, "sold", "L’IMEI vendu doit passer à l’état vendu.");
  const duplicateImeiSale = await request("/api/quick-sales", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-imei-sale-duplicate", paymentMethod: "Orange Money",
    items: [{ productId: serialProductId, quantity: 1, unitCode: "piece", unitPrice: 100, serialNumbers: ["IMEI-TEST-0001"] }]
  }});
  check("un IMEI déjà vendu ne peut pas être revendu", duplicateImeiSale.status, 400);
  const cancelImeiSale = await request("/api/sales/quick-sale/" + imeiSale.data.sale.id + "/cancel", {
    cookie: ownerCookie, method: "POST", body: { reason: "Test restitution appareil IMEI", refundConfirmed: true }
  });
  check("annulation de vente remet l’IMEI à disposition", cancelImeiSale.status, 200);
  const restoredImei = await pool.query("SELECT status,sold_at FROM product_serials WHERE company_id=$1 AND product_id=$2 AND normalized_serial='IMEITEST0001'", [companyA.id, serialProductId]);
  assert.equal(restoredImei.rows[0].status, "available");
  assert.equal(restoredImei.rows[0].sold_at, null);
  const imeiSaleLink = await pool.query("SELECT returned_at FROM sale_serials WHERE company_id=$1 AND sale_type='quick_sale' AND sale_id=$2", [companyA.id, imeiSale.data.sale.id]);
  assert.ok(imeiSaleLink.rows[0]?.returned_at, "Le lien historique doit conserver la trace du retour de l’IMEI.");
  console.log("Suivi IMEI validé : réception, vente, blocage du doublon et restitution après annulation.");

  // Test de réception et de vente d’une variante avec stock indépendant.
  const variantProduct = await pool.query(
    "INSERT INTO products(company_id,name,stock,purchase_price,suggested_price) VALUES($1,$2,0,300,450) RETURNING id",
    [companyA.id, base + "-chemise-variantes"]
  );
  const variant = await pool.query(
    "INSERT INTO product_variants(company_id,product_id,sku,label,option_values,stock,purchase_price,sale_price) VALUES($1,$2,$3,'Bleu / M',$4::jsonb,0,300,450) RETURNING id",
    [companyA.id, variantProduct.rows[0].id, base + "-CHEMISE-BLEU-M", JSON.stringify({ couleur: "Bleu", taille: "M" })]
  );
  const generalReceipt = await request("/api/stock/lots", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-variant-general-receipt", productId: variantProduct.rows[0].id,
    quantity: 3, unitCode: "piece", unitCost: 300, reference: "TEST-STOCK-GENERAL"
  }});
  check("réception de trois unités dans le stock général du produit à variantes", generalReceipt.status, 201);
  const variantReceipt = await request("/api/stock/lots", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-variant-receipt", productId: variantProduct.rows[0].id, variantId: variant.rows[0].id,    quantity: 5, unitCode: "piece", unitCost: 300, reference: "TEST-VARIANTE"
  }});
  check("réception de cinq unités sur la variante Bleu / M", variantReceipt.status, 201);  const variantBeforeSale = await pool.query("SELECT p.stock AS product_stock,v.stock AS variant_stock FROM products p JOIN product_variants v ON v.product_id=p.id AND v.company_id=p.company_id WHERE p.id=$1 AND v.id=$2 AND p.company_id=$3", [variantProduct.rows[0].id, variant.rows[0].id, companyA.id]);
  assert.deepEqual([Number(variantBeforeSale.rows[0].product_stock), Number(variantBeforeSale.rows[0].variant_stock)], [8, 5]);
  const separateLotBalances = await pool.query("SELECT reference,variant_id,quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 ORDER BY reference",[companyA.id,variantProduct.rows[0].id]);  assert.deepEqual(separateLotBalances.rows.map(x=>[x.reference,x.variant_id===null?"general":"variant",Number(x.quantity_remaining)]),[["TEST-STOCK-GENERAL","general",3],["TEST-VARIANTE","variant",5]]);
  const variantSale = await request("/api/quick-sales", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-variant-sale", paymentMethod: "Orange Money",    items: [{ productId: variantProduct.rows[0].id, variantId: variant.rows[0].id, quantity: 2, unitCode: "piece", unitPrice: 450 }]
  }});
  check("vente de deux unités de la variante choisie", variantSale.status, 201);
  const variantAfterSale = await pool.query("SELECT p.stock AS product_stock,v.stock AS variant_stock FROM products p JOIN product_variants v ON v.product_id=p.id AND v.company_id=p.company_id WHERE p.id=$1 AND v.id=$2 AND p.company_id=$3", [variantProduct.rows[0].id, variant.rows[0].id, companyA.id]);
  assert.deepEqual([Number(variantAfterSale.rows[0].product_stock), Number(variantAfterSale.rows[0].variant_stock)], [6, 3]);
  const cancelVariantSale = await request("/api/sales/quick-sale/" + variantSale.data.sale.id + "/cancel", {
    cookie: ownerCookie, method: "POST", body: { reason: "Test restitution variante", refundConfirmed: true }
  });
  check("annulation restaure le stock général et celui de la variante", cancelVariantSale.status, 200);
  const variantAfterCancel = await pool.query("SELECT p.stock AS product_stock,v.stock AS variant_stock FROM products p JOIN product_variants v ON v.product_id=p.id AND v.company_id=p.company_id WHERE p.id=$1 AND v.id=$2 AND p.company_id=$3", [variantProduct.rows[0].id, variant.rows[0].id, companyA.id]);
  assert.deepEqual([Number(variantAfterCancel.rows[0].product_stock), Number(variantAfterCancel.rows[0].variant_stock)], [8, 5]);
  const variantLotsAfterCancel = await pool.query("SELECT reference,quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 ORDER BY reference",[companyA.id,variantProduct.rows[0].id]);
  assert.deepEqual(variantLotsAfterCancel.rows.map(x=>[x.reference,Number(x.quantity_remaining)]),[["TEST-STOCK-GENERAL",3],["TEST-VARIANTE",5]],"L'annulation de la variante doit restaurer le lot de cette variante sans toucher au stock général.");
  const generalSale = await request("/api/quick-sales", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-general-stock-sale", paymentMethod: "Orange Money",
    items: [{ productId: variantProduct.rows[0].id, quantity: 2, unitCode: "piece", unitPrice: 450 }]
  }});
  check("vente standard consomme le stock général et non le lot de variante", generalSale.status, 201);
  const generalLotsAfterSale = await pool.query("SELECT reference,quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 ORDER BY reference",[companyA.id,variantProduct.rows[0].id]);
  assert.deepEqual(generalLotsAfterSale.rows.map(x=>[x.reference,Number(x.quantity_remaining)]),[["TEST-STOCK-GENERAL",1],["TEST-VARIANTE",5]]);
  const generalSaleCancel = await request("/api/sales/quick-sale/" + generalSale.data.sale.id + "/cancel", { cookie: ownerCookie, method: "POST", body: { reason: "Test restitution stock général", refundConfirmed: true }});
  check("annulation standard restaure uniquement le lot général",generalSaleCancel.status,200);
  const generalLotsAfterCancel = await pool.query("SELECT reference,quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 ORDER BY reference",[companyA.id,variantProduct.rows[0].id]);
  assert.deepEqual(generalLotsAfterCancel.rows.map(x=>[x.reference,Number(x.quantity_remaining)]),[["TEST-STOCK-GENERAL",3],["TEST-VARIANTE",5]]);
  const variantInvoice = await request("/api/invoices",{cookie:ownerCookie,method:"POST",body:{
    requestKey:base+"-variant-invoice",customerName:"Client variante",paid:0,paymentMethod:"Espèces",
    items:[{productId:variantProduct.rows[0].id,variantId:variant.rows[0].id,quantity:1,unitPrice:450}]
  }});
  check("facture sur variante utilise le lot de la variante",variantInvoice.status,200);
  const invoiceVariantLots = await pool.query("SELECT reference,quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 ORDER BY reference",[companyA.id,variantProduct.rows[0].id]);
  assert.deepEqual(invoiceVariantLots.rows.map(x=>[x.reference,Number(x.quantity_remaining)]),[["TEST-STOCK-GENERAL",3],["TEST-VARIANTE",4]]);
  const variantInvoiceCancel = await request("/api/sales/invoice/"+variantInvoice.data.id+"/cancel",{cookie:ownerCookie,method:"POST",body:{reason:"Test annulation facture variante"}});
  check("annulation de facture variante restaure son lot",variantInvoiceCancel.status,200);
  const variantInvoiceLotsAfterCancel = await pool.query("SELECT reference,quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 ORDER BY reference",[companyA.id,variantProduct.rows[0].id]);
  assert.deepEqual(variantInvoiceLotsAfterCancel.rows.map(x=>[x.reference,Number(x.quantity_remaining)]),[["TEST-STOCK-GENERAL",3],["TEST-VARIANTE",5]]);

  // Test des règles de traçabilité des lots alimentaires/cosmétiques.
  const expiryProduct = await pool.query(
    "INSERT INTO products(company_id,name,stock,purchase_price,suggested_price,attributes) VALUES($1,$2,0,10,20,$3::jsonb) RETURNING id",
    [companyA.id, base + "-produit-perissable", JSON.stringify({ batch_tracking: true, expiry_tracking: true })]
  );
  const expiryProductId = expiryProduct.rows[0].id;
  const missingExpiry = await request("/api/stock/lots", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-expiry-missing", productId: expiryProductId, quantity: 4, unitCode: "piece", unitCost: 10
  }});
  check("réception d’un produit suivi sans numéro de lot ni péremption refusée", missingExpiry.status, 400);
  const invalidExpiry = await request("/api/stock/lots", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-expiry-invalid", productId: expiryProductId, quantity: 4, unitCode: "piece", unitCost: 10,
    batchNumber: "LOT-INVALIDE", expiryDate: "2027-02-30"
  }});
  check("date de péremption impossible refusée", invalidExpiry.status, 400);
  const pastExpiry = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const expiredLot = await request("/api/stock/lots", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-expiry-past", productId: expiryProductId, quantity: 4, unitCode: "piece", unitCost: 10,
    batchNumber: "LOT-EXPIRE", expiryDate: pastExpiry
  }});
  check("réception d’un lot déjà expiré refusée", expiredLot.status, 400);
  const futureExpiry = new Date(Date.now() + 730 * 86400000).toISOString().slice(0, 10);
  const validExpiry = await request("/api/stock/lots", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-expiry-valid", productId: expiryProductId, quantity: 4, unitCode: "piece", unitCost: 10,
    batchNumber: "LOT-VALIDE", expiryDate: futureExpiry
  }});
  check("réception d’un lot avec numéro et date valides acceptée", validExpiry.status, 201);
  assert.equal(validExpiry.data.expires_at.toString().slice(0, 10), futureExpiry);
  assert.equal(validExpiry.data.batch_number, "LOT-VALIDE");
  const expirySale = await request("/api/quick-sales", { cookie: ownerCookie, method: "POST", body: {
    requestKey: base + "-expiry-sale", paymentMethod: "Orange Money",
    items: [{ productId: expiryProductId, quantity: 1, unitCode: "piece", unitPrice: 20 }]
  }});
  check("vente d’un produit issu d’un lot valide", expirySale.status, 201);
  const expiryLotBalance = await pool.query("SELECT quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 AND batch_number='LOT-VALIDE'", [companyA.id, expiryProductId]);
  assert.equal(Number(expiryLotBalance.rows[0].quantity_remaining), 3);
  const cancelExpirySale = await request("/api/sales/quick-sale/" + expirySale.data.sale.id + "/cancel", {
    cookie: ownerCookie, method: "POST", body: { reason: "Test restitution lot", refundConfirmed: true }
  });
  check("annulation restaure la quantité du lot suivi", cancelExpirySale.status, 200);
  const expiryLotRestored = await pool.query("SELECT quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 AND batch_number='LOT-VALIDE'", [companyA.id, expiryProductId]);
  assert.equal(Number(expiryLotRestored.rows[0].quantity_remaining), 4);
  console.log("Traçabilité lots validée : champs obligatoires, dates impossibles/passées, vente et restitution.");

  const overflowPurchase = await request("/api/purchases", { cookie: ownerCookie, method: "POST", body: { requestKey: base + "-purchase-overflow", supplierId: supplierA.rows[0].id, paid: 0, paymentMethod: "Orange Money", items: [{ productId: productA.rows[0].id, quantity: 2, unitCost: Number.MAX_SAFE_INTEGER }] } });
  check("un achat dont le total dépasse la capacité entière sûre est refusé", overflowPurchase.status, 400);
  const unsafePurchaseAmount = await request("/api/purchases", { cookie: ownerCookie, method: "POST", body: { requestKey: base + "-purchase-unsafe-amount", supplierId: supplierA.rows[0].id, paid: 0, paymentMethod: "Orange Money", items: [{ productId: productA.rows[0].id, quantity: 1, unitCost: Number.MAX_SAFE_INTEGER + 1 }] } });
  check("un coût d’achat supérieur à la capacité entière sûre est refusé", unsafePurchaseAmount.status, 400);

  const supplierPaymentBody = { requestKey: base + "-supplier-pay-cash", supplierId: supplierA.rows[0].id, amount: 10, paymentMethod: "Espèces" };
  check("un paiement fournisseur en espèces est enregistré", (await request("/api/supplier-payments", { cookie: ownerCookie, method: "POST", body: supplierPaymentBody })).status, 201);
  const duplicateSupplierPayment = await request("/api/supplier-payments", { cookie: ownerCookie, method: "POST", body: supplierPaymentBody });
  check("un paiement fournisseur répété avec la même clé ne se comptabilise qu'une fois", duplicateSupplierPayment.status, 200);
  assert.equal(duplicateSupplierPayment.data.duplicate, true);
  check("un paiement fournisseur mobile est enregistré sans sortie de caisse", (await request("/api/supplier-payments", { cookie: ownerCookie, method: "POST", body: { requestKey: base + "-supplier-pay-mobile", supplierId: supplierA.rows[0].id, amount: 20, paymentMethod: "Orange Money" } })).status, 201);
  const expenseCashBody = { requestKey: base + "-expense-cash", label: base + "-expense-cash", amount: 5, category: "Autre", paymentMethod: "Espèces" };
  check("une dépense en espèces est reliée à la caisse", (await request("/api/expenses", { cookie: ownerCookie, method: "POST", body: expenseCashBody })).status, 201);
  const duplicateExpense = await request("/api/expenses", { cookie: ownerCookie, method: "POST", body: expenseCashBody });
  check("une dépense répétée avec la même clé ne crée pas une deuxième sortie", duplicateExpense.status, 200);
  assert.equal(duplicateExpense.data.duplicate, true);
  const conflictingExpense = await request("/api/expenses", { cookie: ownerCookie, method: "POST", body: { ...expenseCashBody, amount: 6 } });
  check("une clé réutilisée avec un montant différent est refusée", conflictingExpense.status, 409);
  check("une dépense mobile ne crée pas de sortie de caisse", (await request("/api/expenses", { cookie: ownerCookie, method: "POST", body: { requestKey: base + "-expense-mobile", label: base + "-expense-mobile", amount: 7, category: "Autre", paymentMethod: "Orange Money" } })).status, 201);
  check("un achat payé en espèces est relié à la caisse", (await request("/api/purchases", { cookie: ownerCookie, method: "POST", body: { requestKey: base + "-purchase-cash", supplierId: supplierA.rows[0].id, reference: base + "-PUR-CASH", paid: 5, paymentMethod: "Espèces", items: [{ productId: productA.rows[0].id, quantity: 1, unitCost: 5 }] } })).status, 201);
  const duplicatePurchase = await request("/api/purchases", { cookie: ownerCookie, method: "POST", body: { requestKey: base + "-purchase-cash", supplierId: supplierA.rows[0].id, reference: base + "-PUR-CASH", paid: 5, paymentMethod: "Espèces", items: [{ productId: productA.rows[0].id, quantity: 1, unitCost: 5 }] } });
  check("un achat répété avec la même clé ne crée pas un deuxième achat", duplicatePurchase.status, 200);
  assert.equal(duplicatePurchase.data.duplicate, true);
  const tillId = await pool.query("SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL", [companyA.id]);
  const tillOut = await pool.query("SELECT COALESCE(SUM(amount),0)::int total FROM cash_movements WHERE company_id=$1 AND cash_session_id=$2 AND movement_type='out'", [companyA.id, tillId.rows[0].id]);
  assert.equal(Number(tillOut.rows[0].total), 30, "Les paiements, dépenses et remboursements en espèces doivent diminuer la caisse.");
  const cashSummary = await request("/api/cash/summary", { cookie: ownerCookie });
  check("le résumé de caisse calcule le solde attendu", cashSummary.status, 200);
  assert.equal(Number(cashSummary.data.expected_amount), 980, "Le solde attendu doit intégrer le solde initial, l'encaissement facture et les sorties espèces.");
  const cashClose = await request("/api/cash/close", { cookie: ownerCookie, method: "POST", body: { closingAmount: 975, note: "Test écart de caisse" } });
  check("la clôture enregistre le montant compté et le montant attendu", cashClose.status, 200);
  assert.equal(Number(cashClose.data.closing_amount), 975);
  assert.equal(Number(cashClose.data.expected_amount), 980);
  assert.ok(cashClose.data.closed_at, "La clôture doit enregistrer sa date.");
  check("une caisse clôturée n'est plus considérée comme ouverte", (await request("/api/cash/current", { cookie: ownerCookie })).status, 200);
  assert.equal((await request("/api/cash/current", { cookie: ownerCookie })).data, null);
  check("une deuxième clôture sans caisse ouverte est refusée", (await request("/api/cash/close", { cookie: ownerCookie, method: "POST", body: { closingAmount: 975 } })).status, 409);
  const balances = await request("/api/suppliers/balances", { cookie: ownerCookie });
  check("le relevé fournisseur calcule la dette restante après achats et règlements", balances.status, 200);
  const supplierBalance = balances.data.find(x => Number(x.id) === Number(supplierA.rows[0].id));
  assert.equal(Number(supplierBalance.balance), 35, "Les achats non réglés doivent rester dans la dette fournisseur.");
  assert.equal(Number(supplierBalance.advance), 0, "Aucune avance ne doit être affichée lorsque la dette reste positive.");
  const archivedPurchase = await request("/api/purchases", { cookie: ownerCookie, method: "POST", body: { requestKey: base + "-purchase-archived-balance", supplierId: supplierA.rows[0].id, reference: base + "-PUR-ARCHIVED", paid: 0, paymentMethod: "Orange Money", items: [{ productId: productA.rows[0].id, quantity: 1, unitCost: 50 }] } });
  check("un achat de contrôle est créé avant archivage", archivedPurchase.status, 201);
  check("l'archivage d'un achat est accepté", (await request("/api/trash/Achat/" + archivedPurchase.data.id + "/archive", { cookie: ownerCookie, method: "POST", body: {} })).status, 200);
  const balancesAfterArchive = await request("/api/suppliers/balances", { cookie: ownerCookie });
  const supplierBalanceAfterArchive = balancesAfterArchive.data.find(x => Number(x.id) === Number(supplierA.rows[0].id));
  assert.equal(Number(supplierBalanceAfterArchive.balance), Number(supplierBalance.balance), "L'archivage doit retirer uniquement l'achat archivé et préserver la dette antérieure.");
  assert.equal(Number(supplierBalanceAfterArchive.advance), Number(supplierBalance.advance), "L'archivage ne doit pas modifier les règlements fournisseur.");
  check("un magasinier ne peut pas enregistrer un achat avec un fournisseur étranger", (await request("/api/purchases", { cookie: warehouseCookie, method: "POST", body: { requestKey: base + "-foreign-purchase-supplier", supplierId: supplierB.rows[0].id, items: [{ productId: productA.rows[0].id, quantity: 1, unitCost: 5 }] } })).status, 400);
  check("un magasinier ne peut pas enregistrer un achat avec un produit étranger", (await request("/api/purchases", { cookie: warehouseCookie, method: "POST", body: { requestKey: base + "-foreign-purchase-product", supplierId: supplierA.rows[0].id, items: [{ productId: productB.rows[0].id, quantity: 1, unitCost: 5 }] } })).status, 400);
  check("un magasinier ne peut pas régler un fournisseur étranger", (await request("/api/supplier-payments", { cookie: warehouseCookie, method: "POST", body: { requestKey: base + "-foreign-supplier-payment", supplierId: supplierB.rows[0].id, amount: 5 } })).status, 404);
  check("un magasinier ne peut pas modifier le stock d'un produit étranger", (await request("/api/stock/adjustments", { cookie: warehouseCookie, method: "POST", body: { requestKey: base + "-foreign-stock-adjustment", productId: productB.rows[0].id, quantity: 1, reason: "Test d'isolation" } })).status, 400);
  check("un caissier ne peut pas encaisser une facture étrangère", (await request("/api/invoices/" + invoice.rows[0].id + "/payments", { cookie: cashierPaymentsCookie, method: "POST", body: { requestKey: base + "-foreign-invoice-payment", amount: 1, method: "Orange Money" } })).status, 400);
  check("un caissier ne peut pas exporter les données de l'entreprise", (await request("/api/data/export", { cookie: cashierCookie, method: "POST", body: {} })).status, 403);
  check("un caissier ne peut pas lancer une restauration", (await request("/api/data/restore", { cookie: cashierCookie, method: "POST", body: {} })).status, 403);
  check("une restauration propriétaire rejette une archive d'une autre entreprise", (await request("/api/data/restore", { cookie: ownerCookie, method: "POST", body: { format: "ISMAGLOBAL-JSON-1", company_id: companyA.id, tables: { products: [{ company_id: companyB.id }] } } })).status, 400);


  // Marketplace : vitrines publiques, commandes multi-boutiques, idempotence et isolation.
  await pool.query(
    "INSERT INTO company_storefronts(company_id,slug,public_enabled,display_name,city,pickup_available,delivery_available) VALUES($1,$2,TRUE,$3,'Conakry',TRUE,FALSE),($4,$5,TRUE,$6,'Kindia',TRUE,FALSE)",
    [companyA.id,base+"-market-a",base+" Boutique A",companyB.id,base+"-market-b",base+" Boutique B"]
  );
  const marketListingA=await pool.query(
    "INSERT INTO market_listings(company_id,product_id,public_enabled,status,public_title,public_price_gnf) VALUES($1,$2,TRUE,'published',$3,12500) RETURNING id",
    [companyA.id,productA.rows[0].id,base+" produit A"]
  );
  const marketListingB=await pool.query(
    "INSERT INTO market_listings(company_id,product_id,public_enabled,status,public_title,public_price_gnf) VALUES($1,$2,TRUE,'published',$3,25000) RETURNING id",
    [companyB.id,productB.rows[0].id,base+" produit B"]
  );
  const publicListings=await request("/api/market/listings");
  check("le catalogue public expose les produits publiés",publicListings.status,200);
  const publicShops=await request("/api/market/shops");
  check("la liste des boutiques est accessible sans compte",publicShops.status,200);
  check("les vitrines des deux entreprises apparaissent dans la liste publique",publicShops.data.shops.some(x=>x.slug===base+"-market-a")&&publicShops.data.shops.some(x=>x.slug===base+"-market-b"),true);
  const publicShopA=await request("/api/market/shops/"+base+"-market-a");
  const publicShopB=await request("/api/market/shops/"+base+"-market-b");
  check("la vitrine individuelle A est accessible sans compte",publicShopA.status,200);
  check("la vitrine individuelle B est accessible sans compte",publicShopB.status,200);
  check("la vitrine A ne montre que les produits de A",publicShopA.data.products.some(x=>Number(x.listing_id)===Number(marketListingA.rows[0].id))&&!publicShopA.data.products.some(x=>Number(x.listing_id)===Number(marketListingB.rows[0].id)),true);
  check("la vitrine B ne montre que les produits de B",publicShopB.data.products.some(x=>Number(x.listing_id)===Number(marketListingB.rows[0].id))&&!publicShopB.data.products.some(x=>Number(x.listing_id)===Number(marketListingA.rows[0].id)),true);
  const marketManageA=await request("/api/market/manage",{cookie:ownerCookie});
  const marketManageB=await request("/api/market/manage",{cookie:ownerBCookie});
  check("la gestion MARKET A charge son espace privé",marketManageA.status,200);
  check("la gestion MARKET B charge son espace privé",marketManageB.status,200);
  assert.ok(marketManageA.data.products.some(x=>Number(x.id)===Number(productA.rows[0].id)));
  assert.ok(!marketManageA.data.products.some(x=>Number(x.id)===Number(productB.rows[0].id)),
    "La gestion A ne doit pas lister les produits de B.");
  assert.ok(marketManageB.data.products.some(x=>Number(x.id)===Number(productB.rows[0].id)));
  assert.ok(!marketManageB.data.products.some(x=>Number(x.id)===Number(productA.rows[0].id)),
    "La gestion B ne doit pas lister les produits de A.");
  const foreignListingUpdate=await request("/api/market/manage/listings/"+productB.rows[0].id,{cookie:ownerCookie,method:"PUT",body:{
    title:"Modification interdite par A",description:"Test isolation",category:"Test",priceGnf:1,publish:false
  }});
  check("A ne peut pas modifier la publication du produit de B",foreignListingUpdate.status,404);
  const foreignListingAfter=await pool.query("SELECT public_title,public_price_gnf,public_enabled FROM market_listings WHERE company_id=$1 AND product_id=$2",
    [companyB.id,productB.rows[0].id]);
  assert.equal(foreignListingAfter.rowCount,1);
  assert.equal(foreignListingAfter.rows[0].public_title,base+" produit B",
    "Une tentative de modification par A ne doit pas changer le titre publié par B.");
  assert.equal(Number(foreignListingAfter.rows[0].public_price_gnf),25000);
  assert.equal(foreignListingAfter.rows[0].public_enabled,true);
  const ownListingUpdate=await request("/api/market/manage/listings/"+productA.rows[0].id,{cookie:ownerCookie,method:"PUT",body:{
    title:base+" produit A modifié",description:"Publication propre à A",category:"Test",priceGnf:12500,publish:true
  }});
  check("A peut modifier sa propre publication",ownListingUpdate.status,200);
  const ownListingAfter=await pool.query("SELECT public_title FROM market_listings WHERE company_id=$1 AND product_id=$2",
    [companyA.id,productA.rows[0].id]);
  assert.equal(ownListingAfter.rows[0].public_title,base+" produit A modifié");
  check("la boîte de commandes privée reste protégée sans connexion",(await request("/api/market/manage/orders")).status,401);
  assert.ok(publicListings.data.listings.some(x=>Number(x.id)===Number(marketListingA.rows[0].id)));
  assert.ok(publicListings.data.listings.some(x=>Number(x.id)===Number(marketListingB.rows[0].id)));
  const stockBeforeMarket=await pool.query("SELECT id,stock FROM products WHERE (company_id,id)=($1,$2) OR (company_id,id)=($3,$4) ORDER BY company_id,id",
    [companyA.id,productA.rows[0].id,companyB.id,productB.rows[0].id]);
  const marketCheckoutKey=base+"-market-checkout-key";
  const marketTrackingToken=randomBytes(32).toString("hex");
  const marketCheckoutBody={
    checkoutKey:marketCheckoutKey,trackingToken:marketTrackingToken,
    customerName:"Client Marketplace",customerPhone:"+224600000001",
    deliveryMethod:"pickup",deliveryAddress:"",customerNote:"Commande de test multi-boutiques",
    items:[{listingId:Number(marketListingA.rows[0].id),quantity:2},{listingId:Number(marketListingB.rows[0].id),quantity:1}]
  };
  const marketCheckout=await request("/api/market/orders",{method:"POST",body:marketCheckoutBody});
  check("un panier multi-boutiques crée une demande par entreprise",marketCheckout.status,201);
  assert.equal(marketCheckout.data.confirmationRequired,true);
  assert.equal(marketCheckout.data.orders.length,2);
  assert.equal(marketCheckout.data.orders.reduce((sum,x)=>sum+Number(x.subtotal_gnf),0),50000);
  const marketOrderA=marketCheckout.data.orders.find(x=>Number(x.company_id)===Number(companyA.id));
  const marketOrderB=marketCheckout.data.orders.find(x=>Number(x.company_id)===Number(companyB.id));
  assert.ok(marketOrderA&&marketOrderB,"Chaque boutique doit recevoir uniquement sa commande.");
  const duplicateMarketCheckout=await request("/api/market/orders",{method:"POST",body:marketCheckoutBody});
  check("la répétition du même checkout renvoie les commandes existantes",duplicateMarketCheckout.status,200);
  assert.equal(duplicateMarketCheckout.data.duplicate,true);
  assert.deepEqual(duplicateMarketCheckout.data.orders.map(x=>Number(x.id)).sort(),marketCheckout.data.orders.map(x=>Number(x.id)).sort());
  const concurrentCheckoutBody={
    checkoutKey:base+"-market-concurrent-key",trackingToken:randomBytes(32).toString("hex"),
    customerName:"Client simultané",customerPhone:"+224600000002",deliveryMethod:"pickup",
    items:[{listingId:Number(marketListingA.rows[0].id),quantity:1}]
  };
  const concurrentCheckouts=await Promise.all([
    request("/api/market/orders",{method:"POST",body:concurrentCheckoutBody}),
    request("/api/market/orders",{method:"POST",body:concurrentCheckoutBody})
  ]);
  assert.deepEqual(concurrentCheckouts.map(x=>x.status).sort(),[200,201],    "Deux checkouts simultanés identiques doivent produire une création et une réponse idempotente.");
  assert.ok(concurrentCheckouts.some(x=>x.data?.duplicate===true),"La requête simultanée perdante doit retrouver la commande existante.");
  const concurrentOrderCount=await pool.query("SELECT COUNT(*)::int AS n FROM market_orders WHERE checkout_key=$1",[concurrentCheckoutBody.checkoutKey]);
  assert.equal(concurrentOrderCount.rows[0].n,1,"Deux requêtes simultanées ne doivent créer qu'une seule commande pour cette boutique.");  check("deux envois simultanés identiques ne créent qu'une commande",concurrentOrderCount.rows[0].n,1);
  const conflictingMarketCheckout=await request("/api/market/orders",{method:"POST",body:{...marketCheckoutBody,customerNote:"Contenu différent"}});
  check("une clé de checkout réutilisée avec un panier différent est refusée",conflictingMarketCheckout.status,409);
  const marketOrderCounts=await pool.query("SELECT company_id,COUNT(*)::int AS n FROM market_orders WHERE checkout_key=$1 GROUP BY company_id",[marketCheckoutKey]);  assert.equal(marketOrderCounts.rowCount,2);
  assert.ok(marketOrderCounts.rows.every(x=>x.n===1),"Une seule commande doit exister par entreprise et checkout.");
  const trackedMarketOrders=await request("/api/market/orders/track/"+marketTrackingToken);
  check("le client retrouve les deux demandes avec son code de suivi",trackedMarketOrders.status,200);  assert.equal(trackedMarketOrders.data.orders.length,2);
  assert.ok(trackedMarketOrders.data.orders.every(x=>Array.isArray(x.items)&&x.items.length===1));
  const storedTrackingHash=await pool.query("SELECT tracking_token_hash FROM market_orders WHERE checkout_key=$1 LIMIT 1",[marketCheckoutKey]);
  assert.notEqual(storedTrackingHash.rows[0].tracking_token_hash,marketTrackingToken,"Le jeton brut ne doit jamais être conservé en base.");
  const ownerMarketOrdersA=await request("/api/market/manage/orders",{cookie:ownerCookie});
  const ownerMarketOrdersB=await request("/api/market/manage/orders",{cookie:ownerBCookie});
  check("la boutique A consulte sa boîte de commandes",ownerMarketOrdersA.status,200);
  check("la boutique B consulte sa boîte de commandes",ownerMarketOrdersB.status,200);
  assert.ok(ownerMarketOrdersA.data.orders.some(x=>Number(x.id)===Number(marketOrderA.id)));
  assert.ok(!ownerMarketOrdersA.data.orders.some(x=>Number(x.id)===Number(marketOrderB.id)),"La boutique A ne doit pas voir la commande de B.");
  assert.ok(ownerMarketOrdersB.data.orders.some(x=>Number(x.id)===Number(marketOrderB.id)));
  assert.ok(!ownerMarketOrdersB.data.orders.some(x=>Number(x.id)===Number(marketOrderA.id)),"La boutique B ne doit pas voir la commande de A.");
  const foreignMarketUpdate=await request("/api/market/manage/orders/"+marketOrderB.id,{cookie:ownerCookie,method:"PUT",body:{status:"contacted"}});
  check("une boutique ne peut pas modifier la commande d'une autre entreprise",foreignMarketUpdate.status,409);
  const contactedMarketOrder=await request("/api/market/manage/orders/"+marketOrderA.id,{cookie:ownerCookie,method:"PUT",body:{status:"contacted",note:"Client appelé"}});
  check("la boutique peut marquer sa demande comme contactée",contactedMarketOrder.status,200);
  const refusedWithoutNote=await request("/api/market/manage/orders/"+marketOrderB.id,{cookie:ownerBCookie,method:"PUT",body:{status:"declined",note:""}});
  check("un refus sans motif est rejeté",refusedWithoutNote.status,400);
  const refusedMarketOrder=await request("/api/market/manage/orders/"+marketOrderB.id,{cookie:ownerBCookie,method:"PUT",body:{status:"declined",note:"Produit momentanément indisponible"}});
  check("la boutique peut refuser sa demande avec un motif",refusedMarketOrder.status,200);
  const marketStockAfter=await pool.query("SELECT id,stock FROM products WHERE (company_id,id)=($1,$2) OR (company_id,id)=($3,$4) ORDER BY company_id,id",
    [companyA.id,productA.rows[0].id,companyB.id,productB.rows[0].id]);
  assert.deepEqual(marketStockAfter.rows.map(x=>Number(x.stock)),stockBeforeMarket.rows.map(x=>Number(x.stock)),
    "Une demande MARKET ne doit pas déduire le stock avant confirmation et conversion en vente.");
  const crossTenantOrderLine=await pool.query(
    "INSERT INTO market_order_items(company_id,order_id,product_id,listing_id,product_title,quantity,unit_price_gnf,line_total_gnf) VALUES($1,$2,$3,$4,'Test inter-entreprises',1,1,1)",
    [companyB.id,marketOrderB.id,productB.rows[0].id,marketListingA.rows[0].id]
  ).then(()=>({accepted:true})).catch(error=>({accepted:false,code:error.code}));
  assert.deepEqual(crossTenantOrderLine,{accepted:false,code:"23503"},
    "La clé étrangère composite doit bloquer un listing appartenant à une autre entreprise.");
  console.log("Marketplace validé : checkout multi-boutiques, idempotence, suivi, refus/contact, isolation et stock inchangé.");

    const stockBeforeCustomerOrder=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  const customerOrder=await request("/api/customer/market/orders",{cookie:customerLoginCookie,method:"POST",body:{
    checkoutKey:base+"-client-checkout-001",trackingToken:randomBytes(32).toString("hex"),
    customerName:"Client modifié",customerPhone:"+224600000002",deliveryMethod:"pickup",
    items:[{listingId:Number(marketListingA.rows[0].id),quantity:1}]
  }});
  check("un client connecté peut envoyer une commande MARKET",customerOrder.status,201);
  const customerOrderHistory=await request("/api/customer/orders",{cookie:customerLoginCookie});
  check("la commande MARKET apparaît dans l'historique du client",customerOrderHistory.data.orders.length,1);
  assert.equal(Number(customerOrderHistory.data.orders[0].id),Number(customerOrder.data.orders[0].id));
  const stockAfterCustomerOrder=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  assert.equal(Number(stockAfterCustomerOrder.rows[0].stock),Number(stockBeforeCustomerOrder.rows[0].stock),"Une demande de commande MARKET ne doit pas déduire le stock.");
  const customerService=await pool.query("INSERT INTO market_services(company_id,title,pricing_mode,public_enabled,status) VALUES($1,$2,'quote',TRUE,'published') RETURNING id",[companyA.id,base+"-service-client"]);
  const customerServiceRequest=await request("/api/customer/market/service-requests",{cookie:customerLoginCookie,method:"POST",body:{
    serviceId:Number(customerService.rows[0].id),customerName:"Client modifié",customerPhone:"+224600000002",message:"Demande de renseignement de test"
  }});
  check("un client connecté peut demander un service MARKET",customerServiceRequest.status,201);
  const customerServiceHistory=await request("/api/customer/service-requests",{cookie:customerLoginCookie});
  check("la demande de service apparaît dans l'historique du client",customerServiceHistory.data.requests.length,1);
  assert.equal(Number(customerServiceHistory.data.requests[0].id),Number(customerServiceRequest.data.request.id));
  const sellerServiceRequests=await request("/api/market/manage/service-requests",{cookie:ownerCookie});
  check("le commerçant consulte les demandes de services de son entreprise",sellerServiceRequests.status,200);
  const acceptedServiceRequest=await request("/api/market/manage/service-requests/"+customerServiceRequest.data.request.id,{cookie:ownerCookie,method:"PUT",body:{status:"accepted",note:"Demande acceptée pour traitement"}});
  check("le commerçant peut accepter une demande de service MARKET",acceptedServiceRequest.status,200);
  assert.equal(acceptedServiceRequest.data.request.status,"accepted");
  const customerServiceHistoryAfterAcceptance=await request("/api/customer/service-requests",{cookie:customerLoginCookie});
  assert.equal(customerServiceHistoryAfterAcceptance.data.requests[0].status,"accepted","Le client doit voir l'acceptation de sa demande.");
  const acceptedServiceStock=await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2",[productA.rows[0].id,companyA.id]);
  assert.equal(Number(acceptedServiceStock.rows[0].stock),Number(stockBeforeCustomerOrder.rows[0].stock),"L'acceptation d'une demande de service ne doit pas modifier le stock.");
  check("les routes de commande authentifiées refusent un panier invalide après contrôle du compte", (await request("/api/customer/market/orders",{cookie:customerLoginCookie,method:"POST",body:{}})).status,400);
  check("les routes de demandes de service authentifiées contrôlent les champs", (await request("/api/customer/market/service-requests",{cookie:customerLoginCookie,method:"POST",body:{}})).status,400);
  
  // Variantes MARKET : photos, publication individuelle, commande exacte et retrait sans stock.
  // Les fixtures JSONB sont construites côté PostgreSQL pour éviter les erreurs d'échappement JavaScript.
  // Le test est exécuté sur PostgreSQL réel dans le workflow CI.
  const variantRows=await pool.query(
    "INSERT INTO product_variants(company_id,product_id,sku,label,option_values,stock,min_stock,purchase_price,sale_price) VALUES($1,$2,$3,'Rouge',jsonb_build_object('color','Rouge'),3,0,5000,12000),($1,$2,$4,'Bleu',jsonb_build_object('color','Bleu'),4,0,5000,13000) RETURNING id,sku,label,stock",
    [companyA.id,productA.rows[0].id,base+"-red",base+"-blue"]
  );
  const redVariant=variantRows.rows.find(x=>x.label==="Rouge"),blueVariant=variantRows.rows.find(x=>x.label==="Bleu");
  const tinyPng="data:image/png;base64,iVBORw0KGgo=";
  const redPhoto=await request("/api/products/"+productA.rows[0].id+"/variants/"+redVariant.id+"/image",{cookie:ownerCookie,method:"PUT",body:{image:tinyPng}});
  check("le propriétaire enregistre la photo de la variante rouge",redPhoto.status,200);
  const bluePhoto=await request("/api/products/"+productA.rows[0].id+"/variants/"+blueVariant.id+"/image",{cookie:ownerCookie,method:"PUT",body:{image:tinyPng}});
  check("le propriétaire enregistre la photo de la variante bleue",bluePhoto.status,200);
  check("une autre entreprise ne peut pas lire la photo d'une variante étrangère",(await request("/api/products/"+productA.rows[0].id+"/variants/"+redVariant.id+"/image",{cookie:ownerBCookie})).status,404);
  const publishVariants=await request("/api/market/manage/listings/"+productA.rows[0].id,{cookie:ownerCookie,method:"PUT",body:{
    title:base+" pantalon",description:"Produit de test",category:"Mode",priceGnf:12000,publish:true,
    variants:[{id:Number(redVariant.id),publish:true,priceGnf:12000},{id:Number(blueVariant.id),publish:true,priceGnf:13000}]
  }});
  check("le commerçant publie séparément deux variantes avec photos",publishVariants.status,200);
  assert.equal(publishVariants.data.publishedVariants,2);
  const variantListings=await request("/api/market/listings");
  const publicVariants=variantListings.data.listings.filter(x=>Number(x.id)===Number(marketListingA.rows[0].id));
  assert.deepEqual(publicVariants.map(x=>Number(x.variant_id)).sort(),[Number(redVariant.id),Number(blueVariant.id)].sort(),
    "Le catalogue doit afficher chaque variante publiée séparément.");
  assert.ok(publicVariants.every(x=>x.variant_image_id),"Chaque variante publique doit avoir sa propre photo.");
  check("MARKET affiche les deux variantes publiées avec leur photo",publicVariants.length,2);
  const noVariantSelection=await request("/api/market/orders",{method:"POST",body:{
    checkoutKey:base+"-variant-required",trackingToken:randomBytes(32).toString("hex"),
    customerName:"Client test",customerPhone:"+224600000010",deliveryMethod:"pickup",
    items:[{listingId:Number(marketListingA.rows[0].id),quantity:1}]
  }});
  check("MARKET refuse une commande sans choix de variante",noVariantSelection.status,400);
  const variantStockBefore=await pool.query("SELECT id,stock FROM product_variants WHERE company_id=$1 AND product_id=$2 ORDER BY id",[companyA.id,productA.rows[0].id]);
  const productStockBeforeVariantOrder=await pool.query("SELECT stock FROM products WHERE company_id=$1 AND id=$2",[companyA.id,productA.rows[0].id]);
  const variantCheckout=await request("/api/market/orders",{method:"POST",body:{
    checkoutKey:base+"-variant-checkout",trackingToken:randomBytes(32).toString("hex"),
    customerName:"Client variantes",customerPhone:"+224600000011",deliveryMethod:"pickup",
    items:[{listingId:Number(marketListingA.rows[0].id),variantId:Number(redVariant.id),quantity:2},
      {listingId:Number(marketListingA.rows[0].id),variantId:Number(blueVariant.id),quantity:1}]
  }});
  check("la commande MARKET enregistre les deux variantes exactes",variantCheckout.status,201);
  const storedVariantOrder=await pool.query("SELECT variant_id,product_title,quantity FROM market_order_items WHERE company_id=$1 AND order_id=$2 ORDER BY id",[companyA.id,variantCheckout.data.orders[0].id]);
  assert.deepEqual(storedVariantOrder.rows.map(x=>Number(x.variant_id)),[Number(redVariant.id),Number(blueVariant.id)]);
  assert.deepEqual(storedVariantOrder.rows.map(x=>x.product_title),[base+" pantalon — Rouge",base+" pantalon — Bleu"]);
  const variantStockAfter=await pool.query("SELECT id,stock FROM product_variants WHERE company_id=$1 AND product_id=$2 ORDER BY id",[companyA.id,productA.rows[0].id]);
  const productStockAfterVariantOrder=await pool.query("SELECT stock FROM products WHERE company_id=$1 AND id=$2",[companyA.id,productA.rows[0].id]);
  assert.deepEqual(variantStockAfter.rows.map(x=>Number(x.stock)),variantStockBefore.rows.map(x=>Number(x.stock)),"Une demande MARKET ne doit pas diminuer le stock des variantes.");
  assert.equal(Number(productStockAfterVariantOrder.rows[0].stock),Number(productStockBeforeVariantOrder.rows[0].stock),"Une demande MARKET ne doit pas diminuer le stock général.");
  check("une demande de variantes ne déduit aucun stock",Number(variantStockAfter.rows[0].stock),Number(variantStockBefore.rows[0].stock));
  const unpublishVariants=await request("/api/market/manage/listings/"+productA.rows[0].id,{cookie:ownerCookie,method:"PUT",body:{
    title:base+" pantalon",description:"Produit de test",category:"Mode",priceGnf:12000,publish:true,variants:[]
  }});
  check("le commerçant peut retirer toutes les variantes de MARKET",unpublishVariants.status,200);
  assert.equal(unpublishVariants.data.publishedVariants,0);
  const afterUnpublish=await request("/api/market/listings");
  assert.ok(!afterUnpublish.data.listings.some(x=>Number(x.id)===Number(marketListingA.rows[0].id)),
    "Un produit avec variantes mais sans variante publiée ne doit plus apparaître dans MARKET.");
  const variantRowsAfterUnpublish=await pool.query("SELECT public_enabled FROM market_listing_variants WHERE company_id=$1 AND listing_id=$2",[companyA.id,marketListingA.rows[0].id]);
  assert.equal(variantRowsAfterUnpublish.rowCount,2);
  assert.ok(variantRowsAfterUnpublish.rows.every(x=>x.public_enabled===false));
  check("le retrait des variantes les masque sans supprimer le produit",variantRowsAfterUnpublish.rows.filter(x=>x.public_enabled).length,0);

  const legacyRestore = await request("/api/data/restore", { cookie: ownerCookie, method: "POST", body: {
    format: "ISMAGLOBAL-JSON-1", company_id: companyA.id,
    tables: { invoice_items: [{ invoice_id: ownInvoice.rows[0].id, product_id: productA.rows[0].id, product_name: "Produit archive ancienne", quantity: 1, unit_price: 10, purchase_price: 5, line_total: 10 }] }
  }});
  check("une ancienne archive sans company_id est restaurée avec isolation", legacyRestore.status, 200);
  const restoredLegacy = await pool.query("SELECT company_id FROM invoice_items WHERE invoice_id=$1 AND product_name=$2", [ownInvoice.rows[0].id, "Produit archive ancienne"]);
  assert.equal(restoredLegacy.rowCount, 1, "La ligne ancienne doit être restaurée.");
  assert.equal(Number(restoredLegacy.rows[0].company_id), Number(companyA.id), "La société doit être ajoutée automatiquement.");

  const rollbackProductName = base + "-rollback-product";
  const rollbackRestore = await request("/api/data/restore", { cookie: ownerCookie, method: "POST", body: {
    format: "ISMAGLOBAL-JSON-1", company_id: companyA.id,
    tables: {
      products: [{ name: rollbackProductName, company_id: companyA.id, purchase_price: 5, suggested_price: 10, stock: 1 }],
      invoice_items: [{ invoice_id: ownInvoice.rows[0].id, product_id: productB.rows[0].id, product_name: "Produit étranger", quantity: 1, unit_price: 10, purchase_price: 5, line_total: 10 }]
    }
  }});
  check("une restauration invalide annule toutes ses insertions", rollbackRestore.status, 400);
  const rollbackCheck = await pool.query("SELECT 1 FROM products WHERE company_id=$1 AND name=$2", [companyA.id, rollbackProductName]);
  assert.equal(rollbackCheck.rowCount, 0, "Aucune donnée partielle ne doit rester après échec.");

  const beforeStock = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2", [productA.rows[0].id, companyA.id]);
  const exportedBackup = await request("/api/data/export", { cookie: ownerCookie, method: "POST", body: {} });
  check("l'export propriétaire fonctionne", exportedBackup.status, 200);
  assert.ok(Array.isArray(exportedBackup.data.tables.stock_lots), "L'archive doit inclure les lots de stock et leurs dates d'expiration.");
  assert.ok(Array.isArray(exportedBackup.data.tables.sale_lot_consumptions), "L’archive doit conserver les liens entre les ventes et les lots consommés.");
  assert.ok(Array.isArray(exportedBackup.data.tables.sale_cancellations), "L’archive doit conserver l’historique des annulations.");
  const afterStock = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2", [productA.rows[0].id, companyA.id]);
  assert.equal(Number(afterStock.rows[0].stock), Number(beforeStock.rows[0].stock), "Les tests d'accès ne doivent pas modifier le stock.");

  // Vérifie la réinitialisation intégrale sur une entreprise de test isolée.
  const resetCompany = await createCompany("reinitialisation");
  const resetOwner = await createUser(resetCompany.id, "reset-owner", "Administrateur");
  await pool.query("UPDATE companies SET owner_user_id=$1 WHERE id=$2", [resetOwner.id, resetCompany.id]);
  await pool.query("UPDATE personal_account_memberships SET membership_type='owner' WHERE user_id=$1", [resetOwner.id]);
  const resetProduct = await pool.query("INSERT INTO products(company_id,name,stock,purchase_price,suggested_price) VALUES($1,$2,4,5,10) RETURNING id", [resetCompany.id, base + "-reset-product"]);
  await pool.query("INSERT INTO financial_operation_requests(company_id,request_key,operation_type,request_fingerprint,result) VALUES($1,$2,'expense',repeat('a',64),jsonb_build_object('ok',true))", [resetCompany.id, base + "-reset-financial"]);
  const resetCookie = await login(resetOwner.email);
  const resetWrongPassword = await request("/api/company/data", { cookie: resetCookie, method: "DELETE", body: { confirmCompanyName: base + " reinitialisation", currentPassword: "incorrect-password", confirmation: "REINITIALISER" } });
  check("la réinitialisation refuse un mot de passe incorrect", resetWrongPassword.status, 403);
  const resetWrongName = await request("/api/company/data", { cookie: resetCookie, method: "DELETE", body: { confirmCompanyName: "Mauvais nom", currentPassword: password, confirmation: "REINITIALISER" } });
  check("la réinitialisation refuse un nom incorrect", resetWrongName.status, 400);
  const resetResult = await request("/api/company/data", { cookie: resetCookie, method: "DELETE", body: { confirmCompanyName: base + " reinitialisation", currentPassword: password, confirmation: "REINITIALISER" } });
  check("la réinitialisation propriétaire se termine sans erreur", resetResult.status, 200);
  assert.equal(resetResult.data.ok, true);
  const resetProductAfter = await pool.query("SELECT id FROM products WHERE id=$1 AND company_id=$2", [resetProduct.rows[0].id, resetCompany.id]);
  assert.equal(resetProductAfter.rowCount, 0, "Les produits opérationnels doivent être supprimés.");
  const resetLedgerAfter = await pool.query("SELECT id FROM financial_operation_requests WHERE company_id=$1", [resetCompany.id]);
  assert.equal(resetLedgerAfter.rowCount, 0, "Les clés d'idempotence financières doivent être supprimées.");
  const resetIdentityAfter = await pool.query("SELECT c.name,c.subscription_status,u.id user_id FROM companies c JOIN users u ON u.id=$2 AND u.company_id=c.id WHERE c.id=$1", [resetCompany.id, resetOwner.id]);
  assert.equal(resetIdentityAfter.rowCount, 1, "Le compte propriétaire et l'entreprise doivent être conservés.");
  assert.equal(resetIdentityAfter.rows[0].name, base + " reinitialisation");
  const resetAudit = await pool.query("SELECT id FROM audit_logs WHERE company_id=$1 AND action='company.data.reset' AND user_id=$2", [resetCompany.id, resetOwner.id]);
  assert.equal(resetAudit.rowCount, 1, "La réinitialisation doit laisser une trace d'audit.");
  console.log("Tests HTTP d'accès : tous les scénarios réussis.");
}

main()
  .catch(error => { console.error(error); process.exitCode = 1; })
  .finally(async () => {
    if (httpServer) await new Promise(resolve => httpServer.close(resolve));
    try {
      if (fixture.companyIds.length) {
        // Les anciennes clés étrangères des lignes d'articles vers products ne sont pas toutes en cascade.        // Nettoyer les lignes enfants avant les sociétés évite de laisser échouer le nettoyage des fixtures.
        await pool.query("DELETE FROM market_order_items WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM market_orders WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM market_listings WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM company_storefronts WHERE company_id=ANY($1::int[])", [fixture.companyIds]);        await pool.query("DELETE FROM stock_operation_requests WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM sale_cancellations WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM sale_lot_consumptions WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM sale_serials WHERE company_id=ANY($1::int[])", [fixture.companyIds]);        await pool.query("DELETE FROM invoice_payments WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM supplier_payments WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM cash_movements WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM expenses WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM invoice_items WHERE company_id=ANY($1::int[])", [fixture.companyIds]);        await pool.query("DELETE FROM purchase_items WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM quick_sale_items WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM quick_sales WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM stock_movements WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM stock_lots WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM invoices WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM purchases WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM cash_sessions WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM products WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM customers WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM suppliers WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM companies WHERE id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM customer_accounts WHERE email LIKE $1", [base + "-%"]);
        await pool.query("DELETE FROM personal_accounts WHERE email LIKE $1", [base + "-%"]);
      }
    } catch (error) { console.error("Nettoyage des sociétés de test :", error.message); process.exitCode = 1; }
    await pool.end();
  });