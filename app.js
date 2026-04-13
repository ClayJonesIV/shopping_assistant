const storageKeys = {
  cart: "price-snap-cart",
  later: "price-snap-later"
};

const fallbackCatalog = [
  { product: "Cheerios Cereal", brand: "General Mills", store: "Walmart", size: 18, unit: "oz", price: 4.48, matchTier: "Exact", confidence: 0.93 },
  { product: "Whole Milk", brand: "Great Value", store: "Walmart", size: 128, unit: "fl oz", price: 3.64, matchTier: "Equivalent", confidence: 0.8 },
  { product: "Large Eggs", brand: "Great Value", store: "Walmart", size: 12, unit: "count", price: 2.42, matchTier: "Equivalent", confidence: 0.82 },
  { product: "Sandwich Bread", brand: "Wonder", store: "Walmart", size: 20, unit: "oz", price: 1.98, matchTier: "Equivalent", confidence: 0.77 }
];

const photoInput = document.getElementById("photoInput");
const previewFrame = document.getElementById("previewFrame");
const productForm = document.getElementById("productForm");
const compareButton = document.getElementById("compareButton");
const resultCard = document.getElementById("resultCard");
const statusStrip = document.getElementById("statusStrip");
const recommendationBanner = document.getElementById("recommendationBanner");
const matchTierValue = document.getElementById("matchTierValue");
const confidenceValue = document.getElementById("confidenceValue");
const savingsValue = document.getElementById("savingsValue");
const comparisonSummary = document.getElementById("comparisonSummary");
const addToCartButton = document.getElementById("addToCartButton");
const saveForLaterButton = document.getElementById("saveForLaterButton");
const cartList = document.getElementById("cartList");
const laterList = document.getElementById("laterList");

let latestDecision = null;

photoInput.addEventListener("change", handlePhotoPreview);
productForm.addEventListener("submit", handleComparison);
addToCartButton.addEventListener("click", () => saveDecision("cart"));
saveForLaterButton.addEventListener("click", () => saveDecision("later"));

renderSavedLists();

function handlePhotoPreview(event) {
  const [file] = event.target.files || [];

  if (!file) {
    previewFrame.innerHTML = "<p>No image selected yet.</p>";
    return;
  }

  const imageUrl = URL.createObjectURL(file);
  previewFrame.innerHTML = `<img src="${imageUrl}" alt="Selected product photo preview">`;
}

async function handleComparison(event) {
  event.preventDefault();
  const payload = buildPayload();

  if (!payload) {
    return;
  }

  setLoadingState(true);
  setStatus("Checking Walmart and scoring the match...");

  try {
    const response = await fetch("/api/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      throw new Error(`Compare request failed with status ${response.status}`);
    }

    const data = await response.json();
    renderRecommendation(data);
    setStatus(data.workflow || "Comparison complete.");
  } catch (error) {
    const fallback = buildLocalFallback(payload);
    fallback.workflow = "Using offline fallback because the cloud workflow was unavailable.";
    renderRecommendation(fallback);
    setStatus("Offline fallback used. Connect the cloud workflow for live lookup.");
    console.error(error);
  } finally {
    setLoadingState(false);
  }
}

function buildPayload() {
  const formData = new FormData(productForm);
  const payload = {
    currentStore: String(formData.get("storeName")).trim(),
    productName: String(formData.get("productName")).trim(),
    brandName: String(formData.get("brandName")).trim(),
    barcode: String(formData.get("barcode")).trim(),
    category: String(formData.get("category")).trim(),
    currentPrice: Number(formData.get("storePrice")),
    currentSize: Number(formData.get("storeSize")),
    currentUnit: String(formData.get("storeUnit")),
    notes: String(formData.get("notes")).trim(),
    preferLiveSearch: formData.get("preferLiveSearch") === "on"
  };

  if (!payload.productName || !payload.currentStore || !Number.isFinite(payload.currentPrice) || !Number.isFinite(payload.currentSize) || payload.currentPrice <= 0 || payload.currentSize <= 0) {
    showRecommendation("Enter a valid store, product, price, and size before comparing.", "needs-review");
    comparisonSummary.textContent = "The cloud workflow needs clean inputs to produce a trustworthy recommendation.";
    matchTierValue.textContent = "Incomplete";
    confidenceValue.textContent = "0%";
    savingsValue.textContent = "$0.00";
    resultCard.classList.remove("hidden");
    latestDecision = null;
    setStatus("Waiting for complete inputs.");
    return null;
  }

  return payload;
}

function buildLocalFallback(payload) {
  const normalized = `${payload.brandName} ${payload.productName} ${payload.category}`.toLowerCase();
  const candidate = fallbackCatalog.find((item) => normalized.includes(item.product.toLowerCase()) || normalized.includes(item.brand.toLowerCase())) || fallbackCatalog[0];
  const currentUnitPrice = payload.currentPrice / payload.currentSize;
  const walmartUnitPrice = candidate.price / candidate.size;
  const shouldBuyNow = currentUnitPrice <= walmartUnitPrice;
  const unitSavings = Math.abs(currentUnitPrice - walmartUnitPrice);

  return {
    recommendation: shouldBuyNow ? `Buy at ${payload.currentStore}` : `Buy later at ${candidate.store}`,
    narrative: shouldBuyNow
      ? `${payload.currentStore} is at or below the estimated Walmart unit price for the best available match.`
      : `${candidate.store} appears cheaper per ${payload.currentUnit}, so this item is better saved for later.`,
    decisionStyle: shouldBuyNow ? "buy-now" : "buy-later",
    matchTier: candidate.matchTier,
    confidence: candidate.confidence,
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
    }
  };
}

function renderRecommendation(data) {
  showRecommendation(`${data.recommendation}. ${data.narrative}`, data.decisionStyle || "needs-review");
  matchTierValue.textContent = data.matchTier || "Unknown";
  confidenceValue.textContent = `${Math.round((data.confidence || 0) * 100)}%`;
  savingsValue.textContent = formatCurrency(data.unitSavings || 0);
  comparisonSummary.innerHTML = `
    <p><strong>${escapeHtml(data.current?.store || "Current store")}</strong>: ${formatCurrency(data.current?.price || 0)} for ${data.current?.size || 0} ${escapeHtml(data.current?.unit || "")}</p>
    <p><strong>${escapeHtml(data.alternative?.store || "Walmart")}</strong>: ${escapeHtml(data.alternative?.product || "No matched item")} at ${formatCurrency(data.alternative?.price || 0)} for ${data.alternative?.size || 0} ${escapeHtml(data.alternative?.unit || "")}</p>
    <p>${escapeHtml(data.workflow || "Decision returned.")}</p>
  `;

  latestDecision = {
    productName: document.getElementById("productName").value.trim(),
    currentStore: data.current?.store || "Current store",
    currentPrice: data.current?.price || 0,
    currentSize: data.current?.size || 0,
    currentUnit: data.current?.unit || "",
    recommendation: data.recommendation,
    matchTier: data.matchTier || "Unknown",
    targetStore: data.alternative?.store || "Walmart",
    savedContext: data.narrative
  };

  resultCard.classList.remove("hidden");
}

function showRecommendation(message, style) {
  recommendationBanner.className = `recommendation-banner ${style}`;
  recommendationBanner.textContent = message;
}

function setStatus(message) {
  statusStrip.textContent = message;
}

function setLoadingState(isLoading) {
  compareButton.disabled = isLoading;
  compareButton.textContent = isLoading ? "Checking..." : "Check Walmart now";
}

function saveDecision(destination) {
  if (!latestDecision) {
    return;
  }

  const collection = readCollection(destination);
  collection.unshift({
    ...latestDecision,
    savedAt: new Date().toLocaleString()
  });
  localStorage.setItem(storageKeys[destination], JSON.stringify(collection.slice(0, 30)));
  renderSavedLists();
}

function renderSavedLists() {
  renderList(cartList, readCollection("cart"), "Nothing in the physical cart yet.");
  renderList(laterList, readCollection("later"), "Nothing saved for a later Walmart run yet.");
}

function renderList(container, items, emptyMessage) {
  if (!items.length) {
    container.innerHTML = `<li>${emptyMessage}</li>`;
    return;
  }

  container.innerHTML = items.map((item) => `
    <li>
      <strong>${escapeHtml(item.productName)}</strong>
      <span>${escapeHtml(item.recommendation)}</span><br>
      <span>${escapeHtml(item.currentStore)}: ${formatCurrency(Number(item.currentPrice))} for ${item.currentSize} ${escapeHtml(item.currentUnit)}</span><br>
      <span>${escapeHtml(item.matchTier)} match</span><br>
      <span>Saved ${escapeHtml(item.savedAt)}</span>
    </li>
  `).join("");
}

function readCollection(destination) {
  try {
    return JSON.parse(localStorage.getItem(storageKeys[destination])) || [];
  } catch {
    return [];
  }
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD"
  }).format(Number(value) || 0);
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
