# Anthropic Workflow Plan

This app is designed around a background comparison agent that can use an existing Anthropic API subscription for reasoning, matching, and decision generation.

## Target flow

1. User captures a product photo, shelf tag, or barcode in the mobile web app.
2. Frontend sends structured product data to `/api/compare`.
3. Cloudflare Worker runs an Anthropic tool-use workflow.
4. The workflow:
   - looks for Walmart candidates using a live search adapter when configured
   - falls back to a local catalog when no live source is available
   - normalizes unit prices
   - returns a recommendation, confidence score, and match tier
5. Frontend displays the result and lets the user save it to the physical cart or the later list.

## Current tool design

- `search_walmart_candidates`
  This is the retailer search tool. Right now it uses a fallback catalog unless `WALMART_SEARCH_PROXY_URL` is configured.

- `normalize_unit_price`
  This calculates unit-price deltas so the model can ground its recommendation in normalized cost.

## Secrets

Set these as Worker secrets or environment variables:

- `ANTHROPIC_API_KEY`
- `ANTHROPIC_MODEL`
- `WALMART_SEARCH_PROXY_URL`

## Recommended next upgrades

1. Add a real search adapter behind `WALMART_SEARCH_PROXY_URL`
2. Add OCR extraction for shelf tag text
3. Add barcode scanning to the frontend
4. Persist user history in D1
5. Add auth if synced lists are needed across devices

## Why this architecture

- The UI stays fast and phone-friendly
- Anthropic handles ambiguity and match reasoning
- The search adapter can change without rewriting the UI
- The fallback mode keeps the app usable when live search is unavailable
