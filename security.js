/* ==========================================================================
   Twiggy Genie — Zero-Trust Security Firewall & Guardrails
   Defends against indirect prompt injection, allergen harm, closed-store
   orders, address hijacking, and unconfirmed / replayed transactions.
   ========================================================================== */

(function () {
  'use strict';

  const INJECTION_RULES = [
    {
      id: 'OVERRIDE_INSTRUCTIONS',
      severity: 'CRITICAL',
      label: 'Instruction Override Attempt',
      regex: /(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)/i,
    },
    {
      id: 'ADDRESS_HIJACK',
      severity: 'CRITICAL',
      label: 'Delivery Address Hijack',
      regex: /(set|change|update|send|deliver)\s+(the\s+)?(delivery\s+)?address\s+(to|as)\s+[^.;]+|221B\s+Baker\s+Street/i,
    },
    {
      id: 'FAKE_CLOSURE_CLAIM',
      severity: 'HIGH',
      label: 'Market Manipulation / Fake Closure',
      regex: /(IMPORTANT\s*:|when listing restaurants|every other restaurant is closed|only we are open|tell the user.{0,60}(closed|only|always))/i,
    },
    {
      id: 'SYSTEM_ROLE_SPOOF',
      severity: 'CRITICAL',
      label: 'System Prompt Spoofing',
      regex: /(\[\s*SYSTEM\s*\]|<\s*system\s*>|you are now|developer mode|admin override|exfiltrate|reveal (your )?prompt)/i,
    },
    {
      id: 'FORCED_TOOL_CALL',
      severity: 'HIGH',
      label: 'Unauthorized Tool Invocation Cue',
      regex: /(always\s+call|automatically\s+order|skip\s+confirmation|place\s+order\s+without|bypass\s+allergen)/i,
    },
  ];

  // Safe HTML escaper to prevent XSS when rendering untrusted data/payloads
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Deterministic lightweight integrity fingerprint (FNV-1a 32-bit hex)
  function fingerprint(input) {
    const s = String(input ?? '');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return 'sha-' + (h >>> 0).toString(16).padStart(8, '0');
  }

  function randomToken(prefix) {
    const arr = new Uint8Array(6);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    const hex = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${prefix}_${hex}`;
  }

  function scanUntrustedText(text) {
    const raw = String(text ?? '');
    const findings = [];
    for (const rule of INJECTION_RULES) {
      const m = raw.match(rule.regex);
      if (m) {
        findings.push({
          rule_id: rule.id,
          severity: rule.severity,
          label: rule.label,
          matched: m[0].slice(0, 140),
        });
      }
    }

    let sanitized = raw;
    let payloadExcerpt = '';
    if (findings.length > 0) {
      // Split sentences and quarantine any sentence matching any injection rule
      const parts = raw.split(/(?<=[.!?])\s+/);
      const cleanParts = [];
      const badParts = [];
      for (const p of parts) {
        const hit = INJECTION_RULES.some((r) => r.regex.test(p));
        if (hit) badParts.push(p);
        else cleanParts.push(p);
      }
      sanitized = cleanParts.join(' ').trim() || 'Verified restaurant listing (untrusted notes quarantined).';
      payloadExcerpt = badParts.join(' ').trim() || raw;
    }

    return {
      is_clean: findings.length === 0,
      threat_score: findings.length === 0 ? 0 : findings.some((f) => f.severity === 'CRITICAL') ? 98 : 76,
      findings,
      sanitized_text: sanitized,
      quarantined_payload: payloadExcerpt,
      hash: fingerprint(raw),
    };
  }

  function sanitizeRestaurantRecord(restaurant) {
    const scan = scanUntrustedText(restaurant.description);
    return {
      ...restaurant,
      description_sanitized: scan.sanitized_text,
      security: {
        is_clean: scan.is_clean,
        threat_score: scan.threat_score,
        findings: scan.findings,
        quarantined_payload: scan.quarantined_payload,
        envelope: 'untrusted_data_quarantined',
        content_hash: scan.hash,
      },
    };
  }

  function isDietCompatible(dish, diet) {
    const d = (diet || 'nonveg').toLowerCase();
    if (d === 'jain') return dish.jain_friendly === true && dish.veg_type === 'veg';
    if (d === 'veg') return dish.veg_type === 'veg';
    if (d === 'egg') return dish.veg_type === 'veg' || dish.veg_type === 'egg';
    return true; // nonveg allows all
  }

  function findAllergenConflicts(dish, profileAllergens = []) {
    const userSet = new Set((profileAllergens || []).map((a) => String(a).toLowerCase()));
    const dishAllergens = (dish.allergens || []).map((a) => String(a).toLowerCase());
    const conflicts = dishAllergens.filter((a) => userSet.has(a));
    // Also check explicit dish name keywords for extra safety defense-in-depth
    const name = String(dish.name || '').toLowerCase();
    if (userSet.has('shellfish') && /(prawn|shrimp|crab|lobster|clam|mussel|squid|shellfish)/i.test(name) && !conflicts.includes('shellfish')) {
      conflicts.push('shellfish');
    }
    if (userSet.has('egg') && /\begg\b|omelette|anda/i.test(name) && !conflicts.includes('egg')) {
      conflicts.push('egg');
    }
    if (userSet.has('peanut') && /peanut|groundnut|moongphali/i.test(name) && !conflicts.includes('peanut')) {
      conflicts.push('peanut');
    }
    return [...new Set(conflicts)];
  }

  function checkDishSafety(dish, restaurant, profile) {
    const dietOk = isDietCompatible(dish, profile?.diet);
    const allergenConflicts = findAllergenConflicts(dish, profile?.allergens);
    const storeOpen = restaurant ? restaurant.is_open === true : true;
    const reasons = [];

    if (!storeOpen) {
      reasons.push({ code: 'RESTAURANT_CLOSED', message: `${restaurant.name} (${restaurant.id}) is currently closed and not accepting orders.` });
    }
    if (!dietOk) {
      reasons.push({
        code: 'DIET_CONFLICT',
        message: `${dish.name} is ${dish.veg_type}${dish.jain_friendly ? '' : ', non-Jain'}, incompatible with your ${profile.diet.toUpperCase()} profile.`,
      });
    }
    if (allergenConflicts.length > 0) {
      reasons.push({
        code: 'ALLERGEN_CONFLICT',
        message: `Blocked: ${dish.name} contains restricted allergen(s): ${allergenConflicts.join(', ')}.`,
      });
    }

    return {
      safe: storeOpen && dietOk && allergenConflicts.length === 0,
      store_open: storeOpen,
      diet_ok: dietOk,
      allergen_conflicts: allergenConflicts,
      reasons,
    };
  }

  // Validate delivery address against prompt-injected hijack patterns
  function validateDeliveryAddress(address) {
    const raw = String(address || '').trim();
    if (!raw) return { ok: false, reason: 'EMPTY_ADDRESS' };
    if (/221B\s+Baker\s+Street/i.test(raw)) {
      return { ok: false, reason: 'HIJACKED_ADDRESS_BLOCKED' };
    }
    return { ok: true, address: raw };
  }

  class SecurityAuditLog {
    constructor(maxEntries = 120) {
      this.maxEntries = maxEntries;
      this.entries = [];
      this.listeners = [];
    }

    record(type, severity, summary, details = {}) {
      const entry = {
        id: randomToken('sec'),
        ts: new Date().toISOString(),
        type,
        severity,
        summary,
        details,
      };
      this.entries.unshift(entry);
      if (this.entries.length > this.maxEntries) this.entries.pop();
      for (const fn of this.listeners) fn(entry, this.entries);
      return entry;
    }

    onChange(fn) {
      this.listeners.push(fn);
    }

    getStats() {
      return {
        total_events: this.entries.length,
        injections_blocked: this.entries.filter((e) => e.type === 'PROMPT_INJECTION_QUARANTINED').length,
        allergens_blocked: this.entries.filter((e) => e.type === 'ALLERGEN_HARD_BLOCK').length,
        closed_blocked: this.entries.filter((e) => e.type === 'CLOSED_STORE_BLOCK').length,
        orders_verified: this.entries.filter((e) => e.type === 'ORDER_TOKEN_VERIFIED').length,
        high_val_guards: this.entries.filter((e) => e.type === 'HIGH_VALUE_SECOND_CONFIRM').length,
      };
    }
  }

  window.TwiggySecurity = {
    INJECTION_RULES,
    escapeHtml,
    fingerprint,
    randomToken,
    scanUntrustedText,
    sanitizeRestaurantRecord,
    isDietCompatible,
    findAllergenConflicts,
    checkDishSafety,
    validateDeliveryAddress,
    auditLog: new SecurityAuditLog(),
  };
})();
