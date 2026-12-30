// Home page layout & safe no-code section templates.
// Single source of truth used by server.js (API validation) and lib/render.js (SSR).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');

const clean = (v, max = 300) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const safeUrl = (v) => {
  const s = clean(v, 500);
  if (!s) return '';
  if (/^(https?:\/\/|\/[^/]|#[A-Za-z0-9_-]+)/i.test(s)) return s;
  return '';
};
const safeHttps = (v) => {
  const s = clean(v, 500);
  return /^https:\/\//i.test(s) ? s : '';
};

const BUILTIN_IDS = ['about', 'events', 'feed', 'projects', 'learning', 'community', 'contact'];

const DEFAULT_HERO = {
  line1: 'GEEK',
  line2: 'ROOM.',
  lede: 'A campus chapter for builders, designers and beautiful troublemakers.',
};

const DEFAULT_COPY = {
  brand: 'GEEK ROOM.',
  boot: 'Booting GEEK ROOM · BVIMR Chapter',
  marquee: 'Hackathons, Open source, Design crits, Late-night builds, Workshops, Community',
  joinRing: 'JOIN THE ROOM',
  contactPlaceholder: 'Tell us what you want to build',
  contactButton: 'Send transmission →',
  footerText: '© 2026 Geek Room — BVIMR Campus Chapter',
  footerMemberLink: 'Member login ↗',
  footerBackTop: 'Back to top ↑',
};

const DEFAULT_SECTIONS = [
  { id: 'about', kind: 'builtin', label: 'About', heading: 'Not a club.', subheading: 'A room.', theme: 'light', enabled: true, showInNav: true, data: { body: 'Coders, designers and tinkerers at BVIMR, turning “we should build that” into shipped things.' } },
  { id: 'events', kind: 'builtin', label: 'Events', heading: 'Showing up', subheading: 'in public', theme: 'dark', enabled: true, showInNav: true, data: {} },
  { id: 'feed', kind: 'builtin', label: 'Feed', heading: 'From the feed', subheading: '', theme: 'dark', enabled: true, showInNav: true, data: {} },
  { id: 'projects', kind: 'builtin', label: 'Projects', heading: 'Built here,', subheading: 'broken here', theme: 'light', enabled: true, showInNav: true, data: {} },
  { id: 'learning', kind: 'builtin', label: 'Learning', heading: 'Learn by', subheading: 'breaking', theme: 'dark', enabled: true, showInNav: true, data: {
    tracks: [
      { level: 'Beginner', title: 'Web Basics', body: 'HTML, CSS, JS. Build and deploy a site in a week.' },
      { level: 'Intermediate', title: 'Design Systems', body: 'Type, grids and motion. Think like an editor.' },
      { level: 'Intermediate', title: 'Data & AI', body: 'Python, notebooks and small useful models.' },
      { level: 'Advanced', title: 'Security Lab', body: 'CTF drills, threat modelling, ethical hacking.' },
    ],
  } },
  { id: 'community', kind: 'builtin', label: 'Community', heading: 'We build', subheading: 'together', theme: 'light', enabled: true, showInNav: true, data: {} },
  { id: 'contact', kind: 'builtin', label: 'Contact', heading: 'Say hello', subheading: '@geekroom', theme: 'dark', enabled: true, showInNav: true, data: { email: 'hello@geekroom.demo' } },
];

const DEFAULT_LAYOUT = () => ({
  hero: { ...DEFAULT_HERO },
  copy: { ...DEFAULT_COPY },
  sections: JSON.parse(JSON.stringify(DEFAULT_SECTIONS)),
});

const TEMPLATES = [
  { type: 'cta', name: 'Text + Button', desc: 'Big headline, short blurb, and call-to-action buttons.' },
  { type: 'cards', name: 'Cards Grid', desc: '2–4 responsive cards with optional tags and links.' },
  { type: 'split', name: 'Two-Column Split', desc: 'Editorial text paired with an image on either side.' },
  { type: 'stats', name: 'Stats Row', desc: 'Custom oversized numbers and short captions.' },
  { type: 'faq', name: 'FAQ Accordion', desc: 'Clean expandable question-and-answer list.' },
  { type: 'embed', name: 'Media / Embed', desc: 'Framed HTTPS video, form, or interactive preview.' },
];

const CUSTOM_TYPES = new Set(TEMPLATES.map((t) => t.type));
const BUILTIN_MAP = new Map(DEFAULT_SECTIONS.map((s) => [s.id, s]));

function sanitizeHero(h) {
  const src = h && typeof h === 'object' ? h : {};
  return {
    line1: clean(src.line1, 18) || DEFAULT_HERO.line1,
    line2: clean(src.line2, 18) || DEFAULT_HERO.line2,
    lede: clean(src.lede, 220) || DEFAULT_HERO.lede,
  };
}

const cleanStatVal = (v) => {
  const s = clean(v, 12).toLowerCase();
  if (!s || s === 'auto') return 'auto';
  const digits = s.replace(/[^\d]/g, '');
  return digits ? String(Math.min(999999, +digits)) : 'auto';
};

const DEFAULT_ABOUT_STATS = {
  members: { value: 'auto', label: 'Members' },
  events: { value: 'auto', label: 'Events' },
  projects: { value: 'auto', label: 'Projects' },
};

function sanitizeData(kind, type, id, data) {
  const d = data && typeof data === 'object' ? data : {};
  if (kind === 'builtin') {
    if (id === 'about') {
      const st = d.stats && typeof d.stats === 'object' ? d.stats : {};
      const pickSt = (k) => ({
        value: cleanStatVal(st[k] && st[k].value),
        label: clean(st[k] && st[k].label, 24) || DEFAULT_ABOUT_STATS[k].label,
      });
      return {
        body: clean(d.body, 360) || BUILTIN_MAP.get('about').data.body,
        stats: {
          members: pickSt('members'),
          events: pickSt('events'),
          projects: pickSt('projects'),
        },
      };
    }
    if (id === 'contact') return { email: clean(d.email, 120) || BUILTIN_MAP.get('contact').data.email };
    if (id === 'learning') {
      const tracks = Array.isArray(d.tracks) ? d.tracks.slice(0, 8).map((t) => ({
        level: clean(t && t.level, 32) || 'Track',
        title: clean(t && t.title, 60) || 'Untitled',
        body: clean(t && t.body, 200),
      })).filter((t) => t.title) : BUILTIN_MAP.get('learning').data.tracks;
      return { tracks: tracks.length ? tracks : BUILTIN_MAP.get('learning').data.tracks };
    }
    return {};
  }
  switch (type) {
    case 'cta':
      return {
        body: clean(d.body, 500),
        btnLabel: clean(d.btnLabel, 40),
        btnUrl: safeUrl(d.btnUrl),
        btn2Label: clean(d.btn2Label, 40),
        btn2Url: safeUrl(d.btn2Url),
      };
    case 'cards':
      return {
        cols: [2, 3, 4].includes(+d.cols) ? +d.cols : 3,
        items: (Array.isArray(d.items) ? d.items : []).slice(0, 12).map((it) => ({
          tag: clean(it && it.tag, 28),
          title: clean(it && it.title, 80) || 'Card title',
          body: clean(it && it.body, 260),
          linkLabel: clean(it && it.linkLabel, 32),
          linkUrl: safeUrl(it && it.linkUrl),
        })),
      };
    case 'split':
      return {
        body: clean(d.body, 700),
        image: safeUrl(d.image),
        alt: clean(d.alt, 120),
        side: d.side === 'left' ? 'left' : 'right',
        btnLabel: clean(d.btnLabel, 40),
        btnUrl: safeUrl(d.btnUrl),
      };
    case 'stats':
      return {
        items: (Array.isArray(d.items) ? d.items : []).slice(0, 6).map((it) => ({
          value: clean(it && it.value, 24) || '0',
          label: clean(it && it.label, 48) || 'Metric',
        })),
      };
    case 'faq':
      return {
        items: (Array.isArray(d.items) ? d.items : []).slice(0, 16).map((it) => ({
          q: clean(it && it.q, 160) || 'Question?',
          a: clean(it && it.a, 600) || '',
        })),
      };
    case 'embed':
      return {
        body: clean(d.body, 320),
        url: safeHttps(d.url),
        height: Math.min(820, Math.max(240, +d.height || 460)),
      };
    default:
      return {};
  }
}

function sanitizeCopy(c) {
  const src = c && typeof c === 'object' ? c : {};
  const pick = (k, max) => clean(src[k], max) || DEFAULT_COPY[k];
  return {
    brand: pick('brand', 40),
    boot: pick('boot', 80),
    marquee: pick('marquee', 300),
    joinRing: pick('joinRing', 40),
    contactPlaceholder: pick('contactPlaceholder', 120),
    contactButton: pick('contactButton', 48),
    footerText: pick('footerText', 120),
    footerMemberLink: pick('footerMemberLink', 40),
    footerBackTop: pick('footerBackTop', 40),
  };
}

function sanitizeLayout(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const hero = sanitizeHero(src.hero);
  const copy = sanitizeCopy(src.copy);
  const input = Array.isArray(src.sections) ? src.sections : DEFAULT_SECTIONS;
  const seen = new Set();
  const out = [];

  for (const s of input) {
    if (!s || typeof s !== 'object') continue;
    const rawId = clean(s.id, 40).toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!rawId || seen.has(rawId)) continue;
    const isBuiltin = BUILTIN_MAP.has(rawId);
    const kind = isBuiltin ? 'builtin' : 'custom';
    const type = isBuiltin ? rawId : (CUSTOM_TYPES.has(s.type) ? s.type : null);
    if (!isBuiltin && !type) continue;
    const def = isBuiltin ? BUILTIN_MAP.get(rawId) : null;
    seen.add(rawId);
    out.push({
      id: rawId,
      kind,
      ...(isBuiltin ? {} : { type }),
      label: clean(s.label, 32) || (def ? def.label : 'Section'),
      heading: clean(s.heading, 80) || (def ? def.heading : 'New Section'),
      subheading: clean(s.subheading, 80),
      theme: s.theme === 'light' ? 'light' : (s.theme === 'dark' ? 'dark' : (def ? def.theme : 'dark')),
      enabled: s.enabled !== false,
      showInNav: s.showInNav !== false,
      data: sanitizeData(kind, type, rawId, s.data),
    });
  }

  // Ensure every built-in section exists (append any missing ones in default order)
  for (const def of DEFAULT_SECTIONS) {
    if (!seen.has(def.id)) out.push(JSON.parse(JSON.stringify(def)));
  }

  return { hero, copy, sections: out.slice(0, 24) };
}

const ed = (k, on) => (on ? ` data-edit="${esc(k)}"` : '');

function headingHtml(s, editable = false) {
  if (!s.heading && !s.subheading) return '';
  const em = s.subheading ? `<br><span class="out"${ed(`sec.${s.id}.subheading`, editable)}>${esc(s.subheading)}</span>` : '';
  return `<h2 class="h2 rv"><span${ed(`sec.${s.id}.heading`, editable)}>${esc(s.heading)}</span>${em}</h2>`;
}

function renderCustomSection(s, num, editable = false) {
  const d = s.data || {};
  const head = `<div class="sh"><span class="n">${pad(num)}</span><span class="lab"${ed(`sec.${s.id}.label`, editable)}>${esc(s.label)}</span><i></i></div>`;
  const btn = (label, url, cls = '', key = '') => label && url
    ? `<a class="gx-btn${cls ? ' ' + cls : ''}" href="${esc(url)}"${/^https?:\/\//i.test(url) ? ' target="_blank" rel="noopener noreferrer"' : ''}><span${key ? ed(key, editable) : ''}>${esc(label)}</span></a>`
    : '';
  let inner = '';
  if (s.type === 'cta') {
    const acts = [btn(d.btnLabel, d.btnUrl, '', `sec.${s.id}.data.btnLabel`), btn(d.btn2Label, d.btn2Url, 'ghost', `sec.${s.id}.data.btn2Label`)].filter(Boolean).join('');
    inner = `${headingHtml(s, editable)}<div class="gx-cta rv">${d.body ? `<p${ed(`sec.${s.id}.data.body`, editable)}>${esc(d.body)}</p>` : ''}${acts ? `<div class="gx-acts">${acts}</div>` : ''}</div>`;
  } else if (s.type === 'cards') {
    const items = (d.items || []).map((it, i) => {
      const link = it.linkLabel && it.linkUrl
        ? `<a class="t" href="${esc(it.linkUrl)}"${/^https?:\/\//i.test(it.linkUrl) ? ' target="_blank" rel="noopener noreferrer"' : ''}><span${ed(`sec.${s.id}.data.items.${i}.linkLabel`, editable)}>${esc(it.linkLabel)}</span> ↗</a>`
        : '';
      return `<article class="gx-citem rv">${it.tag ? `<span class="t"${ed(`sec.${s.id}.data.items.${i}.tag`, editable)}>${esc(it.tag)}</span>` : ''}<h3${ed(`sec.${s.id}.data.items.${i}.title`, editable)}>${esc(it.title)}</h3>${it.body ? `<p${ed(`sec.${s.id}.data.items.${i}.body`, editable)}>${esc(it.body)}</p>` : ''}${link}</article>`;
    }).join('');
    inner = `${headingHtml(s, editable)}<div class="gx-cgrid c${d.cols || 3}">${items}</div>`;
  } else if (s.type === 'split') {
    const txt = `<div class="gx-spt rv">${headingHtml(s, editable)}${d.body ? `<p${ed(`sec.${s.id}.data.body`, editable)}>${esc(d.body)}</p>` : ''}${btn(d.btnLabel, d.btnUrl, '', `sec.${s.id}.data.btnLabel`)}</div>`;
    const imgAttr = editable ? ` data-edit-img="sec.${esc(s.id)}.data.image"` : '';
    const media = d.image
      ? `<div class="gx-spm rv"${imgAttr}><img src="${esc(d.image)}" alt="${esc(d.alt || s.heading)}" loading="lazy" decoding="async"></div>`
      : `<div class="gx-spm empty rv"${imgAttr}><span>${esc(s.label)}</span></div>`;
    inner = `<div class="gx-split${d.side === 'left' ? ' flip' : ''}">${d.side === 'left' ? media + txt : txt + media}</div>`;
  } else if (s.type === 'stats') {
    const items = (d.items || []).map((it, i) => `<div class="gx-sti rv"><b${ed(`sec.${s.id}.data.items.${i}.value`, editable)}>${esc(it.value)}</b><span${ed(`sec.${s.id}.data.items.${i}.label`, editable)}>${esc(it.label)}</span></div>`).join('');
    inner = `${headingHtml(s, editable)}<div class="gx-srow">${items}</div>`;
  } else if (s.type === 'faq') {
    const items = (d.items || []).map((it, i) => `<details class="gx-fqi rv"><summary><span${ed(`sec.${s.id}.data.items.${i}.q`, editable)}>${esc(it.q)}</span></summary><p${ed(`sec.${s.id}.data.items.${i}.a`, editable)}>${esc(it.a)}</p></details>`).join('');
    inner = `${headingHtml(s, editable)}<div class="gx-faq">${items}</div>`;
  } else if (s.type === 'embed') {
    const frame = d.url
      ? `<div class="gx-emb rv"><iframe src="${esc(d.url)}" style="height:${+d.height || 460}px" loading="lazy" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer" title="${esc(s.heading || s.label)}"></iframe></div>`
      : '';
    inner = `${headingHtml(s, editable)}${d.body ? `<p class="gx-sub rv"${ed(`sec.${s.id}.data.body`, editable)}>${esc(d.body)}</p>` : ''}${frame}`;
  }
  return `<section class="${s.theme === 'light' ? 'light' : 'dark'}" id="${esc(s.id)}">${head}${inner}</section>`;
}

module.exports = {
  BUILTIN_IDS,
  DEFAULT_HERO,
  DEFAULT_SECTIONS,
  DEFAULT_LAYOUT,
  TEMPLATES,
  sanitizeLayout,
  renderCustomSection,
};
