(() => {
  "use strict";

  const config = window.HANZELUX_CONFIG || {};
  const configured = /^https:\/\/[^/]+\.supabase\.co$/.test(config.supabaseUrl || "") &&
    typeof config.supabaseAnonKey === "string" && config.supabaseAnonKey.length > 20 &&
    !config.supabaseAnonKey.includes("YOUR_");
  const state = {
    products: [],
    categories: [],
    category: "",
    query: "",
    cart: readCart(),
    session: readSession(),
    authMode: "signin"
  };
  let installPrompt = null;
  const $ = (selector) => document.querySelector(selector);
  const formatPrice = (amount) => new Intl.NumberFormat("en-PK", { style: "currency", currency: "PKR", maximumFractionDigits: 0 }).format(amount || 0);

  function readCart() {
    try { return JSON.parse(localStorage.getItem("hanzelux-cart") || "[]"); } catch { return []; }
  }
  function readSession() {
    try { return JSON.parse(sessionStorage.getItem("hanzelux-session") || "null"); } catch { return null; }
  }
  function saveSession(session) {
    state.session = session;
    if (session) sessionStorage.setItem("hanzelux-session", JSON.stringify(session));
    else sessionStorage.removeItem("hanzelux-session");
  }
  function saveCart() {
    localStorage.setItem("hanzelux-cart", JSON.stringify(state.cart));
    renderCart();
  }
  function api(path, options = {}) {
    if (!configured) return Promise.reject(new Error("Marketplace backend is not configured. Add your Supabase URL and anon key to config.js."));
    const headers = { apikey: config.supabaseAnonKey, Authorization: `Bearer ${state.session?.access_token || config.supabaseAnonKey}`, ...(options.headers || {}) };
    return fetch(`${config.supabaseUrl}${path}`, { ...options, headers }).then(async (response) => {
      const body = await response.text();
      let data;
      try { data = body ? JSON.parse(body) : null; } catch { data = body; }
      if (!response.ok) throw new Error(data?.msg || data?.message || data?.error_description || `Request failed (${response.status})`);
      return data;
    });
  }
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  function setMessage(selector, text, isError = false) {
    const target = $(selector);
    target.textContent = text;
    target.classList.toggle("error", isError);
  }
  function categoryGlyph(name) {
    return ({ Electronics: "⌁", "Mobile Phones": "▯", Fashion: "✦", Shoes: "◒", Watches: "◷", "Home & Living": "⌂", Beauty: "✿", Accessories: "◇", Sports: "↗", Computers: "▣" })[name] || "✧";
  }
  function productImage(product) {
    if (product.image_url) return `<img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" loading="lazy" />`;
    return `<div class="product-placeholder" aria-hidden="true"><span>${escapeHtml(categoryGlyph(product.categories?.name || ""))}</span></div>`;
  }
  function renderCategories() {
    const list = $("#category-list");
    const names = state.categories.length ? state.categories.map((item) => item.name) :
      ["Electronics", "Mobile Phones", "Fashion", "Shoes", "Watches", "Home & Living", "Beauty", "Accessories", "Sports", "Computers"];
    list.innerHTML = `<button class="category-chip ${state.category ? "" : "selected"}" data-category=""><span class="category-icon">✧</span><span>All</span></button>` +
      names.map((name) => `<button class="category-chip ${state.category === name ? "selected" : ""}" data-category="${escapeHtml(name)}"><span class="category-icon">${categoryGlyph(name)}</span><span>${escapeHtml(name)}</span></button>`).join("");
    list.querySelectorAll("[data-category]").forEach((button) => button.addEventListener("click", () => {
      state.category = button.dataset.category;
      renderCategories();
      renderProducts();
      $("#shop").scrollIntoView({ behavior: "smooth" });
    }));
  }
  function filteredProducts() {
    let products = state.products.filter((product) => {
      const matchesCategory = !state.category || product.categories?.name === state.category;
      const text = `${product.name} ${product.description || ""} ${product.categories?.name || ""}`.toLowerCase();
      return matchesCategory && text.includes(state.query.toLowerCase());
    });
    const sort = $("#sort-select").value;
    if (sort === "price-asc") products = [...products].sort((a, b) => a.price - b.price);
    if (sort === "price-desc") products = [...products].sort((a, b) => b.price - a.price);
    if (sort === "newest") products = [...products].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return products;
  }
  function renderProducts() {
    const products = filteredProducts();
    $("#products-heading").textContent = state.query ? `Results for “${state.query}”` : state.category || "Popular right now";
    $("#product-grid").innerHTML = products.map((product) => `<article class="product-card">
      <button class="product-image" data-product="${escapeHtml(product.id)}" aria-label="View ${escapeHtml(product.name)}">${productImage(product)}<span class="image-badge">HANZELUX PICK</span></button>
      <div class="product-info"><p class="product-category">${escapeHtml(product.categories?.name || "Marketplace")}</p>
        <button class="product-name" data-product="${escapeHtml(product.id)}">${escapeHtml(product.name)}</button>
        <div class="product-bottom"><strong>${formatPrice(Number(product.price))}</strong><button class="add-button" data-add="${escapeHtml(product.id)}" aria-label="Add ${escapeHtml(product.name)} to cart">+</button></div>
        <small>${Number(product.stock) > 0 ? `${Number(product.stock)} available` : "Out of stock"}</small></div></article>`).join("");
    $("#empty-state").hidden = products.length > 0;
    $("#product-grid").hidden = products.length === 0;
    $("#product-grid").querySelectorAll("[data-product]").forEach((button) => button.addEventListener("click", () => showProduct(button.dataset.product)));
    $("#product-grid").querySelectorAll("[data-add]").forEach((button) => button.addEventListener("click", () => addToCart(button.dataset.add)));
  }
  function renderCart() {
    const count = state.cart.reduce((sum, line) => sum + line.quantity, 0);
    $("#cart-count").textContent = count;
    $("#mobile-cart-count").textContent = count;
    const lines = state.cart.map((line) => {
      const product = state.products.find((item) => item.id === line.product_id) || line.product;
      if (!product) return "";
      return `<div class="cart-line"><div class="cart-thumb">${productImage(product)}</div><div class="cart-line-info"><b>${escapeHtml(product.name)}</b><span>${formatPrice(Number(product.price))}</span><div class="quantity-control"><button data-quantity="${line.product_id}" data-delta="-1" aria-label="Remove one">−</button><span>${line.quantity}</span><button data-quantity="${line.product_id}" data-delta="1" aria-label="Add one">+</button></div></div><button class="remove-button" data-remove="${line.product_id}" aria-label="Remove ${escapeHtml(product.name)}">×</button></div>`;
    }).join("");
    $("#cart-lines").innerHTML = lines || `<div class="empty-cart"><span>♧</span><p>Your bag is waiting for something good.</p><button class="text-button" type="button" data-shop>Explore products</button></div>`;
    const total = state.cart.reduce((sum, line) => {
      const product = state.products.find((item) => item.id === line.product_id) || line.product;
      return sum + (Number(product?.price) || 0) * line.quantity;
    }, 0);
    $("#cart-total").textContent = formatPrice(total);
    $("#checkout-form").hidden = state.cart.length === 0;
    $("#cart-lines").querySelectorAll("[data-quantity]").forEach((button) => button.addEventListener("click", () => changeQuantity(button.dataset.quantity, Number(button.dataset.delta))));
    $("#cart-lines").querySelectorAll("[data-remove]").forEach((button) => button.addEventListener("click", () => { state.cart = state.cart.filter((line) => line.product_id !== button.dataset.remove); saveCart(); }));
    $("#cart-lines").querySelector("[data-shop]")?.addEventListener("click", () => { $("#cart-dialog").close(); $("#shop").scrollIntoView({ behavior: "smooth" }); });
  }
  function addToCart(id) {
    const product = state.products.find((item) => item.id === id);
    if (!product || Number(product.stock) < 1) return;
    const line = state.cart.find((item) => item.product_id === id);
    if (line) line.quantity = Math.min(line.quantity + 1, Number(product.stock));
    else state.cart.push({ product_id: id, quantity: 1, product });
    saveCart();
    $("#cart-button").classList.add("bump");
    setTimeout(() => $("#cart-button").classList.remove("bump"), 250);
  }
  function changeQuantity(id, delta) {
    const line = state.cart.find((item) => item.product_id === id);
    const product = state.products.find((item) => item.id === id) || line?.product;
    if (!line) return;
    line.quantity += delta;
    if (line.quantity < 1) state.cart = state.cart.filter((item) => item.product_id !== id);
    if (product) line.quantity = Math.min(line.quantity, Number(product.stock) || line.quantity);
    saveCart();
  }
  function showProduct(id) {
    const product = state.products.find((item) => item.id === id);
    if (!product) return;
    $("#product-detail").innerHTML = `<div class="detail-image">${productImage(product)}</div><div class="detail-copy"><p class="eyebrow">${escapeHtml(product.categories?.name || "HANZELUX MARKETPLACE")}</p><h2>${escapeHtml(product.name)}</h2><p class="detail-price">${formatPrice(Number(product.price))}</p><p>${escapeHtml(product.description || "A great find from a trusted HANZELUX seller.")}</p><p class="stock-label">${Number(product.stock) > 0 ? `${Number(product.stock)} in stock` : "Currently unavailable"}</p><button class="button button-orange" id="detail-add" ${Number(product.stock) < 1 ? "disabled" : ""}>Add to cart</button></div>`;
    $("#detail-add").addEventListener("click", () => { addToCart(id); $("#product-dialog").close(); });
    $("#product-dialog").showModal();
  }
  async function loadMarketplace() {
    const notice = $("#connection-notice");
    if (!configured) {
      notice.hidden = false;
      notice.innerHTML = `<b>Marketplace setup needed.</b> Connect a Supabase project to load live products, accounts and checkout. <a href="./README.md#supabase-setup">View setup instructions</a>.`;
      renderCategories();
      renderProducts();
      return;
    }
    try {
      const [categories, products] = await Promise.all([
        api("/rest/v1/categories?select=id,name,slug&active=eq.true&order=sort_order.asc"),
        api("/rest/v1/products?select=id,name,description,price,stock,image_url,created_at,categories(name)&status=eq.approved&order=created_at.desc&limit=48")
      ]);
      state.categories = categories || [];
      state.products = products || [];
      notice.hidden = true;
      renderCategories();
      renderProducts();
      renderCart();
    } catch (error) {
      notice.hidden = false;
      notice.innerHTML = `<b>Couldn't load the marketplace.</b> ${escapeHtml(error.message)} <button id="retry-load" class="inline-button">Try again</button>`;
      $("#retry-load").addEventListener("click", loadMarketplace);
      renderCategories();
      renderProducts();
    }
  }
  function showAuth() {
    $("#auth-title").textContent = state.authMode === "signin" ? "Sign in" : "Create your account";
    $("#auth-submit").textContent = state.authMode === "signin" ? "Sign in" : "Create account";
    $("#name-field").hidden = state.authMode === "signin";
    $("#auth-form").elements.password.autocomplete = state.authMode === "signin" ? "current-password" : "new-password";
    $("#auth-switch").textContent = state.authMode === "signin" ? "New here? Create an account" : "Already have an account? Sign in";
    $("#auth-message").textContent = "";
    $("#auth-dialog").showModal();
  }
  function updateAccountButton() {
    $("#account-button").textContent = state.session?.user ? "Sign out" : "Sign in";
    $("#mobile-account-button").innerHTML = state.session?.user ? "<span>♙</span>Sign out" : "<span>♙</span>Account";
  }
  async function submitAuth(event) {
    event.preventDefault();
    if (!configured) return setMessage("#auth-message", "Connect Supabase first. See the project setup instructions.", true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    const isSignup = state.authMode === "signup";
    const payload = { email, password };
    if (isSignup) payload.data = { display_name: String(form.get("name")).trim() };
    const endpoint = isSignup ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password";
    try {
      const session = await api(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (session?.access_token) {
        saveSession(session);
        updateAccountButton();
        $("#auth-dialog").close();
        setMessage("#checkout-message", "");
      } else {
        setMessage("#auth-message", "Account created. Check your email to confirm your address, then sign in.");
      }
    } catch (error) { setMessage("#auth-message", error.message, true); }
  }
  async function submitSellerApplication(event) {
    event.preventDefault();
    if (!state.session?.user) { $("#seller-dialog").close(); showAuth(); return; }
    const form = new FormData(event.currentTarget);
    try {
      await api("/rest/v1/seller_requests", {
        method: "POST", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ store_name: String(form.get("store_name")).trim(), description: String(form.get("description")).trim() })
      });
      setMessage("#seller-message", "Application submitted. The HANZELUX team will review it.");
      event.currentTarget.reset();
    } catch (error) { setMessage("#seller-message", error.message, true); }
  }
  async function submitCheckout(event) {
    event.preventDefault();
    if (!state.session?.user) {
      setMessage("#checkout-message", "Sign in or create an account before placing your order.", true);
      $("#cart-dialog").close();
      showAuth();
      return;
    }
    if (!configured) return setMessage("#checkout-message", "Connect Supabase to place an order.", true);
    const form = new FormData(event.currentTarget);
    try {
      const addressResult = await api("/rest/v1/addresses", {
        method: "POST", headers: { "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify({
          recipient_name: String(form.get("recipient")).trim(), phone: String(form.get("phone")).trim(),
          line1: String(form.get("line1")).trim(), city: String(form.get("city")).trim(),
          province: String(form.get("province")).trim(), postal_code: String(form.get("postal_code")).trim(), country: "Pakistan"
        })
      });
      const addressId = addressResult?.[0]?.id;
      if (!addressId) throw new Error("Address could not be saved.");
      const result = await api("/rest/v1/rpc/place_order", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ p_address_id: addressId, p_items: state.cart.map(({ product_id, quantity }) => ({ product_id, quantity })) })
      });
      state.cart = [];
      saveCart();
      event.currentTarget.reset();
      setMessage("#checkout-message", `Order ${String(result).slice(0, 8)} placed. Payment is cash on delivery.`);
      await loadMarketplace();
    } catch (error) { setMessage("#checkout-message", error.message, true); }
  }
  function installServiceWorker() {
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register("./sw.js").catch((error) => console.error("Service worker registration failed:", error));
  }

  $("#search-form").addEventListener("submit", (event) => { event.preventDefault(); state.query = $("#search-input").value.trim(); renderProducts(); $("#shop").scrollIntoView({ behavior: "smooth" }); });
  $("#search-input").addEventListener("input", (event) => { state.query = event.target.value.trim(); renderProducts(); });
  $("#sort-select").addEventListener("change", renderProducts);
  $("#clear-filters").addEventListener("click", () => { state.category = ""; state.query = ""; $("#search-input").value = ""; renderCategories(); renderProducts(); });
  $("#cart-button").addEventListener("click", () => { renderCart(); $("#cart-dialog").showModal(); });
  $("#mobile-cart-button").addEventListener("click", () => { renderCart(); $("#cart-dialog").showModal(); });
  $("#account-button").addEventListener("click", () => {
    if (state.session?.user) {
      api("/auth/v1/logout", { method: "POST" }).catch((error) => console.error("Sign-out request failed:", error)).finally(() => {
        saveSession(null);
        updateAccountButton();
      });
    }
    else showAuth();
  });
  $("#mobile-account-button").addEventListener("click", () => $("#account-button").click());
  $("#auth-form").addEventListener("submit", submitAuth);
  $("#auth-switch").addEventListener("click", () => { state.authMode = state.authMode === "signin" ? "signup" : "signin"; showAuth(); });
  $("#seller-button").addEventListener("click", () => $("#seller-dialog").showModal());
  $("#seller-form").addEventListener("submit", submitSellerApplication);
  $("#checkout-form").addEventListener("submit", submitCheckout);
  $("#year").textContent = new Date().getFullYear();
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    $("#install-button").hidden = false;
  });
  $("#install-button").addEventListener("click", async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $("#install-button").hidden = true;
  });
  window.addEventListener("appinstalled", () => { installPrompt = null; $("#install-button").hidden = true; });
  updateAccountButton();
  renderCart();
  loadMarketplace();
  installServiceWorker();
})();
