import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { SITE_EVALUATION_SYSTEM_PROMPT, buildSiteUserMessage } from "./site-evaluation.ts";
import { SITE_EVALUATION_SYSTEM_PROMPT as candidate, siteUserMessage } from "../diagnostic-model-test/runner.ts";
import type { SiteReadResult } from "./site-reader.ts";
const site: SiteReadResult = {status:"ok",rule:"home_plus_internal",rule_version:"home-first-v1",home_words:2,total_words:4,content_hash:"x",read_at:"2026-12-24",credits_estimated:3,cached:false,pages:[
  {url:"https://example.test/",kind:"home",words:2,markdown:"Home evidence"},
  {url:"https://example.test/about",kind:"internal",words:2,markdown:"Internal evidence"},
  {url:"https://example.test/contact",kind:"internal",words:0,markdown:"",error:"http_500"},
]};
Deno.test("P186-b2 candidate prompt drift",()=>assertEquals(SITE_EVALUATION_SYSTEM_PROMPT,candidate));
Deno.test("P186-b2 message builder matches candidate verbatim",()=>assertEquals(buildSiteUserMessage("https://example.test",site),siteUserMessage("https://example.test",site)));
Deno.test("P186-b2 message includes every readable page and labels unread pages",()=>{
 const text=buildSiteUserMessage("https://example.test",site);
 assert(text.includes("Páginas lidas: 2 (home, interna)"));
 assert(text.includes("=== PÁGINA 1 (home) — https://example.test/ ===\nHome evidence"));
 assert(text.includes("=== PÁGINA 2 (interna) — https://example.test/about ===\nInternal evidence"));
 assert(text.includes("Páginas sem texto: https://example.test/contact (http_500)"));
});
Deno.test("P186-b2 empty page has no evaluation block",()=>{
 const text=buildSiteUserMessage("https://example.test",{...site,pages:[{url:"https://example.test/",kind:"home",words:0,markdown:""}]});
 assert(!text.includes("=== PÁGINA"));assert(text.includes("sem texto"));
});
