# P95 — Agency checkout paid, Asaas subscription never bound (investigation report)

## (1) No file changed
EXECUTED: only reads, plus one read-only SELECT on `assinaturas`. No edit, commit, migration or deploy. This plan file is the only thing written.

## (2) Answers

### Q1. Why discovery found 0 candidates, and what the PATCH wrote
- TRACED `asaas-webhook/index.ts:68-74`: `checkoutSubId` = `checkout.subscription` (string) or `.id`. The payload's `checkout.subscription` is the object `{cycle,nextDueDate,endDate}` with no `id` (create-checkout log), so it is `""`. `checkoutCustomerId` = `checkout.customer` (string) or `.id`. The log shows `customer: {_type:"null"}`, so it is `""`.
- TRACED `matching.ts:44-47`: the row was matched by `checkout` (`asaas_checkout_id` = 68e5f69e…). `checkoutEventMatches` is always true for CHECKOUT_PAID. The "regra E checkout" log confirms this.
- TRACED `index.ts:203-221`: the PATCH 204 wrote `{...resumeTrialPatch(row), ...bindIds, checkout_context: {...row.checkout_context, completed: true}, updated_at}`.
  - `resumeTrialPatch` returns `{}` because status is not 'cancelado' (`subscription-lifecycle.ts:17`).
  - `bindIds` is `{}` because both ids are empty (`index.ts:204-206`).
  - So the only columns written were **`checkout_context` (with `completed: true` added) and `updated_at`**. EXECUTED: the live row shows `checkout_context.completed = true` and `updated_at 11:24:04.69`.
- TRACED `_shared/checkout-binding.ts:55-120`. The discovery at `index.ts:430-437` was called with `customerId = "" || row.asaas_customer_id (NULL)`, so null.
  - Route 1 (`:58`, `if (customerId)`) was skipped.
  - Route 2 (`:69`, `if (row.asaas_customer_id && isBoundElsewhere)`) was skipped because the customer is NULL.
  - Route 3 (`:106-117`) calls `GET /payments?checkoutSession=<ck>`. A checkout's recurring charges do not carry `checkoutSession` (AGENTS.md rule, proven earlier in Sandbox), so it got 0 payments, 0 ids and 0 candidates. That matches the single warning, `{count:0, reason:"session_candidates"}`. The future due date is not the cause: route 3 would find nothing even if the charge existed today.
- Why `asaas_subscription_id` stayed NULL: the payload carries no subscription id, and every discovery route that could find it needs a known customer id. The agency row has none (see Q6).

### Q2. SUBSCRIPTION_CREATED, if it had arrived
- TRACED `index.ts:462-467`: `updateAssinatura(subscription.id, subscription.customer, …)`. In `matching.ts:40-62`:
  - The `subscription` path finds nothing.
  - The `checkout` path matches only if `body.subscription.checkoutSession` = 68e5f69e… (`index.ts:68`).
  - The `externalReference` path fails because a checkout subscription does not inherit externalReference.
  - The last path is `email` (`:56-60`): `findRowByCustomerEmail` needs exactly one profile with that Asaas customer's e-mail (`index.ts:126-150`). The row has status 'trial', which is in `USER_STATUSES`, and `bindableByUser` returns true for any status that is not 'cancelado' (`matching.ts:30`).
  - So yes, it would be bindable **if** the e-mail typed or pre-filled on the Asaas page matches `profiles.email` (or Asaas sends `checkoutSession` on the subscription). That would write `asaas_subscription_id` and `asaas_customer_id`, and only those (`resumeTrialPatch` = {}).
- What the code tells us about configuration: TRACED `reconcile-asaas/index.ts:61-87`. The app's `webhook_fix` action registers `SUBSCRIPTION_CREATED` among its events, and `webhook_status` can list what Asaas actually has. From code alone I cannot know whether the live Sandbox webhook has that event, whether it is enabled or not interrupted, or whether Asaas fires SUBSCRIPTION_CREATED for a checkout whose first charge is in the future. The logs only show that none arrived within 3+ minutes.

### Q3. reconcile-asaas, if invoked now as agencia03
- TRACED `:128-139`: it picks the latest row in LIVE_STATUSES, which includes 'trial', so the row is not skipped. `:141-155` does not apply (status is not 'ativo' or overdue).
- `:170-186`: `GET /payments?checkoutSession=<ck>` returns 0 (same reason as Q1).
- `:190` fallback (because the list is empty) → `:195` `knownCustomer = row.asaas_customer_id` = NULL → `:198` `GET /subscriptions?externalReference=<user_id>`. The checkout subscription has no externalReference, so 0 customers → `:229` `customer_not_proven`.
- `:247` restore does not run, because `checkout_context.completed = true`. `:263` binds nothing because there is no subscriptionId or customerId.
- Result: it returns `{reconciled:false, status:"trial", outcome:"none"}` and **does not bind**.

### Q4. Places that treat 'trial' as "card registered" without an Asaas id
- TRACED `src/pages/BemVindoPage.tsx:229`: `if (data?.status === "ativo" || data?.status === "trial")` releases the page with the trial card and never checks `asaas_subscription_id`. Confirmed. A signup row is already 'trial', so the very first poll releases it.
- Same pattern, no id required:
  - `src/lib/access-decision.ts:50`: allows access on ativo/trial. This is access, not "card registered", and is correct for the signup trial.
  - `src/hooks/useSubscriptionStatus.ts:209-216, 237-238`: derives 'trial' from the status only.
  - `src/pages/EscolherPlanoPage.tsx:118,133`: treats trial as a live row and sends it to /dashboard.
  - `src/components/dashboard/AgencySubscriptionOverview.tsx:72`: CANCELLABLE_STATUSES includes trial.
  - `src/components/dashboard/UpgradeModal.tsx:190`.
  - `src/pages/dashboard/AssinaturaPage.tsx:159` (individual).
- These already require the id:
  - `AgencyBillingPage.tsx:71` `paid` (ativo + id).
  - `:168` `subscribed` (id + trial/ativo/inadimplente). This is why "Ativar" still shows.
  - `:172` `overdue`.
  - `create-checkout/index.ts:410-419` (`.not("asaas_subscription_id","is",null)`).
  - `UpgradeModal.tsx:113`.
  - `AssinaturaPage.tsx:153`.
- Server: `asaas-webhook/index.ts:115` and `reconcile-asaas:128` use 'trial' only for matching, not as proof of a card.

### Q5. Clicking "Ativar assinatura da agência" again now
- TRACED `create-checkout/index.ts:410-421`: the "existing" lookup needs a non-null Asaas id, so it misses.
- But `:571-578` → `_shared/checkout-state.ts:108-120` `previousCheckoutAction`: the row is not 'cancelado' and `ctx.completed === true` (set by the PATCH above), so it returns **"blocked"**. That is a 409 `checkout_anterior_ativo` with `CHECKOUT_ANTERIOR_EM_CONFERENCIA_MSG`.
- So the server **would not** create a second checkout or subscription. This assumes `history` contains this row; I did not trace how `history` is built line by line. The real gap: the user sees a button that always fails with that message. Nothing ever clears it, because no binding path succeeds.

### Q6. Individual trial-with-card versus agency
- TRACED `create-checkout/index.ts:591-612`: only when `!agencyQuote`, the individual flow resolves or creates the Asaas customer **before** the checkout and stores `asaas_customer_id`. `:657-663` then sends `customer` to the checkout, so the subscription is created under that known customer. On CHECKOUT_PAID, route 1 (`checkout-binding.ts:58-63`) lists `/subscriptions?customer=<stored>` and picks the unique ACTIVE subscription with the same value, created on or after the checkout day, giving a binding.
- Agency: `:660-661` says "agência segue sem customer", and `:749` persists `asaas_customer_id: null`. Every discovery route then has nothing to start from. **This is the divergence.**

### Q7. Smallest safe fixes (proposed only, not implemented), lowest risk first
- **(a) Frontend only.** `src/pages/BemVindoPage.tsx:229`: change the condition to `data?.status === "ativo" || (data?.status === "trial" && !!data?.asaas_subscription_id)`. Every other case falls through to the existing polling and `reconcile-asaas` safety net (`:245+`). Risk: if binding never happens, the individual P60 page waits until the existing max-attempts "pending" state. Individual rows bind through route 1, so P60 should still release, but this must be tested against an individual Sandbox run.
- **(c-UI) Frontend only.** `AgencyBillingPage.tsx`: add `sub` to the selection `checkout_context` (`:63`). When `!subscribed && checkout_context?.completed`, show a "Confirmando seu cartão…" state instead of the "Ativar" button (`:304`). The server guard (Q5) already exists, so no server change is needed for (c).
- **(b) supabase/ change (deploys edge functions).** The root fix is to make the agency checkout bind a customer the same way as individual. In `create-checkout/index.ts:591`, run the existing customer resolve/persist block for agencies as well (drop the `!agencyQuote` gate for that block only). Then `:663` sends `customer`, and route 1 binds on CHECKOUT_PAID and in reconcile.
  - This changes the agency checkout payload. It needs `profiles.cpf_cnpj` and an address for the agency account, and the checkout must accept `customer` with RECURRENT. Both need a Sandbox check.
  - Alternative with less behaviour change: in `checkout-binding.ts` add a route that, when there is no customer, looks up Asaas customers by the account e-mail and keeps the unique valid subscription. It is weaker attribution (P22 rule: never depend on what the payer types), so it is not recommended.
  - Repair for agencia03 after the deploy: the binding code (route 1) does not run again on its own. It needs either a one-off reconcile that knows the customer, or manual binding of the ids.

## (3) Most likely root cause
The agency path in create-checkout never creates or binds an Asaas customer (`create-checkout/index.ts:591` `if (!agencyQuote)`, `:749`). The CHECKOUT_PAID payload carries neither a subscription id nor a customer id, and checkout-born charges carry no `checkoutSession`. So every binding route in the webhook and in reconcile has nothing to start from. Confidence: high for the webhook outcome, which matches the logs and the live row exactly.

Missing evidence:
- the actual Asaas subscription (id, customer, e-mail, `checkoutSession` field);
- whether SUBSCRIPTION_CREATED is registered or was sent;
- whether the first PAYMENT_CONFIRMED on 08/12 would bind. Route `subscription` misses, `checkout` needs `payment.checkoutSession`, and `externalReference`/email are not used for payment events, so it is likely also unmatched.

## (4) Could not determine
- The live Asaas webhook configuration and event list.
- Whether Asaas will ever send SUBSCRIPTION_CREATED for this checkout.
- The e-mail on the customer Asaas created.
- How `history` is built in create-checkout (assumed to include this row).
- Behaviour of individual rows under change (a), without a Sandbox run.
