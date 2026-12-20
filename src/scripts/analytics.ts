// Load Google's tag only after opt-in, and only on the client's live website.
const id = "G-HPJS02Y2KJ";
const domain = "hancockplasteringpainting.co.uk";
const choiceKey = "hp.analytics.v1";
const pendingKey = "hp.enquiry.pending";
const methods = new Map<string, string>([
  ["hq-form", "quote_form"],
  ["contact-form", "contact_form"],
]);
const lifetime = 180 * 24 * 60 * 60;

type Choice = "yes" | "no" | null;
type AnalyticsWindow = Window & {
  dataLayer?: IArguments[];
  gtag?: (...args: unknown[]) => void;
} & Partial<Record<`ga-disable-${typeof id}`, boolean>>;

function getChoice(): Choice {
  try {
    const stored = JSON.parse(localStorage.getItem(choiceKey) || "null");
    if (stored && stored.until > Date.now() && ["yes", "no"].includes(stored.value)) {
      return stored.value;
    }
    if (stored) localStorage.removeItem(choiceKey);
  } catch { /* Treat missing or blocked storage as no permission. */ }
  return null;
}

function clearCookies() {
  for (const name of ["_ga", "_ga_" + id.slice(2)]) {
    for (const scope of ["", "; Domain=" + domain]) {
      document.cookie = name + "=; Max-Age=0; Path=/; SameSite=Lax; Secure" + scope;
    }
  }
}

function referral() {
  try {
    const from = new URL(document.referrer);
    if (["formsubmit.co", domain, "www." + domain].includes(from.hostname)) return "";
    return /^https?:$/.test(from.protocol) ? from.origin + "/" : "";
  } catch { return ""; }
}

export function initAnalytics() {
  const panel = document.querySelector<HTMLElement>("#analytics-choice");
  const settings = document.querySelector<HTMLButtonElement>("#cookie-settings");
  if (!panel || !settings) return;
  const live = location.origin === "https://" + domain || location.origin === "https://www." + domain;
  const ga: AnalyticsWindow = window;
  const disabled = `ga-disable-${id}` as const;
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  // Use the static page URL to keep search strings, fragments and unknown paths private.
  const safePage = canonical?.href.split(/[?#]/)[0] || "https://" + domain + "/";
  // Preserve only recognised, non-personal Business Profile campaign codes.
  const incoming = new URLSearchParams(location.search);
  const isProfile = incoming.get("utm_source") === "google"
    && incoming.get("utm_medium") === "organic"
    && /^(gbp|gmb|google_business_profile|googlebusinessprofile|google-maps)$/i.test(incoming.get("utm_campaign") || "");
  const path = new URL(safePage).pathname.replace(/\/$/, "") || "/";
  let enabled = false;
  let loaded = false;

  function emit(event: string, details: Record<string, string> = {}) {
    if (!enabled) return;
    ga.gtag?.("event", event, { send_to: id, page_path: path, ...details });
  }

  function enable() {
    if (!live || enabled) return;
    enabled = true;
    ga[disabled] = false;
    if (!loaded) {
      loaded = true;
      ga.dataLayer = ga.dataLayer || [];
      ga.gtag = function (..._args: unknown[]) { ga.dataLayer!.push(arguments); };
      ga.gtag("consent", "default", {
        ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
        analytics_storage: "granted",
      });
      ga.gtag("js", new Date());
      // Set the privacy and URL overrides before Google's automatic first hit.
      ga.gtag("set", {
        page_location: safePage, page_referrer: referral(),
        ...(isProfile ? { campaign_source: "google", campaign_medium: "organic",
          campaign_name: incoming.get("utm_campaign") } : {}),
        cookie_expires: lifetime, cookie_update: false,
        allow_google_signals: false, allow_ad_personalization_signals: false,
        page_name: panel?.dataset.pageName || path,
        content_group: panel?.dataset.pageType || undefined,
      });
      // One configuration per document. The Google tag supplies the page view.
      ga.gtag("config", id);
      const script = document.createElement("script");
      script.async = true;
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
      document.head.appendChild(script);
    } else {
      ga.gtag?.("consent", "update", { analytics_storage: "granted" });
    }
  }

  function apply(value: Choice) {
    panel!.hidden = value !== null;
    settings!.setAttribute("aria-expanded", String(!panel!.hidden));
    if (value === "yes") return enable();
    if (enabled || value === "no") {
      if (live) {
        ga[disabled] = true;
        if (enabled) ga.gtag?.("consent", "update", { analytics_storage: "denied" });
        if (document.cookie.split(";").some(c => /^_ga(?:_|=)/.test(c.trim()))) clearCookies();
      }
      enabled = false;
      try { sessionStorage.removeItem(pendingKey); } catch { /* No persistent state. */ }
    }
  }

  settings.hidden = false;
  // Keep the floating WhatsApp link clear of the consent panel on small screens.
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(([entry]) => {
      const height = entry.target.getBoundingClientRect().height;
      document.documentElement.style.setProperty("--choice-height", height + "px");
    }).observe(panel);
  }
  settings.addEventListener("click", () => {
    panel.hidden = false;
    settings.setAttribute("aria-expanded", "true");
    panel.querySelector("button")?.focus({ preventScroll: true });
  });
  for (const button of panel.querySelectorAll<HTMLButtonElement>("[data-choice]")) {
    button.addEventListener("click", () => {
      const value = button.dataset.choice === "yes" ? "yes" : "no";
      try {
        localStorage.setItem(choiceKey, JSON.stringify({ value, until: Date.now() + lifetime * 1000 }));
      } catch { /* A choice still works for this page if the browser blocks storage. */ }
      apply(value);
      const bounds = settings.getBoundingClientRect();
      if (bounds.top < innerHeight && bounds.bottom > 0) settings.focus({ preventScroll: true });
    });
  }
  window.addEventListener("storage", event => {
    if (event.key === choiceKey || event.key === null) apply(getChoice());
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      apply(getChoice());
      try { sessionStorage.removeItem(pendingKey); } catch { /* Storage blocked. */ }
    }
  });
  apply(getChoice());

  document.addEventListener("click", event => {
    if (!enabled || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>("a[href]");
    if (!link) return;
    const position = link.closest(".wa-btn") || link.closest("#whatsapp-trigger") ? "floating_button"
      : link.closest("nav") ? "header" : link.closest("footer") ? "footer" : link.closest("#main-nav") ? "header"
      : link.closest("#mobile-menu") ? "mobile_menu" : link.closest(".wa-fab") ? "floating_button"
      : link.closest("header") ? "hero" : "body";
    const placement = { link_location: position, link_position: position };
    if (link.protocol === "tel:") emit("call_click", placement);
    else if (link.protocol === "mailto:") emit("email_click", placement);
    else if (["wa.me", "api.whatsapp.com", "web.whatsapp.com"].includes(link.hostname)) {
      emit("whatsapp_click", placement);
    } else if (link.origin === location.origin && link.getAttribute("href")?.startsWith("/")) {
      if (/^\/contact\/?$/.test(link.pathname)) emit("quote_cta_click", placement);
      else if (!link.pathname.startsWith("/uploads/")) emit("internal_click", placement);
    }
  }, true);

  if (panel.dataset.pageType === "blog") {
    const onScroll = () => {
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      if (enabled && scrollable > 0 && window.scrollY / scrollable >= .75) {
        emit("article_read");
        window.removeEventListener("scroll", onScroll);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  // Both forms use the same FormSubmit success redirect. Tag only its fragment,
  // leaving the POST target and all customer-entered fields alone.
  const started = new WeakSet<HTMLFormElement>();
  document.addEventListener("input", event => {
    if (!enabled || !(event.target instanceof Element)) return;
    const form = event.target.closest("form");
    if (!form || !methods.has(form.id) || started.has(form)) return;
    started.add(form);
    emit("enquiry_start", { form_id: form.id });
  });
  document.addEventListener("submit", event => {
    if (!enabled || event.defaultPrevented || !(event.target instanceof HTMLFormElement)) return;
    const form = event.target;
    const method = methods.get(form.id);
    if (!method || form.method !== "post" || new URL(form.action).origin !== "https://formsubmit.co") return;
    const next = form.querySelector<HTMLInputElement>('input[type="hidden"][name="_next"]');
    if (!next || next.value.split("#")[0] !== "https://" + domain + "/thank-you/") return;
    if (form.querySelector<HTMLInputElement>('input[name="_honey"]')?.value) return;
    emit("form_submit_attempt", { form_id: form.id, method });
    try {
      sessionStorage.setItem(pendingKey, JSON.stringify({ method, at: Date.now() }));
      next.value = "https://" + domain + "/thank-you/#submitted";
    } catch { /* Delivery still works without attribution. */ }
  });
  if (live) {
    try {
      const value = sessionStorage.getItem(pendingKey);
      sessionStorage.removeItem(pendingKey);
      if (enabled && path === "/thank-you" && location.hash === "#submitted" && value) {
        const { method, at } = JSON.parse(value);
        const age = Date.now() - at;
        if (age >= 0 && age < 15 * 60 * 1000 && [...methods.values()].includes(method)) {
          const formId = [...methods].find(([, type]) => type === method)?.[0];
          if (formId) emit("generate_lead", { method, form_id: formId });
        }
      }
    } catch { /* Never infer an enquiry from the thank-you URL alone. */ }
  }
}
