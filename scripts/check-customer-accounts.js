"use strict";
const fs=require("node:fs");
const server=fs.readFileSync("server.js","utf8");
const migration=fs.readFileSync("migrations/1009_market_customer_accounts.sql","utf8");
const market=fs.readFileSync("public/market.html","utf8");
const marketJs=fs.readFileSync("public/market.js","utf8");
const app=fs.readFileSync("public/app.js","utf8");
const checks=[
 ["table client indépendante des entreprises",/CREATE TABLE IF NOT EXISTS customer_accounts/.test(migration)&&!/INSERT INTO companies|CREATE TABLE.*companies/i.test(migration)],
 ["inscription client sans création de société",/app.post\("\/api\/customer\/register"/.test(server)&&/INSERT INTO customer_accounts/.test(server)&&!/INSERT INTO companies/.test(server.slice(server.indexOf('app.post("/api/customer/register"'),server.indexOf('app.get("/api/customer/me"')))],
 ["e-mails uniques entre les deux types de compte",/ismaglobal-customer:"\+cleanEmail/.test(server)&&/ismaglobal-customer:"\+email/.test(server)&&/existingCustomer/.test(server)],
 ["session client distincte",/accountType:'customer'/.test(server)&&/const requireCustomerAuth/.test(server)],
 ["API client protégées par le contrôle client",/app.get\("\/api\/customer\/orders",requireCustomerAuth/.test(server)&&/app.get\("\/api\/customer\/service-requests",requireCustomerAuth/.test(server)],
 ["historique des commandes rattaché au compte client",/customer_account_id=\$1/.test(server)&&/customer_account_id,checkout_key/.test(server)],
 ["demandes de services rattachées au compte client",/customer_account_id,service_id/.test(server)],
 ["formulaires client distincts du formulaire vendeur",/id="customerRegisterForm"/.test(market)&&/id="customerLoginForm"/.test(market)],
 ["API publiques sans cookies de session",/function getJson\(url\)[\\s\\S]{0,180}credentials:"omit"/.test(marketJs)&&/function sendJson\(url,body\)[\\s\\S]{0,220}credentials:"omit"/.test(marketJs)],
 ["API privées client avec session",/function getCustomerJson\(url\)[\\s\\S]{0,180}credentials:"include"/.test(marketJs)&&/function sendCustomerJson\(url,body\)[\\s\\S]{0,220}credentials:"include"/.test(marketJs)],
 ["commandes et services client sur des routes protégées",/app.post\("\/api\/customer\/market\/orders",requireCustomerAuth/.test(server)&&/app.post\("\/api\/customer\/market\/service-requests",requireCustomerAuth/.test(server)],
 ["connexion client redirigée vers MARKET",/accountType==="customer"\)\{location.replace\("\/market/.test(app)]
];
let failed=0;for(const [name,ok] of checks){console.log((ok?"OK ":"FAIL ")+name);if(!ok)failed++;}
if(failed)process.exitCode=1;
