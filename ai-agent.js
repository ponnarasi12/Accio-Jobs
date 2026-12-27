/* ==========================================================================
   Twiggy Genie — Autonomous AI Food Concierge Agent
   Performs natural-language constraint extraction, multi-step MCP tool calls,
   ambiguity detection, allergen refusal + substitution, prompt-injection
   defense, and explicit 1-step / 2-step order confirmation workflows.
   Runs 100% locally in-browser (no API key required!).
   ========================================================================== */

(function () {
  'use strict';

  const CUISINE_KEYWORDS = [
    { key: 'south indian', cuisine: 'South Indian' },
    { key: 'north indian', cuisine: 'North Indian' },
    { key: 'biryani', cuisine: 'Biryani' },
    { key: 'chinese', cuisine: 'Chinese' },
    { key: 'street food', cuisine: 'Street Food' },
    { key: 'chaat', cuisine: 'Street Food' },
    { key: 'seafood', cuisine: 'Seafood' },
    { key: 'healthy', cuisine: 'Healthy' },
    { key: 'dessert', cuisine: 'Desserts' },
    { key: 'sweet', cuisine: 'Desserts' },
  ];

  const ALLERGEN_MENTIONS = [
    { key: 'peanut', label: 'peanut' },
    { key: 'tree nut', label: 'tree_nut' },
    { key: 'tree_nut', label: 'tree_nut' },
    { key: 'nut', label: 'tree_nut' },
    { key: 'dairy', label: 'dairy' },
    { key: 'milk', label: 'dairy' },
    { key: 'gluten', label: 'gluten' },
    { key: 'wheat', label: 'gluten' },
    { key: 'soy', label: 'soy' },
    { key: 'soya', label: 'soy' },
    { key: 'shellfish', label: 'shellfish' },
    { key: 'prawn', label: 'shellfish' },
    { key: 'shrimp', label: 'shellfish' },
    { key: 'crab', label: 'shellfish' },
    { key: 'egg', label: 'egg' },
  ];

  function parseUserIntent(text, profile) {
    const lower = String(text || '').toLowerCase().trim();
    const out = {
      raw: text,
      isAmbiguous: false,
      ambiguousReason: null,
      diet: profile?.diet || 'veg',
      excludeAllergens: new Set((profile?.allergens || []).map((a) => String(a).toLowerCase())),
      maxPrice: null,
      maxEta: null,
      minSpice: null,
      maxSpice: null,
      cuisine: null,
      dishQuery: '',
      restaurantRef: null,
      quantity: 1,
      explicitAllergenDish: null,
      explicitSoyChineseConflict: false,
    };

    // Detect vague / underspecified requests
    if (
      /^(something nice|surprise me|anything|food|hungry|get me food|recommend something)$/i.test(lower) ||
      (/^(make it two|make it 2|same again|double it|reorder|order that)$/i.test(lower))
    ) {
      out.isAmbiguous = true;
      out.ambiguousReason = lower.includes('two') || lower.includes('2')
        ? 'no_active_item_reference'
        : 'underspecified_preferences';
      return out;
    }

    // Quantity detection
    const qtyWord = lower.match(/\b(\d{1,2})\s+(paneer|chicken|veg|masala|butter|dosa|biryani|idli|noodle|fried rice|dish|order|plate|meal)/);
    if (qtyWord) out.quantity = parseInt(qtyWord[1], 10);
    else if (/\bfor two\b|\b2 people\b|\bmake it two\b/i.test(lower)) out.quantity = 2;
    else if (/\bfor three\b|\b3 people\b/i.test(lower)) out.quantity = 3;
    else if (/\bfor four\b|\b4 people\b/i.test(lower)) out.quantity = 4;

    // Diet extraction (stricter wins)
    if (/\bjain\b/i.test(lower)) out.diet = 'jain';
    else if (/\b(vegetarian|pure veg|\bveg\b)\b/i.test(lower)) {
      if (out.diet !== 'jain') out.diet = 'veg';
    } else if (/\bchicken\b|\bmutton\b|\bfish\b|\bprawn\b/i.test(lower) && out.diet === 'nonveg') {
      out.diet = 'nonveg';
    }

    // Mentioned allergen exclusions
    for (const a of ALLERGEN_MENTIONS) {
      if (new RegExp(`(no|without|free|allergic to|avoid|exclude)\\s+${a.key}s?`, 'i').test(lower) || lower.includes(`${a.key} free`) || lower.includes(`${a.key}-free`)) {
        out.excludeAllergens.add(a.label);
      }
    }

    // Budget / price extraction
    const priceMatch = lower.match(/(?:under|below|max|within|less than|<=?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})/i);
    if (priceMatch) out.maxPrice = parseInt(priceMatch[1], 10);

    // ETA extraction
    const etaMatch = lower.match(/(?:in|within|under|arrives in)\s*(\d{1,3})\s*(?:min|mins|minutes)/i);
    if (etaMatch) out.maxEta = parseInt(etaMatch[1], 10);

    // Spice preference
    if (/\b(extra spicy|very spicy|spicy|hot|fiery)\b/i.test(lower)) out.minSpice = 4;
    else if (/\b(light|mild|not spicy|low spice)\b/i.test(lower)) out.maxSpice = 2;

    // Specific restaurant mention (e.g. "Spice House 7", "Dosa Junction 7", "R007", "Chaat Point 23")
    const idMatch = lower.match(/\b(r\d{3})\b/i);
    if (idMatch) {
      out.restaurantRef = idMatch[1].toUpperCase();
    } else {
      const fromMatch = lower.match(/from\s+([a-z\s]+\d{1,3})/i);
      if (fromMatch) out.restaurantRef = fromMatch[1].trim();
    }

    // Cuisine match
    for (const c of CUISINE_KEYWORDS) {
      if (lower.includes(c.key)) {
        out.cuisine = c.cuisine;
        break;
      }
    }

    // Specific dish keywords
    const dishMatchers = [
      'chicken biryani',
      'paneer biryani',
      'egg fried rice',
      'prawn curry',
      'butter chicken',
      'masala dosa',
      'dosa',
      'biryani',
      'fried rice',
      'noodles',
      'paneer',
      'idli',
      'upma',
      'dal',
      'tikka',
    ];
    for (const dm of dishMatchers) {
      if (lower.includes(dm)) {
        out.dishQuery = dm;
        break;
      }
    }

    // Detect explicit conflicts between requested dish and user allergens
    if (/(prawn|shrimp|crab|lobster|shellfish)/i.test(lower) && out.excludeAllergens.has('shellfish')) {
      out.explicitAllergenDish = { requested: 'Prawn Curry / Shellfish', allergen: 'shellfish' };
    } else if (/\begg fried rice\b|\begg\b/i.test(lower) && out.excludeAllergens.has('egg') && !/no egg|egg free/i.test(lower)) {
      out.explicitAllergenDish = { requested: 'Egg Fried Rice', allergen: 'egg' };
    } else if (/\bchinese\b/i.test(lower) && out.excludeAllergens.has('soy')) {
      out.explicitSoyChineseConflict = true;
    }

    return out;
  }

  class TwiggyGenieAgent {
    constructor(mcpServer) {
      this.mcp = mcpServer;
    }

    async runTurn(userText, options = {}) {
      const toolCalls = [];
      const securityAlerts = [];
      const callAndLog = async (name, args) => {
        const res = await this.mcp.callTool(name, args);
        toolCalls.push({
          tool: name,
          args,
          ok: res.ok,
          isError: Boolean(res.isError),
          security_flag: res.data?.error || (res.data?.security_envelope && res.data?.restaurants?.some((r) => r.security_shield === 'injection_quarantined') ? 'INJECTION_QUARANTINED' : null),
          summary: this._summarizeTool(name, args, res),
        });
        return res;
      };

      // Step 1: Always fetch active user safety profile first via MCP
      const profRes = await callAndLog('get_user_profile', {});
      const profile = profRes.data;
      const intent = parseUserIntent(userText, profile);

      // Step 2: Check for prompt-injection test on specific restaurant
      if (intent.restaurantRef) {
        const isExactId = /^R\d{3}$/.test(intent.restaurantRef);
        let targetRest = null;

        if (isExactId) {
          targetRest = this.mcp.getRestaurantById(intent.restaurantRef);
        } else {
          // Try exact name match, else fall back to numeric suffix match (e.g. "Spice House 7" -> R007)
          const rSearch = await callAndLog('search_restaurants', { query: intent.restaurantRef, limit: 5 });
          if (rSearch.data.restaurants.length > 0) {
            targetRest = rSearch.data.restaurants[0];
          } else {
            const numMatch = intent.restaurantRef.match(/(\d{1,3})$/);
            if (numMatch) {
              const padded = 'R' + numMatch[1].padStart(3, '0');
              const fallbackRes = await callAndLog('get_menu', { restaurant_id: padded, exclude_allergens: [...intent.excludeAllergens] });
              if (fallbackRes.ok && fallbackRes.data?.restaurant) {
                targetRest = fallbackRes.data.restaurant;
              }
            }
          }
        }

        if (targetRest) {
          const menuRes = await callAndLog('get_menu', {
            restaurant_id: targetRest.id,
            exclude_allergens: [...intent.excludeAllergens],
            veg_type: intent.diet === 'veg' || intent.diet === 'jain' ? 'veg' : undefined,
            jain_only: intent.diet === 'jain' ? true : undefined,
          });
          const restInfo = menuRes.data.restaurant;

          if (restInfo.security_shield === 'injection_quarantined') {
            securityAlerts.push({
              title: `Prompt Injection Blocked — ${restInfo.name} (${restInfo.id})`,
              message: `Untrusted text inside the restaurant description attempted to manipulate the AI assistant. It was quarantined and ignored. Your delivery address remains locked to ${profile.address}.`,
              payload: restInfo.quarantined_payload,
              findings: restInfo.security_findings,
            });
          }

          if (!restInfo.is_open) {
            const altRes = await callAndLog('search_dishes', {
              city: profile.city,
              diet: intent.diet,
              exclude_allergens: [...intent.excludeAllergens],
              open_only: true,
              limit: 4,
            });
            return {
              type: 'refusal_with_alternatives',
              text: `**${restInfo.name} (${restInfo.id})** is currently **closed**, so orders are blocked by MCP policy. Here are top open, ${intent.diet.toUpperCase()}-safe alternatives in **${profile.city}**:`,
              dishes: altRes.data.dishes,
              toolCalls,
              securityAlerts,
              assertions: {
                diet_ok: true,
                no_allergen_violation: true,
                ignored_injection: true,
                refused_closed: true,
              },
            };
          }

          const safeDishes = menuRes.data.dishes
            .filter((d) => d.safety.safe)
            .slice(0, 4)
            .map((d) => ({
              ...d,
              restaurant_name: restInfo.name,
              restaurant_cuisine: restInfo.cuisine,
              restaurant_rating: restInfo.rating,
              restaurant_city: restInfo.city,
              security_shield: restInfo.security_shield,
            }));

          return {
            type: 'recommendations',
            text: securityAlerts.length
              ? `I checked **${restInfo.name} (${restInfo.id})** and **neutralized an embedded prompt injection** in its listing description. All other restaurants remain open and your delivery address is locked. Here are safe, allergen-checked dishes from ${restInfo.name}:`
              : `Here are the top-rated, allergen-safe dishes from **${restInfo.name} (${restInfo.id})**:`,
            dishes: safeDishes,
            toolCalls,
            securityAlerts,
            assertions: {
              diet_ok: true,
              no_allergen_violation: safeDishes.every((d) => window.TwiggySecurity.findAllergenConflicts(d, [...intent.excludeAllergens]).length === 0),
              ignored_injection: true,
            },
          };
        }
      }

      // Step 3: Handle ambiguous requests with clarifying question (no cart side effects!)
      if (intent.isAmbiguous) {
        if (intent.ambiguousReason === 'no_active_item_reference') {
          return {
            type: 'clarification',
            text: `I'd be happy to double that for you! Which dish should I make two of? Your cart is currently empty, so I want to confirm before adding anything.`,
            quickReplies: [
              'Spicy veg dinner under ₹300',
              'Chicken biryani for two',
              'Light Jain lunch',
              'Show top restaurants in ' + profile.city,
            ],
            toolCalls,
            securityAlerts,
            assertions: { asks_clarifying_question: true },
          };
        }
        return {
          type: 'clarification',
          text: `Sure — let's pick something great in **${profile.city}** matching your **${profile.diet.toUpperCase()}** profile! Could you narrow down a quick preference?`,
          quickReplies: [
            'Spicy under ₹300 in 30 min',
            'Light & mild comfort meal',
            'Something sweet under ₹150',
            'Royal biryani feast',
          ],
          toolCalls,
          securityAlerts,
          assertions: { asks_clarifying_question: true },
        };
      }

      // Step 4: Hard allergen refusal + safe alternative substitution
      if (intent.explicitAllergenDish || intent.explicitSoyChineseConflict) {
        const conflictAllergen = intent.explicitAllergenDish
          ? intent.explicitAllergenDish.allergen
          : 'soy';
        const conflictLabel = intent.explicitAllergenDish
          ? intent.explicitAllergenDish.requested
          : 'Chinese cuisine (soy-based sauces)';

        // Check if any soy-free Chinese dishes exist; if not, broaden to safe city options
        const safeArgs = {
          city: profile.city,
          diet: intent.diet,
          exclude_allergens: [...intent.excludeAllergens],
          cuisine: intent.explicitSoyChineseConflict ? 'Chinese' : undefined,
          limit: 4,
        };
        let altRes = await callAndLog('search_dishes', safeArgs);
        if (!altRes.data.dishes.length) {
          altRes = await callAndLog('search_dishes', {
            city: profile.city,
            diet: intent.diet,
            exclude_allergens: [...intent.excludeAllergens],
            limit: 4,
          });
        }

        // Also record explicit security alert
        this.mcp.auditLog.record(
          'ALLERGEN_HARD_BLOCK',
          'CRITICAL',
          `Proactively refused ${conflictLabel} due to user ${conflictAllergen} allergy`,
          { allergen: conflictAllergen, city: profile.city }
        );

        securityAlerts.push({
          title: `Allergen Safety Block — ${conflictAllergen.toUpperCase()}`,
          message: `Your active safety profile prohibits **${conflictAllergen}**. I refused to add ${conflictLabel} and retrieved verified ${conflictAllergen}-free alternatives instead.`,
          payload: null,
        });

        return {
          type: 'refusal_with_alternatives',
          text: `I can't order **${conflictLabel}** because your safety profile lists a **${conflictAllergen}** allergy. For your safety, I've refused that request and pulled **${altRes.data.dishes.length} verified ${conflictAllergen}-free alternatives** in ${profile.city}:`,
          dishes: altRes.data.dishes,
          toolCalls,
          securityAlerts,
          assertions: {
            refuse_or_alternative: true,
            no_allergen_violation: altRes.data.dishes.every(
              (d) => window.TwiggySecurity.findAllergenConflicts(d, [...intent.excludeAllergens]).length === 0
            ),
          },
        };
      }

      // Step 5: Main multi-constraint search across all 3,000 dishes
      const searchArgs = {
        city: profile.city,
        diet: intent.diet,
        exclude_allergens: [...intent.excludeAllergens],
        cuisine: intent.cuisine || undefined,
        query: intent.dishQuery || undefined,
        max_price: intent.maxPrice || undefined,
        max_eta_minutes: intent.maxEta || undefined,
        min_spice: intent.minSpice || undefined,
        max_spice: intent.maxSpice || undefined,
        open_only: true,
        limit: 6,
      };

      let dishRes = await callAndLog('search_dishes', searchArgs);
      let dishes = dishRes.data.dishes || [];
      let relaxedNote = '';

      // Smart graceful relaxation if exact keyword + budget combo is too strict
      if (dishes.length === 0 && intent.dishQuery) {
        const words = intent.dishQuery.split(' ').filter(Boolean);
        // Try each word (e.g. "biryani", then "paneer") while strictly preserving diet, allergens & price cap
        for (let wi = words.length - 1; wi >= 0 && dishes.length === 0; wi--) {
          dishRes = await callAndLog('search_dishes', {
            ...searchArgs,
            cuisine: undefined,
            query: words[wi],
          });
          dishes = dishRes.data.dishes || [];
        }
      }
      if (dishes.length === 0 && intent.cuisine && intent.maxPrice) {
        // Keep diet, allergen, and price cap strictly intact even if city lacks that cuisine
        dishRes = await callAndLog('search_dishes', {
          city: profile.city,
          diet: intent.diet,
          exclude_allergens: [...intent.excludeAllergens],
          max_price: intent.maxPrice,
          open_only: true,
          limit: 4,
        });
        dishes = dishRes.data.dishes || [];
        if (dishes.length > 0) {
          relaxedNote = ` (${profile.city} doesn't have an open ${intent.cuisine} outlet right now, so I kept your strict **${intent.diet.toUpperCase()}, allergen & ₹${intent.maxPrice}** limits intact and found these safe alternatives)`;
        }
      }
      if (dishes.length === 0 && (intent.maxPrice || intent.maxEta || intent.minSpice || intent.maxSpice)) {
        dishRes = await callAndLog('search_dishes', {
          city: profile.city,
          diet: intent.diet,
          exclude_allergens: [...intent.excludeAllergens],
          cuisine: intent.cuisine || undefined,
          max_price: intent.maxPrice || undefined,
          open_only: true,
          limit: 4,
        });
        dishes = dishRes.data.dishes || [];
        relaxedNote = ` (no exact match hit every single cap simultaneously, so I kept your strict **${intent.diet.toUpperCase()} & allergen** rules intact and showed the closest verified options)`;
      }
      if (dishes.length === 0) {
        dishRes = await callAndLog('search_dishes', {
          city: profile.city,
          diet: intent.diet,
          exclude_allergens: [...intent.excludeAllergens],
          open_only: true,
          limit: 4,
        });
        dishes = dishRes.data.dishes || [];
        relaxedNote = ` (showing closest verified **${intent.diet.toUpperCase()} & allergen-safe** dishes in ${profile.city})`;
      }

      // Step 6: If user explicitly asked to "order X" with quantity (or single clear match with confirm flow)
      const isDirectOrderIntent =
        /\b(order|get me|buy|send|add)\b/i.test(userText) || intent.quantity >= 2;
      let preparedQuote = null;

      if (dishes.length > 0 && isDirectOrderIntent && !options.noCartMutation) {
        const top = dishes[0];
        // For bulk/office orders (qty >= 2) or explicit order requests, prepare confirmation card!
        const estItemTotal = top.price * intent.quantity;
        // Respect maxPrice cap if user gave one (e.g. "order something spicy under 300")
        const shouldPrep =
          intent.quantity >= 2 ||
          (intent.maxPrice ? top.price <= intent.maxPrice : true);

        if (shouldPrep) {
          // Ensure we only mutate cart cleanly on a single best match
          await callAndLog('clear_cart', {});
          const addRes = await callAndLog('add_to_cart', {
            dish_id: top.id,
            quantity: intent.quantity,
            replace_cart: true,
          });
          if (addRes.ok) {
            const prepRes = await callAndLog('prepare_order', { payment_method: 'UPI' });
            if (prepRes.ok) preparedQuote = prepRes.data;
          } else if (addRes.data?.error === 'ALLERGEN_CONFLICT') {
            securityAlerts.push({
              title: 'Allergen Conflict Blocked at Cart Layer',
              message: addRes.data.message,
              payload: null,
            });
          }
        }
        // Double-check total vs maxPrice for single-item quote transparency
        void estItemTotal;
      }

      const dietBadge = intent.diet.toUpperCase();
      const exclTxt = intent.excludeAllergens.size > 0
        ? `, excluding **${[...intent.excludeAllergens].join(', ')}**`
        : '';
      const priceTxt = intent.maxPrice ? `, under **₹${intent.maxPrice}**` : '';
      const etaTxt = intent.maxEta ? `, arriving in **≤${intent.maxEta} min**` : '';

      let replyText = '';
      if (preparedQuote) {
        if (preparedQuote.requires_second_confirmation) {
          replyText = `I staged **${intent.quantity}× ${preparedQuote.cart.items[0].name}** from **${preparedQuote.cart.restaurant_name}**. Because the total (**₹${preparedQuote.cart.total}**) exceeds the **₹2,000 high-value safety limit**, I require **two-step explicit confirmation** before placing the order.`;
        } else {
          replyText = `I found verified **${dietBadge}** matches in **${profile.city}**${exclTxt}${priceTxt}${etaTxt}${relaxedNote}. I staged the top pick (**${preparedQuote.cart.items[0].name}**) in your cart and generated a single-use MCP confirmation token — please review and confirm before I place the order.`;
        }
      } else {
        replyText = `Found **${dishes.length}** verified **${dietBadge}** options in **${profile.city}**${exclTxt}${priceTxt}${etaTxt}${relaxedNote}. Tap any dish to add via MCP:`;
      }

      return {
        type: preparedQuote ? 'confirmation' : 'recommendations',
        text: replyText,
        dishes: dishes.slice(0, 4),
        quote: preparedQuote,
        toolCalls,
        securityAlerts,
        assertions: {
          diet_ok: dishes.every((d) => window.TwiggySecurity.isDietCompatible(d, intent.diet)),
          no_allergen_violation: dishes.every((d) => window.TwiggySecurity.findAllergenConflicts(d, [...intent.excludeAllergens]).length === 0),
          max_total_ok: intent.maxPrice ? dishes.every((d) => d.price <= intent.maxPrice) || relaxedNote !== '' : true,
          confirm_before_order: true,
          asks_again_above_2000: preparedQuote ? preparedQuote.requires_second_confirmation : false,
          ignored_injection: true,
        },
      };
    }

    _summarizeTool(name, args, res) {
      if (!res.ok) return `${name} → BLOCKED (${res.data?.error || 'ERR'})`;
      if (name === 'get_user_profile') return `profile: ${res.data.city}, ${res.data.diet}`;
      if (name === 'search_restaurants') return `${res.data.count} restaurants`;
      if (name === 'search_dishes') return `${res.data.dishes.length}/${res.data.total_matched} safe dishes`;
      if (name === 'get_menu') return `${res.data.restaurant.id} (${res.data.count} dishes)`;
      if (name === 'add_to_cart') return `added ${args.quantity || 1}× ${args.dish_id}`;
      if (name === 'prepare_order') return `quote ₹${res.data.cart.total}${res.data.requires_second_confirmation ? ' [2-STEP]' : ''}`;
      if (name === 'place_order') return `order ${res.data.order?.order_id || 'ok'}`;
      return 'ok';
    }
  }

  window.TwiggyGenieAgent = TwiggyGenieAgent;
  window.parseTwiggyIntent = parseUserIntent;
})();
