# Site reading (P186-a)

- Product decision (2026-12-22): the Diagnostico will evaluate the text of the
  brand's own site instead of asking models about a brand name alone.
- P186-a adds only the unused shared reader. P186-b will wire it into the
  Diagnostico; onboarding keeps its own private scraper until then.
- Reading rule `home-first-v1`: always read the home page. Read internal pages
  only when the home has fewer than `HOME_THIN_WORDS = 300` useful words. Then
  read at most `MAX_INTERNAL_PAGES = 2`, prioritized as about/institutional,
  products/services/solutions/plans/menu, then contact.
- Clipping: home `HOME_MAX_WORDS = 1200`; each internal page
  `INTERNAL_MAX_WORDS = 800`. Cache successful reads for `CACHE_TTL_HOURS = 24`
  hours.
- Firecrawl cost: markdown scraping costs 1 credit per requested page. JSON,
  Question and Highlight add 4 credits per page and must not be requested. HTTP
  401/403/429 are not charged; HTTP 404/500 cost 1 credit.
- Firecrawl concurrency: Free allows 2 concurrent requests and 10
  scrapes/minute; Hobby allows 5 and 100. Reads stay sequential. HTTP 429 means
  busy: wait 2 seconds, retry once, and never report it as a broken site.
