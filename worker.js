const fallbackCatalog = [
  {
    id: "wm-cheerios-18",
    product: "Cheerios Cereal",
    brand: "General Mills",
    store: "Walmart",
    size: 18,
    unit: "oz",
    price: 4.48,
    url: "https://www.walmart.com/"
  },
  {
    id: "wm-milk-128",
    product: "Whole Milk",
    brand: "Great Value",
    store: "Walmart",
    size: 128,
    unit: "fl oz",
    price: 3.64,
    url: "https://www.walmart.com/"
  },
  {
    id: "wm-eggs-12",
    product: "Large Eggs",
    brand: "Great Value",
    store: "Walmart",
    size: 12,
    unit: "count",
    price: 2.42,
    url: "https://www.walmart.com/"
  },
  {
    id: "wm-bread-20",
    product: "Sandwich Bread",
    brand: "Wonder",
    store: "Walmart",
    size: 20,
    unit: "oz",
    price: 1.98,
    url: "https://www.walmart.com/"
  }
];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (request.method === "GET" && url.pathname === "/api/health") {
      return jsonResponse({
        ok: true,
        mode: env.ANTHROPIC_API_KEY ? "anthropic" : "mock",
        liveSearch: Boolean(env.WALMART_SEARCH_PROXY_URL)
      });
    }

    if (request.method === "POST" && url.pathname === "/api/compare") {
      const payload = await request.json();
      const comparison = env.ANTHROPIC_API_KEY
        ? await runAnthropicWorkflow(payload, env)
        : buildMockComparison(payload, "Anthropic key missing, so the mock workflow handled the comparison.");

      return jsonResponse(comparison);
    }

    return new Response("Not found", { status: 404, headers: corsHeaders });
  }
};

async function runAnthropicWorkflow(payload, env) {
  const tools = [
    {
      name: "search_walmart_candidates",
      description: "Search Walmart candidates using the configured live adapter or the fallback catalog.",
      input_schema: {
        type: "object",
        properties: {
          query: { type: "string" },
          unit: { type: "string" },
          size: { type: "number" }
        },
        required: ["query", "unit", "size"]
      }
    },
    {
      name: "normalize_unit_price",
      description: "Compute unit price for the current product and a candidate listing.",
      input_schema: {
        type: "object",
        properties: {
          currentPrice: { type: "number" },
          currentSize: { type: "number" },
          candidatePrice: { type: "number" },
          candidateSize: { type: "number" }
        },
        required: ["currentPrice", "currentSize", "candidatePrice", "candidateSize"]
      }
    }
  ];

  const system = [
    "You are an in-store grocery price comparison agent.",
    "Your job is to help a shopper decide whether to buy now or later at Walmart.",
    "Prefer exact matches by barcode and product identity when possible.",
    "If no exact match exists, choose the closest equivalent by brand, product type, unit, and size.",
    "Always explain the match tier: Exact, Same product different UPC, Equivalent, or Needs review.",
    "Always reason primarily from unit price and only return JSON."
  ].join(" ");

  let messages = [
    {
      role: "user",
      content: JSON.stringify({
        task: "Compare this in-store item against Walmart and decide whether the shopper should buy now or later.",
        payload
      })
    }
  ];

  for (let iteration = 0; iteration < 4; iteration += 1) {
    const response = await callAnthropicApi({
      apiKey: env.ANTHROPIC_API_KEY,
      model: env.ANTHROPIC_MODEL || "claude-3-7-sonnet-latest",
      system,
      messages,
      tools,
      max_tokens: 1200
    });

    const toolUseBlocks = response.content.filter((block) => block.type === "tool_use");
    if (!toolUseBlocks.length) {
      return parseAnthropicDecision(response, payload);
    }

    messages.push({ role: "assistant", content: response.content });

    for (const toolUse of toolUseBlocks) {
      const result = await runTool(toolUse, payload, env);
      messages.push({
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: toolUse.id,
            content: JSON.stringify(result)
          }
        ]
      });
    }
  }

  return buildMockComparison(payload, "The Anthropic workflow reached its tool limit, so the fallback comparison was returned.");
}

async function runTool(toolUse, payload, env) {
  if (toolUse.name === "search_walmart_candidates") {
    return searchWalmartCandidates(toolUse.input, payload, env);
  }

  if (toolUse.name === "normalize_unit_price") {
    const input = toolUse.input;
    const currentUnitPrice = input.currentPrice / input.currentSize;
    const candidateUnitPrice = input.candidatePrice / input.candidateSize;
    return {
      currentUnitPrice,
      candidateUnitPrice,
      unitSavings: currentUnitPrice - candidateUnitPrice
    };
  }

  return { error: `Unknown tool: ${toolUse.name}` };
}

async function searchWalmartCandidates(input, payload, env) {
  const query = `${payload.brandName || ""} ${payload.productName || input.query} ${payload.category || ""}`.trim();

  if (env.WALMART_SEARCH_PROXY_URL && payload.preferLiveSearch) {
    try {
      const response = await fetch(env.WALMART_SEARCH_PROXY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          barcode: payload.barcode,
          size: payload.currentSize,
          unit: payload.currentUnit
        })
      });

      if (response.ok) {
        const data = await response.json();
        return {
          mode: "live",
          candidates: Array.isArray(data.candidates) ? data.candidates : []
        };
      }
    } catch (error) {
      return {
        mode: "proxy-error",
        error: String(error),
        candidates: filterFallbackCatalog(query, input.unit)
      };
    }
  }

  return {
    mode: "fallback",
    candidates: filterFallbackCatalog(query, input.unit)
  };
}

function filterFallbackCatalog(query, unit) {
  const normalized = query.toLowerCase();
  return fallbackCatalog.filter((item) => {
    const haystack = `${item.brand} ${item.product}`.toLowerCase();
    const tokens = normalized.split(/\s+/).filter(Boolean);
    return item.unit === unit && tokens.some((token) => haystack.includes(token));
  });
}

async function callAnthropicApi(body) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": body.apiKey,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: body.model,
      system: body.system,
      messages: body.messages,
      tools: body.tools,
      max_tokens: body.max_tokens
    })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Anthropic error ${response.status}: ${text}`);
  }

  return response.json();
}

function parseAnthropicDecision(response, payload) {
  const textBlock = response.content.find((block) => block.type === "text");
  if (!textBlock) {
    return buildMockComparison(payload, "Anthropic returned no text block, so the fallback comparison was used.");
  }

  try {
    const parsed = JSON.parse(extractJson(textBlock.text));
    return {
      recommendation: parsed.recommendation,
      narrative: parsed.narrative,
      decisionStyle: parsed.decisionStyle,
      matchTier: parsed.matchTier,
      confidence: parsed.confidence,
      unitSavings: parsed.unitSavings,
      current: parsed.current,
      alternative: parsed.alternative,
      workflow: parsed.workflow || "Anthropic workflow returned a recommendation."
    };
  } catch {
    return buildMockComparison(payload, "Anthropic returned non-JSON output, so the fallback comparison was used.");
  }
}

function buildMockComparison(payload, workflowMessage) {
  const currentUnitPrice = payload.currentPrice / payload.currentSize;
  const candidate = pickBestFallback(payload);
  const candidateUnitPrice = candidate.price / candidate.size;
  const unitSavings = Math.abs(currentUnitPrice - candidateUnitPrice);
  const buyNow = currentUnitPrice <= candidateUnitPrice;

  return {
    recommendation: buyNow ? `Buy at ${payload.currentStore}` : `Buy later at ${candidate.store}`,
    narrative: buyNow
      ? `${payload.currentStore} matches or beats the available Walmart unit price estimate.`
      : `${candidate.store} appears cheaper per ${payload.currentUnit}, so this is better moved to the later list.`,
    decisionStyle: buyNow ? "buy-now" : "buy-later",
    matchTier: scoreMatchTier(payload, candidate),
    confidence: scoreConfidence(payload, candidate),
    unitSavings,
    current: {
      store: payload.currentStore,
      price: payload.currentPrice,
      size: payload.currentSize,
      unit: payload.currentUnit
    },
    alternative: {
      store: candidate.store,
      product: candidate.product,
      brand: candidate.brand,
      price: candidate.price,
      size: candidate.size,
      unit: candidate.unit
    },
    workflow: workflowMessage
  };
}

function pickBestFallback(payload) {
  const normalized = `${payload.brandName} ${payload.productName} ${payload.category}`.toLowerCase();
  const exact = fallbackCatalog.find((item) => `${item.brand} ${item.product}`.toLowerCase().includes(normalized.trim()) && item.unit === payload.currentUnit);
  if (exact) {
    return exact;
  }

  const sameUnit = fallbackCatalog.find((item) => item.unit === payload.currentUnit);
  return sameUnit || fallbackCatalog[0];
}

function scoreMatchTier(payload, candidate) {
  if (payload.barcode) {
    return "Same product different UPC";
  }

  if (payload.brandName && candidate.brand.toLowerCase() === payload.brandName.toLowerCase()) {
    return "Equivalent";
  }

  return "Needs review";
}

function scoreConfidence(payload, candidate) {
  let score = 0.55;

  if (payload.barcode) {
    score += 0.2;
  }

  if (payload.brandName && candidate.brand.toLowerCase() === payload.brandName.toLowerCase()) {
    score += 0.12;
  }

  if (payload.currentUnit === candidate.unit) {
    score += 0.08;
  }

  if (Math.abs(payload.currentSize - candidate.size) <= 2) {
    score += 0.05;
  }

  return Math.min(0.98, score);
}

function extractJson(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  return start >= 0 && end > start ? text.slice(start, end + 1) : text;
}

function jsonResponse(body, init = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders,
      ...(init.headers || {})
    }
  });
}
