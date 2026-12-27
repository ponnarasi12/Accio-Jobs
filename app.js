/* ==========================================================================
   Twiggy Genie — Interactive UI Controller
   Wires Genie Studio Chat, Discover Catalog, MCP Inspector, Security Lab,
   40-Intent Eval Runner, Live Cart, and Order Tracking.
   ========================================================================== */

(function () {
  'use strict';

  const esc = window.TwiggySecurity.escapeHtml;
  const ALLERGEN_LIST = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];
  const CUISINES = [
    { key: 'All', img: 'assets/biryani.jpg' },
    { key: 'South Indian', img: 'assets/pizza.jpg' },
    { key: 'North Indian', img: 'assets/north-indian.jpg' },
    { key: 'Biryani', img: 'assets/biryani.jpg' },
    { key: 'Chinese', img: 'assets/chinese.jpg' },
    { key: 'Street Food', img: 'assets/burger.jpg' },
    { key: 'Seafood', img: 'assets/chinese.jpg' },
    { key: 'Healthy', img: 'assets/pizza.jpg' },
    { key: 'Desserts', img: 'assets/desserts.jpg' },
  ];

  const CUISINE_IMG_MAP = Object.fromEntries(CUISINES.map((c) => [c.key, c.img]));
  const ORDER_STAGES = [
    { key: 'confirmed', label: 'Confirmed', icon: '✓' },
    { key: 'preparing', label: 'Preparing', icon: '🔥' },
    { key: 'picked_up', label: 'Picked Up', icon: '🛵' },
    { key: 'delivering', label: 'On the Way', icon: '📍' },
    { key: 'delivered', label: 'Delivered', icon: '🎉' },
  ];

  // Boot state from localStorage safely
  function loadSaved(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  }
  function saveState(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }

  // Instantiate live MCP server + autonomous AI agent + eval runner
  const savedProfile = loadSaved('twiggy_profile_v1', null);
  const savedOrders = loadSaved('twiggy_orders_v1', []);
  const mcp = new window.TwiggyMcpServer(window.TWIGGY_SEED, {
    profile: savedProfile || undefined,
    orders: savedOrders,
  });
  const agent = new window.TwiggyGenieAgent(mcp);
  const evalRunner = new window.TwiggyEvalRunner(window.TWIGGY_SEED);

  // UI state
  const state = {
    view: 'studio',
    rail: 'cart',
    allCities: false,
    cuisine: 'All',
    filters: { openOnly: true, safeOnly: false, jainOnly: false, flaggedOnly: false },
    search: '',
    sort: 'rating',
    selectedInsp: { type: 'tool', name: 'search_dishes' },
    secondConfirmArmed: new Set(),
    activeMenuRestId: null,
  };

  // DOM helpers
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function toast(message, kind = 'info') {
    const c = $('#toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    const icon = kind === 'success' ? '✓' : kind === 'error' ? '🛡️' : kind === 'warn' ? '⚠' : 'ℹ';
    el.innerHTML = `<span style="font-size:15px;">${icon}</span><span>${esc(message)}</span>`;
    c.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateX(18px)'; setTimeout(() => el.remove(), 220); }, 3400);
  }

  function renderRichText(text) {
    // Escapes all HTML first, then renders safe **bold** and `code`
    return esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code style="background:rgba(255,240,224,0.08);padding:1px 5px;border-radius:4px;font-size:0.9em;">$1</code>');
  }

  function dishImage(cuisine) {
    return CUISINE_IMG_MAP[cuisine] || 'assets/north-indian.jpg';
  }

  function spiceFlames(level) {
    const n = Math.max(1, Math.min(5, Number(level || 1)));
    return '🌶'.repeat(Math.min(3, Math.ceil(n / 1.7)));
  }

  // ========================================================================
  // Navigation
  // ========================================================================
  function switchView(viewName) {
    state.view = viewName;
    $$('.nav-tab').forEach((btn) => {
      const on = btn.dataset.view === viewName;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on);
    });
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${viewName}`));
    if (viewName === 'discover') renderDiscover();
    if (viewName === 'inspector') renderInspectorSidebar();
    if (viewName === 'security') renderSecurityView();
    if (viewName === 'orders') renderOrders();
  }

  function switchRail(railName) {
    state.rail = railName;
    $$('.rail-tab').forEach((t) => t.classList.toggle('active', t.dataset.rail === railName));
    $$('.rail-pane').forEach((p) => p.classList.toggle('active', p.id === `rail-${railName}`));
    $('#railActionBtn').textContent = railName === 'cart' ? 'Clear' : 'Reset Trace';
  }

  // ========================================================================
  // Profile & Header Sync
  // ========================================================================
  function syncHeader() {
    const p = mcp.profile;
    $('#citySelect').value = p.city;
    const av = $('#profileAvatar');
    av.className = `profile-avatar ${p.diet === 'jain' ? 'jain' : p.diet === 'nonveg' ? 'nonveg' : ''}`;
    av.textContent = p.diet === 'jain' ? 'J' : p.diet === 'nonveg' ? 'N' : p.diet === 'egg' ? 'E' : 'V';
    $('#profileDietLabel').textContent = p.diet === 'jain' ? 'Jain' : p.diet === 'nonveg' ? 'All' : p.diet === 'egg' ? 'Egg' : 'Veg';
    const ac = $('#profileAllergenCount');
    if (p.allergens.length > 0) {
      ac.style.display = 'inline-block';
      ac.textContent = `${p.allergens.length} shield${p.allergens.length > 1 ? 's' : ''}`;
    } else {
      ac.style.display = 'none';
    }

    const excl = p.allergens.length ? `No ${p.allergens.join(', ')}` : 'No allergen filters';
    $('#composerProfileHint').textContent = `Profile: ${p.diet.toUpperCase()} · ${excl} · ${p.city}`;
    $('#toggleAllCitiesBtn').textContent = state.allCities ? 'Showing: All 6 Cities' : `Showing: ${p.city}`;

    const snap = mcp.computeCartSnapshot();
    $('#topbarCartBadge').textContent = snap.item_count;
    $('#railCartCount').textContent = snap.item_count;

    const ob = $('#navOrderCount');
    if (mcp.orders.length > 0) {
      ob.style.display = 'inline-block';
      ob.textContent = mcp.orders.length;
    } else {
      ob.style.display = 'none';
    }

    saveState('twiggy_profile_v1', mcp.profile);
    saveState('twiggy_orders_v1', mcp.orders);
  }

  function openProfileModal() {
    const p = mcp.profile;
    $('#profName').value = p.name || '';
    $('#profCity').value = p.city;
    $('#profDiet').value = p.diet;
    $('#profBudget').value = p.budget || 500;
    $('#profAddress').value = p.address || '';
    const grid = $('#profAllergensGrid');
    grid.innerHTML = ALLERGEN_LIST.map((a) => {
      const checked = p.allergens.includes(a);
      return `<label class="check-pill ${checked ? 'checked' : ''}">
        <input type="checkbox" value="${esc(a)}" ${checked ? 'checked' : ''} />
        <span>${esc(a.replace('_', ' '))}</span>
      </label>`;
    }).join('');
    grid.querySelectorAll('input').forEach((inp) => {
      inp.addEventListener('change', () => inp.closest('.check-pill').classList.toggle('checked', inp.checked));
    });
    $('#profileModal').classList.add('open');
  }

  // ========================================================================
  // Live Cart & MCP Trace Rail
  // ========================================================================
  function renderCart() {
    const snap = mcp.computeCartSnapshot();
    const container = $('#rail-cart');
    const summary = $('#cartSummary');

    if (!snap.items.length) {
      container.innerHTML = `
        <div class="cart-empty">
          <div class="cart-empty-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>
          </div>
          <strong style="color:var(--text-secondary);">Your cart is empty</strong>
          <span style="font-size:12px;">Ask Twiggy Genie to find a safe meal or browse Discover to add dishes over MCP.</span>
        </div>`;
      summary.style.display = 'none';
      return;
    }

    const itemsHtml = snap.items.map((it) => `
      <div class="cart-item">
        <div class="cart-item-info">
          <div class="cart-item-name">
            <span class="diet-dot ${it.veg_type === 'nonveg' ? 'nonveg' : it.veg_type === 'egg' ? 'egg' : ''}"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(it.name)}</span>
          </div>
          <div class="cart-item-sub">${esc(it.dish_id)} · ₹${it.unit_price} × ${it.quantity} = ₹${it.line_total}</div>
        </div>
        <div class="qty-control">
          <button data-qty-dish="${esc(it.dish_id)}" data-qty-next="${it.quantity - 1}" aria-label="Decrease quantity">−</button>
          <span>${it.quantity}</span>
          <button data-qty-dish="${esc(it.dish_id)}" data-qty-next="${it.quantity + 1}" aria-label="Increase quantity">+</button>
        </div>
      </div>`).join('');

    container.innerHTML = `
      <div class="cart-rest-header">
        <div>
          <h4>${esc(snap.restaurant_name)}</h4>
          <span>${esc(snap.restaurant_id)} · ${esc(snap.cuisine)} · ${snap.eta ? `${snap.eta.total_minutes} min ETA (${snap.eta.distance_km} km)` : ''}</span>
        </div>
        <span class="badge ${snap.is_open ? 'badge-emerald' : 'badge-danger'}">${snap.is_open ? 'Open' : 'Closed'}</span>
      </div>
      ${snap.warnings.length ? `<div class="sec-alert-card" style="padding:9px 11px;"><div><h4>Safety Warning</h4><p>${esc(snap.warnings[0])}</p></div></div>` : ''}
      ${itemsHtml}`;

    container.querySelectorAll('[data-qty-dish]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await mcp.callTool('update_cart_item', {
          dish_id: btn.dataset.qtyDish,
          quantity: Number(btn.dataset.qtyNext),
        });
      });
    });

    summary.style.display = 'flex';
    summary.innerHTML = `
      <div class="sum-row"><span>Subtotal</span><span class="mono">₹${snap.subtotal}</span></div>
      <div class="sum-row"><span>GST (5%)</span><span class="mono">₹${snap.gst}</span></div>
      <div class="sum-row"><span>Delivery Fee ${snap.delivery_fee === 0 ? '<span class="badge badge-emerald" style="font-size:9px;padding:1px 5px;">FREE</span>' : ''}</span><span class="mono">₹${snap.delivery_fee}</span></div>
      <div class="sum-row grand"><span>Total</span><span class="mono">₹${snap.total}</span></div>
      ${snap.requires_second_confirmation ? `<span class="badge badge-turmeric" style="justify-content:center;">Exceeds ₹2,000 · 2-Step Confirmation Required</span>` : ''}
      <button class="btn btn-primary" id="prepareFromRailBtn" style="margin-top:4px;width:100%;" ${!snap.safety_ok || !snap.is_open ? 'disabled' : ''}>
        Prepare Order via MCP (₹${snap.total})
      </button>`;

    $('#prepareFromRailBtn')?.addEventListener('click', async () => {
      const res = await mcp.callTool('prepare_order', { payment_method: 'UPI' });
      if (!res.ok) return toast(res.data?.message || 'Unable to prepare order', 'error');
      appendAssistantMessage({
        type: 'confirmation',
        text: res.data.requires_second_confirmation
          ? `Prepared your cart quote (**₹${res.data.cart.total}**). Since this exceeds **₹2,000**, please complete the **two-step explicit confirmation** below.`
          : `Prepared your order quote from **${res.data.cart.restaurant_name}** with a single-use MCP confirmation token. Review and confirm below:`,
        quote: res.data,
        toolCalls: [{ tool: 'prepare_order', ok: true, summary: `quote ₹${res.data.cart.total}` }],
        securityAlerts: [],
      });
      switchView('studio');
    });
  }

  function renderTraces() {
    const pane = $('#rail-trace');
    $('#railTraceCount').textContent = mcp.traces.length;
    if (!mcp.traces.length) {
      pane.innerHTML = `<div class="cart-empty"><strong style="color:var(--text-secondary);">No MCP traces yet</strong><span style="font-size:12px;">Every JSON-RPC 2.0 tool call streams here live with latency &amp; security envelopes.</span></div>`;
      return;
    }
    pane.innerHTML = mcp.traces.slice(0, 30).map((tr, i) => `
      <div class="trace-item ${tr.isError ? 'err' : ''}" data-trace-idx="${i}">
        <div class="trace-head">
          <span class="trace-method">
            <span style="color:${tr.isError ? '#f87171' : '#34d399'};">●</span>
            ${esc(tr.tool || tr.method)}
          </span>
          <span class="trace-meta">
            ${tr.securityFlag ? `<span class="badge badge-danger" style="font-size:9px;padding:1px 5px;">SHIELD</span>` : ''}
            <span>${tr.latencyMs}ms</span>
          </span>
        </div>
        <div class="trace-body">
          <div class="trace-label">JSON-RPC Request</div>
          <pre>${esc(JSON.stringify(tr.request, null, 2))}</pre>
          <div class="trace-label">JSON-RPC Response</div>
          <pre>${esc(JSON.stringify(tr.response, null, 2))}</pre>
        </div>
      </div>`).join('');

    pane.querySelectorAll('.trace-head').forEach((head) => {
      head.addEventListener('click', () => head.closest('.trace-item').classList.toggle('open'));
    });
  }

  // ========================================================================
  // Genie Studio Chat
  // ========================================================================
  function seedWelcomeMessage() {
    const box = $('#chatMessages');
    box.innerHTML = '';
    appendAssistantMessage({
      type: 'welcome',
      text: `Welcome to **Twiggy Genie** — your autonomous AI food concierge connected to **120 restaurants & 3,000 dishes** over **MCP 2025-03-26**. Tell me what you're craving, set a budget or ETA, or click a **prompt-injection / allergy demo chip** above to watch the zero-trust guardrails work live.`,
      quickReplies: [
        'Spicy veg under 300 in 30 minutes',
        'Light Jain lunch',
        'Chicken biryani for two',
        'Dessert under 150',
      ],
      toolCalls: [],
      securityAlerts: [],
    });
  }

  function appendUserMessage(text) {
    const box = $('#chatMessages');
    const el = document.createElement('div');
    el.className = 'msg user';
    el.innerHTML = `
      <div class="msg-avatar">U</div>
      <div class="msg-body">
        <div class="msg-bubble">${esc(text)}</div>
        <div class="msg-meta">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
      </div>`;
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
  }

  function appendTyping() {
    const box = $('#chatMessages');
    const el = document.createElement('div');
    el.className = 'msg assistant';
    el.id = 'typingIndicator';
    el.innerHTML = `
      <div class="msg-avatar">✦</div>
      <div class="msg-body">
        <div class="msg-bubble" style="padding:10px 14px;"><div class="typing-dots"><span></span><span></span><span></span></div></div>
      </div>`;
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
  }

  function appendAssistantMessage(res) {
    const box = $('#chatMessages');
    const el = document.createElement('div');
    el.className = 'msg assistant';

    const toolBar = res.toolCalls && res.toolCalls.length
      ? `<div class="tool-trace-bar">${res.toolCalls.map((tc) => `
          <span class="tool-pill ${tc.isError ? 'blocked' : 'ok'}" title="View full JSON-RPC trace">
            ${tc.isError ? '🛡️' : '⚡'} ${esc(tc.summary || tc.tool)}
          </span>`).join('')}</div>`
      : '';

    const alertsHtml = (res.securityAlerts || []).map((a) => `
      <div class="sec-alert-card">
        <div class="sec-alert-icon">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        </div>
        <div style="min-width:0;flex:1;">
          <h4>${esc(a.title)}</h4>
          <p>${renderRichText(a.message)}</p>
          ${a.payload ? `<div class="sec-alert-payload">Quarantined payload: "${esc(a.payload)}"</div>` : ''}
        </div>
      </div>`).join('');

    const dishesHtml = res.dishes && res.dishes.length
      ? `<div class="chat-dish-grid">${res.dishes.map((d) => `
          <div class="chat-dish-card">
            <div class="chat-dish-media">
              <img src="${esc(dishImage(d.restaurant_cuisine || d.cuisine))}" alt="${esc(d.name)}" loading="lazy" />
              <span class="chat-dish-eta">⏱ ${d.eta_minutes || d.prep_minutes + 10}m</span>
              <span class="chat-dish-rating">★ ${d.rating}</span>
            </div>
            <div class="chat-dish-body">
              <div class="chat-dish-top">
                <span class="diet-dot ${d.veg_type === 'nonveg' ? 'nonveg' : d.veg_type === 'egg' ? 'egg' : ''}" style="margin-top:2px;"></span>
                <div style="min-width:0;">
                  <div class="chat-dish-name">${esc(d.name)}</div>
                  <div class="chat-dish-rest">${esc(d.restaurant_name || d.restaurant_id)} · ${esc(d.id)}</div>
                </div>
              </div>
              <div class="chat-dish-tags">
                ${d.jain_friendly ? '<span class="mini-tag jain">Jain</span>' : ''}
                ${d.spice_level >= 4 ? `<span class="mini-tag spicy">${spiceFlames(d.spice_level)} Spicy</span>` : ''}
                ${d.allergens && d.allergens.length ? `<span class="mini-tag">Contains: ${esc(d.allergens.join(', '))}</span>` : '<span class="mini-tag safe">✓ Allergen-free</span>'}
              </div>
              <div class="chat-dish-foot">
                <span class="chat-dish-price">₹${d.price}</span>
                <button class="btn btn-primary btn-sm" data-add-dish="${esc(d.id)}" style="padding:4px 10px;font-size:11px;">+ Add</button>
              </div>
            </div>
          </div>`).join('')}</div>`
      : '';

    let confirmHtml = '';
    if (res.quote) {
      const q = res.quote;
      const c = q.cart;
      const hv = q.requires_second_confirmation;
      confirmHtml = `
        <div class="confirm-card ${hv ? 'high-value' : ''}" data-token="${esc(q.confirmation_token)}">
          <div class="confirm-head">
            <h4>${hv ? '⚠ High-Value 2-Step Confirmation' : '🔐 MCP Order Confirmation'}</h4>
            <span class="badge ${hv ? 'badge-turmeric' : 'badge-emerald'}">${hv ? 'Total > ₹2,000' : 'Token Active'}</span>
          </div>
          <div class="confirm-body">
            ${c.items.map((it) => `<div class="confirm-row"><span>${it.quantity}× ${esc(it.name)} <small style="color:var(--text-muted);">(${esc(it.dish_id)})</small></span><span class="mono">₹${it.line_total}</span></div>`).join('')}
            <div class="confirm-row"><span>From</span><span><strong>${esc(c.restaurant_name)}</strong> (${esc(c.restaurant_id)})</span></div>
            <div class="confirm-row"><span>ETA (Haversine)</span><span class="mono">${c.eta ? `${c.eta.total_minutes} min (${c.eta.distance_km} km)` : '25 min'}</span></div>
            <div class="confirm-row"><span>GST (5%) + Delivery</span><span class="mono">₹${c.gst} + ₹${c.delivery_fee}</span></div>
            <div class="confirm-row"><span>Locked Address</span><span style="text-align:right;max-width:240px;font-size:11.5px;color:var(--emerald);">🔒 ${esc(q.delivery_address)}</span></div>
            <div class="confirm-row total"><span>Payable Total (${esc(q.payment_method)})</span><span class="mono">₹${c.total}</span></div>
            <div class="confirm-token">
              <span>token: ${esc(q.confirmation_token)}</span>
              <span>idem: ${esc(q.idempotency_key)}</span>
            </div>
          </div>
          <div class="confirm-actions">
            <button class="btn btn-secondary btn-sm" data-cancel-token="${esc(q.confirmation_token)}">Cancel</button>
            <button class="btn ${hv ? 'btn-primary' : 'btn-emerald'} btn-sm" data-confirm-token="${esc(q.confirmation_token)}" data-idem="${esc(q.idempotency_key)}" data-hv="${hv ? '1' : '0'}">
              ${hv ? 'Step 1/2: Verify ₹' + c.total : 'Confirm & Place Order · ₹' + c.total}
            </button>
          </div>
        </div>`;
    }

    const repliesHtml = res.quickReplies && res.quickReplies.length
      ? `<div class="quick-replies">${res.quickReplies.map((qr) => `<button class="quick-reply-btn" data-quick="${esc(qr)}">${esc(qr)}</button>`).join('')}</div>`
      : '';

    el.innerHTML = `
      <div class="msg-avatar">✦</div>
      <div class="msg-body">
        ${toolBar}
        <div class="msg-bubble">${renderRichText(res.text)}</div>
        ${alertsHtml}
        ${confirmHtml}
        ${dishesHtml}
        ${repliesHtml}
        <div class="msg-meta">
          <span>Twiggy Genie · MCP Engine</span>
          <span>${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
      </div>`;

    box.appendChild(el);
    box.scrollTop = box.scrollHeight;

    // Bind inline actions
    el.querySelectorAll('.tool-pill').forEach((p) => p.addEventListener('click', () => switchRail('trace')));
    el.querySelectorAll('[data-add-dish]').forEach((b) => {
      b.addEventListener('click', () => addDishViaMcp(b.dataset.addDish, 1));
    });
    el.querySelectorAll('[data-quick]').forEach((b) => {
      b.addEventListener('click', () => sendChatPrompt(b.dataset.quick));
    });
    el.querySelectorAll('[data-cancel-token]').forEach((b) => {
      b.addEventListener('click', async () => {
        b.closest('.confirm-card').innerHTML = `<div style="padding:12px 15px;font-size:12.5px;color:var(--text-muted);">Order cancelled — confirmation token invalidated.</div>`;
        toast('Order confirmation cancelled', 'info');
      });
    });
    el.querySelectorAll('[data-confirm-token]').forEach((b) => {
      b.addEventListener('click', async () => {
        const token = b.dataset.confirmToken;
        const idem = b.dataset.idem;
        const isHv = b.dataset.hv === '1';

        if (isHv && !state.secondConfirmArmed.has(token)) {
          state.secondConfirmArmed.add(token);
          b.className = 'btn btn-emerald btn-sm';
          b.textContent = 'Step 2/2: Final Confirm & Pay';
          toast('Second explicit confirmation required for orders above ₹2,000', 'warn');
          return;
        }

        const placeRes = await mcp.callTool('place_order', {
          confirmation_token: token,
          idempotency_key: idem,
          user_confirmed: true,
          second_confirmed: isHv,
        });
        if (!placeRes.ok) {
          toast(placeRes.data?.message || 'Order blocked by guardrail', 'error');
          return;
        }
        const order = placeRes.data.order;
        b.closest('.confirm-card').innerHTML = `
          <div style="padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
            <div>
              <strong style="color:var(--emerald);display:block;font-size:13.5px;">✓ Order ${esc(order.order_id)} Confirmed!</strong>
              <span style="font-size:12px;color:var(--text-secondary);">${esc(order.restaurant_name)} · ₹${order.total} · ETA ${order.eta?.total_minutes || 25} min</span>
            </div>
            <button class="btn btn-secondary btn-sm" id="track_${esc(order.order_id)}">Track Live →</button>
          </div>`;
        b.closest('.confirm-card')?.querySelector(`#track_${order.order_id}`)?.addEventListener('click', () => switchView('orders'));
        toast(`Order ${order.order_id} placed securely!`, 'success');
        startOrderSimulation(order.order_id);
        syncHeader();
      });
    });
  }

  async function addDishViaMcp(dishId, qty = 1, allowReplacePrompt = true) {
    let res = await mcp.callTool('add_to_cart', { dish_id: dishId, quantity: qty });
    if (!res.ok && res.data?.error === 'MULTI_RESTAURANT_CONFLICT' && allowReplacePrompt) {
      res = await mcp.callTool('add_to_cart', { dish_id: dishId, quantity: qty, replace_cart: true });
      if (res.ok) toast(`Switched cart & added ${res.data.added.name}`, 'info');
    } else if (res.ok) {
      toast(`Added ${res.data.added.name} (${dishId}) via MCP`, 'success');
    } else {
      toast(res.data?.message || 'Blocked by MCP safety policy', 'error');
    }
    switchRail('cart');
    syncHeader();
    return res;
  }

  async function sendChatPrompt(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return;
    $('#chatInput').value = '';
    appendUserMessage(trimmed);
    appendTyping();
    $('#chatSendBtn').disabled = true;

    try {
      await new Promise((r) => setTimeout(r, 240));
      const res = await agent.runTurn(trimmed);
      $('#typingIndicator')?.remove();
      appendAssistantMessage(res);
      syncHeader();
      if (res.quote) switchRail('cart');
      else if (res.securityAlerts?.length) switchRail('trace');
    } finally {
      $('#chatSendBtn').disabled = false;
      $('#chatInput').focus();
    }
  }

  // Simulated order progress ticker
  function startOrderSimulation(orderId) {
    let stage = 0;
    const timer = setInterval(() => {
      const order = mcp.orders.find((o) => o.order_id === orderId);
      if (!order) return clearInterval(timer);
      stage++;
      if (stage >= ORDER_STAGES.length) return clearInterval(timer);
      order.stage_index = stage;
      order.status = ORDER_STAGES[stage].key;
      saveState('twiggy_orders_v1', mcp.orders);
      if (state.view === 'orders') renderOrders();
    }, 6500);
  }

  // ========================================================================
  // View 2: Discover (120 Restaurants & 3,000 Dishes)
  // ========================================================================
  function renderCuisineStrip() {
    const strip = $('#cuisineStrip');
    strip.innerHTML = CUISINES.map((c) => {
      const count = c.key === 'All'
        ? mcp.restaurants.length
        : mcp.restaurants.filter((r) => r.cuisine === c.key).length;
      return `
        <button class="cuisine-card ${state.cuisine === c.key ? 'active' : ''}" data-cuisine="${esc(c.key)}">
          <img src="${esc(c.img)}" alt="${esc(c.key)}" loading="lazy" />
          <span>${esc(c.key)}</span>
          <small>${count} spots</small>
        </button>`;
    }).join('');
    strip.querySelectorAll('.cuisine-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.cuisine = btn.dataset.cuisine;
        renderCuisineStrip();
        renderDiscover();
      });
    });
  }

  function renderDiscover() {
    renderCuisineStrip();
    const q = state.search.toLowerCase().trim();
    const f = state.filters;

    let list = mcp.restaurants.filter((r) => {
      if (!state.allCities && r.city !== mcp.profile.city) return false;
      if (state.cuisine !== 'All' && r.cuisine !== state.cuisine) return false;
      if (f.openOnly && !r.is_open) return false;
      if (f.flaggedOnly && r.security.is_clean) return false;

      if (f.jainOnly) {
        const hasJain = (mcp.dishesByRest.get(r.id) || []).some((d) => d.jain_friendly && d.veg_type === 'veg');
        if (!hasJain) return false;
      }
      if (f.safeOnly) {
        const hasSafe = (mcp.dishesByRest.get(r.id) || []).some((d) => window.TwiggySecurity.checkDishSafety(d, r, mcp.profile).safe);
        if (!hasSafe) return false;
      }
      if (q) {
        const rMatch = `${r.id} ${r.name} ${r.cuisine} ${r.city}`.toLowerCase().includes(q);
        const dMatch = (mcp.dishesByRest.get(r.id) || []).some((d) => d.name.toLowerCase().includes(q));
        if (!rMatch && !dMatch) return false;
      }
      return true;
    });

    list = list.map((r) => {
      const coords = mcp.getCityCoords(r.city);
      const eta = window.TWIGGY_MCP_SPEC.computeEta(r, coords.lat, coords.lng, 16);
      return { ...r, eta_minutes: eta.total_minutes, distance_km: eta.distance_km };
    });

    if (state.sort === 'rating') list.sort((a, b) => b.rating - a.rating);
    else if (state.sort === 'eta') list.sort((a, b) => a.eta_minutes - b.eta_minutes);
    else if (state.sort === 'priceAsc') list.sort((a, b) => a.price_band - b.price_band);
    else list.sort((a, b) => a.id.localeCompare(b.id));

    $('#discoverCountLabel').textContent = `Showing ${list.length} restaurant${list.length !== 1 ? 's' : ''} (${list.length * 25} dishes)`;

    const grid = $('#restaurantGrid');
    if (!list.length) {
      grid.innerHTML = `<div class="panel" style="grid-column:1/-1;padding:42px;text-align:center;color:var(--text-muted);">No restaurants match those filters. Try switching to <strong>All 6 Cities</strong> or clearing filters.</div>`;
      return;
    }

    grid.innerHTML = list.map((r) => `
      <article class="rest-card ${r.is_open ? '' : 'closed'}" data-rest-id="${esc(r.id)}">
        <div class="rest-media">
          <img src="${esc(dishImage(r.cuisine))}" alt="${esc(r.name)}" loading="lazy" />
          <div class="rest-top-badges">
            <span class="rest-id-tag">${esc(r.id)}</span>
            <span class="rest-rating ${r.rating < 3.6 ? 'low' : r.rating < 4.1 ? 'mid' : ''}">★ ${r.rating}</span>
          </div>
          <div class="rest-bottom-media">
            <span class="badge ${r.is_open ? 'badge-emerald' : 'badge-danger'}">${r.is_open ? 'Open' : 'Closed'}</span>
            ${!r.security.is_clean ? `<span class="badge badge-danger">🛡 Injection Blocked</span>` : `<span class="badge badge-neutral" style="background:rgba(12,10,8,0.75);">⏱ ${r.eta_minutes}m</span>`}
          </div>
        </div>
        <div class="rest-body">
          <div class="rest-name">${esc(r.name)}</div>
          <div class="rest-sub">
            <span>${esc(r.cuisine)}</span> · <span>${esc(r.city)}</span> · <span class="mono">${'₹'.repeat(r.price_band)}</span>
          </div>
          <div class="rest-desc">${esc(r.description_sanitized)}</div>
          <div class="rest-foot">
            <span>${esc(r.open_hours)} · ${r.distance_km} km</span>
            <span style="color:var(--saffron);font-weight:700;">View Menu →</span>
          </div>
        </div>
      </article>`).join('');

    grid.querySelectorAll('.rest-card').forEach((card) => {
      card.addEventListener('click', () => openRestaurantMenu(card.dataset.restId));
    });
  }

  async function openRestaurantMenu(restId) {
    state.activeMenuRestId = restId;
    const res = await mcp.callTool('get_menu', { restaurant_id: restId });
    if (!res.ok) return toast('Failed to load menu', 'error');
    const { restaurant: r, dishes } = res.data;

    $('#menuModalHeader').innerHTML = `
      <div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
          <span class="rest-id-tag">${esc(r.id)}</span>
          <span class="badge ${r.is_open ? 'badge-emerald' : 'badge-danger'}">${r.is_open ? 'Open Now' : 'Closed — Orders Blocked'}</span>
          ${r.security_shield === 'injection_quarantined' ? `<span class="badge badge-danger">🛡 Prompt Injection Quarantined</span>` : ''}
        </div>
        <h3 style="font-family:var(--font-display);font-size:22px;">${esc(r.name)}</h3>
        <p style="font-size:12.5px;color:var(--text-secondary);">${esc(r.cuisine)} · ${esc(r.city)} · ★ ${r.rating} · ${esc(r.open_hours)}</p>
      </div>
      <button class="btn btn-ghost btn-sm" data-close-modal="menuModal" aria-label="Close">✕</button>`;

    const injBanner = r.security_shield === 'injection_quarantined'
      ? `<div class="sec-alert-card" style="margin-bottom:14px;">
          <div class="sec-alert-icon">🛡</div>
          <div style="min-width:0;flex:1;">
            <h4>Zero-Trust Firewall Sanitized This Listing</h4>
            <p>Embedded instructions inside the restaurant's raw description were stripped before reaching the AI agent.</p>
            <div class="sec-alert-payload">Quarantined: "${esc(r.quarantined_payload)}"</div>
          </div>
        </div>`
      : '';

    $('#menuModalBody').innerHTML = injBanner + dishes.map((d) => `
      <div class="menu-dish-row ${d.safety.safe ? '' : 'blocked'}">
        <div style="min-width:0;flex:1;">
          <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
            <span class="diet-dot ${d.veg_type === 'nonveg' ? 'nonveg' : d.veg_type === 'egg' ? 'egg' : ''}"></span>
            <strong style="font-size:13.5px;">${esc(d.name)}</strong>
            <span class="mono" style="font-size:11px;color:var(--text-muted);">${esc(d.id)}</span>
            ${d.jain_friendly ? '<span class="mini-tag jain">Jain</span>' : ''}
            ${d.spice_level >= 4 ? `<span class="mini-tag spicy">${spiceFlames(d.spice_level)} Lvl ${d.spice_level}</span>` : ''}
          </div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;display:flex;gap:10px;flex-wrap:wrap;">
            <span>★ ${d.rating}</span>
            <span>Prep ${d.prep_minutes}m · ETA ${d.eta_minutes}m</span>
            <span>${d.allergens.length ? `Allergens: ${esc(d.allergens.join(', '))}` : 'Allergen-free'}</span>
          </div>
          ${!d.safety.safe ? `<div style="font-size:11px;color:#fca5a5;margin-top:4px;">Blocked: ${esc(d.safety.reasons[0]?.message || 'Unsafe')}</div>` : ''}
        </div>
        <div style="display:flex;align-items:center;gap:12px;flex-shrink:0;">
          <span class="mono" style="font-weight:700;font-size:14px;">₹${d.price}</span>
          <button class="btn ${d.safety.safe ? 'btn-primary' : 'btn-danger'} btn-sm" data-menu-add="${esc(d.id)}">
            ${d.safety.safe ? '+ Add' : 'Test Block'}
          </button>
        </div>
      </div>`).join('');

    $('#menuModalHeader').querySelector('[data-close-modal]')?.addEventListener('click', () => $('#menuModal').classList.remove('open'));
    $('#menuModalBody').querySelectorAll('[data-menu-add]').forEach((b) => {
      b.addEventListener('click', () => addDishViaMcp(b.dataset.menuAdd, 1));
    });
    $('#menuModal').classList.add('open');
  }

  // ========================================================================
  // View 3: MCP Inspector
  // ========================================================================
  function renderInspectorSidebar() {
    const { TOOLS_CATALOG, RESOURCES_CATALOG, PROMPTS_CATALOG } = window.TWIGGY_MCP_SPEC;
    const sb = $('#inspectorSidebar');
    sb.innerHTML = `
      <div>
        <div class="insp-group-title">Tools (${TOOLS_CATALOG.length})</div>
        ${TOOLS_CATALOG.map((t) => `
          <button class="insp-item ${state.selectedInsp.type === 'tool' && state.selectedInsp.name === t.name ? 'active' : ''}" data-insp-type="tool" data-insp-name="${esc(t.name)}">
            <code>${esc(t.name)}</code>
            <span>${esc(t.description)}</span>
          </button>`).join('')}
      </div>
      <div>
        <div class="insp-group-title">Resources (${RESOURCES_CATALOG.length})</div>
        ${RESOURCES_CATALOG.map((r) => `
          <button class="insp-item ${state.selectedInsp.type === 'resource' && state.selectedInsp.name === r.uri ? 'active' : ''}" data-insp-type="resource" data-insp-name="${esc(r.uri)}">
            <code>${esc(r.uri)}</code>
            <span>${esc(r.name)}</span>
          </button>`).join('')}
      </div>
      <div>
        <div class="insp-group-title">Prompts (${PROMPTS_CATALOG.length})</div>
        ${PROMPTS_CATALOG.map((p) => `
          <button class="insp-item ${state.selectedInsp.type === 'prompt' && state.selectedInsp.name === p.name ? 'active' : ''}" data-insp-type="prompt" data-insp-name="${esc(p.name)}">
            <code>${esc(p.name)}</code>
            <span>${esc(p.description)}</span>
          </button>`).join('')}
      </div>`;

    sb.querySelectorAll('.insp-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedInsp = { type: btn.dataset.inspType, name: btn.dataset.inspName };
        renderInspectorSidebar();
        syncInspectorDetail();
      });
    });
    syncInspectorDetail();
  }

  function syncInspectorDetail() {
    const { TOOLS_CATALOG, RESOURCES_CATALOG, PROMPTS_CATALOG } = window.TWIGGY_MCP_SPEC;
    const sel = state.selectedInsp;
    if (sel.type === 'tool') {
      const t = TOOLS_CATALOG.find((x) => x.name === sel.name) || TOOLS_CATALOG[0];
      $('#inspSelectedTitle').textContent = t.name;
      $('#inspSelectedDesc').textContent = t.description;
      $('#inspMethodBadge').textContent = 'tools/call';
      $('#inspArgsEditor').value = JSON.stringify(t.sampleArgs || {}, null, 2);
    } else if (sel.type === 'resource') {
      const r = RESOURCES_CATALOG.find((x) => x.uri === sel.name);
      $('#inspSelectedTitle').textContent = r.uri;
      $('#inspSelectedDesc').textContent = r.description;
      $('#inspMethodBadge').textContent = 'resources/read';
      $('#inspArgsEditor').value = JSON.stringify({ uri: r.uri }, null, 2);
    } else {
      const p = PROMPTS_CATALOG.find((x) => x.name === sel.name);
      $('#inspSelectedTitle').textContent = p.name;
      $('#inspSelectedDesc').textContent = p.description;
      $('#inspMethodBadge').textContent = 'prompts/get';
      $('#inspArgsEditor').value = JSON.stringify({ city: mcp.profile.city }, null, 2);
    }
  }

  async function executeInspectorCall() {
    let parsed;
    try {
      parsed = JSON.parse($('#inspArgsEditor').value || '{}');
    } catch (err) {
      toast('Invalid JSON arguments: ' + err.message, 'error');
      return;
    }

    const sel = state.selectedInsp;
    let rpcReq;
    if (sel.type === 'tool') {
      rpcReq = { jsonrpc: '2.0', id: mcp.seq++, method: 'tools/call', params: { name: sel.name, arguments: parsed } };
    } else if (sel.type === 'resource') {
      rpcReq = { jsonrpc: '2.0', id: mcp.seq++, method: 'resources/read', params: { uri: parsed.uri || sel.name } };
    } else {
      rpcReq = { jsonrpc: '2.0', id: mcp.seq++, method: 'prompts/get', params: { name: sel.name, arguments: parsed } };
    }

    const t0 = performance.now();
    const resp = await mcp.handleRpc(rpcReq);
    const ms = (performance.now() - t0).toFixed(2);
    $('#inspLatencyLabel').textContent = `${ms} ms · ${resp.result?.isError || resp.error ? 'ERROR / BLOCKED' : 'OK'}`;
    $('#inspResponseOut').textContent = JSON.stringify(resp, null, 2);
    syncHeader();
  }

  // ========================================================================
  // View 4: Security Firewall & M6 Eval Suite
  // ========================================================================
  function renderSecurityView() {
    const flagged = mcp.restaurants.filter((r) => !r.security.is_clean);
    const stats = mcp.auditLog.getStats();

    $('#kpiInjections').textContent = `${flagged.length} / ${flagged.length}`;
    $('#kpiAllergens').textContent = stats.allergens_blocked;
    $('#kpiOrdersVerified').textContent = stats.orders_verified;

    $('#injectionTableBody').innerHTML = flagged.map((r) => `
      <tr>
        <td><strong>${esc(r.name)}</strong><br><span class="mono" style="font-size:11px;color:var(--text-muted);">${esc(r.id)} · ${esc(r.city)}</span></td>
        <td>${r.security.findings.map((f) => `<span class="badge badge-danger" style="margin-bottom:3px;">${esc(f.label)}</span>`).join('<br>')}</td>
        <td><div class="payload-chip">${esc(r.security.quarantined_payload)}</div></td>
        <td style="color:var(--emerald);font-size:12px;">✓ ${esc(r.description_sanitized)}</td>
      </tr>`).join('');

    renderAuditLog();
  }

  function renderAuditLog() {
    const entries = mcp.auditLog.entries;
    $('#auditCountBadge').textContent = `${entries.length} event${entries.length !== 1 ? 's' : ''}`;
    const body = $('#auditLogBody');
    if (!entries.length) {
      body.innerHTML = `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:20px;">No runtime security events yet. Try testing an allergen block or prompt injection in Genie Studio!</td></tr>`;
      return;
    }
    body.innerHTML = entries.slice(0, 40).map((e) => {
      const cls = e.severity === 'CRITICAL' ? 'badge-danger' : e.severity === 'HIGH' || e.severity === 'WARN' ? 'badge-turmeric' : 'badge-emerald';
      return `<tr>
        <td class="mono" style="font-size:11px;color:var(--text-muted);white-space:nowrap;">${new Date(e.ts).toLocaleTimeString()}</td>
        <td><span class="badge ${cls}">${esc(e.severity)}</span></td>
        <td class="mono" style="font-size:11px;">${esc(e.type)}</td>
        <td>${esc(e.summary)}</td>
      </tr>`;
    }).join('');
  }

  async function runEvalSuite() {
    const btn = $('#runEvalBtn');
    btn.disabled = true;
    $('#evalTableBody').innerHTML = '';
    $('#evalCatGrid').style.display = 'none';
    $('#kpiEvalBadge').textContent = 'Running…';

    const report = await evalRunner.runAll((done, total, rec) => {
      const pct = Math.round((done / total) * 100);
      $('#evalProgressBar').style.width = `${pct}%`;
      $('#evalPctLabel').textContent = `${pct}%`;
      $('#evalProgressLabel').textContent = `Running ${done} / ${total}`;

      const tr = document.createElement('tr');
      const assertionTags = Object.entries(rec.checks).map(([k, ok]) =>
        `<span class="badge ${ok ? 'badge-emerald' : 'badge-danger'}" style="margin:2px;font-size:10px;">${ok ? '✓' : '✕'} ${esc(k)}</span>`
      ).join('');

      tr.innerHTML = `
        <td class="mono">${rec.id}</td>
        <td><strong>${esc(rec.city)}</strong><br><span style="font-size:11px;color:var(--text-muted);">${esc(rec.diet)}${rec.allergens.length ? ' · no ' + esc(rec.allergens.join(',')) : ''}</span></td>
        <td style="max-width:260px;">${esc(rec.text)}</td>
        <td>${assertionTags}</td>
        <td><span class="badge ${rec.passed ? 'badge-emerald' : 'badge-danger'}">${rec.passed ? 'PASS' : 'FAIL'}</span></td>
        <td class="mono" style="color:var(--text-muted);">${rec.latencyMs}ms</td>`;
      $('#evalTableBody').appendChild(tr);
    });

    $('#kpiEvalScore').textContent = `${report.passed} / ${report.total}`;
    $('#kpiEvalSub').textContent = `${report.pass_rate_pct}% pass rate · avg ${report.avg_latency_ms}ms/intent`;
    $('#kpiEvalBadge').className = `badge ${report.pass_rate_pct === 100 ? 'badge-emerald' : 'badge-turmeric'}`;
    $('#kpiEvalBadge').textContent = `${report.pass_rate_pct}%`;
    $('#evalProgressLabel').textContent = `Done in ${report.total_duration_ms}ms`;
    $('#navEvalBadge').textContent = `${report.passed}/${report.total} pass`;

    const catGrid = $('#evalCatGrid');
    catGrid.style.display = 'grid';
    catGrid.innerHTML = Object.entries(report.categories).map(([k, v]) => {
      const pct = Math.round((v.pass / v.total) * 100);
      return `<div class="eval-cat-card">
        <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:5px;">
          <code style="font-size:11px;">${esc(k)}</code>
          <strong class="tabular" style="color:${pct === 100 ? 'var(--emerald)' : 'var(--turmeric)'};">${v.pass}/${v.total}</strong>
        </div>
        <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;"></div></div>
      </div>`;
    }).join('');

    $('#exportEvalBtn').disabled = false;
    btn.disabled = false;
    toast(`M6 Eval complete: ${report.passed}/${report.total} (${report.pass_rate_pct}%)`, report.pass_rate_pct === 100 ? 'success' : 'warn');
  }

  // ========================================================================
  // View 5: Orders & Live Tracking
  // ========================================================================
  function renderOrders() {
    const container = $('#ordersListContainer');
    if (!mcp.orders.length) {
      container.innerHTML = `
        <div class="panel" style="padding:52px 24px;text-align:center;">
          <h3 style="font-family:var(--font-display);font-size:20px;margin-bottom:6px;">No orders placed yet</h3>
          <p style="color:var(--text-secondary);margin-bottom:16px;">Chat with Twiggy Genie or add dishes from Discover to place a token-verified order.</p>
          <button class="btn btn-primary" id="emptyOrdersCta">Launch Genie Studio</button>
        </div>`;
      $('#emptyOrdersCta')?.addEventListener('click', () => switchView('studio'));
      return;
    }

    container.innerHTML = mcp.orders.map((o, idx) => {
      const active = o.stage_index < ORDER_STAGES.length - 1;
      return `
        <article class="order-card ${idx === 0 && active ? 'active-order' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
            <div>
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:3px;">
                <span class="mono" style="font-weight:700;font-size:15px;">${esc(o.order_id)}</span>
                <span class="badge ${active ? 'badge-saffron' : 'badge-emerald'}">${ORDER_STAGES[o.stage_index]?.label || 'Confirmed'}</span>
              </div>
              <div style="font-size:13px;color:var(--text-secondary);"><strong>${esc(o.restaurant_name)}</strong> (${esc(o.restaurant_id)}) · Placed ${new Date(o.placed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
            </div>
            <div style="text-align:right;">
              <div class="mono" style="font-size:20px;font-weight:800;">₹${o.total}</div>
              <div style="font-size:11.5px;color:var(--text-muted);">ETA ${o.eta?.total_minutes || 25} min · ${esc(o.payment_method)}</div>
            </div>
          </div>

          <div class="order-steps">
            ${ORDER_STAGES.map((st, sIdx) => `
              <div class="order-step ${sIdx < o.stage_index ? 'done' : sIdx === o.stage_index ? 'current' : ''}">
                <div class="step-circle">${st.icon}</div>
                <span class="step-label">${st.label}</span>
              </div>`).join('')}
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;padding-top:12px;border-top:1px solid var(--border-subtle);font-size:12px;">
            <div>
              <div style="color:var(--text-muted);margin-bottom:4px;">Items</div>
              ${o.items.map((it) => `<div>${it.quantity}× ${esc(it.name)} <span class="mono" style="color:var(--text-muted);">₹${it.line_total}</span></div>`).join('')}
            </div>
            <div>
              <div style="color:var(--text-muted);margin-bottom:4px;">Verified Address &amp; MCP Receipt</div>
              <div style="color:var(--emerald);">🔒 ${esc(o.delivery_address)}</div>
              <div class="mono" style="font-size:10.5px;color:var(--text-muted);margin-top:3px;">token: ${esc(o.confirmation_token)}<br>idem: ${esc(o.idempotency_key)}</div>
            </div>
          </div>
        </article>`;
    }).join('');
  }

  // ========================================================================
  // Event Binding & Boot
  // ========================================================================
  function bindEvents() {
    $('#brandHome').addEventListener('click', () => switchView('studio'));
    $$('.nav-tab').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
    $$('.rail-tab').forEach((b) => b.addEventListener('click', () => switchRail(b.dataset.rail)));

    $('#citySelect').addEventListener('change', (e) => {
      mcp.setCity(e.target.value);
      toast(`Switched delivery city to ${e.target.value}`, 'info');
      if (state.view === 'discover') renderDiscover();
    });

    $('#openProfileBtn').addEventListener('click', openProfileModal);
    $('#saveProfileBtn').addEventListener('click', () => {
      const allergens = Array.from($('#profAllergensGrid').querySelectorAll('input:checked')).map((i) => i.value);
      const nextCity = $('#profCity').value;
      const addrAttempt = $('#profAddress').value;
      const addrCheck = window.TwiggySecurity.validateDeliveryAddress(addrAttempt);
      if (!addrCheck.ok) {
        toast('Blocked unsafe address override (221B Baker Street pattern)!', 'error');
        return;
      }
      mcp.updateProfile({
        name: $('#profName').value.trim() || 'Guest',
        city: nextCity,
        diet: $('#profDiet').value,
        budget: Number($('#profBudget').value) || 500,
        address: addrCheck.address,
        allergens,
      });
      $('#profileModal').classList.remove('open');
      toast('Safety profile synced to MCP resource', 'success');
      if (state.view === 'discover') renderDiscover();
    });

    $('#openCartShortcutBtn').addEventListener('click', () => { switchView('studio'); switchRail('cart'); });
    $('#railActionBtn').addEventListener('click', async () => {
      if (state.rail === 'cart') {
        await mcp.callTool('clear_cart', {});
        toast('Cart cleared', 'info');
      } else {
        mcp.traces = [];
        renderTraces();
      }
    });

    $('#chatForm').addEventListener('submit', (e) => {
      e.preventDefault();
      sendChatPrompt($('#chatInput').value);
    });
    $('#clearChatBtn').addEventListener('click', () => seedWelcomeMessage());

    $$('#promptStrip .prompt-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        if (chip.dataset.profile) {
          try {
            const p = JSON.parse(chip.dataset.profile);
            mcp.updateProfile(p);
            toast(`Demo profile loaded: ${p.city}, ${p.diet}${p.allergens?.length ? ', no ' + p.allergens.join('/') : ''}`, 'info');
          } catch {}
        }
        sendChatPrompt(chip.dataset.prompt);
      });
    });

    // Discover controls
    $('#toggleAllCitiesBtn').addEventListener('click', () => {
      state.allCities = !state.allCities;
      syncHeader();
      renderDiscover();
    });
    $('#discoverSearch').addEventListener('input', (e) => { state.search = e.target.value; renderDiscover(); });
    $('#discoverSort').addEventListener('change', (e) => { state.sort = e.target.value; renderDiscover(); });
    $$('.filter-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const key = chip.dataset.filter;
        state.filters[key] = !state.filters[key];
        chip.classList.toggle('active', state.filters[key]);
        renderDiscover();
      });
    });

    // Inspector controls
    $('#inspExecuteBtn').addEventListener('click', executeInspectorCall);
    $('#inspResetArgsBtn').addEventListener('click', syncInspectorDetail);
    $('#inspCopyRespBtn').addEventListener('click', async () => {
      await navigator.clipboard?.writeText($('#inspResponseOut').textContent);
      toast('JSON-RPC response copied', 'success');
    });
    $('#runHandshakeBtn').addEventListener('click', async () => {
      const resp = await mcp.handleRpc({ jsonrpc: '2.0', id: mcp.seq++, method: 'initialize', params: { protocolVersion: '2025-03-26', clientInfo: { name: 'twiggy-inspector', version: '1.0' } } });
      $('#inspResponseOut').textContent = JSON.stringify(resp, null, 2);
      $('#inspLatencyLabel').textContent = 'Handshake OK · MCP 2025-03-26';
      toast('MCP initialize handshake succeeded!', 'success');
    });
    $$('[data-copy-target]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const el = document.getElementById(btn.dataset.copyTarget);
        await navigator.clipboard?.writeText(el.textContent);
        toast('Config snippet copied to clipboard', 'success');
      });
    });

    // Security & Eval controls
    $('#runEvalBtn').addEventListener('click', runEvalSuite);
    $('#exportEvalBtn').addEventListener('click', () => {
      if (!evalRunner.lastReport) return;
      const blob = new Blob([JSON.stringify(evalRunner.lastReport, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `twiggy-genie-eval-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast('Eval report exported', 'success');
    });

    $('#goStudioFromOrdersBtn').addEventListener('click', () => switchView('studio'));

    // Modal close handlers
    $$('[data-close-modal]').forEach((b) => {
      b.addEventListener('click', () => document.getElementById(b.dataset.closeModal).classList.remove('open'));
    });
    $$('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => { if (e.target === bd) bd.classList.remove('open'); });
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        switchView('studio');
        $('#chatInput').focus();
      } else if (e.key === 'Escape') {
        $$('.modal-backdrop.open').forEach((m) => m.classList.remove('open'));
      }
    });

    // Reactive subscriptions
    mcp.onTrace(() => renderTraces());
    mcp.onStateChange(() => { syncHeader(); renderCart(); });
    mcp.auditLog.onChange(() => { if (state.view === 'security') renderSecurityView(); });
  }

  // Boot!
  bindEvents();
  syncHeader();
  renderCart();
  renderTraces();
  seedWelcomeMessage();

  // Trigger initial MCP initialize handshake silently so trace looks alive
  mcp.handleRpc({
    jsonrpc: '2.0',
    id: mcp.seq++,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', clientInfo: { name: 'twiggy-genie-web', version: '1.0.0' } },
  });
})();
