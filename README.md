# Price Snap

Price Snap is a mobile-first web app for making in-store shopping decisions quickly.

The user flow is:

- capture the product or shelf tag
- enter the current store price and size
- compare against a Walmart alternative
- save the item to the physical cart or a later-buy list

## What is in this project

- `index.html`, `styles.css`, `app.js`
  Mobile web frontend that works as a lightweight web app

- `worker.js`
  Cloudflare Worker API for `/api/health` and `/api/compare`

- `docs/anthropic-workflow.md`
  Notes for the agentic comparison workflow that uses Anthropic

## Cloud-first architecture

- `Frontend`: static mobile web app
- `Backend`: Cloudflare Worker
- `AI workflow`: Anthropic Messages API with tool use
- `Retailer lookup`: live search adapter when configured, fallback catalog otherwise

## Local usage

Open `index.html` for the UI only, or serve the folder locally for the full frontend.

For a quick static server:

```powershell
cd "C:\Users\clayt\Documents\Shopping App"
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Cloud deployment notes

This repo is structured to target Cloudflare Workers.

Set the following secrets before deploying:

```text
ANTHROPIC_API_KEY
ANTHROPIC_MODEL
WALMART_SEARCH_PROXY_URL
```

The `WALMART_SEARCH_PROXY_URL` value is optional. Without it, the backend uses a local fallback catalog.

## Current limitations

- No live Walmart integration is included yet
- No OCR is implemented yet
- No barcode scanner is implemented yet
- Saved decisions are local-browser only
