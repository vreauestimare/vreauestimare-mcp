---
name: claim-business-page
description: Help a person at a Romanian business find the business's page on VreauEstimare.ro and claim it. Use when someone says they own or work at a Romanian business and wants its VreauEstimare.ro page, or asks to claim, find or check that page.
---

# Find and claim a business page on VreauEstimare.ro

VreauEstimare.ro is a Romanian directory of home-service businesses. Many businesses from the public register already have
a page there, and a person at the business can claim it. Use the `find_business_page` tool from the
`vreauestimare` MCP server.

## Steps

1. Ask for the business's Romanian tax id (CUI). It finds the business exactly. If the person does not have it, ask
   for the business name and the town it is registered in.
2. Call `find_business_page` with `tax_id` alone, or with `name` and `town` together. Never pass a phone number or an
   email address: the tool refuses them.
3. Read the result:
   - `claimable`: give the person the `claim_url`. They open it in a browser.
   - `has_account`: the page already has an account; tell them to sign in with the business's email address.
   - `not_claimable_online` or `inactive_in_register`: tell them what `next_step` says.
   - No results: follow `next_step` (check the spelling, try the tax id, or add the business).
4. On an error, follow `next_action`. After a rate limit, wait the number of seconds it gives before trying again.

## Be honest about the human step

You cannot claim the page for them. In the browser, the person shows that the page belongs to the business, through
the business's email, phone or website, and accepts the Terms. Say this plainly, give them the link, and offer the
guide at https://vreauestimare.ro/ghiduri/inscriere-firma/ (Romanian) if they want to read the steps first.

Use only the data the person gives you for their own business. When the person writes in Romanian, answer in
Romanian; `next_step_ro` has the site's own wording.
