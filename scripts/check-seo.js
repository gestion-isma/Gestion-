"use strict";
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const home = read("public/index.html");
const market = read("public/market.html");
const robots = read("public/robots.txt");
const sitemap = read("public/sitemap.xml");

for (const [label, source] of [["homepage", home], ["marketplace", market]]) {
  if (!/<title>[^<]{8,}<\/title>/i.test(source)) {
    throw new Error(label + ": page title missing or too short");
  }
  const description = source.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i);
  if (!description || description[1].trim().length < 50) {
    throw new Error(label + ": useful meta description missing");
  }
  if (!/<link\s+rel=["']canonical["']\s+href=["']https:\/\/[^"']+["']/i.test(source)) {
    throw new Error(label + ": absolute canonical URL missing");
  }
}
if (!home.includes('name="robots" content="index,follow')) throw new Error("Homepage must be indexable");
if (!home.includes('type="application/ld+json"')) throw new Error("Homepage structured data missing");
if (!market.includes('name="robots" content="index,follow')) throw new Error("Public marketplace must be indexable");
if (!robots.includes("Sitemap: https://gestion-p5z4.onrender.com/sitemap.xml")) throw new Error("Sitemap directive missing from robots.txt");
for (const privatePath of ["/admin", "/api/", "/market/manage"]) {
  if (!robots.includes("Disallow: " + privatePath)) throw new Error("Private path must be excluded from crawlers: " + privatePath);
}
if (!sitemap.includes("<loc>https://gestion-p5z4.onrender.com/</loc>") ||
    !sitemap.includes("<loc>https://gestion-p5z4.onrender.com/market</loc>")) {
  throw new Error("Sitemap must include the two public entry pages");
}
console.log("Contrôles SEO : titres, descriptions, canoniques, données structurées, robots.txt et sitemap.xml validés.");
